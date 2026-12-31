import {
  ReceiptArtifact,
  ReceiptEnvironment,
  ReceiptFinding,
  ReceiptGate,
  ReceiptRegistryPin,
  ReceiptSubject,
  ReceiptUnverifiedGap,
  ReceiptV1,
  ReceiptV1Payload,
  ReceiptVerifierInfo,
  VerdictCap,
  type ReceiptCounts,
  type ReceiptFinding as ReceiptFindingType,
  type ReceiptGate as ReceiptGateType,
  type ReceiptVerdictStatus,
} from "@designproof/schema";
import { z } from "zod";
import { canonicalSha256 } from "./jcs";
import { hashRuleRegistry, parseRuleRegistry } from "./registry";

/** Severity rank: lower number = more severe. */
export const SEVERITY_RANK: Record<string, number> = {
  P0: 0,
  P1: 1,
  P2: 2,
  ADVISORY: 3,
};

export interface ComputedVerdict {
  status: ReceiptVerdictStatus;
  caps: VerdictCap[];
  counts: ReceiptCounts;
}

/**
 * Deterministic verdict from gates + findings, enforcing epistemic separation:
 *
 * - only VERIFIED_PROOF failures can turn the verdict into FAIL (P0/P1 failing
 *   findings, or a failed VERIFIED_PROOF gate);
 * - a required gate that is SKIPPED_UNVERIFIED caps the verdict at PROVISIONAL;
 * - any PROVISIONAL_ESTIMATE gate/finding caps the verdict at PROVISIONAL —
 *   provisional evidence never yields PASS;
 * - TASTE_JUDGMENT findings never affect the verdict (advisory only);
 * - a receipt with no verified evidence caps at PROVISIONAL;
 * - every local receipt is `self-attested`, so the SELF_ATTESTED_LOCAL_ONLY cap
 *   is always present.
 */
export interface VerdictContext {
  /** Working tree was dirty when evidence was captured. */
  dirty?: boolean;
}

export function computeReceiptVerdict(
  gates: ReceiptGateType[],
  findings: ReceiptFindingType[],
  context: VerdictContext = {},
): ComputedVerdict {
  const counts: ReceiptCounts = {
    verified: findings.filter((finding) => finding.tier === "VERIFIED_PROOF").length,
    provisional: findings.filter((finding) => finding.tier === "PROVISIONAL_ESTIMATE").length,
    taste: findings.filter((finding) => finding.tier === "TASTE_JUDGMENT").length,
  };

  const verifiedFailure =
    gates.some((gate) => gate.tier === "VERIFIED_PROOF" && gate.status === "FAIL") ||
    findings.some(
      (finding) =>
        finding.tier === "VERIFIED_PROOF" &&
        finding.outcome === "fail" &&
        (SEVERITY_RANK[finding.severity] ?? 99) <= SEVERITY_RANK.P1!,
    );

  const skippedVerified = gates.filter(
    (gate) => gate.tier !== "TASTE_JUDGMENT" && gate.status === "SKIPPED_UNVERIFIED",
  );
  const requiredNotRun = skippedVerified.some((gate) => gate.required);
  const optionalNotRun = skippedVerified.some((gate) => !gate.required);

  const provisionalEvidence =
    counts.provisional > 0 || gates.some((gate) => gate.tier === "PROVISIONAL_ESTIMATE");

  const verifiedEvidence =
    gates.some(
      (gate) =>
        gate.tier === "VERIFIED_PROOF" &&
        (gate.status === "PASS" || gate.status === "FAIL"),
    ) || counts.verified > 0;

  const caps: VerdictCap[] = ["SELF_ATTESTED_LOCAL_ONLY"];
  if (verifiedFailure) caps.push("VERIFIED_FAILURE");
  if (requiredNotRun) caps.push("REQUIRED_GATE_NOT_RUN");
  if (optionalNotRun) caps.push("OPTIONAL_GATE_NOT_RUN");
  if (context.dirty) caps.push("DIRTY_WORKTREE");
  if (provisionalEvidence) caps.push("PROVISIONAL_EVIDENCE");
  if (!verifiedEvidence) caps.push("NO_VERIFIED_EVIDENCE");
  caps.sort();

  const status: ReceiptVerdictStatus = verifiedFailure
    ? "FAIL"
    : requiredNotRun || optionalNotRun || context.dirty || provisionalEvidence || !verifiedEvidence
      ? "PROVISIONAL"
      : "PASS";

  return { status, caps, counts };
}

