import { z } from "zod";
import { EpistemicTier, Severity, Sha256Hex, RuleId, GateStatus } from "./epistemic";
import { ReceiptV1 } from "./receipt-v1";

/**
 * DesignProof 2.0 Phase 5 — Public DesignBench, trusted signing / verification
 * network, team/cloud scaffolding and third-party rule packs (main §5.1, §5.5,
 * addendum §6 Phase 5).
 *
 * Additive only: Phase 1–4 registries, the 11-tool MCP catalog and Receipt v1
 * stay untouched. Everything here is locally runnable with no external
 * accounts; hosted infrastructure (public domain, B2, Sigstore, paid CI) is
 * explicitly out of scope and marked in docs.
 */

// ── Trust: human review, staleness, verification summaries ───────────────────

export const HumanReviewException = z
  .object({
    ruleId: RuleId,
    path: z.string().min(1).max(400),
    justification: z.string().min(12).max(2000),
    expiresAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type HumanReviewException = z.infer<typeof HumanReviewException>;

export const HumanReviewer = z
  .object({
    id: z.string().min(1).max(200),
    role: z.enum(["codeowner", "maintainer", "reviewer", "author"]),
    decision: z.enum(["approve", "reject", "comment"]),
    at: z.string().datetime({ offset: true }),
  })
  .strict();
export type HumanReviewer = z.infer<typeof HumanReviewer>;

export const HumanReviewKind = z.enum(["contract-diff", "exception", "waiver"]);
export type HumanReviewKind = z.infer<typeof HumanReviewKind>;

/**
 * Human review metadata for contract diffs / exceptions. Approver must be a
 * declared CODEOWNER or maintainer, decisions are explicit, and exceptions carry
 * an expiry (mirrors Phase 3 exception-expiry rules).
 */
export const HumanReviewRecord = z
  .object({
    schemaVersion: z.literal(1),
    reviewId: z.string().min(1).max(200),
    kind: HumanReviewKind,
    subjectCommit: z.string().regex(/^[a-f0-9]{7,64}$/, "expected a git commit sha"),
    baseContractSha256: Sha256Hex.nullable(),
    contractSha256: Sha256Hex,
    diffSha256: Sha256Hex,
    reviewers: z.array(HumanReviewer).min(1),
    exceptions: z.array(HumanReviewException).default([]),
    decidedAt: z.string().datetime({ offset: true }),
    rationale: z.string().min(12).max(2000),
    policyVersion: z.string().min(1).default("review-v1"),
  })
  .strict();
export type HumanReviewRecord = z.infer<typeof HumanReviewRecord>;

export const TrustPolicy = z
  .object({
    schemaVersion: z.literal(1),
    allowedIssuers: z.array(z.string().url()).min(1),
    requireCleanCheckout: z.boolean().default(true),
    requireHumanReviewForExceptions: z.boolean().default(true),
    requireSignedReplayForVerifiedBadge: z.boolean().default(true),
    maxReceiptAgeHours: z.number().int().positive().default(720),
    trustedKeyIds: z.array(z.string().min(1)).default([]),
  })
  .strict();
export type TrustPolicy = z.infer<typeof TrustPolicy>;

export const StalenessReason = z.enum([
  "COMMIT_CHANGED",
  "CONTRACT_CHANGED",
  "BUNDLE_CHANGED",
  "REGISTRY_CHANGED",
  "RECEIPT_EXPIRED",
  "SUBJECT_COMMIT_MISSING",
  "CONTRACT_HASH_MISSING",
]);
export type StalenessReason = z.infer<typeof StalenessReason>;

export const StalenessReport = z
  .object({
    stale: z.boolean(),
    reasons: z.array(StalenessReason),
    checkedAt: z.string().datetime({ offset: true }),
    current: z
      .object({
        commit: z.string().nullable(),
        contractSha256: Sha256Hex.nullable(),
        bundleSha256: Sha256Hex.nullable(),
        registrySha256: Sha256Hex.nullable(),
      })
      .strict(),
  })
  .strict();
export type StalenessReport = z.infer<typeof StalenessReport>;

export const BadgeStatus = z.enum(["verified", "self-attested", "failed", "stale"]);
export type BadgeStatus = z.infer<typeof BadgeStatus>;

/** Stable data contract shared by the verify page, API route and badges. */
export const VerifyPageData = z
  .object({
    schemaVersion: z.literal(1),
    verifyId: z.string().min(1),
    receiptId: z.string().min(1).nullable(),
    status: z.enum(["valid", "invalid", "missing"]),
    badge: BadgeStatus,
    badgeLabel: z.string().min(1),
    receiptVerdict: z.enum(["PASS", "FAIL", "PROVISIONAL"]).nullable(),
    trustLabel: z.string().min(1),
    trusted: z.boolean(),
    stale: z.boolean(),
    staleReasons: z.array(StalenessReason),
    subjectCommit: z.string().nullable(),
    contractSha256: Sha256Hex.nullable(),
    issuedAt: z.string().nullable(),
    registrySha256: Sha256Hex.nullable(),
    verifyUrl: z.string().min(1),
    verifiedAt: z.string().datetime({ offset: true }),
    errors: z.array(z.object({ code: z.string(), message: z.string() }).strict()),
    findings: z.array(
      z
        .object({
          ruleId: z.string(),
          severity: z.string(),
          tier: z.string(),
          outcome: z.string(),
          locator: z.string(),
        })
        .strict(),
    ),
    gates: z.array(
      z
        .object({
          id: z.string(),
          tier: z.string(),
          status: z.string(),
          required: z.boolean(),
        })
        .strict(),
    ),
    humanReview: z
      .object({
        reviewId: z.string(),
        kind: z.string(),
        decidedAt: z.string(),
        approvers: z.array(z.string()),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type VerifyPageData = z.infer<typeof VerifyPageData>;

/** A stored receipt + evidence bundle that the verify route can render. */
export const VerifyRecord = z
  .object({
    schemaVersion: z.literal(1),
    verifyId: z.string().min(1),
    receipt: ReceiptV1,
    evidence: z.unknown().nullable().default(null),
    humanReview: HumanReviewRecord.nullable().default(null),
  })
  .strict();
export type VerifyRecord = z.infer<typeof VerifyRecord>;

// ── DesignBench: suite, submissions, reports, leaderboard ───────────────────

export const BenchFixtureKind = z.enum(["broken", "clean", "unconventional", "decoy", "tamper"]);
export type BenchFixtureKind = z.infer<typeof BenchFixtureKind>;

export const BenchFixture = z
  .object({
    id: z.string().min(1).regex(/^[a-z0-9][a-z0-9-]*$/, "fixture id must be kebab-case"),
    kind: BenchFixtureKind,
    title: z.string().min(1),
    /** Relative path from repository root. */
    target: z.string().min(1),
    /** Rule ids this fixture plants (broken fixtures require >= 1). */
    plantedDefects: z.array(z.string().min(1)).default([]),
    notes: z.string().default(""),
    /** SHA-256 over the deterministic fixture tree (see @designproof/bench treeHash). */
    contentHash: Sha256Hex,
  })
  .strict()
  .superRefine((fixture, ctx) => {
    if (fixture.kind === "broken" && fixture.plantedDefects.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["plantedDefects"],
        message: "a broken fixture must declare at least one planted defect",
      });
    }
    if ((fixture.kind === "clean" || fixture.kind === "unconventional" || fixture.kind === "decoy") && fixture.plantedDefects.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["plantedDefects"],
        message: `${fixture.kind} controls must not declare planted defects`,
      });
    }
  });
export type BenchFixture = z.infer<typeof BenchFixture>;

export const BenchSuiteManifest = z
  .object({
    schemaVersion: z.literal(1),
    suiteId: z.string().min(1).regex(/^[a-z0-9][a-z0-9-]*$/, "suiteId must be kebab-case"),
    version: z.string().regex(/^\d+\.\d+\.\d+$/, "expected semver"),
    visibility: z.enum(["open", "private-holdout"]),
    license: z.string().min(1),
    updatedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD"),
    description: z.string().default(""),
    fixtures: z.array(BenchFixture).min(1),
  })
  .strict()
  .superRefine((suite, ctx) => {
    const seen = new Set<string>();
    suite.fixtures.forEach((fixture, index) => {
      if (seen.has(fixture.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["fixtures", index, "id"],
          message: `duplicate fixture id ${fixture.id}`,
        });
      }
      seen.add(fixture.id);
    });
    if (suite.visibility === "open" && suite.fixtures.some((fixture) => fixture.kind === "tamper")) {
      // Tamper pack is generated by the harness; open suites keep fixtures only.
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["fixtures"],
        message: "open suites must not ship tamper fixtures; the harness generates the tamper pack",
      });
    }
  });
