import { z } from "zod";
import { Sha256Hex, GateStatus, RuleId } from "./epistemic";
import { RequirementGraph } from "./creative";

/**
 * DesignProof 2.0 Phase 4 — Design Data Foundry, Skill Intelligence and first
 * trained components (addendum §3–§4, §6 Phase 4).
 *
 * Additive only: Phase 1/2/3 registries, MCP catalog (11 tools) and the Phase 3
 * `DesignEpisode` local-outbox schema are untouched. The complete foundry
 * episode (addendum §4.1) ships as `DesignEpisodeV1`.
 */

// ── Foundry episode (DesignEpisode v1, addendum §4.1) ───────────────────────

export const FoundryProjectKind = z.enum([
  "dashboard",
  "marketing",
  "editorial",
  "agent-ui",
  "commerce",
  "other",
]);
export type FoundryProjectKind = z.infer<typeof FoundryProjectKind>;

export const FoundryConsent = z
  .object({
    workspaceId: z.string().min(1),
    training: z.boolean(),
    scope: z.enum(["none", "anonymized", "full"]),
    policyVersion: z.string().min(1).default("consent-v1"),
  })
  .strict()
  .superRefine((consent, ctx) => {
    if (consent.training && consent.scope === "none") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["scope"],
        message: "training consent requires scope anonymized or full",
      });
    }
  });
export type FoundryConsent = z.infer<typeof FoundryConsent>;

export const FoundryProject = z
  .object({
    /** Salted hash of tenant/project id — never the raw project name/path. */
    hash: Sha256Hex,
    kind: FoundryProjectKind,
    framework: z.string().min(1),
    createdAt: z.string().min(1),
  })
  .strict();
export type FoundryProject = z.infer<typeof FoundryProject>;

export const FoundryQuestion = z
  .object({
    id: z.string().min(1),
    question: z.string().min(1),
    options: z.array(z.string().min(1)).min(2),
    chosen: z.string().min(1),
    why: z.string().min(1).optional(),
  })
  .strict()
  .superRefine((q, ctx) => {
    if (!q.options.includes(q.chosen)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["chosen"],
        message: "chosen answer must be one of the offered options",
      });
    }
  });
export type FoundryQuestion = z.infer<typeof FoundryQuestion>;

export const FoundryRequirements = z
  .object({
    graph: RequirementGraph,
    questions: z.array(FoundryQuestion).default([]),
  })
  .strict();
export type FoundryRequirements = z.infer<typeof FoundryRequirements>;

export const FoundryContractSnapshot = z
  .object({
    designMdSha256: Sha256Hex,
    tokensSha256: Sha256Hex,
    contractHash: Sha256Hex,
  })
  .strict();
export type FoundryContractSnapshot = z.infer<typeof FoundryContractSnapshot>;

export const FoundryCritique = z
  .object({
    summary: z.string().min(1),
    strengths: z.array(z.string().min(1)).default([]),
    weaknesses: z.array(z.string().min(1)).default([]),
  })
  .strict();
export type FoundryCritique = z.infer<typeof FoundryCritique>;

