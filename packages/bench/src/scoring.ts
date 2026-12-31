import { BenchSubmission, type BenchMetrics, type BenchRunGates, type BenchSubmission as Submission, type BenchSuiteManifest as Suite } from "@designproof/schema";
import type { BinaryConfusionCounts } from "@designproof/eval";
import { canonicalSha256 } from "@designproof/receipt";
import { suiteSha256 } from "./manifest";

/**
 * Deterministic DesignBench scoring (spec: docs/features/designbench.md).
 *
 * Presence-level confusion over fixtures × rule universe, where the universe is
 * (planted defects ∪ rules predicted by the submission):
 *  - broken fixture: planted defect rule ids must be present;
 *  - clean / unconventional / decoy controls: no predicted rule ids allowed.
 * precision = TP/(TP+FP), recall = TP/(TP+FN), controlFpr = control FP / (control FP + control TN).
 * tamper TDR = rejected / total submitted tamper decisions.
 * determinism = mean of submitted per-fixture Jaccard values (null if absent).
 */

export const BENCH_THRESHOLDS = {
  precisionMin: 0.98,
  recallMin: 0.98,
  controlFprMax: 0,
  tamperTdrMin: 0.97,
  determinismMin: 0.99,
} as const;

export interface BenchScoreResult {
  suiteId: string;
  suiteSha256: string;
  submissionSha256: string;
  metrics: BenchMetrics;
  gates: BenchRunGates;
  allPassed: boolean;
  confusion: BinaryConfusionCounts;
  unknownFixtureIds: string[];
  missingFixtureIds: string[];
  schemaValid: boolean;
  errors: string[];
  scoreHash: string;
}

export const BENCH_SCORING_VERSION = "designbench-scoring/v1" as const;

