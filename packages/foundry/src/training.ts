import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  PlannerSftRow,
  RepairSftRow,
  RewardModelArtifact,
  RewardPairRow,
  RlvrAuditReport,
  RlvrRow,
  type DefectCategory,
  type DesignEpisodeV1 as FoundryEpisode,
  type FoundryContractSnapshot,
  type FoundryReceipt,
  type GateStatus,
  type ReceiptDelta,
  type RewardModelArtifact as RewardModelArtifactType,
  type RewardPairRow as RewardPairRowType,
  type RlvrRow as RlvrRowType,
} from "@designproof/schema";
import { canonicalJson, canonicalSha256, seededRandom, sha256Hex } from "@designproof/memory";
import { redactEpisode, verifyEpisodeRedaction } from "./redaction.js";

/**
 * Design Critic / Reward Model, Planner SFT, Repair SFT and RLVR dataset
 * builders (addendum §3–§4, Phase 4).
 *
 * All builders are deterministic, model-free and local. Ranking/advice from the
 * reward model never replaces deterministic proof gates. Receipt hashes are
 * recomputed here; RLVR rejects rows whose reward cannot be independently
 * recomputed, whose verdict contradicts its own gates, or whose contract
 * snapshot does not match the episode.
 */

export const TRAINING_BUILDER_VERSION = "foundry-training-v1" as const;

export const RLVR_REWARD_FORMULA =
  "clamp01(0.4 * requirementCoverage + 0.4 * gatesPassedRatio + 0.2 * userAccepted - 0.15 * min(exceptionCount, 1) - 0.05 * max(0, budgetUnits - 4) / 4)";

// ── Receipt hashing (external recomputation for RLVR) ───────────────────────

export function receiptPayloadForHash(receipt: FoundryReceipt): Record<string, unknown> {
  const { receiptSha256: _ignored, ...rest } = receipt;
  return rest as Record<string, unknown>;
}

export function foundryReceiptSha256(receipt: FoundryReceipt): string {
  return canonicalSha256(receiptPayloadForHash(receipt));
}

export function trainingSplitForProject(projectHash: string): "train" | "validation" {
  const digest = sha256Hex(projectHash).slice(0, 8);
  const bucket = parseInt(digest, 16) % 100;
  return bucket < 20 ? "validation" : "train";
}

function isHoldout(episode: FoundryEpisode, holdoutProjects: Set<string>): boolean {
  return episode.holdout?.locked === true || holdoutProjects.has(episode.project.hash);
}

export interface TrainingEligibility {
  eligible: boolean;
  reasons: string[];
  episode: FoundryEpisode;
}

export interface TrainingDatasetOptions {
  createdAt: string;
  datasetId: string;
  consentedWorkspaceIds: string[];
  holdoutProjectHashes?: string[];
  /** Episodes with deletion tombstones are excluded from every training set. */
  tombstonedEpisodeIds?: string[];
  builderVersion?: string;
}

function isTombstoned(episode: FoundryEpisode, options: TrainingDatasetOptions): boolean {
  return (options.tombstonedEpisodeIds ?? []).includes(episode.episodeId);
}

/**
 * Shared eligibility for SFT builders: active workspace consent, training
 * consent, clean redaction, training-allowed license, accepted PASS receipt
 * with coverage >= 0.9 and no exceptions, and NOT part of a holdout project.
 */
export function trainingEligibility(episode: FoundryEpisode, options: TrainingDatasetOptions): TrainingEligibility {
  const holdoutProjects = new Set(options.holdoutProjectHashes ?? []);
  const redacted = episode.redaction && verifyEpisodeRedaction(episode).ok
    ? episode
    : redactEpisode(episode, { at: options.createdAt }).episode;
  const reasons: string[] = [];
  if (!verifyEpisodeRedaction(redacted).ok) reasons.push("redaction_invalid");
  if (!episode.consent.training) reasons.push("episode_consent_false");
  if (!options.consentedWorkspaceIds.includes(episode.workspaceId)) reasons.push("workspace_consent_missing");
  if (episode.provenance.licenses.length === 0) reasons.push("license_missing");
  if (episode.provenance.licenses.some((l) => !l.allowsTraining)) reasons.push("license_disallows_training");
  if (!episode.outcome.userAccepted) reasons.push("not_accepted");
  if (episode.receipt.verdict !== "PASS") reasons.push("receipt_not_pass");
  if (episode.receipt.requirementCoverage < 0.9) reasons.push("coverage_low");
  if (episode.receipt.exceptionCount > 0) reasons.push("exceptions_present");
  if (isHoldout(episode, holdoutProjects)) reasons.push("holdout_project");
  if (isTombstoned(episode, options)) reasons.push("tombstoned_episode");
  return { eligible: reasons.length === 0, reasons, episode: redacted };
}

