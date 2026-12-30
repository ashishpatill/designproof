import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  controlsByKind,
  controlFalsePositiveRate,
  getEvalScaffoldStatus,
  jaccard,
  listControlKinds,
  parseEvalSuite,
  precision,
  recall,
} from "../src/index";

const suiteJson = JSON.parse(
  readFileSync(new URL("../fixtures/suite.v1.json", import.meta.url), "utf8"),
) as unknown;

describe("eval scaffold manifest", () => {
  it("declares the broken, clean, unconventional and tamper controls as scaffold", () => {
    const suite = parseEvalSuite(suiteJson);
    expect(suite.status).toBe("scaffold");
    expect(listControlKinds(suite)).toEqual(["broken", "clean", "unconventional", "tamper"]);
    for (const control of suite.controls) {
      expect(control.status).toBe("scaffold");
    }
    expect(controlsByKind(suite, "tamper")).toHaveLength(1);
    expect(controlsByKind(suite, "broken")[0]?.plantedDefects).toEqual([]);
  });

  it("rejects duplicate control ids and active broken controls with no planted defects", () => {
    const suite = parseEvalSuite(suiteJson);
    expect(() =>
      parseEvalSuite({ ...suite, controls: [...suite.controls, suite.controls[0]] }),
    ).toThrow();
    const first = suite.controls[0]!;
    expect(() =>
      parseEvalSuite({
        ...suite,
        controls: [{ ...first, status: "active", plantedDefects: [] }],
      }),
    ).toThrow();
  });

  it("reports not_run with null metrics instead of invented numbers", () => {
    const status = getEvalScaffoldStatus(suiteJson);
    expect(status.status).toBe("not_run");
    expect(status.metrics).toBeNull();
    expect(status.reason).toContain("Phase 0 scaffold");
  });
});

describe("eval metric helpers (pure formulas; no run claimed)", () => {
  it("returns null when a denominator is zero", () => {
    const empty = { truePositives: 0, falsePositives: 0, falseNegatives: 0, trueNegatives: 0 };
    expect(precision(empty)).toBeNull();
    expect(recall(empty)).toBeNull();
    expect(controlFalsePositiveRate(empty)).toBeNull();
  });

  it("computes precision, recall and control FPR from confusion counts", () => {
    const counts = { truePositives: 2, falsePositives: 1, falseNegatives: 1, trueNegatives: 4 };
    expect(precision(counts)).toBeCloseTo(2 / 3);
    expect(recall(counts)).toBeCloseTo(2 / 3);
    expect(controlFalsePositiveRate(counts)).toBeCloseTo(1 / 5);
  });

  it("computes Jaccard similarity of id sets", () => {
    expect(jaccard(["a", "b"], ["b", "c"])).toBeCloseTo(1 / 3);
    expect(jaccard(["a", "a"], ["a"])).toBe(1);
    expect(jaccard([], [])).toBe(1);
    expect(jaccard(["a"], ["b"])).toBe(0);
  });
});
