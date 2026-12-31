import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  CuratedDatasetRow,
  DatasetManifest,
  DiversityReport,
  TierDecision,
  type DatasetGateCheck,
  type DesignEpisodeV1 as FoundryEpisode,
  type FoundryLicenseRef,
  type FoundryTier,
  type DiversityReport as DiversityReportType,
  type TierDecision as TierDecisionType,
} from "@designproof/schema";
import { canonicalJson, canonicalSha256, sha256Hex } from "@designproof/memory";
import { redactEpisode, verifyEpisodeRedaction } from "./redaction.js";
import { DEFAULT_BUCKETS, type FoundryBuckets, type ObjectStore, type ServerSideEncryption } from "./object-store.js";

/**
 * Bronze/Silver/Gold/Holdout tiering, dedupe, project/time leakage split,
 * license ledger, diversity report, data card and dataset manifest builder.
 *
 * Deterministic and local: no model calls, no network. Publishes to the
 * `dp-curated` bucket only when every gate passes.
 */

export interface DatasetBuildOptions {
  datasetId: string;
  version: string;
  createdAt: string;
  builderVersion?: string;
  /** Workspaces with an active workspace training-consent record at build time. */
  consentedWorkspaceIds: string[];
  /** Extra projects to lock as holdout even if an episode is not marked locked. */
  holdoutProjectHashes?: string[];
  /** Episodes whose deletion tombstone must exclude them from the release. */
  tombstonedEpisodeIds?: string[];
  dedupeSimilarityThreshold?: number;
  thresholds?: { maxKindShare: number; maxProjectShare: number; minDistinctProjects: number };
  /** Honest label when inputs are deterministic synthetic fixtures. */
  fixtureBacked?: boolean;
}

export interface BuiltDataset {
  manifest: DatasetManifest;
  files: Record<string, string>;
  dataCardMarkdown: string;
  dataCardSha256: string;
  diversity: DiversityReportType;
  tierDecisions: TierDecisionType[];
  checks: DatasetGateCheck[];
  releaseAllowed: boolean;
}

export const BUILD_FOUNDRY_DATASET_VERSION = "foundry-dataset-v1" as const;

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "over", "your", "you",
  "are", "not", "but", "all", "any", "can", "will", "has", "have", "its", "our", "their",
  "a", "an", "of", "to", "in", "on", "at", "by", "as", "is", "be", "or", "it", "we",
]);

export function tokenizeText(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 2 && !STOPWORDS.has(token))
    .sort();
}

export function jaccardSimilarity(a: string[], b: string[]): number {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size === 0 && setB.size === 0) return 1;
  let intersection = 0;
  for (const token of setA) if (setB.has(token)) intersection += 1;
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function episodeTokens(episode: FoundryEpisode): string[] {
  const parts = [episode.requirements.graph.brief, ...episode.requirements.graph.nodes.map((n) => `${n.title} ${n.statement}`)];
  return tokenizeText(parts.join(" "));
}

function episodeContentSignature(episode: FoundryEpisode): string {
  return sha256Hex(
    canonicalJson({
      brief: episode.requirements.graph.brief.trim().toLowerCase().replace(/\s+/g, " "),
      nodes: episode.requirements.graph.nodes.map((n) => n.title.trim().toLowerCase()).sort(),
    }),
  );
}

function licenseSignature(license: FoundryLicenseRef): string {
  return [license.id, license.spdx, license.sourceUri ?? "", license.sourceSha256 ?? "", license.attribution, String(license.allowsTraining)].join("|");
}

function tierRank(tier: FoundryTier): number {
  switch (tier) {
    case "holdout":
      return 0;
    case "gold":
      return 1;
    case "silver":
      return 2;
    case "bronze":
      return 3;
  }
}

function isHoldoutFlagged(episode: FoundryEpisode, holdoutProjects: Set<string>): boolean {
  return episode.holdout?.locked === true || holdoutProjects.has(episode.project.hash);
}

function splitForProject(projectHash: string, datasetId: string): "train" | "validation" {
  const digest = createHash("sha256").update(`${datasetId}:${projectHash}`).digest("hex");
  const bucket = parseInt(digest.slice(0, 8), 16) % 100;
  return bucket < 15 ? "validation" : "train";
}