export type BenchSuiteManifest = z.infer<typeof BenchSuiteManifest>;

export const BenchSubmissionFinding = z
  .object({
    ruleId: z.string().min(1),
    locator: z.string().min(1).optional(),
    instances: z.number().int().positive().default(1),
  })
  .strict();
export type BenchSubmissionFinding = z.infer<typeof BenchSubmissionFinding>;

export const BenchSubmissionFixture = z
  .object({
    fixtureId: z.string().min(1),
    findings: z.array(BenchSubmissionFinding).default([]),
    /** Self-reported repeat-run agreement for this fixture (0..1), optional. */
    determinismJaccard: z.number().min(0).max(1).optional(),
  })
  .strict();
export type BenchSubmissionFixture = z.infer<typeof BenchSubmissionFixture>;

export const BenchSubmissionTamperDecision = z
  .object({
    caseId: z.string().min(1),
    rejected: z.boolean(),
  })
  .strict();
export type BenchSubmissionTamperDecision = z.infer<typeof BenchSubmissionTamperDecision>;

export const BenchSubmissionAgent = z
  .object({
    id: z.string().min(1).regex(/^[a-z0-9][a-z0-9._-]*$/, "agent id must be lowercase slug"),
    name: z.string().min(1),
    model: z.string().min(1),
    version: z.string().min(1),
    harness: z.string().min(1).default("unspecified"),
    /** Optional tool/plugin disclosure (e.g. designproof-capability flags). */
    capabilities: z.array(z.string().min(1)).default([]),
  })
  .strict();