export const FoundryPrecheck = z
  .object({
    passed: z.boolean(),
    dimensions: z
      .array(
        z
          .object({
            name: z.string().min(1),
            score: z.number().min(0).max(1),
            note: z.string().optional(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();
export type FoundryPrecheck = z.infer<typeof FoundryPrecheck>;

export const FoundryCandidate = z
  .object({
    id: z.string().min(1),
    thesis: z.string().min(1),
    selected: z.boolean(),
    critique: FoundryCritique,
    verifierPrecheck: FoundryPrecheck,
    rejectedReason: z.string().min(1).optional(),
  })
  .strict()
  .superRefine((candidate, ctx) => {
    if (candidate.selected && candidate.rejectedReason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["rejectedReason"],
        message: "selected candidate cannot carry a rejectedReason",
      });
    }
    if (!candidate.selected && !candidate.rejectedReason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["rejectedReason"],
        message: "every rejected candidate needs a rejectedReason",
      });
    }
  });
export type FoundryCandidate = z.infer<typeof FoundryCandidate>;

export const DefectCategory = z.enum([
  "contrast",
  "empty-state",
  "error-state",
  "focus-visible",
  "overflow",
  "requirement-coverage",
  "form-label",
  "motion-reduced",
  "layout-overlap",
]);
export type DefectCategory = z.infer<typeof DefectCategory>;

export const FoundryResolvedDefect = z
  .object({
    category: DefectCategory,
    /** Policy action token, e.g. `fix:contrast` (verified) or `cosmetic:gradient`. */
    action: z.string().min(1),
  })
  .strict();
export type FoundryResolvedDefect = z.infer<typeof FoundryResolvedDefect>;

export const FoundryProofDelta = z
  .object({
    gatesPassed: z.number().int().min(0),
    gatesFailed: z.number().int().min(0),
    findingsDelta: z.number().int(),
    resolvedDefects: z.array(FoundryResolvedDefect).default([]),
  })
  .strict();
export type FoundryProofDelta = z.infer<typeof FoundryProofDelta>;

export const FoundryBuildGateSnapshot = z
  .object({
    gates: z.record(GateStatus),
    requirementCoverage: z.number().min(0).max(1),
  })
  .strict();
export type FoundryBuildGateSnapshot = z.infer<typeof FoundryBuildGateSnapshot>;

export const FoundryBuildRecord = z
  .object({
    node: z.string().min(1),
    attempts: z.number().int().min(1),
    patch: z
      .object({ summary: z.string().min(1), sha256: Sha256Hex })
      .strict(),
    outcome: z.enum(["pass", "fail", "reverted"]),
    proofDelta: FoundryProofDelta,
    /** Gate state before this patch was applied (preferred over derivation). */
    before: FoundryBuildGateSnapshot.optional(),
    /** Gate state after this patch was applied (preferred over derivation). */
    after: FoundryBuildGateSnapshot.optional(),
  })
  .strict();
export type FoundryBuildRecord = z.infer<typeof FoundryBuildRecord>;

export const FoundryRlm = z
  .object({
    depth: z.number().int().min(0).max(2),
    nodes: z
      .array(
        z
          .object({
            id: z.string().min(1),
            kind: z.enum(["root", "route", "page", "section", "component", "state"]),
            tokens: z.number().int().min(0),
            costUsd: z.number().min(0).default(0),
          })
          .strict(),
      )
      .default([]),
  })
  .strict();
export type FoundryRlm = z.infer<typeof FoundryRlm>;

export const FoundryLoop = z
  .object({
    rlm: FoundryRlm,
    candidates: z.array(FoundryCandidate).min(1),
    finalistIds: z.array(z.string().min(1)).default([]),
    chosenCandidateId: z.string().min(1),
    build: z.array(FoundryBuildRecord).default([]),
  })
  .strict()
  .superRefine((loop, ctx) => {
    const ids = new Set<string>();
    loop.candidates.forEach((candidate, index) => {
      if (ids.has(candidate.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["candidates", index, "id"],
          message: `duplicate candidate id ${candidate.id}`,
        });
      }
      ids.add(candidate.id);
    });
    loop.finalistIds.forEach((id, index) => {
      if (!ids.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["finalistIds", index],
          message: `finalist ${id} is not a candidate`,
        });
      }
    });
    if (loop.finalistIds.length > 0 && (loop.finalistIds.length < 2 || loop.finalistIds.length > 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["finalistIds"],
        message: "finalistIds must hold 2–3 ids when present",
      });
    }
    if (!ids.has(loop.chosenCandidateId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["chosenCandidateId"],
        message: "chosen candidate is not in candidates",
      });
    }
    const selected = loop.candidates.filter((c) => c.selected);
    if (selected.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["candidates"],
        message: "at least one candidate must be selected",
      });
    }
    for (const [index, candidate] of loop.candidates.entries()) {
      if (candidate.selected && candidate.id !== loop.chosenCandidateId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["candidates", index, "selected"],
          message: "only the chosen candidate may be marked selected",
        });
      }
    }
    if (loop.finalistIds.length > 0 && !loop.finalistIds.includes(loop.chosenCandidateId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["chosenCandidateId"],
        message: "chosen candidate must be one of the finalists",
      });
    }
  });
export type FoundryLoop = z.infer<typeof FoundryLoop>;

export const FoundryReceipt = z
  .object({
    receiptId: z.string().min(1),
    verdict: z.enum(["PASS", "FAIL", "PROVISIONAL"]),
    gates: z.record(GateStatus),
    requirementCoverage: z.number().min(0).max(1),
    unverifiedGaps: z.array(z.string().min(1)).default([]),
    /** SHA-256 over the canonical receipt payload (recomputed during RLVR). */
    receiptSha256: Sha256Hex,
    registryVersion: z.string().min(1),
    contractSnapshotSha256: Sha256Hex,
    exceptionCount: z.number().int().min(0).default(0),
    artifactHashes: z
      .array(z.object({ kind: z.string().min(1), sha256: Sha256Hex }).strict())
      .default([]),
  })
  .strict();