// ── Reward model feature extraction ─────────────────────────────────────────

export const REWARD_FEATURE_NAMES = [
  "verdict_pass",
  "requirement_coverage",
  "gates_pass_ratio",
  "user_accepted",
  "human_exemplary",
  "resolved_actions",
  "verified_action_ratio",
  "iterations_to_green",
  "cost_usd",
  "exception_count",
  "unverified_gap_count",
  "rejected_candidate_count",
  "rejection_count",
  "artifact_count",
  "artifact_hash_coverage",
  "build_attempts",
  "total_candidates",
] as const;

export type RewardFeatureName = (typeof REWARD_FEATURE_NAMES)[number];

function ratio(numerator: number, denominator: number): number {
  return denominator <= 0 ? 0 : numerator / denominator;
}

/** Deterministic reward-model features from one redacted episode. */
export function extractRewardFeatures(episode: FoundryEpisode): Record<RewardFeatureName, number> {
  const gates = Object.values(episode.receipt.gates);
  const passed = gates.filter((g) => g === "PASS").length;
  const failed = gates.filter((g) => g === "FAIL").length;
  const resolved = episode.loop.build.flatMap((b) => b.proofDelta.resolvedDefects);
  const verifiedActions = resolved.filter((d) => d.action.startsWith("fix:")).length;
  const attempts = episode.loop.build.reduce((sum, b) => sum + b.attempts, 0);
  const hashCoverage = ratio(episode.receipt.artifactHashes.length, episode.artifacts.length);
  const review = episode.outcome.humanReview;
  return {
    verdict_pass: episode.receipt.verdict === "PASS" ? 1 : 0,
    requirement_coverage: episode.receipt.requirementCoverage,
    gates_pass_ratio: ratio(passed, gates.length),
    user_accepted: episode.outcome.userAccepted ? 1 : 0,
    human_exemplary: review?.reviewed === true && review.exemplary === true ? 1 : 0,
    resolved_actions: resolved.length,
    verified_action_ratio: ratio(verifiedActions, Math.max(1, resolved.length)),
    iterations_to_green: -episode.outcome.iterationsToGreen,
    cost_usd: -episode.outcome.costUsd,
    exception_count: -episode.receipt.exceptionCount,
    unverified_gap_count: -episode.receipt.unverifiedGaps.length,
    rejected_candidate_count: -episode.loop.candidates.filter((c) => !c.selected).length,
    rejection_count: -episode.outcome.rejections.length,
    artifact_count: episode.artifacts.length,
    artifact_hash_coverage: hashCoverage,
    build_attempts: -attempts,
    total_candidates: episode.loop.candidates.length,
  };
}

export function rewardFeatureVector(episode: FoundryEpisode): number[] {
  const features = extractRewardFeatures(episode);
  return REWARD_FEATURE_NAMES.map((name) => features[name]);
}

function sigmoid(x: number): number {
  if (x >= 0) return 1 / (1 + Math.exp(-x));
  const e = Math.exp(x);
  return e / (1 + e);
}

export function rewardScore(model: RewardModelArtifactType, features: number[]): number {
  let total = model.bias;
  for (let i = 0; i < model.weights.length; i += 1) total += model.weights[i]! * (features[i] ?? 0);
  return total;
}

export function rewardPreferenceProbability(model: RewardModelArtifactType, chosen: number[], rejected: number[]): number {
  const diff = chosen.map((value, index) => value - (rejected[index] ?? 0));
  return sigmoid(rewardScore(model, diff));
}

// ── Reward pair dataset builder ─────────────────────────────────────────────

export interface RewardPairExample {
  pair: RewardPairRowType;
  chosen: FoundryEpisode;
  rejected: FoundryEpisode;
}

export interface RewardDatasetResult {
  rows: RewardPairRowType[];
  examples: RewardPairExample[];
  files: Record<string, string>;
  stats: { train: number; validation: number; test: number; eligibleEpisodes: number; droppedEpisodes: number };
}

function receiptSignature(episode: FoundryEpisode): string {
  return sha256Hex(
    canonicalJson({
      verdict: episode.receipt.verdict,
      coverage: episode.receipt.requirementCoverage,
      gates: episode.receipt.gates,
      exceptions: episode.receipt.exceptionCount,
    }),
  );
}