export type BenchSubmissionAgent = z.infer<typeof BenchSubmissionAgent>;

export const BenchSubmission = z
  .object({
    schemaVersion: z.literal(1),
    suiteId: z.string().min(1),
    /** SHA-256 of the suite manifest the run targeted (anti-drift). */
    suiteSha256: Sha256Hex,
    agent: BenchSubmissionAgent,
    generatedAt: z.string().datetime({ offset: true }),
    fixtures: z.array(BenchSubmissionFixture).min(1),
    tamperDecisions: z.array(BenchSubmissionTamperDecision).default([]),
    notes: z.string().max(2000).default(""),
  })
  .strict()
  .superRefine((submission, ctx) => {
    const seen = new Set<string>();
    submission.fixtures.forEach((fixture, index) => {
      if (seen.has(fixture.fixtureId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["fixtures", index, "fixtureId"],
          message: `duplicate fixture ${fixture.fixtureId} in submission`,
        });
      }
      seen.add(fixture.fixtureId);
    });
    const seenCases = new Set<string>();
    submission.tamperDecisions.forEach((decision, index) => {
      if (seenCases.has(decision.caseId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["tamperDecisions", index, "caseId"],
          message: `duplicate tamper decision ${decision.caseId}`,
        });
      }
      seenCases.add(decision.caseId);
    });
  });