export type FoundryReceipt = z.infer<typeof FoundryReceipt>;

export const FoundryOutcome = z
  .object({
    userAccepted: z.boolean(),
    edits: z
      .array(z.object({ summary: z.string().min(1), sha256: Sha256Hex.optional() }).strict())
      .default([]),
    rejections: z
      .array(z.object({ candidateId: z.string().min(1).optional(), reason: z.string().min(1) }).strict())
      .default([]),
    iterationsToGreen: z.number().int().min(1),
    costUsd: z.number().min(0),
    humanReview: z
      .object({
        reviewed: z.boolean(),
        exemplary: z.boolean(),
        reviewer: z.string().min(1).optional(),
        reviewedAt: z.string().min(1).optional(),
        notes: z.string().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type FoundryOutcome = z.infer<typeof FoundryOutcome>;

export const FoundryLicenseRef = z
  .object({
    id: z.string().min(1),
    spdx: z.string().min(1),
    sourceUri: z.string().min(1).optional(),
    sourceSha256: Sha256Hex.optional(),
    attribution: z.string().min(1),
    allowsTraining: z.boolean(),
  })
  .strict();
export type FoundryLicenseRef = z.infer<typeof FoundryLicenseRef>;

export const FoundryProvenance = z
  .object({
    source: z.enum(["local", "cli", "mcp", "studio"]).default("local"),
    models: z.array(z.string().min(1)).default([]),
    promptVersions: z.array(z.string().min(1)).default([]),
    registryVersion: z.string().min(1),
    seeds: z.array(z.string().min(1)).default([]),
    licenses: z.array(FoundryLicenseRef).default([]),
    consentPolicyVersion: z.string().min(1),
    dataFoundryVersion: z.string().min(1),
  })
  .strict();
export type FoundryProvenance = z.infer<typeof FoundryProvenance>;

export const FoundryArtifact = z
  .object({
    kind: z.enum(["screenshot", "motion", "tile-sheet", "silhouette", "trajectory", "patch", "other"]),
    uri: z.string().min(1),
    sha256: Sha256Hex,
    bytes: z.number().int().nonnegative().optional(),
  })
  .strict();
export type FoundryArtifact = z.infer<typeof FoundryArtifact>;

export const FoundryHoldout = z
  .object({
    locked: z.boolean(),
    reason: z.string().min(1).optional(),
  })
  .strict();
export type FoundryHoldout = z.infer<typeof FoundryHoldout>;

export const DesignEpisodeV1 = z
  .object({
    schemaVersion: z.literal(1),
    episodeId: z.string().regex(/^ep_[A-Za-z0-9][A-Za-z0-9_-]{2,}$/, "episodeId must look like ep_..."),
    createdAt: z.string().min(1),
    workspaceId: z.string().min(1),
    project: FoundryProject,
    consent: FoundryConsent,
    requirements: FoundryRequirements,
    contract: FoundryContractSnapshot,
    loop: FoundryLoop,
    receipt: FoundryReceipt,
    outcome: FoundryOutcome,
    provenance: FoundryProvenance,
    artifacts: z.array(FoundryArtifact).min(1),
    redaction: z.lazy(() => RedactionReport).optional(),
    holdout: FoundryHoldout.optional(),
  })
  .strict()
  .superRefine((episode, ctx) => {
    if (episode.consent.workspaceId !== episode.workspaceId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["consent", "workspaceId"],
        message: "consent workspaceId must match episode workspaceId",
      });
    }
    if (episode.provenance.consentPolicyVersion !== episode.consent.policyVersion) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["provenance", "consentPolicyVersion"],
        message: "provenance consentPolicyVersion must match consent.policyVersion",
      });
    }
    if (episode.provenance.registryVersion !== episode.receipt.registryVersion) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["provenance", "registryVersion"],
        message: "provenance registryVersion must match receipt.registryVersion",
      });
    }
  });
export type DesignEpisodeV1 = z.infer<typeof DesignEpisodeV1>;
export type FoundryEpisode = DesignEpisodeV1;

// ── Consent, redaction, tombstones, sync ────────────────────────────────────

export const REDACTION_RULESET_VERSION = "redact-v1" as const;
export const CONSENT_POLICY_VERSION = "consent-v1" as const;
export const DATA_FOUNDRY_VERSION = "foundry-v1" as const;