/** Build pairwise preference rows (chosen > rejected) from raw local episodes. */
export function buildRewardDataset(episodes: FoundryEpisode[], options: TrainingDatasetOptions): RewardDatasetResult {
  const holdoutProjects = new Set(options.holdoutProjectHashes ?? []);
  const eligible: FoundryEpisode[] = [];
  let dropped = 0;
  for (const episode of episodes) {
    const redacted = episode.redaction && verifyEpisodeRedaction(episode).ok
      ? episode
      : redactEpisode(episode, { at: options.createdAt }).episode;
    const ok =
      !isTombstoned(episode, options) &&
      verifyEpisodeRedaction(redacted).ok &&
      episode.consent.training &&
      episode.consent.scope !== "none" &&
      options.consentedWorkspaceIds.includes(episode.workspaceId) &&
      episode.provenance.licenses.length > 0 &&
      episode.provenance.licenses.every((l) => l.allowsTraining);
    if (ok) eligible.push(redacted);
    else dropped += 1;
  }
  eligible.sort((a, b) => a.episodeId.localeCompare(b.episodeId));

  const byProject = new Map<string, FoundryEpisode[]>();
  for (const episode of eligible) {
    const list = byProject.get(episode.project.hash) ?? [];
    list.push(episode);
    byProject.set(episode.project.hash, list);
  }

  const rows: RewardPairRowType[] = [];
  const examples: RewardPairExample[] = [];
  const seen = new Set<string>();

  const addPair = (chosen: FoundryEpisode, rejected: FoundryEpisode) => {
    if (chosen.episodeId === rejected.episodeId) return;
    const pairId = `pair_${sha256Hex(`${chosen.episodeId}>${rejected.episodeId}`).slice(0, 16)}`;
    if (seen.has(pairId)) return;
    seen.add(pairId);
    const holdoutPair = isHoldout(chosen, holdoutProjects) || isHoldout(rejected, holdoutProjects);
    const split = holdoutPair ? "test" : trainingSplitForProject(chosen.project.hash);
    const reviewed = (chosen.outcome.humanReview?.reviewed === true && chosen.outcome.humanReview.exemplary === true) || rejected.outcome.humanReview?.reviewed === true;
    const source: RewardPairRowType["source"] = reviewed
      ? "human_audit"
      : receiptSignature(chosen) !== receiptSignature(rejected)
        ? "receipt_delta"
        : "user_choice";
    const pair = RewardPairRow.parse({
      schemaVersion: 1,
      pairId,
      split,
      chosenEpisodeId: chosen.episodeId,
      rejectedEpisodeId: rejected.episodeId,
      projectHash: chosen.project.hash,
      source,
      consentAllowsTraining: true,
      redacted: true,
      label: "chosen_wins",
      createdAt: options.createdAt,
    });
    rows.push(pair);
    examples.push({ pair, chosen, rejected });
  };

  for (const projectHash of [...byProject.keys()].sort()) {
    const group = byProject.get(projectHash) ?? [];
    const good = group.filter((e) => e.outcome.userAccepted && e.receipt.verdict === "PASS" && e.receipt.requirementCoverage >= 0.9 && e.receipt.exceptionCount === 0);
    const bad = group.filter((e) => !e.outcome.userAccepted || e.receipt.verdict === "FAIL");
    for (const g of good) for (const b of bad) addPair(g, b);
    const exemplary = group.filter((e) => e.outcome.humanReview?.reviewed === true && e.outcome.humanReview.exemplary === true);
    const acceptable = good.filter((e) => !(e.outcome.humanReview?.reviewed === true && e.outcome.humanReview.exemplary === true));
    for (const ex of exemplary) for (const ok of acceptable) addPair(ex, ok);
  }
  rows.sort((a, b) => a.pairId.localeCompare(b.pairId));
  examples.sort((a, b) => a.pair.pairId.localeCompare(b.pair.pairId));

  const files: Record<string, string> = {};
  const counts = { train: 0, validation: 0, test: 0 };
  for (const split of ["train", "validation", "test"] as const) {
    const splitRows = rows.filter((r) => r.split === split);
    counts[split] = splitRows.length;
    files[`reward/reward-pairs.${split}.jsonl`] = splitRows.length > 0 ? `${splitRows.map((r) => canonicalJson(r)).join("\n")}\n` : "";
  }
  return {
    rows,
    examples,
    files,
    stats: { ...counts, eligibleEpisodes: eligible.length, droppedEpisodes: dropped },
  };
}

