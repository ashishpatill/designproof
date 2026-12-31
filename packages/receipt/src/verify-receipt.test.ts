import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ReceiptV1 as ReceiptV1Type, RuleRegistry } from "@designproof/schema";
import {
  canonicalSha256,
  hashRuleRegistry,
  parseRuleRegistry,
  rehashReceiptPayload,
  sealReceipt,
  unsignedReceipt,
  verifyReceipt,
  type ReceiptDraft,
} from "../src/index";

const readFixture = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8")) as T;

const registry = readFixture<unknown>("registry.fixture.json") as RuleRegistry;
const sampleReceipt = readFixture<unknown>("sample-receipt.json") as ReceiptV1Type;

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const codes = (result: { errors: { code: string }[] }) => result.errors.map((e) => e.code);

function makeDraft(overrides: Partial<ReceiptDraft> = {}): ReceiptDraft {
  return {
    receiptId: "rcpt-test-001",
    issuedAt: "2026-12-27T00:00:00.000Z",
    verifier: { name: "designproof-receipt-skeleton", version: "0.1.0" },
    environment: { node: ">=20", os: "linux", ci: false },
    gates: [{ id: "contrast", required: true, tier: "VERIFIED_PROOF", status: "PASS" }],
    findings: [],
    unverifiedGaps: [],
    artifacts: [],
    ...overrides,
  };
}

describe("receipt fixture + registry skeleton", () => {
  it("ships the pinned Phase 1 product registry with admitted rules and fixture admission evidence", () => {
    const pinned = readFixture<unknown>("../registry/rules.v1.json");
    const parsed = parseRuleRegistry(pinned);
    expect(parsed.registryId).toBe("designproof-rules");
    expect(parsed.registryVersion).toBe("1.0.0");
    expect(parsed.rules.length).toBe(23);
    for (const rule of parsed.rules) {
      expect(rule.status).toBe("admitted");
      expect(rule.admission.positives.length).toBeGreaterThanOrEqual(2);
      expect(rule.admission.decoys.length).toBeGreaterThanOrEqual(1);
    }
    expect(hashRuleRegistry(parsed)).toMatch(/^[a-f0-9]{64}$/);
  });

  it("passes the committed sample receipt fixture as self-attested", () => {
    const result = verifyReceipt(sampleReceipt, registry);
    expect(result.ok).toBe(true);
    expect(result.status).toBe("PASS");
    expect(result.errors).toEqual([]);
    expect(result.trusted).toBe(false);
    expect(result.attestation).toBe("self-attested");
    expect(result.recomputed?.caps).toEqual(["SELF_ATTESTED_LOCAL_ONLY"]);
    expect(result.recomputed?.counts).toEqual({ verified: 1, provisional: 0, taste: 1 });
  });

  it("never reports a local receipt as trusted, even when verification passes", () => {
    expect(verifyReceipt(sampleReceipt, registry).trusted).toBe(false);
  });
});