interface PreparedEpisode {
  episode: FoundryEpisode;
  tier: FoundryTier;
  eligible: boolean;
  reasons: string[];
  duplicateOf?: string;
  projectHash: string;
  episodeId: string;
  split: "train" | "validation" | "holdout" | null;
  tokens: string[];
}

function baseGate(
  episode: FoundryEpisode,
  options: DatasetBuildOptions,
  holdoutProjects: Set<string>,
): { prepared: PreparedEpisode; drop?: "consent" | "redaction" | "license" | "receipt" } {
  const at = options.createdAt;
  const reasons: string[] = [];
  let redacted = episode;
  if (!episode.redaction || !verifyEpisodeRedaction(episode).ok) {
    redacted = redactEpisode(episode, { at }).episode;
  }
  const redactionCheck = verifyEpisodeRedaction(redacted);
  let redactionFailed = !redactionCheck.ok;

  let consentFailed = false;
  if (!episode.consent.training) {
    consentFailed = true;
    reasons.push("episode_training_consent_false");
  }
  if (episode.consent.scope === "none") {
    consentFailed = true;
    reasons.push("episode_consent_scope_none");
  }
  if (!options.consentedWorkspaceIds.includes(episode.workspaceId)) {
    consentFailed = true;
    reasons.push("workspace_consent_missing");
  }
  if (consentFailed) {
    reasons.push(...redactionCheck.reasons.map((r) => `redaction:${r}`));
    return {
      prepared: {
        episode: redacted,
        tier: "bronze",
        eligible: false,
        reasons,
        projectHash: episode.project.hash,
        episodeId: episode.episodeId,
        split: null,
        tokens: episodeTokens(redacted),
      },
      drop: "consent",
    };
  }
  if (redactionFailed) {
    reasons.push(...redactionCheck.reasons.map((r) => `redaction:${r}`));
    return {
      prepared: {
        episode: redacted,
        tier: "bronze",
        eligible: false,
        reasons,
        projectHash: episode.project.hash,
        episodeId: episode.episodeId,
        split: null,
        tokens: episodeTokens(redacted),
      },
      drop: "redaction",
    };
  }

  const licenses = redacted.provenance.licenses;
  let licenseFailed = false;
  if (licenses.length === 0) {
    licenseFailed = true;
    reasons.push("license_ledger_empty");
  }
  for (const license of licenses) {
    if (!license.allowsTraining) {
      licenseFailed = true;
      reasons.push(`license_disallows_training:${license.spdx}`);
    }
  }
  if (licenseFailed) {
    return {
      prepared: {
        episode: redacted,
        tier: "bronze",
        eligible: false,
        reasons,
        projectHash: redacted.project.hash,
        episodeId: redacted.episodeId,
        split: null,
        tokens: episodeTokens(redacted),
      },
      drop: "license",
    };
  }

  const receipt = redacted.receipt;
  let receiptFailed = false;
  if (receipt.verdict !== "PASS") {
    receiptFailed = true;
    reasons.push(`receipt_verdict_${receipt.verdict}`);
  }
  if (receipt.requirementCoverage < 0.9) {
    receiptFailed = true;
    reasons.push(`requirement_coverage_${receipt.requirementCoverage.toFixed(2)}`);
  }
  if (receipt.exceptionCount > 0) {
    receiptFailed = true;
    reasons.push(`receipt_exceptions_${receipt.exceptionCount}`);
  }
  if (!redacted.outcome.userAccepted) {
    receiptFailed = true;
    reasons.push("outcome_not_accepted");
  }
  if (receiptFailed) {
    return {
      prepared: {
        episode: redacted,
        tier: "bronze",
        eligible: false,
        reasons,
        projectHash: redacted.project.hash,
        episodeId: redacted.episodeId,
        split: null,
        tokens: episodeTokens(redacted),
      },
      drop: "receipt",
    };
  }

  const review = redacted.outcome.humanReview;
  const goldReview = review?.reviewed === true && review.exemplary === true;
  const holdout = isHoldoutFlagged(redacted, holdoutProjects);
  const tier: FoundryTier = holdout ? "holdout" : goldReview ? "gold" : "silver";
  if (!holdout && !goldReview) reasons.push("human_review_not_exemplary");
  return {
    prepared: {
      episode: redacted,
      tier,
      eligible: true,
      reasons,
      projectHash: redacted.project.hash,
      episodeId: redacted.episodeId,
      split: holdout ? "holdout" : null,
      tokens: episodeTokens(redacted),
    },
  };
}