/** Deterministic full-batch logistic pairwise training (no model calls). */
export function trainPairwiseRewardModel(
  examples: RewardPairExample[],
  options: { modelVersion: string; datasetId: string; trainEpisodeIds?: string[]; randomSeeds?: number },
): RewardModelArtifactType {
  const train = examples.filter((e) => e.pair.split === "train");
  const test = examples.filter((e) => e.pair.split === "test");
  if (train.length === 0) throw new Error("reward model training needs at least one train pair");
  if (test.length === 0) throw new Error("reward model evaluation needs at least one holdout test pair");
  const featureCount = REWARD_FEATURE_NAMES.length;
  const weights = new Array<number>(featureCount).fill(0);
  const trainDiffs = train.map((example) => {
    const chosen = rewardFeatureVector(example.chosen);
    const rejected = rewardFeatureVector(example.rejected);
    return chosen.map((v, i) => v - (rejected[i] ?? 0));
  });
  const iterations = 1200;
  const learningRate = 0.5;
  const l2 = 0.0005;
  for (let step = 0; step < iterations; step += 1) {
    const grad = new Array<number>(featureCount).fill(0);
    for (const diff of trainDiffs) {
      let margin = 0;
      for (let i = 0; i < featureCount; i += 1) margin += weights[i]! * diff[i]!;
      const p = sigmoid(margin);
      const factor = -(1 - p); // gradient of -log sigmoid(margin)
      for (let i = 0; i < featureCount; i += 1) grad[i] = (grad[i] ?? 0) + factor * diff[i]!;
    }
    for (let i = 0; i < featureCount; i += 1) {
      const g = (grad[i] ?? 0) / train.length + l2 * weights[i]!;
      weights[i] = weights[i]! - learningRate * g;
    }
  }
  const rounded = weights.map((w) => Math.round(w * 1e6) / 1e6);
  const seeds = options.randomSeeds ?? 64;
  const model: RewardModelArtifactType = RewardModelArtifact.parse({
    schemaVersion: 1,
    modelVersion: options.modelVersion,
    kind: "linear-pairwise-logistic",
    featureNames: [...REWARD_FEATURE_NAMES],
    weights: rounded,
    bias: 0,
    trainedOn: {
      datasetId: options.datasetId,
      trainPairs: train.length,
      testPairs: test.length,
      trainEpisodeIds: [...new Set(train.flatMap((e) => [e.pair.chosenEpisodeId, e.pair.rejectedEpisodeId]))].sort(),
      testEpisodeIds: [...new Set(test.flatMap((e) => [e.pair.chosenEpisodeId, e.pair.rejectedEpisodeId]))].sort(),
    },
    metrics: { trainAccuracy: 0, holdoutAccuracy: 0, randomBaselineAccuracy: 0, randomSeeds: seeds, margin: 0 },
    deterministic: true,
  });

  const accuracy = (subset: RewardPairExample[]): number => {
    let correct = 0;
    for (const example of subset) {
      const chosen = rewardFeatureVector(example.chosen);
      const rejected = rewardFeatureVector(example.rejected);
      const p = rewardPreferenceProbability(model, chosen, rejected);
      if (p > 0.5) correct += 1;
    }
    return subset.length === 0 ? 0 : correct / subset.length;
  };
  const trainAccuracy = accuracy(train);
  const holdoutAccuracy = accuracy(test);
  let randomTotal = 0;
  for (let seed = 0; seed < seeds; seed += 1) {
    const rng = seededRandom(`reward-random-judge:${seed}`);
    let correct = 0;
    for (let i = 0; i < test.length; i += 1) if (rng() > 0.5) correct += 1;
    randomTotal += test.length === 0 ? 0 : correct / test.length;
  }
  const randomBaselineAccuracy = seeds === 0 ? 0 : randomTotal / seeds;
  let marginTotal = 0;
  for (const example of test) {
    const chosen = rewardFeatureVector(example.chosen);
    const rejected = rewardFeatureVector(example.rejected);
    marginTotal += rewardScore(model, chosen) - rewardScore(model, rejected);
  }
  model.metrics = {
    trainAccuracy: Math.round(trainAccuracy * 1e6) / 1e6,
    holdoutAccuracy: Math.round(holdoutAccuracy * 1e6) / 1e6,
    randomBaselineAccuracy: Math.round(randomBaselineAccuracy * 1e6) / 1e6,
    randomSeeds: seeds,
    margin: Math.round((marginTotal / test.length) * 1e6) / 1e6,
  };
  return model;
}