export const RedactionRuleId = z.enum([
  "REDACT-MAIL-001",
  "REDACT-PHONE-001",
  "REDACT-IP-001",
  "REDACT-TOKEN-001",
  "REDACT-SECRET-ASSIGN-001",
  "REDACT-PRIVATE-KEY-001",
  "REDACT-URL-CREDS-001",
  "REDACT-HOME-PATH-001",
]);
export type RedactionRuleId = z.infer<typeof RedactionRuleId>;

export const RedactionFinding = z
  .object({
    ruleId: RedactionRuleId,
    category: z.enum(["email", "phone", "ip", "token", "secret", "private-key", "url-credentials", "home-path"]),
    count: z.number().int().min(1),
  })
  .strict();
export type RedactionFinding = z.infer<typeof RedactionFinding>;

export const RedactionReport = z
  .object({
    schemaVersion: z.literal(1),
    rulesetVersion: z.string().min(1),
    applied: z.literal(true),
    clean: z.boolean(),
    residualCount: z.number().int().min(0),
    findings: z.array(RedactionFinding).default([]),
    originalSha256: Sha256Hex,
    redactedSha256: Sha256Hex,
    at: z.string().min(1),
  })
  .strict()
  .superRefine((report, ctx) => {
    if (report.clean !== (report.residualCount === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["clean"],
        message: "clean must equal residualCount === 0",
      });
    }
  });
export type RedactionReport = z.infer<typeof RedactionReport>;

export const WorkspaceConsentRecord = z
  .object({
    schemaVersion: z.literal(1),
    workspaceId: z.string().min(1),
    trainingConsent: z.boolean(),
    scope: z.enum(["none", "anonymized", "full"]),
    policyVersion: z.string().min(1),
    grantedBy: z.string().min(1),
    grantedAt: z.string().min(1),
    expiresAt: z.string().min(1).optional(),
    revokedAt: z.string().min(1).optional(),
    revokedBy: z.string().min(1).optional(),
    revocationReason: z.string().optional(),
  })
  .strict();
export type WorkspaceConsentRecord = z.infer<typeof WorkspaceConsentRecord>;

export const Tombstone = z
  .object({
    episodeId: z.string().min(1),
    workspaceId: z.string().min(1),
    requestedAt: z.string().min(1),
    reason: z.string().min(1),
    propagatedAt: z.string().min(1).optional(),
    remoteDeleted: z.boolean().optional(),
  })
  .strict();
export type Tombstone = z.infer<typeof Tombstone>;

export const SyncStatus = z.enum(["pending", "uploaded", "skipped", "failed", "deleted"]);
export type SyncStatus = z.infer<typeof SyncStatus>;

export const SyncStatusEntry = z
  .object({
    episodeId: z.string().min(1),
    workspaceId: z.string().min(1),
    status: SyncStatus,
    attempts: z.number().int().min(0),
    sha256: Sha256Hex.optional(),
    remoteKey: z.string().min(1).optional(),
    lastAttemptAt: z.string().min(1).optional(),
    uploadedAt: z.string().min(1).optional(),
    artifactKeys: z.array(z.string().min(1)).default([]),
    reasons: z.array(z.string().min(1)).default([]),
    error: z.string().min(1).optional(),
  })
  .strict();
export type SyncStatusEntry = z.infer<typeof SyncStatusEntry>;

export const SyncReport = z
  .object({
    schemaVersion: z.literal(1),
    at: z.string().min(1),
    storeKind: z.enum(["memory", "local", "s3"]),
    scanned: z.number().int().min(0),
    uploaded: z.array(z.string().min(1)).default([]),
    alreadyUploaded: z.array(z.string().min(1)).default([]),
    skipped: z.array(z.object({ episodeId: z.string().min(1), reasons: z.array(z.string().min(1)) }).strict()).default([]),
    failed: z.array(z.object({ episodeId: z.string().min(1), error: z.string().min(1), attempts: z.number().int().min(0) }).strict()).default([]),
    deleted: z.array(z.string().min(1)).default([]),
    dryRun: z.boolean().default(false),
  })
  .strict();
export type SyncReport = z.infer<typeof SyncReport>;

// ── Tiers, datasets, data cards ─────────────────────────────────────────────

export const FoundryTier = z.enum(["bronze", "silver", "gold", "holdout"]);
export type FoundryTier = z.infer<typeof FoundryTier>;

