import {
  ReceiptV1,
  type ReceiptCounts,
  type ReceiptV1 as ReceiptV1Type,
  type ReceiptVerdictStatus,
  type VerdictCap,
} from "@designproof/schema";
import { canonicalSha256 } from "./jcs";
import {
  computeReceiptVerdict,
  hashReceiptPayload,
  unsignedReceipt,
} from "./receipt";
import { findRegistryRule, hashRuleRegistry, parseRuleRegistry } from "./registry";

export interface ReceiptVerificationIssue {
  code: string;
  message: string;
  path?: string;
}

export interface ReceiptVerifyOptions {
  /** Observed sha256 for each artifact, keyed by artifact id or path. */
  artifactHashes?: Record<string, string>;
  /** When true, every artifact must have an observed hash entry. */
  requireArtifactHashes?: boolean;
}

export interface ReceiptVerificationResult {
  ok: boolean;
  status: ReceiptVerdictStatus | "INVALID";
  /** Local receipts are self-attested; verifyReceipt never grants trusted proof. */
  trusted: false;
  attestation: "self-attested" | null;
  /** Explicit label distinguishing local self-attestation from trusted CI/OIDC replay. */
  trustLabel: "self-attested-local" | null;
  errors: ReceiptVerificationIssue[];
  recomputed: {
    status: ReceiptVerdictStatus;
    caps: VerdictCap[];
    counts: ReceiptCounts;
    payloadHash: string;
  } | null;
}

function sameSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(b);
  return a.every((item) => set.has(item));
}

const STATUS_RANK: Record<string, number> = { FAIL: 0, PROVISIONAL: 1, PASS: 2 };

function schemaIssue(prefix: string, issues: readonly { path: (string | number)[]; message: string }[]): ReceiptVerificationIssue[] {
  return issues.map((issue) => ({
    code: "SCHEMA_INVALID",
    message: `${prefix}: ${issue.message}`,
    path: `${prefix}${issue.path.length ? `.${issue.path.join(".")}` : ""}`,
  }));
}

/**
 * Verify a Receipt v1 against a pinned rule registry.
 *
 * HONESTY: this is a local integrity + consistency check. Passing verification
 * means the payload hash matches and the receipt agrees with the pinned
 * registry; it does NOT make the receipt trusted. Trusted proof requires
 * clean-checkout re-execution in CI plus signing with a key the coding agent
 * cannot access (planned; not implemented in Phase 0).
 */