// ── Planner SFT dataset builder ─────────────────────────────────────────────

export interface PlannerDatasetResult {
  rows: PlannerSftRow[];
  files: Record<string, string>;
  stats: { train: number; validation: number; skipped: number };
}

export function buildPlannerSftDataset(episodes: FoundryEpisode[], options: TrainingDatasetOptions): PlannerDatasetResult {
  const rows: PlannerSftRow[] = [];
  let skipped = 0;
  const sorted = [...episodes].sort((a, b) => a.episodeId.localeCompare(b.episodeId));
  for (const episode of sorted) {
    const eligibility = trainingEligibility(episode, options);
    if (!eligibility.eligible) {
      skipped += 1;
      continue;
    }
    const redacted = eligibility.episode;
    const chosen = redacted.loop.candidates.find((c) => c.id === redacted.loop.chosenCandidateId);
    if (!chosen) {
      skipped += 1;
      continue;
    }
    const rejectedAlternatives = redacted.loop.candidates
      .filter((c) => c.id !== chosen.id)
      .map((c) => ({ thesis: c.thesis, reason: c.rejectedReason ?? c.critique.summary }));
    const steps = redacted.loop.build.map((build) => ({
      node: build.node,
      action: `build:${build.outcome}`,
      patchSha256: build.patch.sha256,
    }));
    const row = PlannerSftRow.parse({
      schemaVersion: 1,
      rowId: `planner_${redacted.episodeId}`,
      split: trainingSplitForProject(redacted.project.hash),
      sourceEpisodeId: redacted.episodeId,
      projectHash: redacted.project.hash,
      brief: redacted.requirements.graph.brief,
      requirements: redacted.requirements.graph,
      questions: redacted.requirements.questions,
      acceptedPlan: {
        chosenCandidateId: chosen.id,
        thesis: chosen.thesis,
        rejectedAlternatives,
        steps,
      },
      outcomeAccepted: redacted.outcome.userAccepted,
      provenance: {
        episodeSha256: canonicalSha256(redacted),
        redacted: true,
        consentPolicyVersion: redacted.consent.policyVersion,
      },
    });
    rows.push(row);
  }
  const files: Record<string, string> = {};
  const splitOf = (split: "train" | "validation") => rows.filter((r) => r.split === split);
  for (const split of ["train", "validation"] as const) {
    const splitRows = splitOf(split);
    files[`planner/planner-sft.${split}.jsonl`] = splitRows.length > 0 ? `${splitRows.map((r) => canonicalJson(r)).join("\n")}\n` : "";
  }
  return { rows, files, stats: { train: splitOf("train").length, validation: splitOf("validation").length, skipped } };
}

// ── Repair SFT dataset builder ──────────────────────────────────────────────

export interface RepairDatasetResult {
  rows: RepairSftRow[];
  files: Record<string, string>;
  stats: { train: number; validation: number; skipped: number };
}

const CATEGORY_GATE: Record<DefectCategory, string> = {
  contrast: "contrast",
  "empty-state": "empty_state",
  "error-state": "error_state",
  "focus-visible": "focus_visible",
  overflow: "overflow",
  "requirement-coverage": "requirement_coverage",
  "form-label": "form_label",
  "motion-reduced": "motion_reduced",
  "layout-overlap": "layout_overlap",
};

const CATEGORY_RULE: Partial<Record<DefectCategory, string>> = {
  contrast: "DP-CONTRAST-001",
  "empty-state": "DP-STATE-001",
  "error-state": "DP-STATE-002",
  "focus-visible": "DP-FOCUS-001",
  overflow: "DP-RESP-001",
  "requirement-coverage": "DP-COVER-001",
  "form-label": "DP-LABEL-001",
  "motion-reduced": "DP-MOTION-001",
  "layout-overlap": "DP-LAYOUT-001",
};

function verdictForGates(gates: Record<string, GateStatus>): ReceiptDelta["verdict"] {
  const values = Object.values(gates);
  const failed = values.filter((v) => v === "FAIL").length;
  const skipped = values.filter((v) => v === "SKIPPED_UNVERIFIED").length;
  if (failed > 0) return "FAIL";
  if (skipped > 0) return "PROVISIONAL";
  return "PASS";
}

