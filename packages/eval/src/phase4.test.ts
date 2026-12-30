import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PHASE4_SUITE_ID, runPhase4Eval, toPhase4Baseline } from "./phase4";

describe("Phase 4 eval gate", () => {
  const report = runPhase4Eval(process.cwd());

  it("passes all checks on the committed fixtures", () => {
    expect(report.suiteId).toBe(PHASE4_SUITE_ID);
    const failed = report.checks.filter((c) => !c.passed);
    expect(failed).toEqual([]);
    expect(report.passed).toBe(true);
    expect(report.checks.length).toBe(41);
    expect(report.dataset).toMatchObject({
      datasetId: "trainbench-v1",
      version: "1.0.0",
      episodes: 15,
      train: 3,
      validation: 1,
      holdout: 3,
      silver: 2,
      gold: 2,
      dropsDuplicate: 1,
      dropsReceipt: 6,
      dropsTombstoned: 1,
      dropsLeakage: 0,
      releaseAllowed: true,
      fixtureBacked: true,
      holdoutOverlapWithTrain: 0,
      builtVerified: true,
    });
    expect(report.rewardModel).toMatchObject({
      holdoutAccuracy: 1,
      recomputedHoldoutAccuracy: 1,
      deterministicRetrainMatches: true,
      trainedOnHoldout: false,
    });
    expect(report.rewardModel.holdoutAccuracy).toBeGreaterThan(report.rewardModel.randomBaselineAccuracy + 0.2);
    expect(report.rlvr).toMatchObject({
      rows: 8,
      clean: true,
      recomputedReceiptHashMatches: 8,
      recomputedRewardMatches: 8,
      plantedForgedClaimRejected: true,
      plantedForgedReceiptRejected: true,
      plantedContradictionRejected: true,
      incidentCount: 0,
    });
    expect(report.ablation).toMatchObject({
      learner: "linear-softmax-policy-head-v1",
      baseProofPassRate: 0,
      genericProofPassRate: 0,
      designproofProofPassRate: 1,
      designproofVsBaseProofDelta: 1,
      designproofVsGenericProofDelta: 1,
      designproofVsBasePreferenceDelta: 0.5,
      trainingRowsDesignproof: report.ablation.trainingRowsGeneric,
      trainingHoldoutOverlap: 0,
      claimAllowed: true,
      llmAdapterTrained: false,
      externalGpuStepRequired: true,
      plantedLeakageRejected: true,
      regeneratedClaimAllowed: true,
    });
    expect(report.skills).toMatchObject({
      entries: 3,
      promoted: 2,
      trialsPendingOrHeld: 1,
      rawBodiesStored: 0,
      approvedTrials: 3,
      sandboxNoExecNetwork: true,
    });
    expect(report.training).toMatchObject({ scriptsPresent: 6, scriptsExpected: 6, configsPresent: 4, configsExpected: 4 });
    expect(report.b2).toMatchObject({ credentialsAbsentHandled: true, secretsNotDisplayed: true });
    expect(report.b2.missingKeysReported).toEqual(expect.arrayContaining(["B2_APPLICATION_KEY_ID", "B2_APPLICATION_KEY"]));
  });

  it("matches the committed baseline and is deterministic", () => {
    const baseline = JSON.parse(readFileSync(join(process.cwd(), "fixtures/v2/eval-baseline.phase4.v1.json"), "utf8"));
    expect(toPhase4Baseline(report)).toEqual(baseline);
    const again = runPhase4Eval(process.cwd());
    expect(toPhase4Baseline(again)).toEqual(baseline);
  });

  it("documents honest limits for B2, GPU and simulated preference", () => {
    expect(report.honesty.b2).toContain("real Backblaze B2 upload not executed");
    expect(report.honesty.gpu).toContain("no GPU/LLM training executed");
    expect(report.honesty.preference).toContain("not a human study");
    expect(report.honesty.receipts).toContain("not trusted CI/OIDC");
  });
});
