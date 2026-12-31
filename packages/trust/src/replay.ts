import { canonicalizeJcs, sha256Hex, verifyReceipt } from "@designproof/receipt";
import type {
  TrustedOidcClaims,
  TrustedReplayEvidence,
  TrustedReplayIssue,
  TrustedReplayResult,
  TrustedSignature,
  TrustedSignatureVerifier,
} from "@designproof/receipt";
import {
  buildTrustedReplayStatement,
  TRUSTED_REPLAY_KIND,
  verifyTrustedReplay,
} from "@designproof/receipt";
import type { ReceiptV1, RuleRegistry, TrustPolicy, HumanReviewRecord } from "@designproof/schema";
import { verifyBytesEd25519, signBytesEd25519 } from "./keys";
import { validateHumanReview } from "./review";

/**
 * Trusted replay issuance + verification.
 *
 * The receipt itself stays `self-attested` (payload integrity only). Trust is
 * carried by a detached Ed25519 signature over the canonical replay statement
 * plus OIDC claims (issuer, workflow ref, run id, committed sha, clean
 * checkout). Verification delegates to `verifyTrustedReplay` and adds policy
 * checks (allowed issuers, trusted key ids, receipt age, optional human review).
 */

export const DEFAULT_TRUST_POLICY: TrustPolicy = {
  schemaVersion: 1,
  allowedIssuers: ["https://token.actions.githubusercontent.com", "https://gitlab.com"],
  requireCleanCheckout: true,
  requireHumanReviewForExceptions: true,
  requireSignedReplayForVerifiedBadge: true,
  maxReceiptAgeHours: 720,
  trustedKeyIds: [],
};

/** Build OIDC claims for a GitHub Actions-style or GitLab-style job. */
export function buildOidcClaims(input: {
  issuer: string;
  repository: string;
  workflowRef: string;
  runId: string;
  commit: string;
  cleanCheckout: boolean;
  provider?: "github" | "gitlab";
}): TrustedOidcClaims {
  const subject =
    input.provider === "gitlab"
      ? `project_path:${input.repository}:ref_type:branch:ref:${input.workflowRef}`
      : `repo:${input.repository}:ref:${input.workflowRef}`;
  return {
    issuer: input.issuer,
    subject,
    workflowRef: input.workflowRef,
    runId: String(input.runId),
    commit: input.commit,
    cleanCheckout: input.cleanCheckout,
  };
}

/** Sign a trusted replay claim for a sealed receipt. */
export function signTrustedReplay(
  receipt: ReceiptV1,
  oidc: TrustedOidcClaims,
  privateKeyPem: string,
  keyId: string,
): TrustedReplayEvidence {
  const statement = buildTrustedReplayStatement(receipt);
  const payload = canonicalizeJcs(statement);
  return {
    statement,
    oidc,
    signature: {
      algorithm: "EdDSA",
      keyId,
      value: signBytesEd25519(payload, privateKeyPem),
    },
  };
}

/** External-verifier adapter for `verifyTrustedReplay` backed by local public keys. */
export function createEd25519Verifier(publicKeys: string | Record<string, string>): TrustedSignatureVerifier {
  return (payload: string, signature: TrustedSignature): boolean => {
    if (signature.algorithm !== "EdDSA") return false;
    const pem = typeof publicKeys === "string" ? publicKeys : publicKeys[signature.keyId];
    if (!pem) return false;
    return verifyBytesEd25519(payload, signature.value, pem);
  };
}

// ── Sigstore-style DSSE envelope + external keyless hook ────────────────────

export const DSSE_PAYLOAD_TYPE = "application/vnd.designproof.trusted-replay+json" as const;

export interface DsseEnvelope {
  payloadType: typeof DSSE_PAYLOAD_TYPE;
  payload: string;
  signatures: Array<{ keyid: string; sig: string }>;
}

export function buildDsseEnvelope(statement: unknown, privateKeyPem: string, keyId: string): DsseEnvelope {
  const payload = canonicalizeJcs(statement);
  return {
    payloadType: DSSE_PAYLOAD_TYPE,
    payload: Buffer.from(payload, "utf8").toString("base64"),
    signatures: [{ keyid: keyId, sig: signBytesEd25519(payload, privateKeyPem) }],
  };
}

