import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { runPhase3Eval, toPhase3Baseline } from "../dist/index.js";

/**
 * Phase 3 eval gate: ACL v1, Design Memory & Genome, Project Design Kit,
 * grammar packs and native lanes on held-out deterministic fixture briefs.
 * Usage: node packages/eval/scripts/eval-phase3-gate.mjs [--write-baseline]
 */

const repoRoot = resolve(import.meta.dirname, "../../..");
const baselinePath = resolve(repoRoot, "fixtures/v2/eval-baseline.phase3.v1.json");
const writeBaseline = process.argv.includes("--write-baseline");

const report = await runPhase3Eval({ repoRoot });
console.log(
  JSON.stringify(
    {
      phase: report.phase,
      passed: report.passed,
      durationMs: report.durationMs,
      summary: report.summary,
      pilot: {
        memoryOff: { accepted: report.pilot.memoryOff.accepted, total: report.pilot.memoryOff.total, acceptance: report.pilot.memoryOff.acceptance, gateRegressions: report.pilot.memoryOff.gateRegressions },
        memoryOn: { accepted: report.pilot.memoryOn.accepted, total: report.pilot.memoryOn.total, acceptance: report.pilot.memoryOn.acceptance, gateRegressions: report.pilot.memoryOn.gateRegressions },
        improved: report.pilot.improved,
        noGateRegressions: report.pilot.noGateRegressions,
      },
      briefs: report.briefs.map((b) => ({ id: b.id, passed: b.passed, finalists: b.tournament.finalistCount, minDistance: b.tournament.minFinalistDistance, coverage: b.traceability.coverage, turns: `${b.requirements.aclTurns}/${b.requirements.controlTurns}`, episode: b.episode.completeness, kit: b.kit.verifyOk, native: b.native.sharedContract, failedGates: Object.entries(b.gates).filter(([, ok]) => !ok).map(([k]) => k) })),
      sampleKit: { ok: report.sampleKit.ok, files: report.sampleKit.files, issues: report.sampleKit.issues },
    },
    null,
    2,
  ),
);

if (writeBaseline) {
  const baseline = toPhase3Baseline(report);
  writeFileSync(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`, "utf8");
  console.log(`wrote ${baselinePath}`);
} else {
  if (!existsSync(baselinePath)) {
    console.error(`missing baseline ${baselinePath}; run with --write-baseline`);
    process.exit(2);
  }
  const committed = JSON.parse(readFileSync(baselinePath, "utf8"));
  const checks = [
    ["briefs", committed.summary?.briefs, report.summary.briefs],
    ["briefsPassed", committed.summary?.briefsPassed, report.summary.briefsPassed],
    ["totalAclTurns", committed.summary?.totalAclTurns, report.summary.totalAclTurns],
    ["totalControlTurns", committed.summary?.totalControlTurns, report.summary.totalControlTurns],
    ["episodeCompleteness", committed.summary?.episodeCompleteness, report.summary.episodeCompleteness],
    ["kitsVerified", committed.summary?.kitsVerified, report.summary.kitsVerified],
    ["nativeShared", committed.summary?.nativeShared, report.summary.nativeShared],
    ["minFinalistDistance", committed.summary?.minFinalistDistance, report.summary.minFinalistDistance],
    ["minRequirementCoverage", committed.summary?.minRequirementCoverage, report.summary.minRequirementCoverage],
    ["pilotMemoryOffAccepted", committed.pilot?.memoryOff?.accepted, report.pilot.memoryOff.accepted],
    ["pilotMemoryOnAccepted", committed.pilot?.memoryOn?.accepted, report.pilot.memoryOn.accepted],
    ["pilotImproved", committed.pilot?.improved, report.pilot.improved],
    ["sampleKitOk", committed.sampleKit?.ok, report.sampleKit.ok],
  ];
  let mismatch = false;
  for (const [label, expected, actual] of checks) {
    if (expected !== actual) {
      console.error(`baseline mismatch ${label}: committed=${JSON.stringify(expected)} current=${JSON.stringify(actual)}`);
      mismatch = true;
    }
  }
  if (committed.passed !== true || report.passed !== true) {
    console.error("phase 3 eval gate failed", { committedPassed: committed.passed, passed: report.passed });
    mismatch = true;
  }
  if (mismatch) process.exit(2);
}
if (!report.passed) process.exit(2);