export type BenchSubmission = z.infer<typeof BenchSubmission>;

export const BenchMetrics = z
  .object({
    precision: z.number().min(0).max(1).nullable(),
    recall: z.number().min(0).max(1).nullable(),
    controlFpr: z.number().min(0).max(1).nullable(),
    tamperTdr: z.number().min(0).max(1).nullable(),
    determinismJaccard: z.number().min(0).max(1).nullable(),
    plantedTotal: z.number().int().nonnegative(),
    plantedDetected: z.number().int().nonnegative(),
    controlFalsePositives: z.number().int().nonnegative(),
    controlRuleChecks: z.number().int().nonnegative(),
    tamperTotal: z.number().int().nonnegative(),
    tamperRejected: z.number().int().nonnegative(),
    fixturesEvaluated: z.number().int().nonnegative(),
  })
  .strict();
export type BenchMetrics = z.infer<typeof BenchMetrics>;

export const BenchRunGates = z
  .object({
    integrity: z.boolean(),
    precision: z.boolean(),
    recall: z.boolean(),
    controlFpr: z.boolean(),
    tamperTdr: z.boolean(),
    determinism: z.boolean(),
  })
  .strict();
export type BenchRunGates = z.infer<typeof BenchRunGates>;

export const BenchReportAttestation = z
  .object({
    label: z.enum(["self-attested-local", "trusted-ci-oidc"]),
    evidence: z.unknown().nullable(),
    statementSha256: Sha256Hex.nullable(),
  })
  .strict();
export type BenchReportAttestation = z.infer<typeof BenchReportAttestation>;

export const BenchRunReport = z
  .object({
    schemaVersion: z.literal(1),
    reportId: z.string().min(1),
    suite: z
      .object({
        suiteId: z.string().min(1),
        version: z.string().min(1),
        visibility: z.enum(["open", "private-holdout"]),
        suiteSha256: Sha256Hex,
      })
      .strict(),
    agent: BenchSubmissionAgent,
    generatedAt: z.string().datetime({ offset: true }),
    metrics: BenchMetrics,
    gates: BenchRunGates,
    allPassed: z.boolean(),
    receipt: ReceiptV1.nullable(),
    attestation: BenchReportAttestation.nullable(),
    notes: z.string().default(""),
  })
  .strict();
export type BenchRunReport = z.infer<typeof BenchRunReport>;

export const LeaderboardEntry = z
  .object({
    rank: z.number().int().positive(),
    agentId: z.string().min(1),
    agentName: z.string().min(1),
    model: z.string().min(1),
    version: z.string().min(1),
    precision: z.number().nullable(),
    recall: z.number().nullable(),
    controlFpr: z.number().nullable(),
    tamperTdr: z.number().nullable(),
    determinismJaccard: z.number().nullable(),
    reportSha256: Sha256Hex,
    trusted: z.boolean(),
    submittedAt: z.string().min(1),
  })
  .strict();
export type LeaderboardEntry = z.infer<typeof LeaderboardEntry>;

export const Leaderboard = z
  .object({
    schemaVersion: z.literal(1),
    kind: z.literal("designproof-leaderboard/v1"),
    suiteId: z.string().min(1),
    suiteVersion: z.string().min(1),
    suiteSha256: Sha256Hex,
    generatedAt: z.string().datetime({ offset: true }),
    rankingRule: z.string().min(1),
    entries: z.array(LeaderboardEntry),
    disqualified: z
      .array(
        z
          .object({ agentId: z.string(), reason: z.string() })
          .strict(),
      )
      .default([]),
  })
  .strict();
export type Leaderboard = z.infer<typeof Leaderboard>;