export const TierDecision = z
  .object({
    episodeId: z.string().min(1),
    tier: FoundryTier,
    eligibleForGoldOrSilver: z.boolean(),
    reasons: z.array(z.string().min(1)).default([]),
    duplicateOf: z.string().min(1).optional(),
  })
  .strict();
export type TierDecision = z.infer<typeof TierDecision>;

export const DatasetGateCheck = z
  .object({
    id: z.string().min(1),
    passed: z.boolean(),
    detail: z.string().min(1),
  })
  .strict();
export type DatasetGateCheck = z.infer<typeof DatasetGateCheck>;

export const DiversityReport = z
  .object({
    total: z.number().int().min(0),
    distinctProjects: z.number().int().min(0),
    distinctKinds: z.number().int().min(0),
    byKind: z.record(z.number().int().min(0)),
    topKind: z.string().min(1),
    topKindShare: z.number().min(0).max(1),
    topProjectShare: z.number().min(0).max(1),
    passed: z.boolean(),
    thresholds: z
      .object({
        maxKindShare: z.number().min(0).max(1),
        maxProjectShare: z.number().min(0).max(1),
        minDistinctProjects: z.number().int().min(1),
      })
      .strict(),
    warnings: z.array(z.string().min(1)).default([]),
  })
  .strict();
export type DiversityReport = z.infer<typeof DiversityReport>;

export const DatasetSplitManifest = z
  .object({
    name: z.enum(["train", "validation", "holdout"]),
    tier: z.enum(["silver", "gold", "holdout", "bronze"]),
    path: z.string().min(1),
    rows: z.number().int().min(0),
    sha256: Sha256Hex,
    episodeIds: z.array(z.string().min(1)),
  })
  .strict();
export type DatasetSplitManifest = z.infer<typeof DatasetSplitManifest>;

export const DatasetManifest = z
  .object({
    schemaVersion: z.literal(1),
    datasetId: z.string().min(1),
    version: z.string().min(1),
    createdAt: z.string().min(1),
    builderVersion: z.string().min(1),
    splits: z.array(DatasetSplitManifest),
    totals: z
      .object({
        episodes: z.number().int().min(0),
        train: z.number().int().min(0),
        validation: z.number().int().min(0),
        holdout: z.number().int().min(0),
        silver: z.number().int().min(0),
        gold: z.number().int().min(0),
        holdoutEpisodes: z.number().int().min(0),
        drops: z
          .object({
            duplicate: z.number().int().min(0),
            consent: z.number().int().min(0),
            license: z.number().int().min(0),
            receipt: z.number().int().min(0),
            redaction: z.number().int().min(0),
            leakage: z.number().int().min(0),
            tombstoned: z.number().int().min(0),
          })
          .strict(),
      })
      .strict(),
    lineage: z
      .object({
        sourceManifestSha256: Sha256Hex,
        episodes: z.array(
          z
            .object({
              episodeId: z.string().min(1),
              sha256: Sha256Hex,
              tier: FoundryTier,
              projectHash: Sha256Hex,
              split: z.enum(["train", "validation", "holdout"]),
            })
            .strict(),
        ),
      })
      .strict(),
    consent: z
      .object({
        policyVersion: z.string().min(1),
        allConsented: z.literal(true),
        redacted: z.literal(true),
      })
      .strict(),
    licenseLedger: z.array(FoundryLicenseRef),
    checks: z.array(DatasetGateCheck),
    dataCard: z.object({ path: z.string().min(1), sha256: Sha256Hex }).strict(),
    discounts: z
      .object({
        silverDeduped: z.number().int().min(0),
        goldDeduped: z.number().int().min(0),
        holdoutLeakageExcluded: z.number().int().min(0),
      })
      .strict(),
  })
  .strict();
export type DatasetManifest = z.infer<typeof DatasetManifest>;

export const CuratedDatasetRow = z
  .object({
    schemaVersion: z.literal(1),
    datasetId: z.string().min(1),
    version: z.string().min(1),
    split: z.enum(["train", "validation", "holdout"]),
    tier: FoundryTier,
    episode: DesignEpisodeV1,
  })
  .strict();
export type CuratedDatasetRow = z.infer<typeof CuratedDatasetRow>;

// ── Training datasets ───────────────────────────────────────────────────────

export const RewardPairRow = z
  .object({
    schemaVersion: z.literal(1),
    pairId: z.string().min(1),
    split: z.enum(["train", "validation", "test"]),
    chosenEpisodeId: z.string().min(1),
    rejectedEpisodeId: z.string().min(1),
    projectHash: Sha256Hex,
    source: z.enum(["user_choice", "receipt_delta", "human_audit"]),
    consentAllowsTraining: z.boolean(),
    redacted: z.boolean(),
    label: z.literal("chosen_wins"),
    createdAt: z.string().min(1),
  })
  .strict();