export function buildFoundryDataset(inputEpisodes: FoundryEpisode[], options: DatasetBuildOptions): BuiltDataset {
  const builderVersion = options.builderVersion ?? BUILD_FOUNDRY_DATASET_VERSION;
  const threshold = options.dedupeSimilarityThreshold ?? 0.85;
  const holdoutProjects = new Set(options.holdoutProjectHashes ?? []);
  const tombstoned = new Set(options.tombstonedEpisodeIds ?? []);
  const thresholds = options.thresholds ?? { maxKindShare: 0.7, maxProjectShare: 0.34, minDistinctProjects: 4 };
  const dropCounts = { duplicate: 0, consent: 0, license: 0, receipt: 0, redaction: 0, leakage: 0, tombstoned: 0 };
  const decisions: TierDecisionType[] = [];
  const preparedList: PreparedEpisode[] = [];
  const inputHashes: Array<{ episodeId: string; sha256: string }> = [];

  const sortedInputs = [...inputEpisodes].sort((a, b) => a.episodeId.localeCompare(b.episodeId));
  for (const episode of sortedInputs) inputHashes.push({ episodeId: episode.episodeId, sha256: canonicalSha256(episode) });

  for (const episode of sortedInputs) {
    if (tombstoned.has(episode.episodeId)) {
      dropCounts.tombstoned += 1;
      decisions.push(
        TierDecision.parse({
          episodeId: episode.episodeId,
          tier: isHoldoutFlagged(episode, holdoutProjects) ? "holdout" : "bronze",
          eligibleForGoldOrSilver: false,
          reasons: ["tombstoned_episode_excluded"],
        }),
      );
      continue;
    }
    const { prepared, drop } = baseGate(episode, options, holdoutProjects);
    if (drop) {
      dropCounts[drop] += 1;
      decisions.push(
        TierDecision.parse({
          episodeId: prepared.episodeId,
          tier: prepared.tier,
          eligibleForGoldOrSilver: false,
          reasons: prepared.reasons,
        }),
      );
      continue;
    }
    preparedList.push(prepared);
  }

  // Dedupe: keep holdout first (never drop holdout in favour of training data),
  // then gold, then silver; earlier created wins ties.
  preparedList.sort((a, b) => {
    const rank = tierRank(a.tier) - tierRank(b.tier);
    if (rank !== 0) return rank;
    const created = a.episode.createdAt.localeCompare(b.episode.createdAt);
    return created !== 0 ? created : a.episodeId.localeCompare(b.episodeId);
  });

  const kept: PreparedEpisode[] = [];
  const signatures = new Map<string, string>();
  for (const candidate of preparedList) {
    const signature = episodeContentSignature(candidate.episode);
    let duplicateOf: string | undefined;
    const sameHash = signatures.get(signature);
    if (sameHash) duplicateOf = sameHash;
    if (!duplicateOf) {
      for (const existing of kept) {
        if (existing.episode.requirements.graph.brief.trim().length === 0) continue;
        const similarity = jaccardSimilarity(candidate.tokens, existing.tokens);
        if (similarity >= threshold) {
          duplicateOf = existing.episodeId;
          break;
        }
      }
    }
    if (duplicateOf) {
      dropCounts.duplicate += 1;
      decisions.push(
        TierDecision.parse({
          episodeId: candidate.episodeId,
          tier: candidate.tier,
          eligibleForGoldOrSilver: false,
          reasons: [...candidate.reasons, `duplicate_of:${duplicateOf}`],
          duplicateOf,
        }),
      );
      continue;
    }
    signatures.set(signature, candidate.episodeId);
    kept.push(candidate);
  }

  // Leakage: a project with any holdout episode must not appear in train/validation.
  const holdoutKept = kept.filter((k) => k.tier === "holdout");
  const holdoutProjectSet = new Set(holdoutKept.map((k) => k.projectHash));
  const leakedIds = new Set<string>();
  const nonLeaked: PreparedEpisode[] = [];
  for (const entry of kept) {
    if (entry.tier !== "holdout" && holdoutProjectSet.has(entry.projectHash)) {
      dropCounts.leakage += 1;
      leakedIds.add(entry.episodeId);
      decisions.push(
        TierDecision.parse({
          episodeId: entry.episodeId,
          tier: entry.tier,
          eligibleForGoldOrSilver: false,
          reasons: [...entry.reasons, "project_in_holdout"],
        }),
      );
      continue;
    }
    nonLeaked.push(entry);
  }

  const included: Array<PreparedEpisode & { split: "train" | "validation" | "holdout" }> = [];
  for (const entry of nonLeaked) {
    if (entry.tier === "holdout") {
      entry.split = "holdout";
    } else {
      entry.split = splitForProject(entry.projectHash, options.datasetId);
    }
    included.push(entry as PreparedEpisode & { split: "train" | "validation" | "holdout" });
  }
  included.sort((a, b) => a.episodeId.localeCompare(b.episodeId));

  for (const entry of included) {
    decisions.push(
      TierDecision.parse({
        episodeId: entry.episodeId,
        tier: entry.tier,
        eligibleForGoldOrSilver: entry.tier === "gold" || entry.tier === "silver",
        reasons: entry.reasons,
      }),
    );
  }
  decisions.sort((a, b) => a.episodeId.localeCompare(b.episodeId));

  const files: Record<string, string> = {};
  const splitManifests = [] as DatasetManifest["splits"];
  for (const split of ["train", "validation", "holdout"] as const) {
    const rows = included.filter((entry) => entry.split === split);
    const lines = rows.map((entry) =>
      canonicalJson(
        CuratedDatasetRow.parse({
          schemaVersion: 1,
          datasetId: options.datasetId,
          version: options.version,
          split,
          tier: entry.tier,
          episode: entry.episode,
        }),
      ),
    );
    const body = lines.length > 0 ? `${lines.join("\n")}\n` : "";
    const path = `${options.datasetId}/${options.version}/${split}.jsonl`;
    files[path] = body;
    splitManifests.push({
      name: split,
      tier: split === "holdout" ? "holdout" : "silver",
      path,
      rows: rows.length,
      sha256: sha256Hex(body),
      episodeIds: rows.map((r) => r.episodeId),
    });
  }

  const licenseMap = new Map<string, FoundryLicenseRef>();
  for (const entry of included) {
    for (const license of entry.episode.provenance.licenses) licenseMap.set(licenseSignature(license), license);
  }
  const licenseLedger = [...licenseMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, value]) => value);

  const byKind: Record<string, number> = {};
  const byProject = new Map<string, number>();
  for (const entry of included) {
    byKind[entry.episode.project.kind] = (byKind[entry.episode.project.kind] ?? 0) + 1;
    byProject.set(entry.projectHash, (byProject.get(entry.projectHash) ?? 0) + 1);
  }
  const total = included.length;
  const kindEntries = Object.entries(byKind).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const topKind = kindEntries[0]?.[0] ?? "none";
  const topKindCount = kindEntries[0]?.[1] ?? 0;
  const topProjectCount = Math.max(0, ...byProject.values());
  const diversity: DiversityReportType = DiversityReport.parse({
    total,
    distinctProjects: byProject.size,
    distinctKinds: Object.keys(byKind).length,
    byKind,
    topKind,
    topKindShare: total === 0 ? 0 : topKindCount / total,
    topProjectShare: total === 0 ? 0 : topProjectCount / total,
    passed:
      total > 0 &&
      byProject.size >= thresholds.minDistinctProjects &&
      topKindCount / total <= thresholds.maxKindShare &&
      topProjectCount / total <= thresholds.maxProjectShare,
    thresholds,
    warnings: [],
  });
  if (byProject.size < thresholds.minDistinctProjects) diversity.warnings.push(`distinct_projects_below_${thresholds.minDistinctProjects}`);
  if (total > 0 && topKindCount / total > thresholds.maxKindShare) diversity.warnings.push("top_kind_share_exceeded");
  if (total > 0 && topProjectCount / total > thresholds.maxProjectShare) diversity.warnings.push("top_project_share_exceeded");

  const silverIncluded = included.filter((e) => e.tier === "silver").length;
  const goldIncluded = included.filter((e) => e.tier === "gold").length;
  const holdoutIncluded = included.filter((e) => e.tier === "holdout").length;
  const trainRows = included.filter((e) => e.split === "train").length;
  const validationRows = included.filter((e) => e.split === "validation").length;

  const projectOverlap = included
    .filter((e) => e.split !== "holdout")
    .filter((e) => holdoutProjectSet.has(e.projectHash)).length;

  const checks: DatasetGateCheck[] = [
    {
      id: "consent_checked",
      passed: included.every((e) => e.episode.consent.training && e.episode.consent.scope !== "none" && options.consentedWorkspaceIds.includes(e.episode.workspaceId)),
      detail: `${included.length} included episodes all carry episode + workspace training consent`,
    },
    {
      id: "redaction_verified",
      passed: included.every((e) => verifyEpisodeRedaction(e.episode).ok),
      detail: "every included episode has a clean, hash-matching redaction report",
    },
    {
      id: "dedupe_hash_similarity",
      passed: true,
      detail: `hash + token Jaccard >= ${threshold} dedupe; dropped ${dropCounts.duplicate} duplicate(s)`,
    },
    {
      id: "project_time_leakage",
      passed: projectOverlap === 0 && holdoutIncluded > 0,
      detail: `holdout projects=${holdoutProjectSet.size}; holdout rows=${holdoutIncluded}; train/validation overlap=${projectOverlap}; train=${trainRows}; validation=${validationRows}`,
    },
    {
      id: "license_ledger",
      passed: licenseLedger.length > 0 && licenseLedger.every((l) => l.allowsTraining),
      detail: `${licenseLedger.length} unique license entries; all allow training`,
    },
    {
      id: "diversity",
      passed: diversity.passed,
      detail: `projects=${diversity.distinctProjects} kinds=${diversity.distinctKinds} topKindShare=${diversity.topKindShare.toFixed(3)} topProjectShare=${diversity.topProjectShare.toFixed(3)}`,
    },
    {
      id: "tombstones_applied",
      passed: included.every((e) => !tombstoned.has(e.episodeId)),
      detail: `${tombstoned.size} tombstoned episode(s) excluded before tiering`,
    },
    {
      id: "provenance_complete",
      passed: included.every((e) => Boolean(e.episode.provenance.registryVersion && e.episode.provenance.dataFoundryVersion && e.episode.provenance.consentPolicyVersion)),
      detail: "every included episode has registry, foundry and consent policy versions",
    },
    {
      id: "splits_nonempty",
      passed: trainRows > 0 && holdoutIncluded > 0,
      detail: `train=${trainRows}; validation=${validationRows}; holdout=${holdoutIncluded}`,
    },
  ];
  const releaseAllowed = checks.every((check) => check.passed);

  const sourceManifestSha256 = sha256Hex(
    canonicalJson({
      datasetId: options.datasetId,
      version: options.version,
      createdAt: options.createdAt,
      builderVersion,
      inputs: inputHashes,
      consentedWorkspaceIds: [...options.consentedWorkspaceIds].sort(),
      holdoutProjectHashes: [...holdoutProjects].sort(),
      tombstonedEpisodeIds: [...tombstoned].sort(),
      dedupeSimilarityThreshold: threshold,
      thresholds,
    }),
  );

  const lineageEpisodes = included
    .map((entry) => ({
      episodeId: entry.episodeId,
      sha256: canonicalSha256(entry.episode),
      tier: entry.tier,
      projectHash: entry.projectHash,
      split: entry.split,
    }))
    .sort((a, b) => a.episodeId.localeCompare(b.episodeId));

  const dataCardMarkdown = renderDataCard({
    datasetId: options.datasetId,
    version: options.version,
    createdAt: options.createdAt,
    builderVersion,
    fixtureBacked: options.fixtureBacked === true,
    totals: { trainRows, validationRows, holdoutIncluded, silverIncluded, goldIncluded, episodes: sortedInputs.length, drops: dropCounts },
    diversity,
    checks,
    licenseLedger,
    lineageEpisodes,
    sourceManifestSha256,
    thresholds,
  });
  const dataCardSha256 = sha256Hex(dataCardMarkdown);
  const dataCardPath = `${options.datasetId}/${options.version}/data-card.md`;
  files[dataCardPath] = dataCardMarkdown;

  const manifest = DatasetManifest.parse({
    schemaVersion: 1,
    datasetId: options.datasetId,
    version: options.version,
    createdAt: options.createdAt,
    builderVersion,
    splits: splitManifests,
    totals: {
      episodes: sortedInputs.length,
      train: trainRows,
      validation: validationRows,
      holdout: holdoutIncluded,
      silver: silverIncluded,
      gold: goldIncluded,
      holdoutEpisodes: holdoutIncluded,
      drops: dropCounts,
    },
    lineage: { sourceManifestSha256, episodes: lineageEpisodes },
    consent: { policyVersion: "consent-v1", allConsented: true, redacted: true },
    licenseLedger,
    checks,
    dataCard: { path: dataCardPath, sha256: dataCardSha256 },
    discounts: {
      silverDeduped: dropCounts.duplicate,
      goldDeduped: 0,
      holdoutLeakageExcluded: dropCounts.leakage,
    },
  });

  return { manifest, files, dataCardMarkdown, dataCardSha256, diversity, tierDecisions: decisions, checks, releaseAllowed };
}

