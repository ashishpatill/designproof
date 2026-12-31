import type { EvalSuiteManifest } from "@designproof/schema";
import { parseEvalSuite } from "./manifest";

/**
 * Eval metrics stub (DesignBench Phase 0 scaffold).
 *
 * The formulas are real pure functions so Phase 1 can reuse them, but NOTHING
 * in Phase 0 executes fixtures or admits rules. `getEvalScaffoldStatus` returns
 * explicit `not_run` + `metrics: null` rather than synthetic numbers.
 */

export interface BinaryConfusionCounts {
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  trueNegatives: number;
}

function safeRatio(numerator: number, denominator: number): number | null {
  if (denominator === 0) return null;
  return numerator / denominator;
}

/** Precision = TP / (TP + FP); null when there are no predicted positives. */
export function precision(counts: BinaryConfusionCounts): number | null {
  return safeRatio(counts.truePositives, counts.truePositives + counts.falsePositives);
}

/** Recall = TP / (TP + FN); null when there are no actual positives. */
export function recall(counts: BinaryConfusionCounts): number | null {
  return safeRatio(counts.truePositives, counts.truePositives + counts.falseNegatives);
}

/** Control false-positive rate = FP / (FP + TN); null when there are no negatives. */
export function controlFalsePositiveRate(counts: BinaryConfusionCounts): number | null {
  return safeRatio(counts.falsePositives, counts.falsePositives + counts.trueNegatives);
}

/** Jaccard similarity of two id sets; two empty sets are identical (1). */
export function jaccard(left: Iterable<string>, right: Iterable<string>): number {
  const a = new Set(left);
  const b = new Set(right);
  if (a.size === 0 && b.size === 0) return 1;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return intersection / union;
}

export interface EvalScaffoldStatus {
  status: "not_run";
  suiteId: string;
  reason: string;
  /** Always null in Phase 0 — no fixtures executed, no metrics claimed. */
  metrics: null;
}

/** Report honestly that the Phase 0 eval scaffold has run nothing yet. */
export function getEvalScaffoldStatus(input: unknown): EvalScaffoldStatus {
  const suite: EvalSuiteManifest = parseEvalSuite(input);
  return {
    status: "not_run",
    suiteId: suite.suiteId,
    reason:
      "Phase 0 scaffold: controls are declared but no fixtures were executed and no detector rules are wired. Metrics stay null until Phase 1.",
    metrics: null,
  };
}