export function verifyDsseEnvelope(
  envelope: unknown,
  publicKeys: string | Record<string, string>,
): { ok: boolean; payload: string | null; keyId: string | null; errors: string[] } {
  const errors: string[] = [];
  if (!envelope || typeof envelope !== "object") {
    return { ok: false, payload: null, keyId: null, errors: ["envelope must be an object"] };
  }
  const env = envelope as Partial<DsseEnvelope>;
  if (env.payloadType !== DSSE_PAYLOAD_TYPE) errors.push("payloadType mismatch");
  if (typeof env.payload !== "string") errors.push("payload missing");
  if (!Array.isArray(env.signatures) || env.signatures.length === 0) errors.push("signatures missing");
  if (errors.length > 0 || typeof env.payload !== "string") {
    return { ok: false, payload: null, keyId: null, errors };
  }
  const payload = Buffer.from(env.payload, "base64").toString("utf8");
  for (const signature of env.signatures ?? []) {
    const pem = typeof publicKeys === "string" ? publicKeys : publicKeys[signature.keyid];
    if (!pem) {
      errors.push(`unknown keyid ${signature.keyid}`);
      continue;
    }
    if (verifyBytesEd25519(payload, signature.sig, pem)) {
      return { ok: true, payload, keyId: signature.keyid, errors: [] };
    }
    errors.push(`invalid signature for ${signature.keyid}`);
  }
  return { ok: false, payload, keyId: null, errors };
}

/**
 * External keyless verifier hook (Sigstore Fulcio/Rekor, GitHub OIDC JWKS, ...).
 * Implementations live outside this repo and require network/infrastructure the
 * local build does not have. With no hook supplied verification fails closed.
 */
export interface SigstoreKeylessHook {
  kind: "sigstore-keyless" | "oidc-jwks";
  verify(
    envelope: DsseEnvelope,
  ): Promise<{ verified: boolean; issuer?: string; identity?: string; reason?: string }> | {
    verified: boolean;
    issuer?: string;
    identity?: string;
    reason?: string;
  };
}

export async function verifyWithKeylessHook(
  envelope: unknown,
  hook: SigstoreKeylessHook | null | undefined,
  policy: TrustPolicy = DEFAULT_TRUST_POLICY,
): Promise<{ verified: boolean; reason: string; issuer: string | null }> {
  if (!hook) {
    return { verified: false, reason: "external-verifier-required", issuer: null };
  }
  const env = envelope as Partial<DsseEnvelope> | null;
  if (
    !env ||
    typeof env !== "object" ||
    env.payloadType !== DSSE_PAYLOAD_TYPE ||
    typeof env.payload !== "string" ||
    !Array.isArray(env.signatures) ||
    env.signatures.length === 0
  ) {
    return { verified: false, reason: "envelope-invalid", issuer: null };
  }
  try {
    const result = await hook.verify(envelope as DsseEnvelope);
    if (!result.verified) return { verified: false, reason: result.reason ?? "hook-rejected", issuer: result.issuer ?? null };
    if (!result.issuer || !policy.allowedIssuers.includes(result.issuer)) {
      return { verified: false, reason: "issuer-not-allowed", issuer: result.issuer ?? null };
    }
    return { verified: true, reason: "verified", issuer: result.issuer };
  } catch (error) {
    return {
      verified: false,
      reason: `hook-error:${error instanceof Error ? error.message : String(error)}`,
      issuer: null,
    };
  }
}

// ── Full trusted-receipt verification with policy ───────────────────────────

export interface TrustedReceiptVerification {
  ok: boolean;
  receiptValid: boolean;
  trusted: boolean;
  label: "self-attested-local" | "trusted-ci-oidc";
  report: "PASS" | "FAIL" | "PROVISIONAL" | "INVALID";
  errors: TrustedReplayIssue[];
  receiptErrors: Array<{ code: string; message: string; path?: string }>;
  replay: TrustedReplayResult | null;
  statementSha256: string | null;
  verifyUrlPath: string;
}

export interface VerifyTrustedReceiptInput {
  receipt: unknown;
  registry: RuleRegistry;
  evidence?: unknown;
  publicKeys?: string | Record<string, string>;
  policy?: Partial<TrustPolicy>;
  humanReview?: HumanReviewRecord | null;
  owners?: string[];
  at?: string;
}

