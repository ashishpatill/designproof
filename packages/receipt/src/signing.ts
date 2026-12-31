import type { ReceiptV1, RuleRegistry } from "@designproof/schema";
import { canonicalizeJcs, sha256Hex } from "./jcs";
import { hashRuleRegistry } from "./registry";

/**
 * Attestation labels + trusted-replay hook.
 *
 * A receipt produced by this package is ALWAYS `self-attested-local`: its
 * payloadHash proves the bytes are intact, not who ran the verifier. A
 * `trusted-ci-oidc` claim is only accepted through `verifyTrustedReplay`,
 * which requires an external OIDC/JWS signature verifier, a clean-checkout
 * OIDC claim, and an exact match to the receipt's payload hash. No signing key
 * or CI credential ships in the repo; trusted replay is planned wiring that a
 * CI job can supply.
 */

export type AttestationLabel = "self-attested-local" | "trusted-ci-oidc";

export const ATTESTATION_LABEL_TEXT: Record<AttestationLabel, string> = {
  "self-attested-local": "self-attested local receipt (integrity only, not trusted)",
  "trusted-ci-oidc": "trusted CI/OIDC replay (externally verified signature + clean checkout)",
};

export const TRUSTED_REPLAY_KIND = "designproof-trusted-replay/v1" as const;

/** The exact statement a trusted CI/OIDC signer must sign for this receipt. */
export interface TrustedReplayStatement {
  kind: typeof TRUSTED_REPLAY_KIND;
  receiptPayloadHash: string;
  registrySha256: string;
  subjectCommit: string | null;
  issuedAt: string;
}

export function buildTrustedReplayStatement(receipt: ReceiptV1): TrustedReplayStatement {
  return {
    kind: TRUSTED_REPLAY_KIND,
    receiptPayloadHash: receipt.payloadHash,
    registrySha256: receipt.registry.sha256,
    subjectCommit: receipt.subject.commit ?? null,
    issuedAt: receipt.issuedAt,
  };
}

export interface TrustedOidcClaims {
  /** OIDC issuer URL/id, e.g. https://token.actions.githubusercontent.com */
  issuer: string;
  /** OIDC subject claim identifying the repository/workflow/ref. */
  subject: string;
  workflowRef: string;
  runId: string;
  /** Commit SHA the CI job checked out. */
  commit: string;
  /** CI job asserted the checkout was clean (no untracked/modified files). */
  cleanCheckout: boolean;
}

export interface TrustedSignature {
  /** JWS-style algorithm; `none` is rejected. */
  algorithm: string;
  keyId: string;
  /** Detached signature over the JCS-canonical statement (base64/base64url text). */
  value: string;
}

export interface TrustedReplayEvidence {
  statement: TrustedReplayStatement;
  oidc: TrustedOidcClaims;
  signature: TrustedSignature;
}

/** External verifier (CI OIDC JWKS / Sigstore / keyless) supplied by the environment. */
export type TrustedSignatureVerifier = (
  payload: string,
  signature: TrustedSignature,
) => Promise<boolean> | boolean;

export interface TrustedReplayIssue {
  code: string;
  message: string;
  path?: string;
}

export interface TrustedReplayResult {
  trusted: boolean;
  label: AttestationLabel;
  errors: TrustedReplayIssue[];
  statementPayload: string;
}