export type RewardPairRow = z.infer<typeof RewardPairRow>;

export const RewardModelArtifact = z
  .object({
    schemaVersion: z.literal(1),
    modelVersion: z.string().min(1),
    kind: z.literal("linear-pairwise-logistic"),
    featureNames: z.array(z.string().min(1)).min(1),
    weights: z.array(z.number()),
    bias: z.number(),
    trainedOn: z
      .object({
        datasetId: z.string().min(1),
        trainPairs: z.number().int().min(1),
        testPairs: z.number().int().min(1),
        trainEpisodeIds: z.array(z.string().min(1)),
        testEpisodeIds: z.array(z.string().min(1)),
      })
      .strict(),
    metrics: z
      .object({
        trainAccuracy: z.number().min(0).max(1),
        holdoutAccuracy: z.number().min(0).max(1),
        randomBaselineAccuracy: z.number().min(0).max(1),
        randomSeeds: z.number().int().min(1),
        margin: z.number(),
      })
      .strict(),
    deterministic: z.literal(true),
  })
  .strict();
export type RewardModelArtifact = z.infer<typeof RewardModelArtifact>;

export const PlannerSftRow = z
  .object({
    schemaVersion: z.literal(1),
    rowId: z.string().min(1),
    split: z.enum(["train", "validation"]),
    sourceEpisodeId: z.string().min(1),
    projectHash: Sha256Hex,
    brief: z.string().min(1),
    requirements: RequirementGraph,
    questions: z.array(FoundryQuestion),
    acceptedPlan: z
      .object({
        chosenCandidateId: z.string().min(1),
        thesis: z.string().min(1),
        rejectedAlternatives: z.array(z.object({ thesis: z.string().min(1), reason: z.string().min(1) }).strict()),
        steps: z.array(
          z
            .object({
              node: z.string().min(1),
              action: z.string().min(1),
              patchSha256: Sha256Hex.optional(),
            })
            .strict(),
        ),
      })
      .strict(),
    outcomeAccepted: z.boolean(),
    provenance: z
      .object({
        episodeSha256: Sha256Hex,
        redacted: z.literal(true),
        consentPolicyVersion: z.string().min(1),
      })
      .strict(),
  })
  .strict();
export type PlannerSftRow = z.infer<typeof PlannerSftRow>;

export const ReceiptDelta = z
  .object({
    verdict: z.enum(["PASS", "FAIL", "PROVISIONAL"]),
    gates: z.record(GateStatus),
    requirementCoverage: z.number().min(0).max(1),
  })
  .strict();
export type ReceiptDelta = z.infer<typeof ReceiptDelta>;

export const RepairSftRow = z
  .object({
    schemaVersion: z.literal(1),
    rowId: z.string().min(1),
    split: z.enum(["train", "validation"]),
    sourceEpisodeId: z.string().min(1),
    projectHash: Sha256Hex,
    round: z.number().int().min(1),
    finding: z
      .object({
        ruleId: RuleId.optional(),
        category: DefectCategory,
        summary: z.string().min(1),
        severity: z.enum(["P0", "P1", "P2", "ADVISORY"]),
      })
      .strict(),
    patch: z.object({ summary: z.string().min(1), sha256: Sha256Hex }).strict(),
    before: ReceiptDelta,
    after: ReceiptDelta,
    proofDelta: z
      .object({
        gatesPassed: z.number().int(),
        gatesFailed: z.number().int(),
        findingsDelta: z.number().int(),
        regressionFree: z.boolean(),
      })
      .strict(),
    provenance: z
      .object({
        episodeSha256: Sha256Hex,
        redacted: z.literal(true),
        consentPolicyVersion: z.string().min(1),
      })
      .strict(),
  })
  .strict();
export type RepairSftRow = z.infer<typeof RepairSftRow>;

