import { describe, expect, it } from "vitest";
import { canonicalizeJcs, sealReceipt, verifyReceipt } from "@designproof/receipt";
import { loadBundledRuleRegistry } from "@designproof/receipt";
import type { HumanReviewRecord, ReceiptV1 } from "@designproof/schema";
import {
  DEFAULT_TRUST_POLICY,
  DSSE_PAYLOAD_TYPE,
  PR_COMMENT_MARKER,
  badgeDataUri,
  badgeMarkdown,
  badgeStatusFor,
  buildDsseEnvelope,
  buildOidcClaims,
  buildVerifyPageData,
  checkStaleness,
  createEd25519Verifier,
  generateEd25519KeyPair,
  hashContractDiff,
  keyIdFromPublicKey,
  privateKeyMatchesPublic,
  publicKeyFromPrivate,
  renderBadgeSvg,
  renderPrComment,
  signBytesEd25519,
  signTrustedReplay,
  validateHumanReview,
  verifyBytesEd25519,
  verifyDsseEnvelope,
  verifyTrustedReceipt,
  verifyWithKeylessHook,
} from "./index";

const registry = loadBundledRuleRegistry();
const AT = "2026-12-27T23:00:00.000Z";
const COMMIT = "0123456789abcdef0123456789abcdef01234567";

function makeReceipt(overrides: { commit?: string; dirty?: boolean; ci?: boolean } = {}): ReceiptV1 {
  return sealReceipt(
    {
      receiptId: "trust-test-receipt",
      issuedAt: AT,
      verifier: { name: "test-verifier", version: "0.1.0" },
      subject: {
        commit: overrides.commit ?? COMMIT,
        contractHash: "a".repeat(64),
        bundleHash: "b".repeat(64),
        dirty: overrides.dirty ?? false,
      },
      environment: { node: process.version, os: "linux-arm64", ci: overrides.ci ?? true },
      gates: [
        { id: "gate.scan", title: "Scan", required: true, tier: "VERIFIED_PROOF", status: "PASS" },
      ],
      findings: [],
      artifacts: [],
    },
    registry,
  );
}

const key = generateEd25519KeyPair();
const claims = buildOidcClaims({
  issuer: "https://token.actions.githubusercontent.com",
  repository: "owner/repo",
  workflowRef: "refs/heads/main",
  runId: "42",
  commit: COMMIT,
  cleanCheckout: true,
});

describe("Ed25519 keys", () => {
  it("signs and verifies bytes, detects tampering, derives matching keys", () => {
    const sig = signBytesEd25519("payload", key.privateKeyPem);
    expect(verifyBytesEd25519("payload", sig, key.publicKeyPem)).toBe(true);
    expect(verifyBytesEd25519("payload!", sig, key.publicKeyPem)).toBe(false);
    expect(keyIdFromPublicKey(key.publicKeyPem)).toBe(key.keyId);
    expect(publicKeyFromPrivate(key.privateKeyPem)).toBe(key.publicKeyPem);
    expect(privateKeyMatchesPublic(key.privateKeyPem, key.publicKeyPem)).toBe(true);
    const other = generateEd25519KeyPair();
    expect(key.keyId).not.toBe(other.keyId);
    expect(privateKeyMatchesPublic(other.privateKeyPem, key.publicKeyPem)).toBe(false);
  });
});