export function verifyReceipt(
  receiptInput: unknown,
  registryInput: unknown,
  options: ReceiptVerifyOptions = {},
): ReceiptVerificationResult {
  const errors: ReceiptVerificationIssue[] = [];

  const receiptParsed = ReceiptV1.safeParse(receiptInput);
  const registryParsed = parseRegistrySafe(registryInput);

  if (!registryParsed.success) {
    errors.push(...schemaIssue("registry", registryParsed.error.issues));
  }
  if (!receiptParsed.success) {
    errors.push(...schemaIssue("receipt", receiptParsed.error.issues));
  }

  if (!receiptParsed.success || !registryParsed.success) {
    return {
      ok: false,
      status: "INVALID",
      trusted: false,
      attestation: receiptParsed.success ? receiptParsed.data.attestation : null,
      trustLabel: receiptParsed.success ? "self-attested-local" : null,
      errors,
      recomputed: null,
    };
  }

  const receipt = receiptParsed.data;
  const registry = registryParsed.data;

  // ── Registry pin (version + JCS hash) ───────────────────────────────────
  if (receipt.registry.registryId !== registry.registryId) {
    errors.push({
      code: "REGISTRY_ID_MISMATCH",
      message: `receipt pins registry ${receipt.registry.registryId}, got ${registry.registryId}`,
      path: "registry.registryId",
    });
  }
  if (receipt.registry.registryVersion !== registry.registryVersion) {
    errors.push({
      code: "REGISTRY_VERSION_MISMATCH",
      message: `receipt pins registry version ${receipt.registry.registryVersion}, got ${registry.registryVersion}`,
      path: "registry.registryVersion",
    });
  }
  const registryHash = hashRuleRegistry(registry);
  if (receipt.registry.sha256 !== registryHash) {
    errors.push({
      code: "REGISTRY_HASH_MISMATCH",
      message: "pinned registry hash does not match the supplied registry",
      path: "registry.sha256",
    });
  }

  // ── Payload self-hash (tamper check) ────────────────────────────────────
  const recomputedPayloadHash = canonicalSha256(unsignedReceipt(receipt));
  if (receipt.payloadHash !== recomputedPayloadHash) {
    errors.push({
      code: "PAYLOAD_HASH_MISMATCH",
      message: "receipt payload was modified after it was sealed (payloadHash mismatch)",
      path: "payloadHash",
    });
  }

  // ── Duplicate ids (gates, artifacts) ────────────────────────────────────
  const seenGateIds = new Set<string>();
  receipt.gates.forEach((gate, index) => {
    if (seenGateIds.has(gate.id)) {
      errors.push({
        code: "DUPLICATE_GATE",
        message: `gate id ${gate.id} appears more than once`,
        path: `gates.${index}.id`,
      });
    }
    seenGateIds.add(gate.id);
  });
  const seenArtifactIds = new Set<string>();
  receipt.artifacts.forEach((artifact, index) => {
    if (seenArtifactIds.has(artifact.id)) {
      errors.push({
        code: "DUPLICATE_ARTIFACT",
        message: `artifact id ${artifact.id} appears more than once`,
        path: `artifacts.${index}.id`,
      });
    }
    seenArtifactIds.add(artifact.id);
  });

  // ── Artifact hashes vs observed values (optional, no browser needed) ────
  for (const [index, artifact] of receipt.artifacts.entries()) {
    const observed = options.artifactHashes?.[artifact.id] ?? options.artifactHashes?.[artifact.path];
    if (observed === undefined) {
      if (options.requireArtifactHashes) {
        errors.push({
          code: "ARTIFACT_HASH_MISSING",
          message: `no observed hash supplied for artifact ${artifact.id} (${artifact.path})`,
          path: `artifacts.${index}.sha256`,
        });
      }
      continue;
    }
    if (observed !== artifact.sha256) {
      errors.push({
        code: "ARTIFACT_HASH_MISMATCH",
        message: `artifact ${artifact.id} sha256 does not match the observed artifact`,
        path: `artifacts.${index}.sha256`,
      });
    }
  }

  // ── Findings vs pinned registry (phantom rule, severity, tier) ──────────
  receipt.findings.forEach((finding, index) => {
    const rule = findRegistryRule(registry, finding.ruleId);
    if (!rule) {
      errors.push({
        code: "PHANTOM_RULE",
        message: `finding references rule ${finding.ruleId} which is not in the pinned registry`,
        path: `findings.${index}.ruleId`,
      });
      return;
    }
    if (finding.severity !== rule.severity) {
      errors.push({
        code: "SEVERITY_MISMATCH",
        message: `finding ${finding.ruleId} claims ${finding.severity} but the pinned registry entry is ${rule.severity}`,
        path: `findings.${index}.severity`,
      });
    }
    if (finding.tier !== rule.tier) {
      errors.push({
        code: "TIER_MISMATCH",
        message: `finding ${finding.ruleId} claims ${finding.tier} but the pinned registry entry is ${rule.tier}`,
        path: `findings.${index}.tier`,
      });
    }
  });

  // ── Gate isolation + unverified gaps ────────────────────────────────────
  receipt.gates.forEach((gate, index) => {
    if (gate.tier === "TASTE_JUDGMENT" && gate.required) {
      errors.push({
        code: "TASTE_GATE_REQUIRED",
        message: `taste gate ${gate.id} must be optional; taste never gates proof`,
        path: `gates.${index}.required`,
      });
    }
    if (gate.tier === "TASTE_JUDGMENT" && gate.status === "FAIL") {
      errors.push({
        code: "TASTE_GATE_FAIL",
        message: `taste gate ${gate.id} cannot report FAIL; taste judgments are advisory`,
        path: `gates.${index}.status`,
      });
    }
    if (
      gate.tier !== "TASTE_JUDGMENT" &&
      gate.status === "SKIPPED_UNVERIFIED" &&
      !receipt.unverifiedGaps.some((gap) => gap.gateId === gate.id)
    ) {
      errors.push({
        code: "MISSING_UNVERIFIED_GAP",
        message: `${gate.required ? "required" : "optional"} gate ${gate.id} is SKIPPED_UNVERIFIED but has no unverifiedGaps entry`,
        path: `gates.${index}.status`,
      });
    }
  });

  // ── Recomputed counts / verdict / caps ───────────────────────────────────
  const computed = computeReceiptVerdict(receipt.gates, receipt.findings, {
    dirty: receipt.subject.dirty === true,
  });

  if (
    receipt.counts.verified !== computed.counts.verified ||
    receipt.counts.provisional !== computed.counts.provisional ||
    receipt.counts.taste !== computed.counts.taste
  ) {
    errors.push({
      code: "COUNT_MISMATCH",
      message: "receipt tier counts do not match its findings",
      path: "counts",
    });
  }

  if (receipt.verdict.status !== computed.status) {
    errors.push({
      code: "VERDICT_CONTRADICTION",
      message: `receipt claims ${receipt.verdict.status} but the gates/findings compute to ${computed.status}`,
      path: "verdict.status",
    });
    const claimed = STATUS_RANK[receipt.verdict.status] ?? 99;
    const allowed = STATUS_RANK[computed.status] ?? 99;
    if (claimed > allowed) {
      errors.push({
        code: "VERDICT_CAP_VIOLATION",
        message: `claimed verdict ${receipt.verdict.status} exceeds the cap ${computed.status}`,
        path: "verdict.status",
      });
    }
  }

  if (!sameSet(receipt.verdict.caps, computed.caps)) {
    errors.push({
      code: "VERDICT_CAPS_MISMATCH",
      message: `receipt caps [${receipt.verdict.caps.join(", ")}] do not match computed caps [${computed.caps.join(", ")}]`,
      path: "verdict.caps",
    });
  }

  return {
    ok: errors.length === 0,
    status: errors.length === 0 ? computed.status : "INVALID",
    trusted: false,
    attestation: receipt.attestation,
    trustLabel: "self-attested-local",
    errors,
    recomputed: {
      status: computed.status,
      caps: computed.caps,
      counts: computed.counts,
      payloadHash: recomputedPayloadHash,
    },
  };
}

function parseRegistrySafe(input: unknown) {
  try {
    return { success: true as const, data: parseRuleRegistry(input) };
  } catch (error) {
    if (error && typeof error === "object" && "issues" in error) {
      return {
        success: false as const,
        error: error as { issues: { path: (string | number)[]; message: string }[] },
      };
    }
    return {
      success: false as const,
      error: { issues: [{ path: [] as (string | number)[], message: String(error) }] },
    };
  }
}

/** Recompute and overwrite only the payload hash (test helper for tamper cases). */
export function rehashReceiptPayload(receipt: ReceiptV1Type): ReceiptV1Type {
  const unsigned = unsignedReceipt(receipt);
  return { ...unsigned, payloadHash: hashReceiptPayload(unsigned) };
}