export const SealedHoldoutFixtureRef = z
  .object({
    id: z.string().min(1),
    kind: BenchFixtureKind,
    /** SHA-256 of the canonical plaintext fixture bundle (never committed). */
    contentHash: Sha256Hex,
    /** Shared-secret encrypted payload (AES-256-GCM, scrypt key); null if custodian-held only. */
    sealed: z
      .object({
        algorithm: z.literal("aes-256-gcm"),
        kdf: z.literal("scrypt"),
        saltB64: z.string().min(1),
        ivB64: z.string().min(1),
        ciphertextB64: z.string().min(1),
        authTagB64: z.string().min(1),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type SealedHoldoutFixtureRef = z.infer<typeof SealedHoldoutFixtureRef>;

export const SealedHoldoutManifest = z
  .object({
    schemaVersion: z.literal(1),
    suiteId: z.string().min(1),
    version: z.string().regex(/^\d+\.\d+\.\d+$/),
    visibility: z.literal("private-holdout"),
    description: z.string().default(""),
    /** Public commitments only: ids, kinds and content hashes. */
    fixtures: z.array(SealedHoldoutFixtureRef).min(1),
    custodianNote: z.string().min(1),
  })
  .strict();
export type SealedHoldoutManifest = z.infer<typeof SealedHoldoutManifest>;

// ── Team / cloud scaffolding ────────────────────────────────────────────────

export const TeamMemoryOpKind = z.enum(["decision", "exception", "swap", "taste", "build"]);
export type TeamMemoryOpKind = z.infer<typeof TeamMemoryOpKind>;

/**
 * Append-only team memory operation. `hash` is SHA-256 over the JCS canonical
 * op without `hash`; `previousHash` chains the local replica's log.
 */
export const TeamMemoryOp = z
  .object({
    opId: z.string().min(1).max(200),
    workspaceId: z.string().min(1).max(120),
    kind: TeamMemoryOpKind,
    /** JCS-serialisable redacted payload (never secrets — validated by @designproof/team). */
    body: z.record(z.unknown()),
    author: z.string().min(1).max(200),
    occurredAt: z.string().datetime({ offset: true }),
    /** Logical clock for deterministic LWW conflict resolution. */
    sequence: z.number().int().nonnegative(),
    previousHash: Sha256Hex.nullable(),
    hash: Sha256Hex,
  })
  .strict();
export type TeamMemoryOp = z.infer<typeof TeamMemoryOp>;

export const TeamSyncRequest = z
  .object({
    schemaVersion: z.literal(1),
    workspaceId: z.string().min(1).max(120),
    replicaId: z.string().min(1).max(120),
    /** Opaque cursor returned by the previous sync; null for a full pull. */
    cursor: z.string().max(200).nullable().default(null),
    ops: z.array(TeamMemoryOp).max(5000).default([]),
  })
  .strict();
export type TeamSyncRequest = z.infer<typeof TeamSyncRequest>;

export const TeamSyncConflict = z
  .object({
    opId: z.string().min(1),
    keptHash: Sha256Hex,
    droppedHash: Sha256Hex,
    reason: z.enum(["duplicate", "lww-newer-wins", "tie-lexicographic", "hash-chain-tamper"]),
  })
  .strict();
export type TeamSyncConflict = z.infer<typeof TeamSyncConflict>;

export const TeamSyncResponse = z
  .object({
    schemaVersion: z.literal(1),
    workspaceId: z.string().min(1),
    cursor: z.string().min(1),
    accepted: z.array(TeamMemoryOp),
    ops: z.array(TeamMemoryOp),
    conflicts: z.array(TeamSyncConflict),
    stateHash: Sha256Hex,
  })
  .strict();
export type TeamSyncResponse = z.infer<typeof TeamSyncResponse>;

export const RbacPermission = z.enum([
  "memory.read",
  "memory.write",
  "memory.sync",
  "audit.read",
  "audit.export",
  "policy.read",
  "policy.write",
  "metering.read",
  "members.manage",
  "tokens.manage",
]);
export type RbacPermission = z.infer<typeof RbacPermission>;

export const RbacRoleName = z.enum(["owner", "admin", "maintainer", "member", "viewer"]);
export type RbacRoleName = z.infer<typeof RbacRoleName>;

export const RbacMember = z
  .object({
    subject: z.string().min(1).max(200),
    email: z.string().email().optional(),
    role: RbacRoleName,
  })
  .strict();
export type RbacMember = z.infer<typeof RbacMember>;

export const RbacPolicy = z
  .object({
    schemaVersion: z.literal(1),
    orgId: z.string().min(1).max(120),
    /** Enterprise SSO config. `none` means local/mock identities only. */
    sso: z
      .object({
        provider: z.enum(["none", "oidc", "saml"]),
        issuer: z.string().url().nullable().default(null),
        /** Email domain allowed to self-join; required for oidc/saml. */
        allowedDomains: z.array(z.string().min(1)).default([]),
        enforceSso: z.boolean().default(false),
        /** Name of the env var holding the SSO/OIDC secret — never the secret itself. */
        secretEnv: z.string().regex(/^[A-Z][A-Z0-9_]*$/).nullable().default(null),
      })
      .strict(),
    /** Role → permissions map; owners must always retain `members.manage` + `policy.write`. */
    roles: z.record(RbacRoleName, z.array(RbacPermission)),
    members: z.array(RbacMember).default([]),
    defaultDeny: z.literal(true),
  })
  .strict()
  .superRefine((policy, ctx) => {
    if ((policy.sso.provider === "oidc" || policy.sso.provider === "saml") && policy.sso.allowedDomains.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["sso", "allowedDomains"],
        message: "SSO providers require at least one allowed email domain",
      });
    }
    const ownerPerms = policy.roles.owner ?? [];
    if (!ownerPerms.includes("members.manage") || !ownerPerms.includes("policy.write")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["roles", "owner"],
        message: "owner role must keep members.manage and policy.write",
      });
    }
    const seen = new Set<string>();
    policy.members.forEach((member, index) => {
      if (seen.has(member.subject)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["members", index, "subject"],
          message: `duplicate member ${member.subject}`,
        });
      }
      seen.add(member.subject);
    });
  });