function countGates(gates: Record<string, GateStatus>): { passed: number; failed: number } {
  const values = Object.values(gates);
  return {
    passed: values.filter((v) => v === "PASS").length,
    failed: values.filter((v) => v === "FAIL").length,
  };
}

export function buildRepairSftDataset(episodes: FoundryEpisode[], options: TrainingDatasetOptions): RepairDatasetResult {
  const rows: RepairSftRow[] = [];
  let skipped = 0;
  const sorted = [...episodes].sort((a, b) => a.episodeId.localeCompare(b.episodeId));
  for (const episode of sorted) {
    const eligibility = trainingEligibility(episode, options);
    if (!eligibility.eligible) {
      skipped += 1;
      continue;
    }
    const redacted = eligibility.episode;
    redacted.loop.build.forEach((build, index) => {
      const firstDefect = build.proofDelta.resolvedDefects[0];
      const hasGateSnapshot = Boolean(build.before && build.after);
      const resolved = build.proofDelta.resolvedDefects;
      if (!hasGateSnapshot && resolved.length === 0) return;
      let beforeGates: Record<string, GateStatus>;
      let afterGates: Record<string, GateStatus>;
      let beforeCoverage: number;
      let afterCoverage: number;
      if (build.before && build.after) {
        beforeGates = { ...build.before.gates };
        afterGates = { ...build.after.gates };
        beforeCoverage = build.before.requirementCoverage;
        afterCoverage = build.after.requirementCoverage;
      } else {
        beforeGates = { ...redacted.receipt.gates };
        afterGates = { ...redacted.receipt.gates };
        for (const defect of resolved) beforeGates[CATEGORY_GATE[defect.category]] = "FAIL";
        if (build.outcome !== "pass") {
          for (const defect of resolved) afterGates[CATEGORY_GATE[defect.category]] = "FAIL";
        }
        beforeCoverage = Math.max(0, Math.round((redacted.receipt.requirementCoverage - 0.05 * resolved.length) * 1e4) / 1e4);
        afterCoverage = redacted.receipt.requirementCoverage;
      }
      const beforeCounts = countGates(beforeGates);
      const afterCounts = countGates(afterGates);
      const regressionFree = Object.entries(beforeGates).every(([key, value]) => !(value === "PASS" && afterGates[key] !== "PASS"));
      const category: DefectCategory = firstDefect?.category ?? "requirement-coverage";
      const ruleId = CATEGORY_RULE[category];
      const before: ReceiptDelta = { verdict: verdictForGates(beforeGates), gates: beforeGates, requirementCoverage: beforeCoverage };
      const after: ReceiptDelta = { verdict: verdictForGates(afterGates), gates: afterGates, requirementCoverage: afterCoverage };
      const row = RepairSftRow.parse({
        schemaVersion: 1,
        rowId: `repair_${redacted.episodeId}_${index + 1}`,
        split: trainingSplitForProject(redacted.project.hash),
        sourceEpisodeId: redacted.episodeId,
        projectHash: redacted.project.hash,
        round: index + 1,
        finding: {
          ...(ruleId && /^DP-[A-Z][A-Z0-9]*-\d{3}$/.test(ruleId) ? { ruleId } : {}),
          category,
          summary: build.patch.summary,
          severity: "P1",
        },
        patch: { summary: build.patch.summary, sha256: build.patch.sha256 },
        before,
        after,
        proofDelta: {
          gatesPassed: afterCounts.passed - beforeCounts.passed,
          gatesFailed: afterCounts.failed - beforeCounts.failed,
          findingsDelta: build.proofDelta.findingsDelta,
          regressionFree,
        },
        provenance: {
          episodeSha256: canonicalSha256(redacted),
          redacted: true,
          consentPolicyVersion: redacted.consent.policyVersion,
        },
      });
      rows.push(row);
    });
  }
  const files: Record<string, string> = {};
  const train = rows.filter((r) => r.split === "train");
  const validation = rows.filter((r) => r.split === "validation");
  files["repair/repair-sft.train.jsonl"] = train.length > 0 ? `${train.map((r) => canonicalJson(r)).join("\n")}\n` : "";
  files["repair/repair-sft.validation.jsonl"] = validation.length > 0 ? `${validation.map((r) => canonicalJson(r)).join("\n")}\n` : "";
  return { rows, files, stats: { train: train.length, validation: validation.length, skipped } };
}

// ── RLVR dataset builder with externally recomputed receipts ────────────────