describe("trusted replay verification", () => {
  it("trusts a valid Ed25519 + OIDC signed replay and rejects tampering", async () => {
    const receipt = makeReceipt();
    const evidence = signTrustedReplay(receipt, claims, key.privateKeyPem, key.keyId);
    const trusted = await verifyTrustedReceipt({
      receipt,
      registry,
      evidence,
      publicKeys: { [key.keyId]: key.publicKeyPem },
      at: AT,
    });
    expect(trusted.receiptValid).toBe(true);
    expect(trusted.trusted).toBe(true);
    expect(trusted.label).toBe("trusted-ci-oidc");
    expect(trusted.report).toBe("PASS");

    // Tampered statement -> signature/statement mismatch.
    const tampered = JSON.parse(JSON.stringify(evidence));
    tampered.statement.subjectCommit = "f".repeat(40);
    const bad = await verifyTrustedReceipt({ receipt, registry, evidence: tampered, publicKeys: key.publicKeyPem, at: AT });
    expect(bad.trusted).toBe(false);
    expect(bad.errors.map((e) => e.code)).toContain("TRUSTED_STATEMENT_MISMATCH");

    // Wrong key -> invalid signature.
    const other = generateEd25519KeyPair();
    const wrongKey = await verifyTrustedReceipt({
      receipt,
      registry,
      evidence: signTrustedReplay(receipt, claims, other.privateKeyPem, other.keyId),
      publicKeys: { [other.keyId]: key.publicKeyPem },
      at: AT,
    });
    expect(wrongKey.trusted).toBe(false);

    // No evidence -> valid receipt but self-attested, no errors.
    const selfAttested = await verifyTrustedReceipt({ receipt, registry, at: AT });
    expect(selfAttested.receiptValid).toBe(true);
    expect(selfAttested.trusted).toBe(false);
    expect(selfAttested.errors).toEqual([]);
    expect(selfAttested.label).toBe("self-attested-local");
  });

  it("rejects wrong commit, dirty subject, non-CI env, disallowed issuer, expired receipt, key not in policy", async () => {
    const receipt = makeReceipt();
    const wrongCommit = signTrustedReplay(receipt, { ...claims, commit: "9".repeat(40) }, key.privateKeyPem, key.keyId);
    const wrongCommitRes = await verifyTrustedReceipt({ receipt, registry, evidence: wrongCommit, publicKeys: { [key.keyId]: key.publicKeyPem }, at: AT });
    expect(wrongCommitRes.errors.map((e) => e.code)).toContain("TRUSTED_COMMIT_MISMATCH");

    const dirty = makeReceipt({ dirty: true });
    const dirtyRes = await verifyTrustedReceipt({
      receipt: dirty,
      registry,
      evidence: signTrustedReplay(dirty, claims, key.privateKeyPem, key.keyId),
      publicKeys: { [key.keyId]: key.publicKeyPem },
      at: AT,
    });
    expect(dirtyRes.errors.map((e) => e.code)).toContain("TRUSTED_DIRTY_SUBJECT");

    const nonCi = makeReceipt({ ci: false });
    const nonCiRes = await verifyTrustedReceipt({
      receipt: nonCi,
      registry,
      evidence: signTrustedReplay(nonCi, claims, key.privateKeyPem, key.keyId),
      publicKeys: { [key.keyId]: key.publicKeyPem },
      at: AT,
    });
    expect(nonCiRes.errors.map((e) => e.code)).toContain("TRUSTED_ENV_NOT_CI");

    const badIssuerClaims = { ...claims, issuer: "https://evil.example" };
    const issuerRes = await verifyTrustedReceipt({
      receipt,
      registry,
      evidence: signTrustedReplay(receipt, badIssuerClaims, key.privateKeyPem, key.keyId),
      publicKeys: { [key.keyId]: key.publicKeyPem },
      at: AT,
    });
    expect(issuerRes.errors.map((e) => e.code)).toContain("TRUSTED_ISSUER_NOT_ALLOWED");

    const expiredRes = await verifyTrustedReceipt({
      receipt,
      registry,
      evidence: signTrustedReplay(receipt, claims, key.privateKeyPem, key.keyId),
      publicKeys: { [key.keyId]: key.publicKeyPem },
      at: "2027-02-01T00:00:00.000Z",
    });
    expect(expiredRes.errors.map((e) => e.code)).toContain("TRUSTED_RECEIPT_EXPIRED");

    const keyPolicyRes = await verifyTrustedReceipt({
      receipt,
      registry,
      evidence: signTrustedReplay(receipt, claims, key.privateKeyPem, key.keyId),
      publicKeys: { [key.keyId]: key.publicKeyPem },
      policy: { ...DEFAULT_TRUST_POLICY, trustedKeyIds: ["ed25519:someone-else"] },
      at: AT,
    });
    expect(keyPolicyRes.errors.map((e) => e.code)).toContain("TRUSTED_KEY_NOT_ALLOWED");

    const cleanCheckoutClaims = { ...claims, cleanCheckout: false };
    const cleanRes = await verifyTrustedReceipt({
      receipt,
      registry,
      evidence: signTrustedReplay(receipt, cleanCheckoutClaims, key.privateKeyPem, key.keyId),
      publicKeys: { [key.keyId]: key.publicKeyPem },
      at: AT,
    });
    expect(cleanRes.errors.map((e) => e.code)).toContain("TRUSTED_CLEAN_CHECKOUT_REQUIRED");
  });

  it("fails closed without a verifier and verifies via the exported Ed25519 verifier adapter", async () => {
    const receipt = makeReceipt();
    const evidence = signTrustedReplay(receipt, claims, key.privateKeyPem, key.keyId);
    const noKey = await verifyTrustedReceipt({ receipt, registry, evidence, at: AT });
    expect(noKey.trusted).toBe(false);
    expect(noKey.errors.map((e) => e.code)).toContain("TRUSTED_VERIFIER_UNAVAILABLE");

    const verifier = createEd25519Verifier({ [key.keyId]: key.publicKeyPem });
    const statementPayload = canonicalizeJcs(evidence.statement);
    expect(await verifier(statementPayload, evidence.signature)).toBe(true);
    expect(await verifier(statementPayload, { ...evidence.signature, value: "A".repeat(86) })).toBe(false);
  });
});

