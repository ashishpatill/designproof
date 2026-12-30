import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { runPhase2Eval, toPhase2Baseline } from "../dist/index.js";

/**
 * Phase 2 eval gate: state matrix + Agent-UI grammar + parity beta.
 * Usage: node packages/eval/scripts/eval-phase2-gate.mjs [--write-baseline]
 */

const repoRoot = resolve(import.meta.dirname, "../../..");
const baselinePath = resolve(repoRoot, "fixtures/v2/eval-baseline.phase2.v1.json");
const writeBaseline = process.argv.includes("--write-baseline");

const report = await runPhase2Eval({ repoRoot });
console.log(
  JSON.stringify(
    {
      phase: report.phase,
      passed: report.passed,
      durationMs: report.durationMs,
      admission: { total: report.admission.total, passed: report.admission.passed },
      stateMatrix: { broken: report.stateMatrix.brokenStatus, clean: report.stateMatrix.cleanStatus, cleanFindings: report.stateMatrix.cleanFindings },
      agentUi: { broken: report.agentUi.brokenStatus, clean: report.agentUi.cleanStatus, cleanFindings: report.agentUi.cleanFindings },
      parity: report.parity,
    },
    null,
    2,
  ),
);

if (writeBaseline) {
  const baseline = toPhase2Baseline(report);
  writeFileSync(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`, "utf8");
  console.log(`wrote ${baselinePath}`);
} else {
  if (!existsSync(baselinePath)) {
    console.error(`missing baseline ${baselinePath}; run with --write-baseline`);
    process.exit(2);
  }
  const committed = JSON.parse(readFileSync(baselinePath, "utf8"));
  if (committed.admission?.total !== report.admission.total || committed.admission?.passed !== report.admission.passed) {
    console.error("baseline admission mismatch", committed.admission, report.admission);
    process.exit(2);
  }
  if (committed.passed !== true || report.passed !== true) {
    console.error("phase 2 eval gate failed", { committedPassed: committed.passed, passed: report.passed });
    process.exit(2);
  }
}
if (!report.passed) process.exit(2);