/** Receipt payload without the self-hash field. */
export function unsignedReceipt(receipt: ReceiptV1): ReceiptV1Payload {
  const { payloadHash: _payloadHash, ...unsigned } = receipt;
  return unsigned;
}

/** SHA-256 over the JCS canonical payload (everything except `payloadHash`). */
export function hashReceiptPayload(receipt: ReceiptV1 | ReceiptV1Payload): string {
  const unsigned: ReceiptV1Payload =
    "payloadHash" in receipt
      ? unsignedReceipt(receipt as ReceiptV1)
      : (receipt as ReceiptV1Payload);
  return canonicalSha256(unsigned);
}

export type ReceiptGateDraft = z.input<typeof ReceiptGate>;
export type ReceiptFindingDraft = z.input<typeof ReceiptFinding>;
export type ReceiptUnverifiedGapDraft = z.input<typeof ReceiptUnverifiedGap>;
export type ReceiptArtifactDraft = z.input<typeof ReceiptArtifact>;
export type ReceiptSubjectDraft = z.input<typeof ReceiptSubject>;
export type ReceiptEnvironmentDraft = z.input<typeof ReceiptEnvironment>;
export type ReceiptVerifierDraft = z.input<typeof ReceiptVerifierInfo>;
export type ReceiptRegistryPinDraft = z.input<typeof ReceiptRegistryPin>;

export interface ReceiptDraft {
  receiptId: string;
  issuedAt: string;
  verifier: ReceiptVerifierDraft;
  subject?: ReceiptSubjectDraft;
  environment: ReceiptEnvironmentDraft;
  gates?: ReceiptGateDraft[];
  findings?: ReceiptFindingDraft[];
  unverifiedGaps?: ReceiptUnverifiedGapDraft[];
  artifacts?: ReceiptArtifactDraft[];
}

/**
 * Seal a draft into a canonical self-attested Receipt v1: computes registry pin,
 * counts, verdict, caps and the payload hash. Local receipts are self-attested
 * only; sealing is integrity, not authenticity.
 */
export function sealReceipt(draft: ReceiptDraft, registryInput: unknown): ReceiptV1 {
  const registry = parseRuleRegistry(registryInput);
  const gates = z.array(ReceiptGate).parse(draft.gates ?? []);
  const findings = z.array(ReceiptFinding).parse(draft.findings ?? []);
  const unverifiedGaps = z.array(ReceiptUnverifiedGap).parse(draft.unverifiedGaps ?? []);
  const artifacts = z.array(ReceiptArtifact).parse(draft.artifacts ?? []);
  const computed = computeReceiptVerdict(gates, findings, { dirty: draft.subject?.dirty === true });

  const unsigned: ReceiptV1Payload = {
    schemaVersion: 1,
    receiptId: draft.receiptId,
    issuedAt: draft.issuedAt,
    attestation: "self-attested",
    verifier: ReceiptVerifierInfo.parse(draft.verifier),
    subject: ReceiptSubject.parse(draft.subject ?? {}),
    environment: ReceiptEnvironment.parse(draft.environment),
    registry: {
      registryId: registry.registryId,
      registryVersion: registry.registryVersion,
      sha256: hashRuleRegistry(registry),
    },
    gates,
    findings,
    counts: computed.counts,
    verdict: { status: computed.status, caps: computed.caps },
    unverifiedGaps,
    artifacts,
  };

  return ReceiptV1.parse({ ...unsigned, payloadHash: canonicalSha256(unsigned) });
}
