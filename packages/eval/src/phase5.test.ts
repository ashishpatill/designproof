import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { runPhase5Eval, toPhase5Baseline } from "./phase5";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

describe("Phase 5 eval", () => {
  it("passes every deterministic check against committed fixtures and matches the committed baseline", async () => {
    const report = await runPhase5Eval(repoRoot, { liveEngine: false });
    expect(report.passed).toBe(true);
    expect(report.checks.length).toBeGreaterThanOrEqual(60);
    expect(report.benchmark.metrics).toMatchObject({
      precision: 1,
      recall: 1,
      controlFpr: 0,
      tamperTdr: 1,
      determinismJaccard: 1,
      plantedTotal: 23,
      plantedDetected: 23,
    });
    expect(report.benchmark.trustedReport).toBe(true);
    expect(report.benchmark.leaderboardEntries).toBe(1);
    expect(report.benchmark.disqualified).toBe(1);
    expect(report.benchmark.sealedHoldoutFixtures).toBe(3);
    expect(report.trust).toMatchObject({
      ed25519RoundTrip: true,
      trustedLabel: "trusted-ci-oidc",
      tamperedStatementRejected: true,
      wrongCommitRejected: true,
      dirtySubjectRejected: true,
      nonCiRejected: true,
      dsseVerified: true,
      dsseTamperedRejected: true,
      keylessHookRequired: true,
      mockHookVerified: true,
      staleCurrent: true,
      staleOnCommitChange: true,
      staleOnExpiry: true,
      humanReviewAccepted: true,
      selfApprovalRejected: true,
      expiredExceptionRejected: true,
      prCommentTrustedMatches: true,
      prCommentSelfAttestedMatches: true,
      badgesMatch: true,
      verifyPageMatches: true,
    });
    expect(report.team).toMatchObject({
      duplicateIdempotent: true,
      tamperRejected: true,
      secretRejected: true,
      rbacOwnerAllowed: true,
      rbacMemberDenied: true,
      ssoDomainAllowed: true,
      ssoDomainRejected: true,
      meteringDoubleCountAvoided: true,
      meteringConflictDetected: true,
      quotaExceeded: 1,
      auditDeterministic: true,
      auditTamperRejected: true,
      stubAuthRejected: true,
      stubDisabledFlagRejected: true,
      stubSyncWorks: true,
      stubMeteringWorks: true,
      stubHealthWorks: true,
    });
    expect(report.sdk).toMatchObject({
      validated: true,
      signedVerified: true,
      unsignedRequiresKey: true,
      signatureTamperRejected: true,
      lockVerified: true,
      lockTamperRejected: true,
      registrationCollisionRejected: true,
      registerSignedOk: true,
      registerUnsignedRejected: true,
      protoPollutionRejected: true,
      codeFieldRejected: true,
      oversizeRejected: true,
      storeVerified: true,
    });
    expect(report.sdk.admissionPassed).toEqual(["XP-ACCENTPACK-001"]);
    expect(report.sdk.admissionRejected.some((entry) => entry.reason === "decoy-fixture-fired")).toBe(true);
    expect(report.liveEngine.ran).toBe(false);

    const baseline = JSON.parse(readFileSync(path.join(repoRoot, "fixtures/v2/eval-baseline.phase5.v1.json"), "utf8"));
    const current = toPhase5Baseline(report);
    expect(current.passed).toBe(true);
    expect(current.checksPassed).toBe(current.checksTotal);
    const currentRecord = current as unknown as Record<string, unknown>;
    const baselineRecord = baseline as Record<string, unknown>;
    for (const section of ["bench", "trust", "team", "sdk"]) {
      expect(currentRecord[section]).toEqual(baselineRecord[section]);
    }
    expect(current.trust.keyId).toBe("ephemeral-per-run");
    // The live-engine segment is only compared when the live check actually runs (gate script).
    expect(current.liveEngine.ran).toBe(false);
    expect(baseline.liveEngine.ran).toBe(true);
    expect(baseline.checks.map((check: { id: string; passed: boolean }) => `${check.id}:${check.passed}`)).toEqual(
      current.checks.map((check) => `${check.id}:${check.passed}`),
    );
  });
});
