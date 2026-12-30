import { describe, expect, it } from "vitest";
import {
  ATTESTATION_LABEL_TEXT,
  buildTrustedReplayStatement,
  loadBundledRuleRegistry,
  sealReceipt,
  verifyReceipt,
  verifyTrustedReplay,
  type ReceiptV1,
} from "../src/index";
import { canonicalizeJcs } from "../src/jcs";

const registry = loadBundledRuleRegistry();

function baseReceipt(overrides: { ci?: boolean; dirty?: boolean } = {}): ReceiptV1 {
  return sealReceipt(
    {
      receiptId: "rcpt-trust-test",
      issuedAt: "2026-12-27T00:00:00.000Z",
      verifier: { name: "designproof", version: "0.1.0" },
      subject: { commit: "abc1234", dirty: overrides.dirty ?? false },
      environment: { node: "v22.0.0", os: "linux-arm64", ci: overrides.ci ?? true },
      gates: [
        {
          id: "probe.contrast",
          title: "Composited text contrast",
          required: true,
          tier: "VERIFIED_PROOF",
          status: "PASS",
        },
      ],
      findings: [],
      unverifiedGaps: [],
      artifacts: [],
    },
    registry,
  );
}

function evidenceFor(receipt: ReceiptV1) {
  return {
    statement: buildTrustedReplayStatement(receipt),
    oidc: {
      issuer: "https://token.actions.githubusercontent.com",
      subject: "repo:example/site:ref:refs/heads/main",
      workflowRef: "example/site/.github/workflows/designproof.yml@refs/heads/main",
      runId: "123456",
      commit: receipt.subject.commit!,
      cleanCheckout: true,
    },
    signature: { algorithm: "ES256", keyId: "kid-test", value: "c2lnbmF0dXJl" },
  };
}

describe("trusted CI/OIDC replay hook", () => {
  it("labels local receipts explicitly as self-attested local", () => {
    const local = baseReceipt({ ci: false });
    const result = verifyReceipt(local, registry);
    expect(result.ok).toBe(true);
    expect(result.trusted).toBe(false);
    expect(result.trustLabel).toBe("self-attested-local");
    expect(ATTESTATION_LABEL_TEXT["self-attested-local"]).toContain("self-attested local");
  });

  it("never grants trust without an external signature verifier", async () => {
    const receipt = baseReceipt();
    const result = await verifyTrustedReplay(receipt, registry, evidenceFor(receipt));
    expect(result.trusted).toBe(false);
    expect(result.label).toBe("self-attested-local");
    expect(result.errors.map((e) => e.code)).toContain("TRUSTED_VERIFIER_UNAVAILABLE");
  });

  it("grants trust only when the external verifier accepts the exact statement", async () => {
    const receipt = baseReceipt();
    const evidence = evidenceFor(receipt);
    const statement = canonicalizeJcs(evidence.statement);
    const ok = await verifyTrustedReplay(receipt, registry, evidence, (payload, signature) => {
      expect(payload).toBe(statement);
      expect(signature.keyId).toBe("kid-test");
      return true;
    });
    expect(ok.trusted).toBe(true);
    expect(ok.label).toBe("trusted-ci-oidc");

    const rejected = await verifyTrustedReplay(receipt, registry, evidence, () => false);
    expect(rejected.trusted).toBe(false);
    expect(rejected.errors.map((e) => e.code)).toContain("TRUSTED_SIGNATURE_INVALID");
  });

  it("requires CI execution, clean checkout and matching commit", async () => {
    const receipt = baseReceipt();
    const evidence = evidenceFor(receipt);
    const dirty = await verifyTrustedReplay(
      { ...receipt, subject: { ...receipt.subject, dirty: true } },
      registry,
      evidence,
      () => true,
    );
    expect(dirty.trusted).toBe(false);
    expect(dirty.errors.map((e) => e.code)).toContain("TRUSTED_DIRTY_SUBJECT");

    const localEnv = baseReceipt({ ci: false });
    const localResult = await verifyTrustedReplay(localEnv, registry, evidenceFor(localEnv), () => true);
    expect(localResult.trusted).toBe(false);
    expect(localResult.errors.map((e) => e.code)).toContain("TRUSTED_ENV_NOT_CI");

    const mismatch = { ...evidence, oidc: { ...evidence.oidc, commit: "deadbeef" } };
    const mismatchResult = await verifyTrustedReplay(receipt, registry, mismatch, () => true);
    expect(mismatchResult.trusted).toBe(false);
    expect(mismatchResult.errors.map((e) => e.code)).toContain("TRUSTED_COMMIT_MISMATCH");

    const statementMismatch = {
      ...evidence,
      statement: { ...evidence.statement, receiptPayloadHash: "f".repeat(64) },
    };
    const statementResult = await verifyTrustedReplay(receipt, registry, statementMismatch, () => true);
    expect(statementResult.trusted).toBe(false);
    expect(statementResult.errors.map((e) => e.code)).toContain("TRUSTED_STATEMENT_MISMATCH");
  });
});

