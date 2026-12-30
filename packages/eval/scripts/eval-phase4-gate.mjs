import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runPhase4Eval, toPhase4Baseline } from "../dist/index.js";

/**
 * Phase 4 exit-gate runner. Uses committed deterministic fixtures only:
 *  - dataset manifest/data-card hashes + gates + lineage
 *  - reward model beats random on held-out pairwise fixtures (recomputed)
 *  - RLVR receipt/reward recomputation + planted attack rejection + zero incidents
 *  - deterministic dataset-value ablation (linear policy head) + planted leakage
 *  - Skill Intelligence approval/rollback/redaction gates
 *  - training scripts/configs present; B2 config handoff safe
 *
 * Honest limits are printed and recorded in the baseline: no live B2 upload,
 * no GPU/LLM training; synthetic fixture data; simulated preference for the
 * deterministic ablation.
 */

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const baselinePath = join(repoRoot, "fixtures/v2/eval-baseline.phase4.v1.json");
const writeBaseline = process.argv.includes("--write-baseline");

const report = runPhase4Eval(repoRoot);
const current = toPhase4Baseline(report);

if (writeBaseline) {
  writeFileSync(baselinePath, `${JSON.stringify(current, null, 2)}\n`, "utf8");
  console.log(`wrote phase 4 baseline: ${baselinePath}`);
  console.log(`passed=${report.passed} checks=${report.checks.filter((c) => c.passed).length}/${report.checks.length}`);
}

let ok = report.passed;
if (!writeBaseline) {
  if (!existsSync(baselinePath)) {
    console.error(`missing committed baseline ${baselinePath}; run eval:gate:phase4:write-baseline`);
    process.exit(2);
  }
  const committed = JSON.parse(readFileSync(baselinePath, "utf8"));
  if (committed.passed !== true) {
    console.error("committed phase 4 baseline is not marked passed");
    ok = false;
  }
  const compare = (label, a, b) => {
    if (!deepEqual(a, b)) {
      console.error(`baseline mismatch ${label}: committed=${JSON.stringify(a)} current=${JSON.stringify(b)}`);
      ok = false;
    }
  };
  const sectionKeys = ["dataset", "rewardModel", "rlvr", "ablation", "skills", "training", "b2"];
  for (const section of sectionKeys) {
    for (const key of Object.keys(current[section])) {
      compare(`${section}.${key}`, committed[section]?.[key], current[section][key]);
    }
  }
  if (JSON.stringify(committed.checks) !== JSON.stringify(current.checks)) {
    const committedFailed = (committed.checks ?? []).filter((c) => !c.passed).map((c) => c.id);
    const currentFailed = current.checks.filter((c) => !c.passed).map((c) => c.id);
    if (committedFailed.join(",") !== currentFailed.join(",")) {
      console.error(`baseline mismatch checks failed: committed=${committedFailed.join(",") || "none"} current=${currentFailed.join(",") || "none"}`);
    } else {
      console.error("baseline mismatch checks detail changed");
    }
    ok = false;
  }
}

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

if (!report.passed) {
  console.error("phase 4 checks failed:");
  for (const check of report.checks.filter((c) => !c.passed)) console.error(`  - ${check.id}: ${check.detail}`);
}

const failedChecks = report.checks.filter((c) => !c.passed).length;
console.log(
  JSON.stringify(
    {
      suiteId: report.suiteId,
      passed: report.passed,
      checksPassed: report.checks.length - failedChecks,
      checksTotal: report.checks.length,
      dataset: `${report.dataset.datasetId}@${report.dataset.version}: train=${report.dataset.train} val=${report.dataset.validation} holdout=${report.dataset.holdout} silver=${report.dataset.silver} gold=${report.dataset.gold} drops=${report.dataset.dropsDuplicate}+${report.dataset.dropsReceipt}+${report.dataset.dropsTombstoned}`,
      rewardModel: `holdout=${report.rewardModel.holdoutAccuracy} random=${report.rewardModel.randomBaselineAccuracy} margin=${report.rewardModel.margin}`,
      rlvr: `rows=${report.rlvr.rows} clean=${report.rlvr.clean} recomputedHashes=${report.rlvr.recomputedReceiptHashMatches}/${report.rlvr.rows}`,
      ablation: `proof base=${report.ablation.baseProofPassRate} generic=${report.ablation.genericProofPassRate} designproof=${report.ablation.designproofProofPassRate} pref=${report.ablation.designproofPreference} (simulated); claimAllowed=${report.ablation.claimAllowed}`,
      skills: `entries=${report.skills.entries} promoted=${report.skills.promoted} held=${report.skills.trialsPendingOrHeld} rolledBack=${report.skills.rolledBackVersions}`,
      b2: `missing=${report.b2.missingKeysReported.join(",")}; real upload not executed`,
      training: `scripts=${report.training.scriptsPresent}/${report.training.scriptsExpected} configs=${report.training.configsPresent}/${report.training.configsExpected}; GPU execution remaining`,
      baseline: writeBaseline ? "written" : "matched",
    },
    null,
    2,
  ),
);
process.exit(ok ? 0 : 2);