export type RbacPolicy = z.infer<typeof RbacPolicy>;

export const MeteringMetric = z.enum([
  "verify_run",
  "probe_minute",
  "team_memory_write",
  "audit_archive_byte",
  "seat",
]);
export type MeteringMetric = z.infer<typeof MeteringMetric>;

export const MeteringPlan = z.enum(["free", "team", "enterprise"]);
export type MeteringPlan = z.infer<typeof MeteringPlan>;

export const MeteringEvent = z
  .object({
    schemaVersion: z.literal(1),
    eventId: z.string().min(1).max(200),
    workspaceId: z.string().min(1).max(120),
    plan: MeteringPlan,
    metric: MeteringMetric,
    quantity: z.number().nonnegative(),
    occurredAt: z.string().datetime({ offset: true }),
    /** Idempotency key: duplicate deliveries must not double-count. */
    idempotencyKey: z.string().min(8).max(200),
    metadata: z.record(z.union([z.string(), z.number(), z.boolean()])).default({}),
  })
  .strict();
export type MeteringEvent = z.infer<typeof MeteringEvent>;

export const UsageAggregate = z
  .object({
    workspaceId: z.string().min(1),
    plan: MeteringPlan,
    metric: MeteringMetric,
    quantity: z.number().nonnegative(),
    eventCount: z.number().int().nonnegative(),
  })
  .strict();
export type UsageAggregate = z.infer<typeof UsageAggregate>;