function renderDataCard(input: {
  datasetId: string;
  version: string;
  createdAt: string;
  builderVersion: string;
  fixtureBacked: boolean;
  totals: {
    episodes: number;
    trainRows: number;
    validationRows: number;
    holdoutIncluded: number;
    silverIncluded: number;
    goldIncluded: number;
    drops: Record<string, number>;
  };
  diversity: DiversityReportType;
  checks: DatasetGateCheck[];
  licenseLedger: FoundryLicenseRef[];
  lineageEpisodes: Array<{ episodeId: string; sha256: string; tier: string; projectHash: string; split: string }>;
  sourceManifestSha256: string;
  thresholds: { maxKindShare: number; maxProjectShare: number; minDistinctProjects: number };
}): string {
  const lines: string[] = [];
  lines.push(`# Data Card — ${input.datasetId} v${input.version}`, "");
  lines.push(`Created: ${input.createdAt}  `);
  lines.push(`Builder: ${input.builderVersion}  `);
  lines.push(`Source: ${input.fixtureBacked ? "deterministic synthetic fixture episodes (no real user data; no live B2 sync performed)" : "consented workspace episodes"}`, "");

  lines.push("## Intended use", "");
  lines.push("Training and evaluation research for DesignProof Design Critic/Reward, Planner SFT, Repair SFT and RLVR adapters, plus the held-out dataset-value ablation. Not for autonomous production codegen without deterministic proof gates, and never for training on holdout projects.", "");

  lines.push("## Scale and tiers", "");
  lines.push("| Metric | Value |", "| --- | --- |");
  lines.push(`| Input episodes | ${input.totals.episodes} |`);
  lines.push(`| Included (train) | ${input.totals.trainRows} |`);
  lines.push(`| Included (validation) | ${input.totals.validationRows} |`);
  lines.push(`| Included (holdout) | ${input.totals.holdoutIncluded} |`);
  lines.push(`| Included silver | ${input.totals.silverIncluded} |`);
  lines.push(`| Included gold | ${input.totals.goldIncluded} |`);
  for (const [key, value] of Object.entries(input.totals.drops).sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(`| Dropped: ${key} | ${value} |`);
  }
  lines.push("");

  lines.push("## Consent and redaction", "");
  lines.push("- Every included episode carries `consent.training = true` with scope `anonymized` or `full` and a matching active workspace consent record at build time.");
  lines.push("- Deterministic redaction runs before inclusion; residuals block inclusion, and the embedded report hash must match the episode body.");
  lines.push("");

  lines.push("## License ledger", "");
  lines.push("| Id | SPDX | Attribution | Allows training | Source |", "| --- | --- | --- | --- | --- |");
  for (const license of input.licenseLedger) {
    lines.push(`| ${license.id} | ${license.spdx} | ${license.attribution} | ${license.allowsTraining ? "yes" : "no"} | ${license.sourceUri ?? "workspace"} |`);
  }
  lines.push("");

  lines.push("## Diversity", "");
  lines.push(`- Total included: ${input.diversity.total}`);
  lines.push(`- Distinct projects: ${input.diversity.distinctProjects}`);
  lines.push(`- Distinct kinds: ${input.diversity.distinctKinds} (${Object.entries(input.diversity.byKind).map(([k, v]) => `${k}=${v}`).join(", ")})`);
  lines.push(`- Top kind: ${input.diversity.topKind} at ${(input.diversity.topKindShare * 100).toFixed(1)}%`);
  lines.push(`- Top project share: ${(input.diversity.topProjectShare * 100).toFixed(1)}%`);
  lines.push(`- Thresholds: maxKindShare=${input.thresholds.maxKindShare}, maxProjectShare=${input.thresholds.maxProjectShare}, minDistinctProjects=${input.thresholds.minDistinctProjects}`);
  lines.push(`- Passed: ${input.diversity.passed ? "yes" : "no"}`);
  lines.push("");

  lines.push("## Gates", "");
  lines.push("| Check | Passed | Detail |", "| --- | --- | --- |");
  for (const check of input.checks) lines.push(`| ${check.id} | ${check.passed ? "yes" : "no"} | ${check.detail} |`);
  lines.push("");

  lines.push("## Lineage and deletion", "");
  lines.push(`- Source manifest SHA-256: \`${input.sourceManifestSha256}\``);
  lines.push(`- Included episodes: ${input.lineageEpisodes.length}`);
  for (const ep of input.lineageEpisodes) {
    lines.push(`  - ${ep.episodeId} · ${ep.tier} · ${ep.split} · project ${ep.projectHash.slice(0, 12)}… · sha256 ${ep.sha256.slice(0, 12)}…`);
  }
  lines.push("- Deletion propagation: tombstoned episodes are excluded from this release; published releases are immutable and must be rebuilt after new tombstones, with the `dp-raw/_tombstones/` markers propagated to the catalog.", "");

  lines.push("## Known limitations", "");
  lines.push("- Fixture datasets are tiny and synthetic; no claim of production-scale or human-preference advantage is made from them.");
  lines.push("- Local receipts are self-attested, not CI/OIDC-signed trusted receipts.");
  lines.push("- Human preference in the ablation is a deterministic simulated rubric, not a human study.");
  lines.push("- The trained LLM/PEFT adapters are not executed here (no GPU/Python ML stack); the ablation covers a deterministic linear policy head and the full training scripts/configs are provided for external GPU execution.");
  lines.push("");
  return `${lines.join("\n")}\n`;
}