describe("hardened meta-validator additions", () => {
  it("rejects artifact hash mismatches and duplicate ids", () => {
    const receipt = sealReceipt(
      {
        receiptId: "rcpt-artifact-test",
        issuedAt: "2026-12-27T00:00:00.000Z",
        verifier: { name: "designproof", version: "0.1.0" },
        environment: { node: "v22.0.0", os: "linux", ci: false },
        gates: [{ id: "probe.contrast", title: "Contrast", required: true, tier: "VERIFIED_PROOF", status: "PASS" }],
        findings: [],
        unverifiedGaps: [],
        artifacts: [
          { id: "shot-1", kind: "screenshot", path: "a.png", sha256: "a".repeat(64), bytes: 10 },
          { id: "shot-1", kind: "screenshot", path: "b.png", sha256: "b".repeat(64), bytes: 10 },
        ],
      },
      registry,
    );
    const duplicate = verifyReceipt(receipt, registry);
    expect(duplicate.ok).toBe(false);
    expect(duplicate.errors.map((e) => e.code)).toContain("DUPLICATE_ARTIFACT");

    const single = sealReceipt(
      {
        receiptId: "rcpt-artifact-test-2",
        issuedAt: "2026-12-27T00:00:00.000Z",
        verifier: { name: "designproof", version: "0.1.0" },
        environment: { node: "v22.0.0", os: "linux", ci: false },
        gates: [{ id: "probe.contrast", title: "Contrast", required: true, tier: "VERIFIED_PROOF", status: "PASS" }],
        findings: [],
        unverifiedGaps: [],
        artifacts: [{ id: "shot-1", kind: "screenshot", path: "a.png", sha256: "a".repeat(64), bytes: 10 }],
      },
      registry,
    );
    const mismatch = verifyReceipt(single, registry, { artifactHashes: { "shot-1": "c".repeat(64) } });
    expect(mismatch.ok).toBe(false);
    expect(mismatch.errors.map((e) => e.code)).toContain("ARTIFACT_HASH_MISMATCH");
    const missing = verifyReceipt(single, registry, { requireArtifactHashes: true });
    expect(missing.errors.map((e) => e.code)).toContain("ARTIFACT_HASH_MISSING");
  });

  it("caps a dirty working tree at PROVISIONAL with DIRTY_WORKTREE", () => {
    const dirty = sealReceipt(
      {
        receiptId: "rcpt-dirty-test",
        issuedAt: "2026-12-27T00:00:00.000Z",
        verifier: { name: "designproof", version: "0.1.0" },
        subject: { commit: "abc1234", dirty: true },
        environment: { node: "v22.0.0", os: "linux", ci: false },
        gates: [{ id: "probe.contrast", title: "Contrast", required: true, tier: "VERIFIED_PROOF", status: "PASS" }],
        findings: [],
        unverifiedGaps: [],
        artifacts: [],
      },
      registry,
    );
    const result = verifyReceipt(dirty, registry);
    expect(result.ok).toBe(true);
    expect(result.status).toBe("PROVISIONAL");
    expect(result.recomputed?.caps).toContain("DIRTY_WORKTREE");
  });

  it("treats any non-required not_run gate as an unverified gap, never PASS", () => {
    const skippedOptional = sealReceipt(
      {
        receiptId: "rcpt-optional-not-run",
        issuedAt: "2026-12-27T00:00:00.000Z",
        verifier: { name: "designproof", version: "0.1.0" },
        environment: { node: "v22.0.0", os: "linux", ci: false },
        gates: [
          { id: "probe.contrast", title: "Contrast", required: true, tier: "VERIFIED_PROOF", status: "PASS" },
          { id: "probe.popover-origin", title: "Popover origin", required: false, tier: "VERIFIED_PROOF", status: "SKIPPED_UNVERIFIED" },
        ],
        findings: [],
        unverifiedGaps: [{ gateId: "probe.popover-origin", area: "popover-origin", reason: "no popover trigger" }],
        artifacts: [],
      },
      registry,
    );
    const result = verifyReceipt(skippedOptional, registry);
    expect(result.ok).toBe(true);
    expect(result.status).toBe("PROVISIONAL");
    expect(result.recomputed?.caps).toContain("OPTIONAL_GATE_NOT_RUN");

    const noGap = sealReceipt(
      {
        receiptId: "rcpt-optional-not-run-nogap",
        issuedAt: "2026-12-27T00:00:00.000Z",
        verifier: { name: "designproof", version: "0.1.0" },
        environment: { node: "v22.0.0", os: "linux", ci: false },
        gates: [{ id: "probe.popover-origin", title: "Popover origin", required: false, tier: "VERIFIED_PROOF", status: "SKIPPED_UNVERIFIED" }],
        findings: [],
        unverifiedGaps: [],
        artifacts: [],
      },
      registry,
    );
    const rejected = verifyReceipt(noGap, registry);
    expect(rejected.ok).toBe(false);
    expect(rejected.errors.map((e) => e.code)).toContain("MISSING_UNVERIFIED_GAP");
  });
});