describe("tamper rejection", () => {
  it("rejects a modified payload (hash mismatch)", () => {
    const tampered = clone(sampleReceipt);
    tampered.findings[0]!.locator = "route:/elsewhere";
    const result = verifyReceipt(tampered, registry);
    expect(result.ok).toBe(false);
    expect(result.status).toBe("INVALID");
    expect(codes(result)).toContain("PAYLOAD_HASH_MISMATCH");
  });

  it("rejects a phantom rule even when the attacker recomputes a valid self-hash", () => {
    const sealed = sealReceipt(
      makeDraft({
        findings: [
          {
            ruleId: "DP-PHANTOM-999",
            tier: "VERIFIED_PROOF",
            severity: "P0",
            outcome: "fail",
            locator: "route:/",
            predicate: "always true",
          },
        ],
      }),
      registry,
    );
    expect(sealed.payloadHash).toMatch(/^[a-f0-9]{64}$/);
    const result = verifyReceipt(sealed, registry);
    expect(result.ok).toBe(false);
    expect(codes(result)).toContain("PHANTOM_RULE");
    expect(codes(result)).not.toContain("PAYLOAD_HASH_MISMATCH");
  });

  it("rejects a downgraded severity even after re-hashing the payload", () => {
    // Registry says DP-CONTRAST-001 is P0; attacker rewrites it to P1 and re-seals the hash.
    const tampered = clone(sampleReceipt);
    tampered.findings[0]!.severity = "P1";
    const rehashed = rehashReceiptPayload(tampered);
    expect(rehashed.payloadHash).not.toBe(sampleReceipt.payloadHash);
    const result = verifyReceipt(rehashed, registry);
    expect(result.ok).toBe(false);
    expect(codes(result)).toContain("SEVERITY_MISMATCH");
    expect(codes(result)).not.toContain("PAYLOAD_HASH_MISMATCH");
  });

  it("rejects a tier downgrade from VERIFIED_PROOF to TASTE_JUDGMENT", () => {
    const sealed = sealReceipt(
      makeDraft({
        findings: [
          {
            ruleId: "DP-CONTRAST-001",
            tier: "TASTE_JUDGMENT",
            severity: "P0",
            outcome: "fail",
            locator: "route:/hero",
            predicate: "composited contrast < 4.5",
          },
        ],
      }),
      registry,
    );
    const result = verifyReceipt(sealed, registry);
    expect(result.ok).toBe(false);
    expect(codes(result)).toContain("TIER_MISMATCH");
  });

  it("rejects a receipt sealed against a tampered registry (hash/version pin)", () => {
    const tamperedRegistry = clone(registry);
    tamperedRegistry.rules[0]!.title = "Edited rule title";
    const hashResult = verifyReceipt(sampleReceipt, tamperedRegistry);
    expect(hashResult.ok).toBe(false);
    expect(codes(hashResult)).toContain("REGISTRY_HASH_MISMATCH");

    const versionTamper = clone(sampleReceipt);
    versionTamper.registry.registryVersion = "9.9.9";
    const rehashed = rehashReceiptPayload(versionTamper);
    const versionResult = verifyReceipt(rehashed, registry);
    expect(versionResult.ok).toBe(false);
    expect(codes(versionResult)).toContain("REGISTRY_VERSION_MISMATCH");
  });

  it("rejects mismatched tier counts and unknown extra fields", () => {
    const countTamper = clone(sampleReceipt);
    countTamper.counts.verified = 2;
    const countResult = verifyReceipt(rehashReceiptPayload(countTamper), registry);
    expect(codes(countResult)).toContain("COUNT_MISMATCH");

    const extraField = { ...clone(sampleReceipt), injected: true };
    const extraResult = verifyReceipt(extraField, registry);
    expect(extraResult.ok).toBe(false);
    expect(extraResult.status).toBe("INVALID");
    expect(codes(extraResult)).toContain("SCHEMA_INVALID");

    const badAttestation = { ...clone(sampleReceipt), attestation: "trusted" };
    expect(codes(verifyReceipt(badAttestation, registry))).toContain("SCHEMA_INVALID");
  });

  it("rejects bad artifact hashes at the schema boundary", () => {
    const tampered = clone(sampleReceipt);
    tampered.artifacts[0]!.sha256 = "not-a-sha256";
    const result = verifyReceipt(rehashReceiptPayload(tampered), registry);
    expect(result.ok).toBe(false);
    expect(result.status).toBe("INVALID");
    expect(codes(result)).toContain("SCHEMA_INVALID");
  });
});