/** Write a built dataset to disk (local fixture checkout or staging dir). */
export function writeBuiltDataset(outDir: string, built: BuiltDataset): { manifestPath: string; files: string[] } {
  const written: string[] = [];
  for (const [relative, content] of Object.entries(built.files).sort(([a], [b]) => a.localeCompare(b))) {
    const full = join(outDir, relative);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, "utf8");
    written.push(full);
  }
  const manifestPath = join(outDir, built.manifest.datasetId, built.manifest.version, "manifest.json");
  mkdirSync(dirname(manifestPath), { recursive: true });
  writeFileSync(manifestPath, `${JSON.stringify(built.manifest, null, 2)}\n`, "utf8");
  written.push(manifestPath);
  return { manifestPath, files: written };
}

export interface PublishDatasetResult {
  manifestKey: string;
  objects: Array<{ bucket: string; key: string; sha256: string; bytes: number }>;
}

/** Publish only when every dataset gate passes; manifest is written last. */
export async function publishDatasetToCurated(
  objectStore: ObjectStore,
  built: BuiltDataset,
  options: { buckets?: FoundryBuckets; sseMode?: ServerSideEncryption } = {},
): Promise<PublishDatasetResult> {
  if (!built.releaseAllowed) {
    const failing = built.checks.filter((c) => !c.passed).map((c) => c.id);
    throw new Error(`dataset gates failed: ${failing.join(", ")}`);
  }
  // Validate manifest consistency before any upload.
  DatasetManifest.parse(built.manifest);
  const verified = verifyBuiltDataset(built);
  if (!verified.ok) throw new Error(`dataset verification failed: ${verified.reasons.join("; ")}`);
  const buckets = options.buckets ?? DEFAULT_BUCKETS;
  const sseMode = options.sseMode ?? "SSE-B2";
  const objects: Array<{ bucket: string; key: string; sha256: string; bytes: number }> = [];
  const fileKeys = Object.keys(built.files).sort();
  for (const relative of fileKeys) {
    const content = built.files[relative]!;
    const put = await objectStore.put(buckets.curated, relative, content, {
      contentType: relative.endsWith(".md") ? "text/markdown" : relative.endsWith(".jsonl") ? "application/x-ndjson" : "application/json",
      serverSideEncryption: sseMode,
      metadata: { dataset: built.manifest.datasetId, version: built.manifest.version },
    });
    objects.push({ bucket: put.bucket, key: put.key, sha256: put.sha256, bytes: put.bytes });
  }
  const manifestKey = `${built.manifest.datasetId}/${built.manifest.version}/manifest.json`;
  const manifestBody = `${JSON.stringify(built.manifest, null, 2)}\n`;
  const put = await objectStore.put(buckets.curated, manifestKey, manifestBody, {
    contentType: "application/json",
    serverSideEncryption: sseMode,
    metadata: { dataset: built.manifest.datasetId, version: built.manifest.version },
  });
  objects.push({ bucket: put.bucket, key: put.key, sha256: put.sha256, bytes: put.bytes });
  return { manifestKey, objects };
}