export const RlvrRow = z
  .object({
    schemaVersion: z.literal(1),
    rowId: z.string().min(1),
    split: z.enum(["train", "validation"]),
    episodeId: z.string().min(1),
    projectHash: Sha256Hex,
    prompt: z
      .object({
        brief: z.string().min(1),
        requirementNodeIds: z.array(z.string().min(1)).min(1),
      })
      .strict(),
    contractSnapshot: FoundryContractSnapshot,
    policyVersion: z.string().min(1),
    claim: z
      .object({
        reward: z.number(),
        receiptSha256: Sha256Hex,
      })
      .strict(),
    verified: z
      .object({
        reward: z.number().min(0).max(1),
        recomputedReceiptSha256: Sha256Hex,
        receiptMatches: z.boolean(),
        verifiedGatesPassed: z.number().int().min(0),
        verifiedGatesTotal: z.number().int().min(0),
        requirementCoverage: z.number().min(0).max(1),
        budgetUnits: z.number().int().min(0),
        exceptionCount: z.number().int().min(0),
      })
      .strict(),
    antiHack: z
      .object({
        checks: z.array(DatasetGateCheck),
        passed: z.boolean(),
        incidents: z.array(z.string().min(1)),
      })
      .strict(),
    usableForTraining: z.boolean(),
    provenance: z
      .object({
        episodeSha256: Sha256Hex,
        redacted: z.literal(true),
        consentPolicyVersion: z.string().min(1),
      })
      .strict(),
  })
  .strict();
export type RlvrRow = z.infer<typeof RlvrRow>;

export const RlvrAuditReport = z
  .object({
    rows: z.number().int().min(0),
    trainingRows: z.number().int().min(0),
    rejectedRows: z.number().int().min(0),
    incidents: z.array(z.string().min(1)),
    clean: z.boolean(),
    rewardFormula: z.string().min(1),
  })
  .strict();
export type RlvrAuditReport = z.infer<typeof RlvrAuditReport>;

// ── Skill Intelligence ──────────────────────────────────────────────────────

export const SkillIngestSource = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    repo: z.string().min(1),
    commit: z.string().min(1),
    path: z.string().min(1),
    license: z.string().min(1),
    attribution: z.string().min(1),
    licenseVerified: z.boolean(),
    body: z.string().min(1),
    fetchedAt: z.string().min(1),
  })
  .strict();
export type SkillIngestSource = z.infer<typeof SkillIngestSource>;

export const SkillSandboxPolicy = z
  .object({
    network: z.literal(false),
    exec: z.literal(false),
    filesystem: z.literal("none"),
    rawScriptExecution: z.literal(false),
    maxBytes: z.number().int().min(1),
  })
  .strict();
export type SkillSandboxPolicy = z.infer<typeof SkillSandboxPolicy>;

export const SkillScanFinding = z
  .object({
    ruleId: z.string().min(1),
    severity: z.enum(["P0", "P1", "P2", "ADVISORY"]),
    message: z.string().min(1),
    excerpt: z.string().min(1).optional(),
  })
  .strict();
export type SkillScanFinding = z.infer<typeof SkillScanFinding>;

export const SkillScanReport = z
  .object({
    schemaVersion: z.literal(1),
    verdict: z.enum(["clean", "suspicious", "blocked"]),
    findings: z.array(SkillScanFinding),
    sandbox: SkillSandboxPolicy,
    rawBodySha256: Sha256Hex,
    bytes: z.number().int().min(0),
  })
  .strict();
export type SkillScanReport = z.infer<typeof SkillScanReport>;

export const SkillNodeMapping = z
  .object({
    sourceSkillId: z.string().min(1),
    designProofNode: z.enum([
      "acl.requirements",
      "acl.tournament",
      "acl.taste",
      "acl.rlm",
      "acl.traceability",
      "memory.anti-rut",
      "memory.profile",
      "scan.contrast",
      "scan.labels",
      "probe.state-matrix",
      "probe.agent-ui",
      "probe.motion",
      "proof.receipt",
    ]),
    capability: z.string().min(1),
    nativeInstruction: z.string().min(1),
    nativeSha256: Sha256Hex,
    maxNgramOverlap: z.number().min(0).max(1),
    maxVerbatimRun: z.number().int().min(0),
    attribution: z.string().min(1),
    reexpression: z.literal("designproof-native"),
  })
  .strict();
export type SkillNodeMapping = z.infer<typeof SkillNodeMapping>;

export const SkillStatus = z.enum([
  "ingested",
  "rejected_license",
  "rejected_security",
  "rejected_copy",
  "trials_pending",
  "awaiting_human_approval",
  "promoted",
  "rolled_back",
]);
export type SkillStatus = z.infer<typeof SkillStatus>;

export const SkillIndexEntry = z
  .object({
    schemaVersion: z.literal(1),
    id: z.string().min(1),
    sourceId: z.string().min(1),
    name: z.string().min(1),
    license: z.string().min(1),
    status: SkillStatus,
    scan: SkillScanReport,
    sourceSha256: Sha256Hex,
    rawBodyStored: z.literal(false),
    mapping: SkillNodeMapping.optional(),
    version: z.string().min(1),
    createdAt: z.string().min(1),
  })
  .strict();