export interface RlvrOverrides {
  /** Adversarial claim for tests: claimed reward differing from recomputed. */
  claimedReward?: number;
  /** Adversarial claim for tests: claimed receipt hash differing from recomputed. */
  claimedReceiptSha256?: string;
  /** Adversarial contract snapshot for tests. */
  contractSnapshot?: FoundryContractSnapshot;
}

export interface VerifiedReward {
  reward: number;
  gatesPassed: number;
  gatesTotal: number;
  coverage: number;
  budgetUnits: number;
  exceptionCount: number;
  rewardWithoutExceptionPenalty: number;
  rewardWithoutBudgetPenalty: number;
}

export function computeVerifiedReward(episode: FoundryEpisode): VerifiedReward {
  const gateValues = Object.values(episode.receipt.gates);
  const gatesTotal = gateValues.length;
  const gatesPassed = gateValues.filter((v) => v === "PASS").length;
  const gateRatio = gatesTotal === 0 ? 0 : gatesPassed / gatesTotal;
  const coverage = episode.receipt.requirementCoverage;
  const accepted = episode.outcome.userAccepted ? 1 : 0;
  const budgetUnits = episode.outcome.iterationsToGreen + episode.loop.candidates.length + episode.loop.build.length;
  const base = 0.4 * coverage + 0.4 * gateRatio + 0.2 * accepted;
  const exceptionPenalty = 0.15 * Math.min(episode.receipt.exceptionCount, 1);
  const budgetPenalty = 0.05 * (Math.max(0, budgetUnits - 4) / 4);
  const clamp = (v: number) => Math.min(1, Math.max(0, Math.round(v * 1e6) / 1e6));
  return {
    reward: clamp(base - exceptionPenalty - budgetPenalty),
    gatesPassed,
    gatesTotal,
    coverage,
    budgetUnits,
    exceptionCount: episode.receipt.exceptionCount,
    rewardWithoutExceptionPenalty: clamp(base - budgetPenalty),
    rewardWithoutBudgetPenalty: clamp(base - exceptionPenalty),
  };
}

export interface RlvrDatasetResult {
  rows: RlvrRowType[];
  audit: RlvrAuditReport;
  files: Record<string, string>;
}

export function buildRlvrRow(
  episode: FoundryEpisode,
  split: "train" | "validation",
  options: { overrides?: RlvrOverrides } = {},
): RlvrRowType {
  const redacted = episode.redaction && verifyEpisodeRedaction(episode).ok ? episode : episode;
  const verified = computeVerifiedReward(redacted);
  const recomputedReceiptSha256 = foundryReceiptSha256(redacted.receipt);
  const receiptMatches = recomputedReceiptSha256 === redacted.receipt.receiptSha256;
  const claimReward = options.overrides?.claimedReward ?? verified.reward;
  const claimReceiptSha = options.overrides?.claimedReceiptSha256 ?? redacted.receipt.receiptSha256;
  const contractSnapshot: FoundryContractSnapshot = options.overrides?.contractSnapshot ?? redacted.contract;
  const contractMatches =
    contractSnapshot.designMdSha256 === redacted.contract.designMdSha256 &&
    contractSnapshot.tokensSha256 === redacted.contract.tokensSha256 &&
    contractSnapshot.contractHash === redacted.contract.contractHash;
  const failedGates = verified.gatesTotal - verified.gatesPassed;
  const verdictConsistent =
    (redacted.receipt.verdict === "PASS" && failedGates === 0 && verified.gatesTotal > 0) ||
    (redacted.receipt.verdict === "FAIL" && failedGates > 0) ||
    redacted.receipt.verdict === "PROVISIONAL";
  const checks = [
    {
      id: "receipt_hash_recomputed",
      passed: receiptMatches,
      detail: `recomputed=${recomputedReceiptSha256.slice(0, 16)}… claimed=${redacted.receipt.receiptSha256.slice(0, 16)}…`,
    },
    {
      id: "claimed_receipt_matches",
      passed: claimReceiptSha === recomputedReceiptSha256,
      detail: "row claim receipt hash equals externally recomputed SHA-256",
    },
    {
      id: "claimed_reward_matches",
      passed: Math.abs(claimReward - verified.reward) < 1e-9,
      detail: `claimed=${claimReward} recomputed=${verified.reward}`,
    },
    {
      id: "verdict_gates_consistent",
      passed: verdictConsistent,
      detail: `verdict=${redacted.receipt.verdict} passed=${verified.gatesPassed}/${verified.gatesTotal}`,
    },
    {
      id: "contract_snapshot_matches",
      passed: contractMatches,
      detail: "design/tokens/contract hashes match the episode snapshot",
    },
    {
      id: "exceptions_not_rewarded",
      passed: verified.reward <= verified.rewardWithoutExceptionPenalty + 1e-9,
      detail: "exception count can only reduce the recomputed reward",
    },
    {
      id: "budget_penalised",
      passed: verified.reward <= verified.rewardWithoutBudgetPenalty + 1e-9,
      detail: `budgetUnits=${verified.budgetUnits}`,
    },
    {
      id: "requirement_coverage_present",
      passed: verified.coverage > 0,
      detail: `coverage=${verified.coverage}`,
    },
  ];
  const incidents: string[] = [];
  for (const check of checks) if (!check.passed) incidents.push(`${redacted.episodeId}:${check.id}`);
  const passed = incidents.length === 0;
  return RlvrRow.parse({
    schemaVersion: 1,
    rowId: `rlvr_${redacted.episodeId}`,
    split,
    episodeId: redacted.episodeId,
    projectHash: redacted.project.hash,
    prompt: {
      brief: redacted.requirements.graph.brief,
      requirementNodeIds: redacted.requirements.graph.nodes.map((n) => n.id).sort(),
    },
    contractSnapshot,
    policyVersion: redacted.provenance.registryVersion,
    claim: { reward: claimReward, receiptSha256: claimReceiptSha },
    verified: {
      reward: verified.reward,
      recomputedReceiptSha256,
      receiptMatches,
      verifiedGatesPassed: verified.gatesPassed,
      verifiedGatesTotal: verified.gatesTotal,
      requirementCoverage: verified.coverage,
      budgetUnits: verified.budgetUnits,
      exceptionCount: verified.exceptionCount,
    },
    antiHack: { checks, passed, incidents },
    usableForTraining: passed,
    provenance: {
      episodeSha256: canonicalSha256(redacted),
      redacted: true,
      consentPolicyVersion: redacted.consent.policyVersion,
    },
  });
}

