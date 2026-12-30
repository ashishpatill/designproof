import { z } from "zod";
import { EpistemicTier, GateStatus, RuleId, Severity, Sha256Hex } from "./epistemic";

/**
 * Design Proof Receipt v1 contract types (DesignProof 2.0, Phase 0 skeleton).
 *
 * A receipt is canonical JSON (RFC 8785 JCS) whose `payloadHash` is SHA-256 over
 * the payload without `payloadHash`.
 *
 * HONESTY: receipts produced in Phase 0 are `self-attested` only. A self-hash
 * proves the bytes at rest are intact; it does NOT prove who ran the verifier.
 * Trusted proof requires clean-checkout re-execution in CI plus signing with a
 * key the coding agent cannot access (planned; not implemented in Phase 0).
 */

export const ReceiptAttestation = z.literal("self-attested");
export type ReceiptAttestation = z.infer<typeof ReceiptAttestation>;

export const ReceiptVerdictStatus = z.enum(["PASS", "FAIL", "PROVISIONAL"]);
export type ReceiptVerdictStatus = z.infer<typeof ReceiptVerdictStatus>;

/** Reasons a receipt's verdict is capped or cannot exceed the computed status. */
export const VerdictCap = z.enum([
  "SELF_ATTESTED_LOCAL_ONLY",
  "VERIFIED_FAILURE",
  "REQUIRED_GATE_NOT_RUN",
  "OPTIONAL_GATE_NOT_RUN",
  "DIRTY_WORKTREE",
  "PROVISIONAL_EVIDENCE",
  "NO_VERIFIED_EVIDENCE",
]);
export type VerdictCap = z.infer<typeof VerdictCap>;

export const ReceiptRegistryPin = z
  .object({
    registryId: z.string().min(1),
    registryVersion: z.string().min(1),
    sha256: Sha256Hex,
  })
  .strict();
export type ReceiptRegistryPin = z.infer<typeof ReceiptRegistryPin>;

export const ReceiptVerifierInfo = z
  .object({
    name: z.string().min(1),
    version: z.string().min(1),
  })
  .strict();
export type ReceiptVerifierInfo = z.infer<typeof ReceiptVerifierInfo>;

/** Commit/contract/bundle bindings used to detect staleness. */
export const ReceiptSubject = z
  .object({
    commit: z.string().min(1).optional(),
    contractHash: Sha256Hex.optional(),
    bundleHash: Sha256Hex.optional(),
    url: z.string().min(1).optional(),
    /** Honest working-tree state at probe time: true means evidence is not attributable to `commit`. */
    dirty: z.boolean().optional(),
  })
  .strict();
export type ReceiptSubject = z.infer<typeof ReceiptSubject>;

export const ReceiptEnvironment = z
  .object({
    node: z.string().optional(),
    os: z.string().optional(),
    ci: z.boolean().default(false),
  })
  .strict();
export type ReceiptEnvironment = z.infer<typeof ReceiptEnvironment>;

export const ReceiptGate = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1).optional(),
    required: z.boolean().default(true),
    tier: EpistemicTier.default("VERIFIED_PROOF"),
    status: GateStatus,
  })
  .strict();
export type ReceiptGate = z.infer<typeof ReceiptGate>;

export const ReceiptFinding = z
  .object({
    ruleId: RuleId,
    tier: EpistemicTier,
    severity: Severity,
    outcome: z.enum(["fail", "pass"]).default("fail"),
    /** Where the finding was observed (route, selector, file:line, …). */
    locator: z.string().min(1),
    /** Deterministic predicate that produced the finding. */
    predicate: z.string().min(1),
    tieBreaker: z.string().min(1).optional(),
  })
  .strict();
export type ReceiptFinding = z.infer<typeof ReceiptFinding>;

export const ReceiptArtifact = z
  .object({
    id: z.string().min(1),
    kind: z.enum(["screenshot", "tile-sheet", "silhouette", "other"]),
    path: z.string().min(1),
    sha256: Sha256Hex,
    bytes: z.number().int().nonnegative().optional(),
  })
  .strict();
export type ReceiptArtifact = z.infer<typeof ReceiptArtifact>;

export const ReceiptUnverifiedGap = z
  .object({
    gateId: z.string().min(1).optional(),
    area: z.string().min(1),
    reason: z.string().min(1),
  })
  .strict();
export type ReceiptUnverifiedGap = z.infer<typeof ReceiptUnverifiedGap>;

/** Counts of findings per epistemic tier (verified vs provisional vs taste). */
export const ReceiptCounts = z
  .object({
    verified: z.number().int().nonnegative(),
    provisional: z.number().int().nonnegative(),
    taste: z.number().int().nonnegative(),
  })
  .strict();
export type ReceiptCounts = z.infer<typeof ReceiptCounts>;

export const ReceiptVerdict = z
  .object({
    status: ReceiptVerdictStatus,
    caps: z.array(VerdictCap),
  })
  .strict();
export type ReceiptVerdict = z.infer<typeof ReceiptVerdict>;

export const ReceiptV1 = z
  .object({
    schemaVersion: z.literal(1),
    receiptId: z.string().min(1),
    issuedAt: z.string().min(1),
    attestation: ReceiptAttestation,
    verifier: ReceiptVerifierInfo,
    subject: ReceiptSubject.default({}),
    environment: ReceiptEnvironment,
    registry: ReceiptRegistryPin,
    gates: z.array(ReceiptGate).default([]),
    findings: z.array(ReceiptFinding).default([]),
    counts: ReceiptCounts,
    verdict: ReceiptVerdict,
    unverifiedGaps: z.array(ReceiptUnverifiedGap).default([]),
    artifacts: z.array(ReceiptArtifact).default([]),
    /** SHA-256 over the JCS-canonical receipt payload without this field. */
    payloadHash: Sha256Hex,
  })
  .strict();
export type ReceiptV1 = z.infer<typeof ReceiptV1>;

/** Receipt payload before the self-hash is attached. */
export type ReceiptV1Payload = Omit<ReceiptV1, "payloadHash">;
