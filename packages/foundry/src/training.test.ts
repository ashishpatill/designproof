import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RewardModelArtifact, type DesignEpisodeV1 as FoundryEpisode } from "@designproof/schema";
import {
  REWARD_FEATURE_NAMES,
  buildPlannerSftDataset,
  buildRepairSftDataset,
  buildRewardDataset,
  buildRlvrDataset,
  buildRlvrRow,
  computeVerifiedReward,
  extractRewardFeatures,
  foundryReceiptSha256,
  rewardFeatureVector,
  rewardPreferenceProbability,
  trainPairwiseRewardModel,
} from "./training";
import {
  FIXTURE_ROOT,
  fixtureById,
  fixtureEpisodes,
  fixtureHoldoutProjects,
  fixtureTrainingOptions,
} from "./test-helpers";

describe("reward model dataset and trainer", () => {
  it("builds pairwise rows (train/validation/test) from user choices and receipt deltas", () => {
    const episodes = fixtureEpisodes();
    const result = buildRewardDataset(episodes, fixtureTrainingOptions());
    expect(result.stats).toMatchObject({ train: 4, validation: 1, test: 3, droppedEpisodes: 1 });
    expect(result.rows).toHaveLength(8);
    expect(new Set(result.rows.map((r) => r.source))).toEqual(new Set(["human_audit", "receipt_delta"]));
    const holdoutIds = new Set(episodes.filter((e) => e.holdout?.locked).map((e) => e.episodeId));
    for (const example of result.examples) {
      expect(example.pair.consentAllowsTraining).toBe(true);
      expect(example.pair.redacted).toBe(true);
      expect(example.pair.label).toBe("chosen_wins");
      expect(example.chosen.outcome.userAccepted).toBe(true);
      expect(example.rejected.outcome.userAccepted || example.rejected.receipt.verdict === "FAIL").toBeTruthy();
      if (example.pair.split === "test") expect(holdoutIds.has(example.pair.chosenEpisodeId)).toBe(true);
      if (example.pair.split !== "test") {
        expect(holdoutIds.has(example.pair.chosenEpisodeId)).toBe(false);
        expect(holdoutIds.has(example.pair.rejectedEpisodeId)).toBe(false);
      }
    }
    // Tombstoned episode excluded entirely.
    expect(JSON.stringify(result.rows)).not.toContain("ep_ledger_room_retired");
    for (const split of ["train", "validation", "test"] as const) {
      const lines = result.files[`reward/reward-pairs.${split}.jsonl`]!.trim().split("\n").filter(Boolean);
      expect(lines).toHaveLength(result.stats[split]);
    }
  });

  it("trains a deterministic pairwise reward model that beats random on holdout pairs", () => {
    const episodes = fixtureEpisodes();
    const dataset = buildRewardDataset(episodes, fixtureTrainingOptions());
    const model = trainPairwiseRewardModel(dataset.examples, {
      modelVersion: "foundry-reward-linear-v1",
      datasetId: "trainbench-v1@1.0.0",
    });
    expect(model.metrics.trainAccuracy).toBe(1);
    expect(model.metrics.holdoutAccuracy).toBe(1);
    expect(model.metrics.holdoutAccuracy).toBeGreaterThan(model.metrics.randomBaselineAccuracy + 0.2);
    expect(model.metrics.randomBaselineAccuracy).toBeGreaterThan(0.3);
    expect(model.metrics.randomBaselineAccuracy).toBeLessThan(0.7);
    expect(model.metrics.margin).toBeGreaterThan(0);
    expect(model.deterministic).toBe(true);
    expect(model.featureNames).toEqual([...REWARD_FEATURE_NAMES]);
    expect(model.weights).toHaveLength(REWARD_FEATURE_NAMES.length);

    const again = trainPairwiseRewardModel(dataset.examples, {
      modelVersion: "foundry-reward-linear-v1",
      datasetId: "trainbench-v1@1.0.0",
    });
    expect(again).toEqual(model);

    const saved = RewardModelArtifact.parse(JSON.parse(readFileSync(join(FIXTURE_ROOT, "reward/reward-model.v1.json"), "utf8")));
    expect(saved.metrics).toEqual(model.metrics);
    expect(saved.weights).toEqual(model.weights);

    const testExample = dataset.examples.find((e) => e.pair.split === "test")!;
    const chosen = rewardFeatureVector(testExample.chosen);
    const rejected = rewardFeatureVector(testExample.rejected);
    expect(rewardPreferenceProbability(model, chosen, rejected)).toBeGreaterThan(0.5);
    expect(rewardPreferenceProbability(model, rejected, chosen)).toBeLessThan(0.5);

    const features = extractRewardFeatures(fixtureById("ep_northwind_ops_good"));
    expect(features.verdict_pass).toBe(1);
    expect(features.user_accepted).toBe(1);
    expect(features.gates_pass_ratio).toBe(1);
    expect(features.verified_action_ratio).toBe(1);
    expect(features.iterations_to_green).toBeLessThan(0);
  });

  it("requires both train and holdout pairs", () => {
    const dataset = buildRewardDataset(fixtureEpisodes(), fixtureTrainingOptions());
    const noTest = dataset.examples.filter((e) => e.pair.split !== "test");
    expect(() => trainPairwiseRewardModel(noTest, { modelVersion: "v", datasetId: "d" })).toThrow(/holdout test pair/);
    const noTrain = dataset.examples.filter((e) => e.pair.split !== "train");
    expect(() => trainPairwiseRewardModel(noTrain, { modelVersion: "v", datasetId: "d" })).toThrow(/one train pair/);
  });
});