describe("DSSE + Sigstore-style keyless hooks", () => {
  it("verifies a DSSE envelope, rejects tampered payloads, requires an external hook", async () => {
    const statement = { kind: "designproof-trusted-replay/v1", commit: COMMIT };
    const envelope = buildDsseEnvelope(statement, key.privateKeyPem, key.keyId);
    expect(envelope.payloadType).toBe(DSSE_PAYLOAD_TYPE);
    const verified = verifyDsseEnvelope(envelope, { [key.keyId]: key.publicKeyPem });
    expect(verified.ok).toBe(true);
    expect(verified.keyId).toBe(key.keyId);
    const tampered = { ...envelope, payload: Buffer.from(canonicalizeJcs({ ...statement, commit: "f".repeat(40) })).toString("base64") };
    expect(verifyDsseEnvelope(tampered, { [key.keyId]: key.publicKeyPem }).ok).toBe(false);
    expect(verifyDsseEnvelope(envelope, { "ed25519:unknown": key.publicKeyPem }).ok).toBe(false);

    const noHook = await verifyWithKeylessHook(envelope, null);
    expect(noHook.verified).toBe(false);
    expect(noHook.reason).toBe("external-verifier-required");
    const rejectedHook = await verifyWithKeylessHook(envelope, { kind: "oidc-jwks", verify: () => ({ verified: false, reason: "bad-token" }) });
    expect(rejectedHook.verified).toBe(false);
    const badIssuerHook = await verifyWithKeylessHook(envelope, { kind: "sigstore-keyless", verify: () => ({ verified: true, issuer: "https://evil.example" }) });
    expect(badIssuerHook.verified).toBe(false);
    expect(badIssuerHook.reason).toBe("issuer-not-allowed");
    const goodHook = await verifyWithKeylessHook(envelope, {
      kind: "sigstore-keyless",
      verify: () => ({ verified: true, issuer: "https://token.actions.githubusercontent.com", identity: "repo:owner/repo" }),
    });
    expect(goodHook.verified).toBe(true);
  });
});

describe("staleness", () => {
  it("is current when commit/contract/registry match and flags changes/expiry", () => {
    const receipt = makeReceipt();
    const current = { commit: COMMIT, contractSha256: "a".repeat(64), bundleSha256: "b".repeat(64), registrySha256: receipt.registry.sha256 };
    expect(checkStaleness(receipt, current, { at: AT, maxAgeHours: 24 }).stale).toBe(false);
    expect(checkStaleness(receipt, { ...current, commit: "1".repeat(40) }, { at: AT }).reasons).toContain("COMMIT_CHANGED");
    expect(checkStaleness(receipt, { ...current, contractSha256: "c".repeat(64) }, { at: AT }).reasons).toContain("CONTRACT_CHANGED");
    expect(checkStaleness(receipt, { ...current, bundleSha256: "d".repeat(64) }, { at: AT }).reasons).toContain("BUNDLE_CHANGED");
    expect(checkStaleness(receipt, { ...current, registrySha256: "e".repeat(64) }, { at: AT }).reasons).toContain("REGISTRY_CHANGED");
    const expired = checkStaleness(receipt, current, { at: "2026-12-30T00:00:00.000Z", maxAgeHours: 24 });
    expect(expired.reasons).toEqual(["RECEIPT_EXPIRED"]);
    const missing = checkStaleness({ ...receipt, subject: { ...receipt.subject, commit: undefined } } as ReceiptV1, { commit: COMMIT }, { at: AT });
    expect(missing.reasons).toContain("SUBJECT_COMMIT_MISSING");
  });
});