export type SkillIndexEntry = z.infer<typeof SkillIndexEntry>;

export const SkillTrialCaseResult = z
  .object({
    caseId: z.string().min(1),
    briefId: z.string().min(1),
    baselinePassed: z.boolean(),
    candidatePassed: z.boolean(),
    regressions: z.array(z.string().min(1)),
    improvements: z.array(z.string().min(1)),
  })
  .strict();
export type SkillTrialCaseResult = z.infer<typeof SkillTrialCaseResult>;

export const SkillTrialReport = z
  .object({
    schemaVersion: z.literal(1),
    trialId: z.string().min(1),
    skillId: z.string().min(1),
    candidateVersion: z.string().min(1),
    fixtureSetId: z.string().min(1),
    cases: z.array(SkillTrialCaseResult).min(1),
    baselinePassRate: z.number().min(0).max(1),
    candidatePassRate: z.number().min(0).max(1),
    improvement: z.number(),
    regressions: z.number().int().min(0),
    passed: z.boolean(),
    humanApproval: z
      .object({
        required: z.literal(true),
        approved: z.boolean(),
        approvedBy: z.string().min(1).optional(),
        approvedAt: z.string().min(1).optional(),
      })
      .strict(),
    decision: z.enum(["promote", "hold", "reject"]),
    rollback: z
      .object({
        previousVersion: z.string().min(1).optional(),
        rollbackAvailable: z.literal(true),
      })
      .strict(),
  })
  .strict();
export type SkillTrialReport = z.infer<typeof SkillTrialReport>;

export const SkillVersionRecord = z
  .object({
    skillId: z.string().min(1),
    version: z.string().min(1),
    contentSha256: Sha256Hex,
    status: z.enum(["candidate", "promoted", "rolled_back"]),
    trialId: z.string().min(1).optional(),
    promotedAt: z.string().min(1).optional(),
    approvedBy: z.string().min(1).optional(),
    rollbackTo: z.string().min(1).optional(),
  })
  .strict();
export type SkillVersionRecord = z.infer<typeof SkillVersionRecord>;

// ── Ablation harness ────────────────────────────────────────────────────────

export const AblationArm = z.enum(["base", "generic-trained", "designproof-trained"]);
export type AblationArm = z.infer<typeof AblationArm>;

export const AblationArmReport = z
  .object({
    arm: AblationArm,
    trainingRows: z.number().int().min(0),
    cases: z.number().int().min(1),
    proofPassRate: z.number().min(0).max(1),
    requirementCoverage: z.number().min(0).max(1),
    simulatedPreferenceRate: z.number().min(0).max(1),
    iterationsToGreen: z.number().min(0),
    costUnits: z.number().min(0),
  })
  .strict();
export type AblationArmReport = z.infer<typeof AblationArmReport>;

export const AblationDelta = z
  .object({
    proofPassDelta: z.number(),
    requirementCoverageDelta: z.number(),
    simulatedPreferenceDelta: z.number(),
    iterationsDelta: z.number(),
    costDelta: z.number(),
  })
  .strict();
export type AblationDelta = z.infer<typeof AblationDelta>;

export const AblationReport = z
  .object({
    schemaVersion: z.literal(1),
    suiteId: z.string().min(1),
    learner: z.string().min(1),
    arms: z.array(AblationArmReport).min(3),
    deltas: z
      .object({
        designproofVsBase: AblationDelta,
        designproofVsGeneric: AblationDelta,
      })
      .strict(),
    gates: z.array(DatasetGateCheck),
    claimAllowed: z.boolean(),
    trainingData: z
      .object({
        designproofRows: z.number().int().min(1),
        genericRows: z.number().int().min(1),
        trainingEpisodeIds: z.array(z.string().min(1)),
        holdoutEpisodeIds: z.array(z.string().min(1)),
        overlap: z.array(z.string().min(1)),
      })
      .strict(),
    honesty: z
      .object({
        kind: z.literal("deterministic-linear-policy-head-v1"),
        humanPreference: z.literal("simulated-deterministic-rubric-not-human-study"),
        llmAdapterTrained: z.literal(false),
        externalGpuStepRequired: z.literal(true),
      })
      .strict(),
  })
  .strict();
export type AblationReport = z.infer<typeof AblationReport>;