export const AuditArchiveEntry = z
  .object({
    kind: z.enum(["receipt", "human-review", "team-sync", "metering", "benchmark"]),
    id: z.string().min(1),
    sha256: Sha256Hex,
    bytes: z.number().int().nonnegative(),
    recordedAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type AuditArchiveEntry = z.infer<typeof AuditArchiveEntry>;

export const AuditArchiveManifest = z
  .object({
    schemaVersion: z.literal(1),
    kind: z.literal("designproof-audit-archive/v1"),
    archiveId: z.string().min(1),
    workspaceId: z.string().min(1),
    generatedAt: z.string().datetime({ offset: true }),
    retentionDays: z.number().int().positive(),
    entries: z.array(AuditArchiveEntry),
    /** SHA-256 chain root over sorted entries (deterministic). */
    chainRoot: Sha256Hex,
    totalBytes: z.number().int().nonnegative(),
  })
  .strict();
export type AuditArchiveManifest = z.infer<typeof AuditArchiveManifest>;

export const FeatureFlagMap = z
  .object({
    schemaVersion: z.literal(1),
    flags: z.record(z.boolean()),
  })
  .strict();
export type FeatureFlagMap = z.infer<typeof FeatureFlagMap>;

// ── Third-party rule-pack / detector protocol ───────────────────────────────

/** Third-party rule ids are namespaced `XP-<PACK>-NNN`; `DP-*` is built-in only. */
export const ExtensionRuleId = z
  .string()
  .regex(/^XP-[A-Z][A-Z0-9]{1,10}-\d{3}$/, "third-party rule id must look like XP-PACK-001");
export type ExtensionRuleId = z.infer<typeof ExtensionRuleId>;

export const RulePackFactValue = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export type RulePackFactValue = z.infer<typeof RulePackFactValue>;

/**
 * Declarative, data-only predicate DSL. There is no code execution surface:
 * third-party detectors are JSON trees over allow-listed operators evaluated by
 * `@designproof/sdk`. Unknown operators fail validation.
 */
export type DeclarativePredicate =
  | { op: "always" }
  | { op: "not"; child: DeclarativePredicate }
  | { op: "all"; children: DeclarativePredicate[] }
  | { op: "any"; children: DeclarativePredicate[] }
  | { op: "fact-exists"; fact: string }
  | { op: "fact-eq"; fact: string; value: RulePackFactValue }
  | { op: "fact-neq"; fact: string; value: RulePackFactValue }
  | { op: "fact-in"; fact: string; values: RulePackFactValue[] }
  | { op: "fact-gte"; fact: string; value: number }
  | { op: "fact-lte"; fact: string; value: number }
  | { op: "fact-contains"; fact: string; value: string };

export const DeclarativePredicate: z.ZodType<DeclarativePredicate> = z.lazy(() =>
  z.union([
    z.object({ op: z.literal("always") }).strict(),
    z.object({ op: z.literal("not"), child: DeclarativePredicate }).strict(),
    z.object({ op: z.literal("all"), children: z.array(DeclarativePredicate).min(1).max(32) }).strict(),
    z.object({ op: z.literal("any"), children: z.array(DeclarativePredicate).min(1).max(32) }).strict(),
    z
      .object({
        op: z.literal("fact-exists"),
        fact: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/),
      })
      .strict(),
    z
      .object({
        op: z.literal("fact-eq"),
        fact: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/),
        value: RulePackFactValue,
      })
      .strict(),
    z
      .object({
        op: z.literal("fact-neq"),
        fact: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/),
        value: RulePackFactValue,
      })
      .strict(),
    z
      .object({
        op: z.literal("fact-in"),
        fact: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/),
        values: z.array(RulePackFactValue).min(1).max(64),
      })
      .strict(),
    z
      .object({
        op: z.literal("fact-gte"),
        fact: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/),
        value: z.number(),
      })
      .strict(),
    z
      .object({
        op: z.literal("fact-lte"),
        fact: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/),
        value: z.number(),
      })
      .strict(),
    z
      .object({
        op: z.literal("fact-contains"),
        fact: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/),
        value: z.string().max(200),
      })
      .strict(),
  ]),
);