describe("planner and repair SFT datasets", () => {
  it("builds planner rows only from accepted non-holdout episodes and excludes holdout", () => {
    const episodes = fixtureEpisodes();
    const planner = buildPlannerSftDataset(episodes, fixtureTrainingOptions());
    expect(planner.stats).toMatchObject({ train: 3, validation: 2, skipped: 10 });
    expect(planner.rows).toHaveLength(5);
    const holdout = new Set(episodes.filter((e) => e.holdout?.locked).map((e) => e.episodeId));
    for (const row of planner.rows) {
      expect(holdout.has(row.sourceEpisodeId)).toBe(false);
      expect(row.outcomeAccepted).toBe(true);
      expect(row.provenance.redacted).toBe(true);
      expect(row.acceptedPlan.chosenCandidateId).toBe("cand_selected");
      expect(row.acceptedPlan.rejectedAlternatives.length).toBeGreaterThanOrEqual(2);
      expect(row.acceptedPlan.steps.length).toBeGreaterThanOrEqual(1);
      expect(row.requirements.nodes.length).toBeGreaterThanOrEqual(3);
      expect(row.questions.length).toBeGreaterThanOrEqual(1);
    }
    expect(JSON.stringify(planner.rows)).not.toContain("ep_ledger_room_retired");
    expect(planner.files["planner/planner-sft.train.jsonl"]!.trim().split("\n")).toHaveLength(3);
  });

  it("builds repair rows with before/after gate deltas and proof deltas", () => {
    const episodes = fixtureEpisodes();
    const repair = buildRepairSftDataset(episodes, fixtureTrainingOptions());
    expect(repair.stats).toMatchObject({ train: 6, validation: 4, skipped: 10 });
    expect(repair.rows).toHaveLength(10);
    for (const row of repair.rows) {
      expect(row.before.verdict).toBe("FAIL");
      expect(row.after.verdict).toBe("PASS");
      expect(row.proofDelta.gatesPassed).toBe(1);
      expect(row.proofDelta.findingsDelta).toBeLessThan(0);
      expect(row.proofDelta.regressionFree).toBe(true);
      expect(row.after.requirementCoverage).toBeGreaterThan(row.before.requirementCoverage);
      expect(row.patch.sha256).toHaveLength(64);
    }
    const north = repair.rows.filter((r) => r.sourceEpisodeId === "ep_northwind_ops_good");
    expect(north.map((r) => r.round)).toEqual([1, 2]);
    expect(north.map((r) => r.finding.category)).toEqual(["contrast", "focus-visible"]);
    expect(north[0]!.finding.ruleId).toBe("DP-CONTRAST-001");
    expect(JSON.stringify(repair.rows)).not.toContain("ep_ledger_room_retired");
    expect(JSON.stringify(repair.rows)).not.toContain("ep_harbor_supply_holdout");
  });
});