describe("human review metadata", () => {
  const contractA = "1".repeat(64);
  const contractB = "2".repeat(64);
  const diff = hashContractDiff(contractA, contractB);
  const valid: HumanReviewRecord = {
    schemaVersion: 1,
    reviewId: "review-1",
    kind: "exception",
    subjectCommit: COMMIT,
    baseContractSha256: contractA,
    contractSha256: contractB,
    diffSha256: diff,
    reviewers: [
      { id: "alice", role: "codeowner", decision: "approve", at: "2026-12-27T22:00:00.000Z" },
      { id: "bob", role: "author", decision: "comment", at: "2026-12-27T22:01:00.000Z" },
    ],
    exceptions: [
      { ruleId: "DP-CONTRAST-001", path: "src/page.tsx", justification: "Approved brand-week contrast exception.", expiresAt: "2027-01-15T00:00:00.000Z" },
    ],
    decidedAt: "2026-12-27T22:05:00.000Z",
    rationale: "Reviewed with design owner before the release window.",
    policyVersion: "review-v1",
  };

  it("accepts a CODEOWNER-approved review and rejects self-approval / expiry / hash drift", () => {
    const opts = {
      owners: ["alice"],
      at: "2026-12-27T23:00:00.000Z",
      author: "bob",
      expected: { contractSha256: contractB, baseContractSha256: contractA, diffSha256: diff, subjectCommit: COMMIT },
      requiredExceptions: ["DP-CONTRAST-001"],
    };
    expect(validateHumanReview(valid, opts).ok).toBe(true);
    const noOwner = validateHumanReview(valid, { ...opts, owners: [], author: "bob" });
    expect(noOwner.ok).toBe(false);
    expect(noOwner.errors.map((e) => e.code)).toContain("NO_CODEOWNER_APPROVAL");
    const selfAuthor = validateHumanReview({ ...valid, reviewers: [{ id: "bob", role: "codeowner", decision: "approve", at: AT }] }, { ...opts, owners: ["bob"], author: "bob" });
    expect(selfAuthor.ok).toBe(false);
    expect(selfAuthor.errors.map((e) => e.code)).toContain("SELF_APPROVAL");
    const authorApprove = validateHumanReview({ ...valid, reviewers: [...valid.reviewers, { id: "carol", role: "author", decision: "approve", at: AT }] }, { ...opts, author: "carol" });
    expect(authorApprove.errors.map((e) => e.code)).toContain("AUTHOR_CANNOT_APPROVE");
    const expired = validateHumanReview(valid, { ...opts, at: "2027-02-01T00:00:00.000Z" });
    expect(expired.ok).toBe(false);
    expect(expired.errors.map((e) => e.code)).toContain("EXCEPTION_EXPIRED");
    const drift = validateHumanReview(valid, { ...opts, expected: { ...opts.expected, contractSha256: "9".repeat(64) } });
    expect(drift.ok).toBe(false);
    expect(drift.errors.map((e) => e.code)).toContain("CONTRACT_HASH_MISMATCH");
    const missing = validateHumanReview(valid, { ...opts, requiredExceptions: ["DP-COLOR-001"] });
    expect(missing.ok).toBe(false);
    expect(missing.errors.map((e) => e.code)).toContain("UNDECLARED_EXCEPTION");
  });
});

