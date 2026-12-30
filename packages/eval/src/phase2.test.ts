import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { runPhase2Eval, toPhase2Baseline, type Phase2EvalReport } from "./phase2";

const REPO_ROOT = path.resolve(process.cwd());

describe("Phase 2 eval (state matrix + Agent-UI + parity)", () => {
  let report: Phase2EvalReport;

  beforeAll(async () => {
    report = await runPhase2Eval({ repoRoot: REPO_ROOT });
  }, 240000);

  it("admits every Phase 2 registry rule (>=2 positives + >=1 decoy + tie-breaker)", () => {
    const registry = JSON.parse(
      readFileSync(path.join(REPO_ROOT, "packages/receipt/registry/rules.phase2.v1.json"), "utf8"),
    ) as { registryId: string; rules: Array<{ ruleId: string; tieBreaker: string; admission: { positives: string[]; decoys: string[] } }> };
    expect(registry.registryId).toBe("designproof-rules-phase2");
    expect(registry.rules).toHaveLength(15);
    expect(report.admission.total).toBe(15);
    expect(report.admission.passed).toBe(15);
    for (const rule of report.admission.rules) {
      expect(rule.ok, `${rule.ruleId}: ${rule.reasons.join("; ")}`).toBe(true);
      expect(rule.positivesDetected).toBeGreaterThanOrEqual(2);
      expect(rule.decoyChecks.length).toBeGreaterThanOrEqual(1);
      expect(rule.decoyChecks.every((check) => check.ok)).toBe(true);
      expect(rule.tieBreaker.length).toBeGreaterThan(10);
    }
    for (const rule of registry.rules) {
      expect(rule.admission.positives.length).toBeGreaterThanOrEqual(2);
      expect(rule.admission.decoys.length).toBeGreaterThanOrEqual(1);
      expect(report.admission.rules.some((admitted) => admitted.ruleId === rule.ruleId)).toBe(true);
    }
    expect(report.passed).toBe(true);
  });

  it("state matrix fails broken and passes clean with zero findings", () => {
    expect(report.stateMatrix.brokenStatus).toBe("FAIL");
    expect(report.stateMatrix.cleanStatus).toBe("PASS");
    expect(report.stateMatrix.cleanFindings).toBe(0);
    for (const ruleId of ["DP-STATE-002", "DP-STATE-003", "DP-STATE-004", "DP-STATE-005", "DP-STATE-006"]) {
      expect(report.stateMatrix.brokenRuleInstances[ruleId]).toBeGreaterThanOrEqual(2);
    }
  });

  it("Agent-UI grammar fails broken and passes clean control", () => {
    expect(report.agentUi.brokenStatus).toBe("FAIL");
    expect(report.agentUi.cleanStatus).toBe("PASS");
    expect(report.agentUi.cleanFindings).toBe(0);
    for (let index = 1; index <= 8; index += 1) {
      const ruleId = `DP-AGENT-00${index}`;
      expect(report.agentUi.brokenRuleInstances[ruleId]).toBeGreaterThanOrEqual(2);
      expect(report.agentUi.cleanFindings).toBe(0);
    }
  });

  it("parity beta: exact control passes, colour and spacing fixtures produce property actions", () => {
    expect(report.parity.exactStatus).toBe("PASS");
    expect(report.parity.colorStatus).toBe("FAIL");
    expect(report.parity.spacingStatus).toBe("FAIL");
    expect(report.parity.exactFindings).toBe(0);
    expect(report.parity.ruleInstances["DP-PARITY-001"]).toBeGreaterThanOrEqual(2);
    expect(report.parity.ruleInstances["DP-PARITY-002"]).toBeGreaterThanOrEqual(2);
  });

  it("matches the committed Phase 2 baseline", () => {
    const committed = JSON.parse(
      readFileSync(path.join(REPO_ROOT, "fixtures/v2/eval-baseline.phase2.v1.json"), "utf8"),
    ) as Record<string, unknown>;
    const current = toPhase2Baseline(report) as Record<string, unknown>;
    expect(committed.schemaVersion).toBe(1);
    expect(committed.phase).toBe("2");
    expect(committed.passed).toBe(true);
    expect(committed.admission).toEqual(current.admission);
    expect(committed.stateMatrix).toEqual(current.stateMatrix);
    expect(committed.agentUi).toEqual(current.agentUi);
    expect(committed.parity).toEqual(current.parity);
    expect(committed.rules).toEqual(current.rules);
    expect(committed.controls).toEqual(current.controls);
  });
});