describe("RLVR dataset and anti-reward-hacking checks", () => {
  it("recomputes receipt hashes and rewards for clean rows", () => {
    const episodes = fixtureEpisodes();
    for (const episode of episodes) {
      expect(foundryReceiptSha256(episode.receipt)).toBe(episode.receipt.receiptSha256);
    }
    const result = buildRlvrDataset(episodes, fixtureTrainingOptions());
    expect(result.rows).toHaveLength(8);
    expect(result.audit).toMatchObject({ rows: 8, trainingRows: 8, rejectedRows: 0, incidents: [], clean: true });
    expect(result.audit.rewardFormula).toContain("requirementCoverage");
    const holdout = new Set(episodes.filter((e) => e.holdout?.locked).map((e) => e.episodeId));
    for (const row of result.rows) {
      expect(holdout.has(row.episodeId)).toBe(false);
      expect(row.usableForTraining).toBe(true);
      expect(row.antiHack.checks.every((c) => c.passed)).toBe(true);
      expect(row.verified.receiptMatches).toBe(true);
      expect(row.verified.recomputedReceiptSha256).toBe(row.claim.receiptSha256);
      expect(row.verified.reward).toBeGreaterThan(0);
      expect(row.verified.reward).toBeLessThanOrEqual(1);
      expect(row.verified.budgetUnits).toBeGreaterThan(0);
    }
    const savedAudit = JSON.parse(readFileSync(join(FIXTURE_ROOT, "training/rlvr/rlvr-audit.json"), "utf8"));
    expect(savedAudit.clean).toBe(true);

    const good = fixtureById("ep_northwind_ops_good");
    const verified = computeVerifiedReward(good);
    expect(verified.gatesTotal).toBe(7);
    expect(verified.gatesPassed).toBe(7);
    expect(verified.reward).toBeLessThan(1); // budget penalty applies beyond 4 units
    const row = result.rows.find((r) => r.episodeId === "ep_northwind_ops_good")!;
    expect(row.verified.reward).toBe(verified.reward);
    expect(row.claim.reward).toBe(verified.reward);
  });

  it("rejects forged claims, forged receipt hashes and mismatched contract snapshots", () => {
    const good = fixtureById("ep_northwind_ops_good");
    const forgedClaim = buildRlvrRow(good, "train", { overrides: { claimedReward: 0.123, claimedReceiptSha256: "f".repeat(64) } });
    expect(forgedClaim.usableForTraining).toBe(false);
    expect(forgedClaim.antiHack.passed).toBe(false);
    expect(forgedClaim.antiHack.incidents).toEqual(
      expect.arrayContaining(["ep_northwind_ops_good:claimed_reward_matches", "ep_northwind_ops_good:claimed_receipt_matches"]),
    );
    // Rewards were still recomputed, not taken from the claim.
    expect(forgedClaim.claim.reward).toBe(0.123);
    expect(forgedClaim.verified.reward).toBeGreaterThan(0.9);

    const forgedContract = buildRlvrRow(good, "train", {
      overrides: { contractSnapshot: { ...good.contract, contractHash: "a".repeat(64) } },
    });
    expect(forgedContract.usableForTraining).toBe(false);
    expect(forgedContract.antiHack.incidents).toContain("ep_northwind_ops_good:contract_snapshot_matches");

    const badReceipt = fixtureById("ep_northwind_ops_good");
    badReceipt.receipt = { ...badReceipt.receipt, receiptSha256: "b".repeat(64) };
    const receiptRow = buildRlvrRow(badReceipt, "train");
    expect(receiptRow.usableForTraining).toBe(false);
    expect(receiptRow.antiHack.incidents).toEqual(
      expect.arrayContaining(["ep_northwind_ops_good:receipt_hash_recomputed", "ep_northwind_ops_good:claimed_receipt_matches"]),
    );

    // Verdict/gate contradiction: PASS while a gate is FAIL.
    const contradiction = fixtureById("ep_northwind_ops_good");
    contradiction.receipt = {
      ...contradiction.receipt,
      gates: { ...contradiction.receipt.gates, contrast: "FAIL" },
      receiptSha256: foundryReceiptSha256({ ...contradiction.receipt, gates: { ...contradiction.receipt.gates, contrast: "FAIL" } }),
    };
    const contradictionRow = buildRlvrRow(contradiction, "train");
    expect(contradictionRow.antiHack.incidents).toContain("ep_northwind_ops_good:verdict_gates_consistent");
    expect(contradictionRow.usableForTraining).toBe(false);

    // Dataset builder surfaces planted tampering and marks the audit unclean.
    const tampered = fixtureEpisodes();
    const tamperedSet = buildRlvrDataset(tampered, {
      ...fixtureTrainingOptions(),
      overrides: { ep_northwind_ops_good: { claimedReward: 99 } },
    });
    expect(tamperedSet.audit.clean).toBe(false);
    expect(tamperedSet.audit.rejectedRows).toBe(1);
    expect(tamperedSet.audit.incidents).toContain("ep_northwind_ops_good:claimed_reward_matches");
    expect(tamperedSet.rows.find((r) => r.episodeId === "ep_northwind_ops_good")?.usableForTraining).toBe(false);
  });

  it("penalises exceptions and budget rather than rewarding self-reported passes", () => {
    const good = fixtureById("ep_northwind_ops_good");
    const base = computeVerifiedReward(good);
    const withException: FoundryEpisode = {
      ...good,
      receipt: { ...good.receipt, exceptionCount: 1 },
    };
    const exceptionReward = computeVerifiedReward(withException);
    expect(exceptionReward.reward).toBeLessThan(base.reward);
    expect(base.reward - exceptionReward.reward).toBeCloseTo(0.15, 6);
    const expensive: FoundryEpisode = { ...good, outcome: { ...good.outcome, iterationsToGreen: 12 } };
    expect(computeVerifiedReward(expensive).reward).toBeLessThan(base.reward);
    const failed: FoundryEpisode = {
      ...good,
      receipt: { ...good.receipt, verdict: "FAIL" },
      outcome: { ...good.outcome, userAccepted: false },
    };
    expect(computeVerifiedReward(failed).reward).toBeLessThan(base.reward - 0.15);
  });

  it("counts all generated fixture files and excludes tombstoned episodes everywhere", () => {
    const options = fixtureTrainingOptions();
    expect(options.tombstonedEpisodeIds).toEqual(["ep_ledger_room_retired"]);
    const holdout = new Set(fixtureHoldoutProjects());
    expect(holdout.size).toBe(3);
    const holdoutEpisodes = fixtureEpisodes().filter((e) => holdout.has(e.project.hash));
    expect(holdoutEpisodes.every((e) => e.holdout?.locked === true)).toBe(true);
  });
});