describe("rendered surfaces", () => {
  const receipt = makeReceipt();
  const evidence = signTrustedReplay(receipt, claims, key.privateKeyPem, key.keyId);

  it("renders deterministic badges for every status", () => {
    for (const status of ["verified", "self-attested", "failed", "stale"] as const) {
      const svg = renderBadgeSvg(status);
      expect(svg).toContain(`data-status="${status}"`);
      expect(svg).toContain("DesignProof");
      expect(renderBadgeSvg(status)).toBe(svg);
      expect(badgeDataUri(status)).toMatch(/^data:image\/svg\+xml;base64,/);
      expect(badgeMarkdown(status)).toContain(`badge-${status}.svg`);
    }
    expect(renderBadgeSvg("verified")).not.toBe(renderBadgeSvg("failed"));
  });

  it("renders a trust-aware PR comment with marker and verify URL", async () => {
    const trusted = await verifyTrustedReceipt({ receipt, registry, evidence, publicKeys: { [key.keyId]: key.publicKeyPem }, at: AT });
    const comment = renderPrComment({
      receipt,
      verification: trusted,
      verifyUrl: "https://designproof.example/verify/r1",
      badgeStatus: badgeStatusFor({ receipt, verification: trusted }),
      includeFindings: false,
    });
    expect(comment.startsWith(PR_COMMENT_MARKER)).toBe(true);
    expect(comment).toContain("**Status:** Verified");
    expect(comment).toContain("https://designproof.example/verify/r1");
    expect(comment).toContain("gate.scan");
    const self = await verifyTrustedReceipt({ receipt, registry, at: AT });
    const selfComment = renderPrComment({
      receipt,
      verification: self,
      verifyUrl: "https://designproof.example/verify/r1",
      badgeStatus: badgeStatusFor({ receipt, verification: self }),
    });
    expect(selfComment).toContain("Self-attested");
    expect(renderPrComment({ receipt: null, verification: null, verifyUrl: "https://x/verify/none", badgeStatus: "failed" })).toContain("No receipt was supplied");
  });

  it("builds schema-valid verify page data, marking failed/stale/self-attested correctly", async () => {
    const trusted = await verifyTrustedReceipt({ receipt, registry, evidence, publicKeys: { [key.keyId]: key.publicKeyPem }, at: AT });
    const trustedPage = buildVerifyPageData({
      verifyId: "v1",
      verifyUrl: "/verify/v1",
      receipt,
      verification: trusted,
      checkedAt: AT,
    });
    expect(trustedPage.badge).toBe("verified");
    expect(trustedPage.trusted).toBe(true);
    expect(trustedPage.status).toBe("valid");
    expect(trustedPage.errors).toEqual([]);

    const stale = checkStaleness(receipt, { commit: "9".repeat(40) }, { at: AT });
    const stalePage = buildVerifyPageData({ verifyId: "v1", verifyUrl: "/verify/v1", receipt, verification: trusted, stale, checkedAt: AT });
    expect(stalePage.badge).toBe("stale");
    expect(stalePage.staleReasons).toContain("COMMIT_CHANGED");

    const self = await verifyTrustedReceipt({ receipt, registry, at: AT });
    expect(buildVerifyPageData({ verifyId: "v1", verifyUrl: "/verify/v1", receipt, verification: self, checkedAt: AT }).badge).toBe("self-attested");

    const tampered = JSON.parse(JSON.stringify(receipt)) as ReceiptV1;
    tampered.gates[0]!.status = "FAIL";
    const failedVerification = await verifyTrustedReceipt({ receipt: tampered, registry, at: AT });
    expect(failedVerification.receiptValid).toBe(false);
    const failedPage = buildVerifyPageData({ verifyId: "v1", verifyUrl: "/verify/v1", receipt: tampered, verification: failedVerification, checkedAt: AT });
    expect(failedPage.badge).toBe("failed");
    expect(failedPage.status).toBe("invalid");

    const missing = buildVerifyPageData({ verifyId: "missing", verifyUrl: "/verify/missing", receipt: null, verification: null, checkedAt: AT });
    expect(missing.status).toBe("missing");
    expect(missing.badge).toBe("failed");
    expect(missing.errors.map((e) => e.code)).toContain("VERIFY_RECORD_MISSING");

    const humanReview = {
      schemaVersion: 1 as const,
      reviewId: "review-1",
      kind: "exception" as const,
      subjectCommit: COMMIT,
      baseContractSha256: null,
      contractSha256: "a".repeat(64),
      diffSha256: "b".repeat(64),
      reviewers: [{ id: "alice", role: "codeowner" as const, decision: "approve" as const, at: AT }],
      exceptions: [],
      decidedAt: AT,
      rationale: "Reviewed by the codeowner for this fixture.",
      policyVersion: "review-v1",
    };
    const withReview = buildVerifyPageData({
      verifyId: "v1",
      verifyUrl: "/verify/v1",
      receipt,
      verification: trusted,
      humanReview: { review: humanReview, approvers: ["alice"] },
      checkedAt: AT,
    });
    expect(withReview.humanReview?.reviewId).toBe("review-1");
    expect(withReview.humanReview?.approvers).toEqual(["alice"]);
  });
});