export function scoreSubmission(suiteInput: Suite, submissionInput: unknown): BenchScoreResult {
  const suite = suiteInput;
  const parsed = BenchSubmission.safeParse(submissionInput);
  const emptyConfusion: BinaryConfusionCounts = {
    truePositives: 0,
    falsePositives: 0,
    falseNegatives: 0,
    trueNegatives: 0,
  };
  if (!parsed.success) {
    return {
      suiteId: suite.suiteId,
      suiteSha256: suiteSha256(suite),
      submissionSha256: canonicalSha256(submissionInput ?? null),
      metrics: {
        precision: null,
        recall: null,
        controlFpr: null,
        tamperTdr: null,
        determinismJaccard: null,
        plantedTotal: 0,
        plantedDetected: 0,
        controlFalsePositives: 0,
        controlRuleChecks: 0,
        tamperTotal: 0,
        tamperRejected: 0,
        fixturesEvaluated: 0,
      },
      gates: { integrity: false, precision: false, recall: false, controlFpr: false, tamperTdr: false, determinism: false },
      allPassed: false,
      confusion: emptyConfusion,
      unknownFixtureIds: [],
      missingFixtureIds: [],
      schemaValid: false,
      errors: parsed.error.issues.map((issue) => `${issue.path.join(".") || "submission"}: ${issue.message}`),
      scoreHash: canonicalSha256({ suite: suiteSha256(suite), invalid: true }),
    };
  }
  const submission: Submission = parsed.data;
  const expectedSuiteSha = suiteSha256(suite);

  const errors: string[] = [];
  const integrityReasons: string[] = [];
  if (submission.suiteId !== suite.suiteId) {
    integrityReasons.push(`submission suiteId ${submission.suiteId} does not match suite ${suite.suiteId}`);
  }
  if (submission.suiteSha256 !== expectedSuiteSha) {
    integrityReasons.push("submission suiteSha256 does not match the suite manifest digest");
  }
  const suiteFixtureIds = new Set(suite.fixtures.map((fixture) => fixture.id));
  const submitted = new Map(submission.fixtures.map((fixture) => [fixture.fixtureId, fixture]));
  const unknownFixtureIds = submission.fixtures
    .map((fixture) => fixture.fixtureId)
    .filter((id) => !suiteFixtureIds.has(id))
    .sort();
  if (unknownFixtureIds.length > 0) {
    integrityReasons.push(`unknown fixture ids: ${unknownFixtureIds.join(", ")}`);
  }
  const missingFixtureIds = suite.fixtures
    .filter((fixture) => !submitted.has(fixture.id))
    .map((fixture) => fixture.id)
    .sort();
  if (missingFixtureIds.length > 0) {
    integrityReasons.push(`missing fixtures: ${missingFixtureIds.join(", ")}`);
  }

  const brokenFixtures = suite.fixtures.filter((fixture) => fixture.kind === "broken");
  const controlFixtures = suite.fixtures.filter(
    (fixture) => fixture.kind === "clean" || fixture.kind === "unconventional" || fixture.kind === "decoy",
  );

  // Rule universe = planted defects ∪ predicted rules, sorted.
  const universe = new Set<string>();
  for (const fixture of brokenFixtures) for (const ruleId of fixture.plantedDefects) universe.add(ruleId);
  for (const fixture of submission.fixtures) for (const finding of fixture.findings) universe.add(finding.ruleId);
  const universeSorted = [...universe].sort();

  const confusion: BinaryConfusionCounts = {
    truePositives: 0,
    falsePositives: 0,
    falseNegatives: 0,
    trueNegatives: 0,
  };
  let plantedTotal = 0;
  let plantedDetected = 0;
  let controlFalsePositives = 0;
  let controlRuleChecks = 0;

  for (const fixture of suite.fixtures) {
    const predicted = new Set((submitted.get(fixture.id)?.findings ?? []).map((finding) => finding.ruleId));
    const expected = new Set(fixture.kind === "broken" ? fixture.plantedDefects : []);
    if (fixture.kind === "broken") {
      plantedTotal += expected.size;
      for (const ruleId of expected) if (predicted.has(ruleId)) plantedDetected += 1;
    } else if (fixture.kind === "clean" || fixture.kind === "unconventional" || fixture.kind === "decoy") {
      controlRuleChecks += universeSorted.length;
      for (const ruleId of predicted) if (universeSorted.includes(ruleId)) controlFalsePositives += 1;
    }
    for (const ruleId of universeSorted) {
      const expectedPresent = expected.has(ruleId);
      const predictedPresent = predicted.has(ruleId);
      if (expectedPresent && predictedPresent) confusion.truePositives += 1;
      else if (!expectedPresent && predictedPresent) confusion.falsePositives += 1;
      else if (expectedPresent && !predictedPresent) confusion.falseNegatives += 1;
      else confusion.trueNegatives += 1;
    }
  }

  const precision =
    confusion.truePositives + confusion.falsePositives > 0
      ? confusion.truePositives / (confusion.truePositives + confusion.falsePositives)
      : null;
  const recall =
    confusion.truePositives + confusion.falseNegatives > 0
      ? confusion.truePositives / (confusion.truePositives + confusion.falseNegatives)
      : null;

  // Control FPR: fraction of control fixture × universe cells that were falsely flagged.
  // Count control predicted cells over the universe (out-of-universe can't occur by construction).
  let controlTp = 0;
  let controlFp = 0;
  let controlTn = 0;
  for (const fixture of controlFixtures) {
    const predicted = new Set((submitted.get(fixture.id)?.findings ?? []).map((finding) => finding.ruleId));
    for (const ruleId of universeSorted) {
      if (predicted.has(ruleId)) {
        controlFp += 1;
        void controlTp;
      } else {
        controlTn += 1;
      }
    }
  }
  controlFalsePositives = controlFp;
  controlRuleChecks = controlFp + controlTn;
  const controlFpr = controlFp + controlTn > 0 ? controlFp / (controlFp + controlTn) : null;

  const tamperTotal = submission.tamperDecisions.length;
  const tamperRejected = submission.tamperDecisions.filter((decision) => decision.rejected).length;
  const tamperTdr = tamperTotal > 0 ? tamperRejected / tamperTotal : null;

  const determinismValues = submission.fixtures
    .map((fixture) => fixture.determinismJaccard)
    .filter((value): value is number => typeof value === "number");
  const determinismJaccard =
    determinismValues.length > 0
      ? determinismValues.reduce((sum, value) => sum + value, 0) / determinismValues.length
      : null;

  const metrics: BenchMetrics = {
    precision,
    recall,
    controlFpr,
    tamperTdr,
    determinismJaccard,
    plantedTotal,
    plantedDetected,
    controlFalsePositives,
    controlRuleChecks,
    tamperTotal,
    tamperRejected,
    fixturesEvaluated: suite.fixtures.length - missingFixtureIds.length,
  };

  const gates: BenchRunGates = {
    integrity: integrityReasons.length === 0,
    precision: precision !== null && precision >= BENCH_THRESHOLDS.precisionMin,
    recall: recall !== null && recall >= BENCH_THRESHOLDS.recallMin,
    controlFpr: controlFpr !== null && controlFpr <= BENCH_THRESHOLDS.controlFprMax,
    tamperTdr: tamperTdr !== null && tamperTdr >= BENCH_THRESHOLDS.tamperTdrMin,
    determinism: determinismJaccard !== null && determinismJaccard >= BENCH_THRESHOLDS.determinismMin,
  };
  const allPassed = Object.values(gates).every(Boolean);
  errors.push(...integrityReasons);
  const submissionSha256 = canonicalSha256(submission);
  const scoreHash = canonicalSha256({
    version: BENCH_SCORING_VERSION,
    suiteSha256: expectedSuiteSha,
    submissionSha256,
    metrics,
    gates,
    allPassed,
  });
  return {
    suiteId: suite.suiteId,
    suiteSha256: expectedSuiteSha,
    submissionSha256,
    metrics,
    gates,
    allPassed,
    confusion,
    unknownFixtureIds,
    missingFixtureIds,
    schemaValid: true,
    errors,
    scoreHash,
  };
}

/** Convert a contention confusion result into display strings. */
export function describeConfusion(confusion: BinaryConfusionCounts): string {
  return `TP=${confusion.truePositives} FP=${confusion.falsePositives} FN=${confusion.falseNegatives} TN=${confusion.trueNegatives}`;
}
