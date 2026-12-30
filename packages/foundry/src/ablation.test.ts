import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ABLATION_STATE_FEATURES,
  ablationDigest,
  buildAblationCases,
  chooseAblationAction,
  evaluateAblationCase,
  runDatasetValueAblation,
  trainAblationPolicy,
} from "./ablation";
import { extractRewardFeatures } from "./training";
import { fixtureEpisodes, fixtureHoldoutProjects, fixtureTrainingOptions, FIXTURE_ROOT } from "./test-helpers";

function ablationOptions() {
  return {
    ...fixtureTrainingOptions(),
    episodes: fixtureEpisodes(),
    holdoutProjectHashes: fixtureHoldoutProjects(),
  };
}

describe("dataset value ablation (same base model, matched generic vs DesignProof)", () => {
  it("shows DesignProof-trained policy beats base and generic-trained on frozen holdout cases", () => {
    const report = runDatasetValueAblation(ablationOptions());
    expect(report.claimAllowed).toBe(true);
    expect(report.gates.every((g) => g.passed)).toBe(true);
    expect(report.arms).toHaveLength(3);
    const base = report.arms.find((a) => a.arm === "base")!;
    const generic = report.arms.find((a) => a.arm === "generic-trained")!;
    const dp = report.arms.find((a) => a.arm === "designproof-trained")!;
    expect(base).toMatchObject({ trainingRows: 0, proofPassRate: 0, requirementCoverage: 0 });
    expect(generic.trainingRows).toBe(dp.trainingRows);
    expect(generic.trainingRows).toBeGreaterThanOrEqual(4);
    expect(generic.proofPassRate).toBe(0);
    expect(dp.proofPassRate).toBe(1);
    expect(dp.requirementCoverage).toBe(1);
    expect(dp.simulatedPreferenceRate).toBeGreaterThan(base.simulatedPreferenceRate);
    expect(dp.simulatedPreferenceRate).toBeGreaterThan(generic.simulatedPreferenceRate);
    expect(dp.iterationsToGreen).toBeLessThan(base.iterationsToGreen);
    expect(dp.costUnits).toBeLessThan(base.costUnits);
    expect(report.deltas.designproofVsBase.proofPassDelta).toBe(1);
    expect(report.deltas.designproofVsGeneric.proofPassDelta).toBe(1);
    expect(report.deltas.designproofVsBase.simulatedPreferenceDelta).toBe(0.5);
    expect(report.deltas.designproofVsBase.costDelta).toBeLessThan(0);
    expect(report.trainingData.holdoutEpisodeIds.length).toBe(6);
    expect(report.trainingData.trainingEpisodeIds.length).toBeGreaterThan(0);
    expect(report.trainingData.overlap).toEqual([]);
    expect(report.honesty).toEqual({
      kind: "deterministic-linear-policy-head-v1",
      humanPreference: "simulated-deterministic-rubric-not-human-study",
      llmAdapterTrained: false,
      externalGpuStepRequired: true,
    });
    // No holdout episode appears in the training episode list.
    const holdoutIds = new Set(report.trainingData.holdoutEpisodeIds);
    expect(report.trainingData.trainingEpisodeIds.some((id) => holdoutIds.has(id))).toBe(false);

    // Deterministic: repeated runs generate identical reports.
    const again = runDatasetValueAblation(ablationOptions());
    expect(again).toEqual(report);
    expect(ablationDigest(again)).toBe(ablationDigest(report));

    // Saved fixture report matches regenerated output.
    const saved = JSON.parse(readFileSync(join(FIXTURE_ROOT, "ablation/report.json"), "utf8"));
    expect(saved).toEqual(report);
  });

  it("trips leakage and claim gates when holdout episodes are forced into training", () => {
    const options = ablationOptions();
    const holdoutEpisodeId = "ep_harbor_supply_holdout";
    const leaked = runDatasetValueAblation({ ...options, forceTrainingEpisodeIds: [holdoutEpisodeId] });
    expect(leaked.claimAllowed).toBe(false);
    const gate = leaked.gates.find((g) => g.id === "heldout_projects_disjoint")!;
    expect(gate.passed).toBe(false);
    expect(leaked.trainingData.overlap).toContain(holdoutEpisodeId);
    expect(gate.detail).toContain("project overlap=1");
  });

  it("uses a deterministic base policy, matched training rows and unseen training categories don't help", () => {
    const base = trainAblationPolicy("base", []);
    expect(base.trainingRows).toBe(0);
    const state = [1, 1 / 3, 1, ...Array(9).fill(0)] as number[];
    expect(base.stateFeatures).toEqual([...ABLATION_STATE_FEATURES]);
    // Untrained ties break to the first (cosmetic) action.
    expect(chooseAblationAction(base, state)).toBe("cosmetic:gradient");
    const cases = buildAblationCases(fixtureEpisodes().filter((e) => e.holdout?.locked));
    expect(cases.length).toBeGreaterThanOrEqual(4);
    const outcome = evaluateAblationCase(base, cases[0]!);
    expect(outcome.passed).toBe(false);
    expect(outcome.actions.every((a) => a === "cosmetic:gradient")).toBe(true);
    expect(outcome.coverage).toBe(0);

    // Feature vector smoke check: reward features never include NaN.
    for (const episode of fixtureEpisodes()) {
      for (const value of Object.values(extractRewardFeatures(episode))) expect(Number.isFinite(value)).toBe(true);
    }
  });
});