const ALLOWED_SIGNATURE_ALGORITHMS = new Set(["RS256", "PS256", "ES256", "ES384", "ES512", "EdDSA"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateEvidenceShape(evidence: unknown): string[] {
  if (!isRecord(evidence)) return ["evidence must be an object"];
  const errors: string[] = [];
  const statement = evidence.statement;
  if (!isRecord(statement)) errors.push("statement missing");
  else if (statement.kind !== TRUSTED_REPLAY_KIND) errors.push("statement.kind mismatch");
  const oidc = evidence.oidc;
  if (!isRecord(oidc)) errors.push("oidc claims missing");
  else {
    for (const field of ["issuer", "subject", "workflowRef", "runId", "commit"]) {
      if (typeof oidc[field] !== "string" || (oidc[field] as string).length === 0) errors.push(`oidc.${field} missing`);
    }
    if (oidc.cleanCheckout !== true) errors.push("oidc.cleanCheckout must be true");
  }
  const signature = evidence.signature;
  if (!isRecord(signature)) errors.push("signature missing");
  else {
    if (typeof signature.algorithm !== "string" || !ALLOWED_SIGNATURE_ALGORITHMS.has(signature.algorithm)) {
      errors.push("signature.algorithm unsupported");
    }
    if (typeof signature.keyId !== "string" || signature.keyId.length === 0) errors.push("signature.keyId missing");
    if (typeof signature.value !== "string" || signature.value.length === 0) errors.push("signature.value missing");
  }
  return errors;
}

/**
 * Verify a trusted CI/OIDC replay claim against a receipt + registry.
 *
 * Fails closed: without an external signature verifier the claim is never
 * trusted. The receipt itself is also re-verified (payload hash, registry pin,
 * phantom rules, verdict caps) before trust is granted.
 */
export async function verifyTrustedReplay(
  receipt: ReceiptV1,
  registry: RuleRegistry,
  evidence: unknown,
  verifySignature?: TrustedSignatureVerifier,
): Promise<TrustedReplayResult> {
  const errors: TrustedReplayIssue[] = [];
  const expectedStatement = buildTrustedReplayStatement(receipt);
  const statementPayload = canonicalizeJcs(expectedStatement);

  for (const message of validateEvidenceShape(evidence)) {
    errors.push({ code: "TRUSTED_EVIDENCE_INVALID", message, path: "evidence" });
  }
  if (errors.length > 0) {
    return { trusted: false, label: "self-attested-local", errors, statementPayload };
  }
  const parsed = evidence as TrustedReplayEvidence;

  if (canonicalizeJcs(parsed.statement) !== statementPayload) {
    errors.push({
      code: "TRUSTED_STATEMENT_MISMATCH",
      message: "replay statement does not match this receipt's payload hash / registry / commit / issuedAt",
      path: "statement",
    });
  }
  if (registry.registryId !== receipt.registry.registryId || hashRuleRegistry(registry) !== receipt.registry.sha256) {
    errors.push({
      code: "TRUSTED_REGISTRY_MISMATCH",
      message: "registry does not match the receipt registry pin",
      path: "registry",
    });
  }
  if (!receipt.subject.commit) {
    errors.push({
      code: "TRUSTED_COMMIT_MISSING",
      message: "receipt has no subject.commit; a trusted replay must bind to a commit",
      path: "subject.commit",
    });
  } else if (parsed.oidc.commit !== receipt.subject.commit) {
    errors.push({
      code: "TRUSTED_COMMIT_MISMATCH",
      message: `OIDC commit ${parsed.oidc.commit} does not match receipt commit ${receipt.subject.commit}`,
      path: "oidc.commit",
    });
  }
  if (receipt.subject.dirty) {
    errors.push({
      code: "TRUSTED_DIRTY_SUBJECT",
      message: "receipt subject was captured from a dirty working tree; trusted replay requires a clean checkout",
      path: "subject.dirty",
    });
  }
  if (receipt.environment.ci !== true) {
    errors.push({
      code: "TRUSTED_ENV_NOT_CI",
      message: "receipt environment.ci is false; trusted replay requires CI execution",
      path: "environment.ci",
    });
  } else if (!receipt.verifier.name || !receipt.verifier.version) {
    errors.push({ code: "TRUSTED_VERIFIER_MISSING", message: "verifier name/version required", path: "verifier" });
  }

  if (!verifySignature) {
    errors.push({
      code: "TRUSTED_VERIFIER_UNAVAILABLE",
      message:
        "no external signature verifier was supplied; a self-reported signature string cannot establish trust",
    });
  } else if (errors.length === 0) {
    let valid = false;
    try {
      valid = await verifySignature(statementPayload, parsed.signature);
    } catch (error) {
      errors.push({
        code: "TRUSTED_SIGNATURE_ERROR",
        message: `signature verifier threw: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
    if (!valid) {
      errors.push({
        code: "TRUSTED_SIGNATURE_INVALID",
        message: "external signature verifier rejected the replay statement",
        path: "signature",
      });
    }
  }

  const trusted = errors.length === 0;
  return {
    trusted,
    label: trusted ? "trusted-ci-oidc" : "self-attested-local",
    errors,
    statementPayload,
  };
}

/** Stable ID for a replay statement (useful in CI logs). */
export function trustedReplayStatementId(statement: TrustedReplayStatement): string {
  return sha256Hex(canonicalizeJcs(statement));
}

/** Human-readable trust label for any verification result. */
export function attestationLabel(trusted: boolean): AttestationLabel {
  return trusted ? "trusted-ci-oidc" : "self-attested-local";
}