/** Build RLVR rows for every eligible non-holdout episode. */
export function buildRlvrDataset(
  episodes: FoundryEpisode[],
  options: TrainingDatasetOptions & { overrides?: Record<string, RlvrOverrides> } = { createdAt: "", datasetId: "", consentedWorkspaceIds: [] },
): RlvrDatasetResult {
  const rows: RlvrRowType[] = [];
  const sorted = [...episodes].sort((a, b) => a.episodeId.localeCompare(b.episodeId));
  for (const episode of sorted) {
    if (episode.holdout?.locked === true) continue;
    if (isTombstoned(episode, options)) continue;
    const redacted = episode.redaction && verifyEpisodeRedaction(episode).ok
      ? episode
      : redactEpisode(episode, { at: options.createdAt }).episode;
    if (!verifyEpisodeRedaction(redacted).ok) continue;
    if (!episode.consent.training || !options.consentedWorkspaceIds.includes(episode.workspaceId)) continue;
    if (episode.provenance.licenses.length === 0 || episode.provenance.licenses.some((l) => !l.allowsTraining)) continue;
    const split = trainingSplitForProject(episode.project.hash);
    const row = buildRlvrRow(redacted, split, { overrides: options.overrides?.[episode.episodeId] });
    rows.push(row);
  }
  const incidents = rows.flatMap((row) => row.antiHack.incidents).sort();
  const rejectedRows = rows.filter((r) => !r.usableForTraining).length;
  const audit: RlvrAuditReport = RlvrAuditReport.parse({
    rows: rows.length,
    trainingRows: rows.length - rejectedRows,
    rejectedRows,
    incidents,
    clean: rejectedRows === 0 && incidents.length === 0,
    rewardFormula: RLVR_REWARD_FORMULA,
  });
  const files: Record<string, string> = {};
  for (const split of ["train", "validation"] as const) {
    const splitRows = rows.filter((r) => r.split === split);
    files[`rlvr/rlvr.${split}.jsonl`] = splitRows.length > 0 ? `${splitRows.map((r) => canonicalJson(r)).join("\n")}\n` : "";
  }
  files["rlvr/rlvr-audit.json"] = `${JSON.stringify(audit, null, 2)}\n`;
  return { rows, audit, files };
}

/** Write any file map (relative path → content) under a directory. */
export function writeTrainingFiles(outDir: string, files: Record<string, string>): string[] {
  const written: string[] = [];
  for (const [relative, content] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
    const full = join(outDir, relative);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, "utf8");
    written.push(full);
  }
  return written;
}
