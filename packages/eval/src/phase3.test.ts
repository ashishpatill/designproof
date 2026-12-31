import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  PHASE3_SUITE_ID,
  generateSampleProjectKit,
  loadPhase3Briefs,
  runPhase3Eval,
  toPhase3Baseline,
} from "./phase3";
import { verifyKit } from "@designproof/kit";

const repoRoot = resolve(__dirname, "../../..");

describe("Phase 3 eval gate (ACL v1 + memory + Project Kit + native lanes)", () => {
  it("passes every exit-gate criterion on held-out deterministic fixture briefs", async () => {
    const report = await runPhase3Eval({ repoRoot, generatedAt: "2026-12-27T00:00:00.000Z" });
    expect(report.phase).toBe("3");
    expect(report.suiteId).toBe(PHASE3_SUITE_ID);
    expect(report.briefs).toHaveLength(3);
    expect(report.passed).toBe(true);
    expect(report.summary.briefsPassed).toBe(report.briefs.length);
    expect(report.summary.minFinalistDistance).toBeGreaterThanOrEqual(0.5);
    expect(report.summary.minRequirementCoverage).toBeGreaterThanOrEqual(0.95);
    expect(report.summary.totalAclTurns).toBeLessThanOrEqual(report.summary.totalControlTurns);
    expect(report.summary.episodeCompleteness).toBe(1);
    expect(report.summary.kitsVerified).toBe(report.briefs.length);
    expect(report.summary.nativeShared).toBe(report.briefs.length);
    expect(report.summary.pilotImproved).toBe(true);
    expect(report.summary.pilotNoGateRegressions).toBe(true);
    expect(report.sampleKit.ok).toBe(true);
    for (const brief of report.briefs) {
      expect(brief.passed).toBe(true);
      expect(Object.values(brief.gates).every(Boolean)).toBe(true);
      expect(brief.tournament.candidateCount).toBeGreaterThanOrEqual(5);
      expect(brief.tournament.candidateCount).toBeLessThanOrEqual(7);
      expect(brief.tournament.finalistCount).toBeGreaterThanOrEqual(2);
      expect(brief.tournament.finalistCount).toBeLessThanOrEqual(3);
      expect(brief.tournament.distinctSilhouettes).toBe(brief.tournament.finalistCount);
      expect(brief.tournament.allFinalistsPassPrechecks).toBe(true);
      expect(brief.requirements.inventedFacts).toEqual([]);
      expect(brief.requirements.questionsAsked).toBeGreaterThan(0);
      expect(brief.requirements.aclTurns).toBeLessThanOrEqual(brief.requirements.controlTurns);
      expect(brief.requirements.aclTurns).toBeLessThanOrEqual(3);
      expect(brief.taste.cards).toBeGreaterThanOrEqual(1);
      expect(brief.taste.cards).toBeLessThanOrEqual(3);
      expect(brief.taste.advisoryOnly).toBe(true);
      expect(brief.taste.canOverrideP0).toBe(false);
      expect(brief.rlm.maxDepth).toBe(1);
      expect(brief.rlm.depthUsed).toBeLessThanOrEqual(1);
      expect(brief.rlm.deferred).toBeGreaterThanOrEqual(1);
      expect(brief.rlm.stopCondition).toBe("max_depth");
      expect(brief.traceability.coverage).toBeGreaterThanOrEqual(0.95);
      expect(brief.traceability.gateStatus).toBe("PASS");
      expect(brief.episode.complete).toBe(true);
      expect(brief.episode.completeness).toBe(1);
      expect(brief.episode.outboxOk).toBe(true);
      expect(brief.kit.verifyOk).toBe(true);
      expect(brief.kit.contractVerified).toBe(true);
      expect(brief.native.platform).toBe("react-native");
      expect(brief.native.sharedContract).toBe(true);
      expect(brief.native.allLanesShared).toBe(true);
      expect(brief.native.lanes).toBe(4);
      expect(brief.native.executable).toBe(false); // honest: no Expo/emulator on this Linux host
      expect(brief.native.limitations.join(" ")).toMatch(/not executed|not run/i);
      expect(brief.content.passed).toBe(true);
    }
    // Memory-on pilot improves simulated acceptance over memory-off without gate regressions.
    expect(report.pilot.mode).toBe("deterministic-simulated-fixture-pilot");
    expect(report.pilot.memoryOn.acceptance).toBeGreaterThan(report.pilot.memoryOff.acceptance);
    expect(report.pilot.memoryOn.gateRegressions).toBe(0);
    expect(report.pilot.memoryOff.gateRegressions).toBe(0);
    expect(report.pilot.memoryOn.accepted).toBe(report.pilot.memoryOn.total);
    expect(report.pilot.improved).toBe(true);
    expect(report.pilot.noGateRegressions).toBe(true);
  });

  it("reproduces the committed Phase 3 baseline and verifies the committed sample kit", async () => {
    const committed = JSON.parse(readFileSync(join(repoRoot, "fixtures/v2/eval-baseline.phase3.v1.json"), "utf8"));
    expect(committed.passed).toBe(true);
    expect(committed.suiteId).toBe(PHASE3_SUITE_ID);
    const report = await runPhase3Eval({ repoRoot });
    const baseline = toPhase3Baseline(report);
    expect(baseline.summary).toEqual(committed.summary);
    expect(baseline.pilot.memoryOff.accepted).toBe(committed.pilot.memoryOff.accepted);
    expect(baseline.pilot.memoryOn.accepted).toBe(committed.pilot.memoryOn.accepted);
    expect(baseline.briefs.map((b) => b.id)).toEqual(committed.briefs.map((b: { id: string }) => b.id));
    expect(baseline.sampleKit.contractHash).toBe(committed.sampleKit.contractHash);
    const sampleDir = join(repoRoot, "fixtures/v2/project-kit-sample");
    const sampleVerify = verifyKit(sampleDir);
    expect(sampleVerify.ok).toBe(true);
    expect(sampleVerify.contractVerified).toBe(true);
    // Regenerating the sample gives the same contract and passes verification.
    const tmp = mkdtempSync(join(tmpdir(), "dp-kit-sample-"));
    try {
      const { verify, generateKitResult } = generateSampleProjectKit({ repoRoot, outDir: tmp });
      expect(verify.ok).toBe(true);
      expect(generateKitResult.lock.contractHash).toBe(committed.sampleKit.contractHash);
      const committedManifest = JSON.parse(readFileSync(join(sampleDir, "designproof.kit.json"), "utf8"));
      const regeneratedManifest = JSON.parse(readFileSync(join(tmp, "designproof.kit.json"), "utf8"));
      expect(regeneratedManifest).toEqual(committedManifest);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("loads held-out brief fixtures with sourced requirements and enough ambiguities", () => {
    const briefs = loadPhase3Briefs(join(repoRoot, "fixtures/v2/briefs"));
    expect(briefs.map((b) => b.id)).toEqual(["agent-console", "field-notes", "ops-console"]);
    for (const brief of briefs) {
      expect(brief.unknowns.length).toBeGreaterThanOrEqual(4);
      expect(brief.userGoals.length).toBeGreaterThanOrEqual(2);
      expect(brief.repoFacts.some((f) => f.kind === "content_fact")).toBe(true);
      expect(brief.brief.length).toBeGreaterThan(20);
    }
  });
});