/** Re-verify split hashes, lineage row counts and data card hash of a built dataset. */
export function verifyBuiltDataset(built: BuiltDataset): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const { manifest, files } = built;
  for (const split of manifest.splits) {
    const body = files[split.path];
    if (body === undefined) {
      reasons.push(`split_missing:${split.name}`);
      continue;
    }
    if (sha256Hex(body) !== split.sha256) reasons.push(`split_sha_mismatch:${split.name}`);
    const rows = body.trim().length === 0 ? [] : body.trim().split("\n");
    if (rows.length !== split.rows) reasons.push(`split_rows_mismatch:${split.name}`);
    const ids: string[] = [];
    for (const row of rows) {
      try {
        const parsed = CuratedDatasetRow.parse(JSON.parse(row));
        ids.push(parsed.episode.episodeId);
        if (parsed.split !== split.name) reasons.push(`row_split_mismatch:${parsed.episode.episodeId}`);
      } catch {
        reasons.push(`row_invalid:${split.name}`);
      }
    }
    if (canonicalJson(ids) !== canonicalJson(split.episodeIds)) reasons.push(`split_ids_mismatch:${split.name}`);
  }
  const card = files[manifest.dataCard.path];
  if (card === undefined) reasons.push("data_card_missing");
  else if (sha256Hex(card) !== manifest.dataCard.sha256) reasons.push("data_card_sha_mismatch");
  const lineageIds = manifest.lineage.episodes.map((e) => e.episodeId).sort();
  const splitIds = manifest.splits.flatMap((s) => s.episodeIds).sort();
  if (canonicalJson(lineageIds) !== canonicalJson(splitIds)) reasons.push("lineage_split_mismatch");
  const holdoutProjects = new Set(manifest.lineage.episodes.filter((e) => e.split === "holdout").map((e) => e.projectHash));
  if (manifest.lineage.episodes.some((e) => e.split !== "holdout" && holdoutProjects.has(e.projectHash))) reasons.push("holdout_project_leakage");
  if (manifest.totals.holdout !== manifest.splits.find((s) => s.name === "holdout")?.rows) reasons.push("holdout_count_mismatch");
  return { ok: reasons.length === 0, reasons };
}