describe("epistemic separation + verdict caps", () => {
  it("fails on a verified P0 finding and reports VERIFIED_FAILURE", () => {
    const sealed = sealReceipt(
      makeDraft({
        findings: [
          {
            ruleId: "DP-CONTRAST-001",
            tier: "VERIFIED_PROOF",
            severity: "P0",
            outcome: "fail",
            locator: "route:/pricing h2",
            predicate: "composited contrast 2.8:1 < 4.5:1",
          },
        ],
      }),
      registry,
    );
    const result = verifyReceipt(sealed, registry);
    expect(result.ok).toBe(true);
    expect(result.status).toBe("FAIL");
    expect(result.recomputed?.caps).toContain("VERIFIED_FAILURE");
    expect(result.recomputed?.caps).toContain("SELF_ATTESTED_LOCAL_ONLY");
  });

  it("caps at PROVISIONAL when a required gate is SKIPPED_UNVERIFIED and demands a gap", () => {
    const skipped = makeDraft({
      gates: [{ id: "contrast", required: true, tier: "VERIFIED_PROOF", status: "SKIPPED_UNVERIFIED" }],
    });

    const withoutGap = sealReceipt(skipped, registry);
    expect(withoutGap.verdict.status).toBe("PROVISIONAL");
    const missingGapResult = verifyReceipt(withoutGap, registry);
    expect(missingGapResult.ok).toBe(false);
    expect(codes(missingGapResult)).toContain("MISSING_UNVERIFIED_GAP");

    const withGap = sealReceipt(
      {
        ...skipped,
        unverifiedGaps: [{ gateId: "contrast", area: "contrast", reason: "Probe did not run." }],
      },
      registry,
    );
    const gapResult = verifyReceipt(withGap, registry);
    expect(gapResult.ok).toBe(true);
    expect(gapResult.status).toBe("PROVISIONAL");
    expect(gapResult.recomputed?.caps).toContain("REQUIRED_GATE_NOT_RUN");

    // Forging PASS over a required not-run gate is a cap violation.
    const forged = clone(withGap);
    forged.verdict.status = "PASS";
    const forgedResult = verifyReceipt(rehashReceiptPayload(forged), registry);
    expect(forgedResult.ok).toBe(false);
    expect(codes(forgedResult)).toContain("VERDICT_CAP_VIOLATION");
    expect(codes(forgedResult)).toContain("VERDICT_CONTRADICTION");
  });

  it("keeps TASTE_JUDGMENT advisory: a failing taste rule never fails or passes a gate", () => {
    const withTasteFail = sealReceipt(
      makeDraft({
        findings: [
          {
            ruleId: "DP-TASTE-003",
            tier: "TASTE_JUDGMENT",
            severity: "ADVISORY",
            outcome: "fail",
            locator: "route:/hero",
            predicate: "warmth below user preference",
          },
        ],
      }),
      registry,
    );
    const result = verifyReceipt(withTasteFail, registry);
    expect(result.ok).toBe(true);
    expect(result.status).toBe("PASS");
    expect(result.recomputed?.counts).toEqual({ verified: 0, provisional: 0, taste: 1 });

    const tasteOnly = sealReceipt(
      makeDraft({
        gates: [],
        findings: [
          {
            ruleId: "DP-TASTE-003",
            tier: "TASTE_JUDGMENT",
            severity: "ADVISORY",
            outcome: "fail",
            locator: "route:/hero",
            predicate: "warmth below user preference",
          },
        ],
      }),
      registry,
    );
    expect(tasteOnly.verdict.status).toBe("PROVISIONAL");
    expect(tasteOnly.verdict.caps).toContain("NO_VERIFIED_EVIDENCE");
  });

  it("caps at PROVISIONAL when a provisional estimate is present", () => {
    const provisional = sealReceipt(
      makeDraft({
        findings: [
          {
            ruleId: "DP-PERF-004",
            tier: "PROVISIONAL_ESTIMATE",
            severity: "P2",
            outcome: "fail",
            locator: "route:/",
            predicate: "estimated LCP 3.1s > 2.5s",
          },
        ],
      }),
      registry,
    );
    const result = verifyReceipt(provisional, registry);
    expect(result.ok).toBe(true);
    expect(result.status).toBe("PROVISIONAL");
    expect(result.recomputed?.caps).toContain("PROVISIONAL_EVIDENCE");
    expect(result.recomputed?.counts).toEqual({ verified: 0, provisional: 1, taste: 0 });
  });
});