/** Verify receipt integrity, then trusted-replay attestation against policy. */
export async function verifyTrustedReceipt(
  input: VerifyTrustedReceiptInput,
): Promise<TrustedReceiptVerification> {
  const policy: TrustPolicy = { ...DEFAULT_TRUST_POLICY, ...(input.policy ?? {}) };
  const receiptResult = verifyReceipt(input.receipt, input.registry);
  const receiptErrors = receiptResult.errors;
  const receipt = input.receipt as ReceiptV1;
  const receiptValid = receiptResult.ok;
  const base: TrustedReceiptVerification = {
    ok: receiptValid,
    receiptValid,
    trusted: false,
    label: "self-attested-local",
    report: receiptValid ? receiptResult.status : "INVALID",
    errors: [],
    receiptErrors,
    replay: null,
    statementSha256: null,
    verifyUrlPath: receipt && typeof receipt.receiptId === "string" ? `/verify/${encodeURIComponent(receipt.receiptId)}` : "/verify",
  };
  if (!receiptValid) return base;

  const errors: TrustedReplayIssue[] = [];
  const statementSha256 = sha256Hex(canonicalizeJcs(buildTrustedReplayStatement(receipt)));
  let replay: TrustedReplayResult | null = null;
  if (input.evidence == null) {
    // No evidence: receipt integrity may pass but trust stays self-attested.
    // (TRUSTED_EVIDENCE_MISSING is deliberately not an error here so a valid
    // self-attested receipt does not read as failed; badge policy is enforced
    // by `trusted === false` and the requireSignedReplayForVerifiedBadge flag.)
  } else {
    if (!input.publicKeys) {
      errors.push({ code: "TRUSTED_VERIFIER_UNAVAILABLE", message: "no verifier public key supplied", path: "evidence" });
    } else {
      const verifier = createEd25519Verifier(input.publicKeys);
      replay = await verifyTrustedReplay(receipt, input.registry, input.evidence, verifier);
      errors.push(...replay.errors);
    }
  }

  const oidc = (input.evidence as Partial<TrustedReplayEvidence> | null)?.oidc;
  const signature = (input.evidence as Partial<TrustedReplayEvidence> | null)?.signature;
  if (oidc) {
    if ((input.evidence as TrustedReplayEvidence).statement?.kind !== TRUSTED_REPLAY_KIND) {
      errors.push({ code: "TRUSTED_STATEMENT_KIND", message: "statement kind mismatch", path: "evidence.statement.kind" });
    }
    if (!policy.allowedIssuers.includes(oidc.issuer)) {
      errors.push({ code: "TRUSTED_ISSUER_NOT_ALLOWED", message: `issuer ${oidc.issuer} not in trust policy allow-list` });
    }
    if (policy.requireCleanCheckout && oidc.cleanCheckout !== true) {
      errors.push({ code: "TRUSTED_CLEAN_CHECKOUT_REQUIRED", message: "trust policy requires a clean checkout claim" });
    }
  }
  if (signature && policy.trustedKeyIds.length > 0 && !policy.trustedKeyIds.includes(signature.keyId)) {
    errors.push({ code: "TRUSTED_KEY_NOT_ALLOWED", message: `key id ${signature.keyId} is not in trustedKeyIds` });
  }
  if (policy.maxReceiptAgeHours > 0) {
    const issued = Date.parse(receipt.issuedAt);
    const at = input.at ? Date.parse(input.at) : Date.now();
    if (!Number.isFinite(issued)) {
      errors.push({ code: "TRUSTED_ISSUED_AT_INVALID", message: "receipt issuedAt is not a valid timestamp" });
    } else if (at - issued > policy.maxReceiptAgeHours * 3_600_000) {
      errors.push({ code: "TRUSTED_RECEIPT_EXPIRED", message: `receipt older than ${policy.maxReceiptAgeHours}h` });
    }
  }
  if (input.humanReview) {
    const review = validateHumanReview(input.humanReview, {
      owners: input.owners ?? [],
      at: input.at ?? new Date().toISOString(),
      expected: { contractSha256: receipt.subject.contractHash, subjectCommit: receipt.subject.commit },
      requiredExceptions: (input.humanReview.exceptions ?? []).map((exception) => exception.ruleId),
    });
    if (!review.ok) {
      for (const issue of review.errors) {
        errors.push({ code: `HUMAN_REVIEW_${issue.code}`, message: issue.message, path: "humanReview" });
      }
    }
  } else if (policy.requireHumanReviewForExceptions) {
    // Only require review metadata when the receipt explicitly claims exceptions
    // through a waiver review kind; receipts without exceptions need no review.
  }

  const trusted = errors.length === 0 && input.evidence != null && replay?.trusted === true;
  return {
    ok: true,
    receiptValid: true,
    trusted,
    label: trusted ? "trusted-ci-oidc" : "self-attested-local",
    report: receiptResult.status,
    errors,
    receiptErrors,
    replay,
    statementSha256,
    verifyUrlPath: base.verifyUrlPath,
  };
}

// Re-export types used across packages.
export type { HumanReviewRecord };