export const RulePackSignature = z
  .object({
    algorithm: z.literal("EdDSA"),
    keyId: z.string().min(1),
    value: z.string().min(1),
  })
  .strict();
export type RulePackSignature = z.infer<typeof RulePackSignature>;

export const RulePackRule = z
  .object({
    ruleId: ExtensionRuleId,
    title: z.string().min(1).max(160),
    summary: z.string().min(12).max(400),
    severity: Severity,
    tier: EpistemicTier,
    predicate: DeclarativePredicate,
    locatorFact: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/),
    remediation: z.string().min(12).max(400),
    /** Admission evidence: >=2 positive fixture ids + >=1 decoy fixture id. */
    admission: z
      .object({
        positives: z.array(z.string().min(1)).min(2),
        decoys: z.array(z.string().min(1)).min(1),
      })
      .strict(),
  })
  .strict();
export type RulePackRule = z.infer<typeof RulePackRule>;

export const RulePackPermissions = z
  .object({
    /** Facts are supplied by the host; packs never read the filesystem directly. */
    fsScope: z.literal("none"),
    network: z.literal(false),
    exec: z.literal(false),
    maxRules: z.number().int().min(1).max(50),
  })
  .strict();
export type RulePackPermissions = z.infer<typeof RulePackPermissions>;

export const RulePackManifest = z
  .object({
    schemaVersion: z.literal(1),
    apiVersion: z.literal("1"),
    packId: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/, "pack id must be kebab-case (2-32 chars)"),
    name: z.string().min(1).max(120),
    version: z.string().regex(/^\d+\.\d+\.\d+$/, "expected semver"),
    license: z.string().min(1),
    description: z.string().max(1000).default(""),
    permissions: RulePackPermissions,
    rules: z.array(RulePackRule).min(1),
    signature: RulePackSignature.nullable().default(null),
  })
  .strict()
  .superRefine((pack, ctx) => {
    const seen = new Set<string>();
    pack.rules.forEach((rule, index) => {
      if (seen.has(rule.ruleId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["rules", index, "ruleId"],
          message: `duplicate rule id ${rule.ruleId}`,
        });
      }
      seen.add(rule.ruleId);
      const prefix = rule.ruleId.split("-")[1];
      const packPrefix = pack.packId.replace(/[^a-z0-9]/g, "").toUpperCase().slice(0, 10);
      if (!prefix || prefix !== packPrefix) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["rules", index, "ruleId"],
          message: `rule id ${rule.ruleId} must use pack namespace XP-${packPrefix}-NNN`,
        });
      }
    });
  });
export type RulePackManifest = z.infer<typeof RulePackManifest>;

export const RulePackFactRecord = z.record(RulePackFactValue);
export type RulePackFactRecord = z.infer<typeof RulePackFactRecord>;

export const RulePackInput = z
  .object({
    schemaVersion: z.literal(1),
    packId: z.string().min(1),
    /** Each sample is one fact row (e.g. one selector's computed style). */
    samples: z
      .array(
        z
          .object({
            fixtureId: z.string().min(1),
            kind: z.enum(["broken", "clean", "decoy"]),
            sampleId: z.string().min(1),
            facts: RulePackFactRecord,
          })
          .strict(),
      )
      .min(1),
  })
  .strict();
export type RulePackInput = z.infer<typeof RulePackInput>;

export const RulePackFinding = z
  .object({
    ruleId: ExtensionRuleId,
    fixtureId: z.string().min(1),
    sampleId: z.string().min(1),
    locator: z.string().min(1),
    severity: Severity,
    tier: EpistemicTier,
  })
  .strict();
export type RulePackFinding = z.infer<typeof RulePackFinding>;

/** Gate status enum reuse guard: keeps GateStatus referenced for consumers. */
export const RulePackFindingGate = z.object({ status: GateStatus }).strict();

// Re-export for convenience in packages that only import phase5.
export type { RuleId };
