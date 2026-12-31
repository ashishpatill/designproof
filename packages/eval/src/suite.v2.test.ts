import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  loadBundledRuleRegistry,
  verifyReceipt,
  type ReceiptV1,
  type RuleRegistry,
} from "@designproof/receipt";
import { EVAL_V1_THRESHOLDS, buildTamperPack, loadEvalSuiteV2 } from "./index";
import { runEvalSuite } from "./suite";

describe("eval v2 manifest + tamper pack fixtures", () => {
  it("loads the active suite manifest with broken/clean/unconventional/decoy/tamper controls", () => {
    const suite = loadEvalSuiteV2();
    expect(suite.status).toBe("active");
    expect(suite.controls.map((control) => control.kind)).toEqual([
      "broken",
      "clean",
      "clean",
      "clean",
      "unconventional",
      "decoy",
      "tamper",
    ]);
    const broken = suite.controls.find((control) => control.kind === "broken");
    expect(broken?.plantedDefects.length).toBeGreaterThanOrEqual(46);
  });

  it("matches the committed tamper-pack fixture bytes and rejects every static case", () => {
    const registry: RuleRegistry = loadBundledRuleRegistry();
    const built = buildTamperPack(registry);
    const dir = "fixtures/v2/tamper-pack";
    const baseStatic = JSON.parse(readFileSync(`${dir}/base-receipt.json`, "utf8")) as ReceiptV1;
    expect(baseStatic).toEqual(built.base);
    const index = JSON.parse(readFileSync(`${dir}/index.json`, "utf8")) as {
      cases: Array<{ id: string; file: string; expectedCodes: string[]; artifactHashes?: Record<string, string> }>;
    };
    expect(index.cases.length).toBe(built.cases.length);
    for (const entry of index.cases) {
      const receipt = JSON.parse(readFileSync(`${dir}/${entry.file}`, "utf8")) as ReceiptV1;
      const result = verifyReceipt(receipt, registry, { artifactHashes: entry.artifactHashes });
      expect(result.ok, entry.id).toBe(false);
      expect(
        entry.expectedCodes.some((code) => result.errors.some((error) => error.code === code)),
        `${entry.id}: expected one of ${entry.expectedCodes.join(",")} in ${result.errors.map((e) => e.code).join(",")}`,
      ).toBe(true);
    }
  });
});

describe("eval v1 fixture suite (browser-backed)", () => {
  it("meets the Phase 1 precision/recall/TDR/determinism/admission thresholds", async () => {
    const report = await runEvalSuite();
    expect(report.metrics.precision).not.toBeNull();
    expect(report.metrics.precision!).toBeGreaterThanOrEqual(EVAL_V1_THRESHOLDS.precisionMin);
    expect(report.metrics.recall!).toBeGreaterThanOrEqual(EVAL_V1_THRESHOLDS.recallMin);
    expect(report.metrics.controlFpr).toBe(0);
    expect(report.metrics.controlFindings).toBe(0);
    expect(report.metrics.tdr!).toBeGreaterThanOrEqual(EVAL_V1_THRESHOLDS.tdrMin);
    expect(report.metrics.tamper.rejected).toBe(report.metrics.tamper.total);
    expect(report.metrics.determinismJaccard).toBe(1);
    expect(report.admission.passed).toBe(report.admission.total);
    expect(report.admission.rules.every((rule) => rule.decoyChecks.length >= 1)).toBe(true);
    expect(report.metrics.scan.maxFileMs).toBeLessThan(EVAL_V1_THRESHOLDS.scanMaxFileMs);
    expect(report.gates).toEqual(
      expect.objectContaining({
        precision: true,
        recall: true,
        controlFpr: true,
        tdr: true,
        determinism: true,
        admission: true,
        scanSpeed: true,
      }),
    );
    expect(report.allPassed).toBe(true);

    const byApp = Object.fromEntries(report.fixtures.map((fixture) => [fixture.app, fixture]));
    expect(byApp.clean?.findings).toBe(0);
    expect(byApp.unconventional?.findings).toBe(0);
    expect(byApp["state-decoy"]?.findings).toBe(0);
    expect(byApp["state-decoy"]?.budgetViolations).toBe(0);
    expect(byApp["state-decoy"]?.budgetStateStripped).toBeGreaterThanOrEqual(4);
    expect(byApp.broken?.probeVerdict.status).toBe("FAIL");
    expect(byApp.broken?.budgetViolations).toBeGreaterThanOrEqual(2);
  }, 240000);
});
