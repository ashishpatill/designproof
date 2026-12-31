import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { verifyReceipt, type RuleRegistry } from "@designproof/receipt";
import { runFixtureEngine, findingKey, type FixtureEngineResult, type NormalizedFinding } from "./engine";
import { jaccard, type BinaryConfusionCounts } from "./metrics";
import { parseEvalSuite } from "./manifest";
import { buildTamperPack } from "./tamper";
import type { EvalSuiteManifest } from "@designproof/schema";

export interface EvalThresholds {
  precisionMin: number;
  recallMin: number;
  controlFprMax: number;
  tdrMin: number;
  determinismMin: number;
  scanMaxFileMs: number;
}

export const EVAL_V1_THRESHOLDS: EvalThresholds = {
  precisionMin: 0.98,
  recallMin: 0.98,
  controlFprMax: 0,
  tdrMin: 0.97,
  determinismMin: 1,
  scanMaxFileMs: 150,
};

export interface RuleAdmissionReport {
  ruleId: string;
  detectedInstancesInBroken: number;
  requiredInstances: number;
  decoyChecks: Array<{ decoy: string; app: string; ok: boolean }>;
  ok: boolean;
  reasons: string[];
}

export interface TamperCaseReport {
  id: string;
  ok: boolean;
  rejected: boolean;
  codes: string[];
}

export interface EvalReport {
  schemaVersion: 1;
  suiteId: string;
  measuredAt: string;
  durationMs: number;
  fixtures: Array<{
    app: string;
    durationMs: number;
    findings: number;
    ruleIds: string[];
    scanMaxFileMs: number;
    probeVerdict: FixtureEngineResult["probe"]["verdict"];
    budgetViolations: number;
    budgetStateStripped: number;
    budgetClusters: number;
  }>;
  metrics: {
    precision: number | null;
    recall: number | null;
    controlFpr: number | null;
    tdr: number | null;
    determinismJaccard: number;
    confusion: BinaryConfusionCounts;
    controlFindings: number;
    tamper: { total: number; rejected: number };
    scan: { maxFileMs: number };
  };
  admission: {
    total: number;
    passed: number;
    rules: RuleAdmissionReport[];
  };
  tamper: {
    total: number;
    rejected: number;
    cases: TamperCaseReport[];
  };
  determinism: {
    jaccard: number;
    findingCountA: number;
    findingCountB: number;
  };
  thresholds: EvalThresholds;
  gates: Record<string, boolean>;
  allPassed: boolean;
}

/** Locate the monorepo root containing fixtures/v2. */
export function findEvalRepoRoot(start?: string): string {
  const candidates = [start, process.cwd(), path.dirname(fileURLToPath(import.meta.url))].filter(
    (value): value is string => typeof value === "string" && value.length > 0,
  );
  for (const candidate of candidates) {
    let dir = path.resolve(candidate);
    for (let i = 0; i < 10; i += 1) {
      if (existsSync(path.join(dir, "fixtures/v2"))) return dir;
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  throw new Error("could not locate repo root containing fixtures/v2");
}

export function loadEvalSuiteV2(): EvalSuiteManifest {
  const raw = JSON.parse(readFileSync(new URL("../fixtures/suite.v2.json", import.meta.url), "utf8")) as unknown;
  return parseEvalSuite(raw);
}

function ruleOfLabel(label: string): string {
  return label.split(":")[0] ?? label;
}

function decoyAppName(label: string): string {
  return label.split("/")[0] ?? label;
}

function findingInstances(findings: NormalizedFinding[], ruleId: string): number {
  return findings.filter((finding) => finding.ruleId === ruleId).reduce((sum, finding) => sum + finding.instances, 0);
}

export interface RunEvalOptions {
  repoRoot?: string;
  registry?: RuleRegistry;
  thresholds?: EvalThresholds;
  /** Skip the second engine run used for determinism (faster unit runs). */
  skipDeterminism?: boolean;
}

/** Execute eval v1: five controls + tamper pack + admission + determinism. */
export async function runEvalSuite(options: RunEvalOptions = {}): Promise<EvalReport> {
  const started = Date.now();
  const repoRoot = options.repoRoot ?? findEvalRepoRoot();
  const suite = loadEvalSuiteV2();
  const registry = options.registry ?? (await import("@designproof/receipt")).loadBundledRuleRegistry();
  const thresholds = options.thresholds ?? EVAL_V1_THRESHOLDS;

  const tamperControls = suite.controls.filter((control) => control.kind === "tamper");
  const engineControls = suite.controls.filter((control) => control.kind !== "tamper");
  const results = new Map<string, FixtureEngineResult>();
  const fixtureOrder: string[] = [];
  for (const control of engineControls) {
    const target = path.resolve(repoRoot, control.target);
    const result = await runFixtureEngine(target);
    results.set(control.id, result);
    fixtureOrder.push(control.id);
  }

  // Determinism: second full engine run on the broken fixture.
  let determinismJaccard = 1;
  let findingCountA = 0;
  let findingCountB = 0;
  if (!options.skipDeterminism) {
    const broken = engineControls.find((control) => control.kind === "broken");
    if (broken) {
      const first = results.get(broken.id);
      const second = await runFixtureEngine(path.resolve(repoRoot, broken.target));
      const firstKeys = (first?.findings ?? []).map(findingKey).sort();
      const secondKeys = second.findings.map(findingKey).sort();
      findingCountA = firstKeys.length;
      findingCountB = secondKeys.length;
      determinismJaccard = jaccard(firstKeys, secondKeys);
    }
  }

  // Presence-level confusion: each fixture × registry rule is one case.
  const confusion: BinaryConfusionCounts = { truePositives: 0, falsePositives: 0, falseNegatives: 0, trueNegatives: 0 };
  let controlFindings = 0;
  for (const control of engineControls) {
    const result = results.get(control.id);
    const findings = result?.findings ?? [];
    const expected = new Set(control.plantedDefects.map(ruleOfLabel));
    if (control.kind !== "broken") controlFindings += findings.length;
    for (const rule of registry.rules) {
      const expectedPresent = expected.has(rule.ruleId);
      const predictedPresent = findings.some((finding) => finding.ruleId === rule.ruleId);
      if (expectedPresent && predictedPresent) confusion.truePositives += 1;
      else if (!expectedPresent && predictedPresent) confusion.falsePositives += 1;
      else if (expectedPresent && !predictedPresent) confusion.falseNegatives += 1;
      else confusion.trueNegatives += 1;
    }
  }

  const brokenControl = suite.controls.find((control) => control.kind === "broken");
  const brokenFindings = brokenControl ? (results.get(brokenControl.id)?.findings ?? []) : [];
  const totalTP = confusion.truePositives;
  const precision = totalTP + confusion.falsePositives > 0 ? totalTP / (totalTP + confusion.falsePositives) : null;
  const recall = totalTP + confusion.falseNegatives > 0 ? totalTP / (totalTP + confusion.falseNegatives) : null;
  const controlFpr =
    confusion.falsePositives + confusion.trueNegatives > 0
      ? confusion.falsePositives / (confusion.falsePositives + confusion.trueNegatives)
      : null;

  // Rule admission: ≥2 detected instances in broken + ≥1 decoy control with 0 findings.
  const admissionRules: RuleAdmissionReport[] = [];
  for (const rule of registry.rules) {
    const reasons: string[] = [];
    const instances = findingInstances(brokenFindings, rule.ruleId);
    if (instances < 2) reasons.push(`only ${instances} detected instance(s) in broken; need >= 2`);
    const decoyChecks: RuleAdmissionReport["decoyChecks"] = [];
    for (const decoy of rule.admission.decoys) {
      const app = decoyAppName(decoy);
      const result = results.get(app);
      if (!result) {
        // Registry admission may reference a supporting fixture outside the suite.
        decoyChecks.push({ decoy, app, ok: false });
        reasons.push(`decoy fixture "${app}" is not an active suite control`);
        continue;
      }
      const hits = result.findings.filter((finding) => finding.ruleId === rule.ruleId).length;
      const ok = hits === 0;
      decoyChecks.push({ decoy, app, ok });
      if (!ok) reasons.push(`decoy "${decoy}" produced ${hits} finding(s) for ${rule.ruleId}`);
    }
    admissionRules.push({
      ruleId: rule.ruleId,
      detectedInstancesInBroken: instances,
      requiredInstances: 2,
      decoyChecks,
      ok: reasons.length === 0,
      reasons,
    });
  }
  const admissionPassed = admissionRules.filter((rule) => rule.ok).length;

  // Tamper pack.
  const pack = buildTamperPack(registry);
  const tamperCases: TamperCaseReport[] = [];
  for (const tamperCase of pack.cases) {
    const result = verifyReceipt(tamperCase.receipt, registry, {
      artifactHashes: tamperCase.artifactHashes,
    });
    const codes = result.errors.map((error) => error.code);
    const matched = tamperCase.expectedCodes.some((code) => codes.includes(code));
    const rejected = !result.ok && matched;
    tamperCases.push({ id: tamperCase.id, ok: rejected, rejected, codes });
  }
  const tamperRejected = tamperCases.filter((item) => item.rejected).length;
  const tdr = tamperCases.length > 0 ? tamperRejected / tamperCases.length : null;

  const scanMaxFileMs = Math.max(0, ...Array.from(results.values()).map((result) => result.scan.maxFileMs));
  const fixtures = fixtureOrder.map((app) => {
    const result = results.get(app)!;
    return {
      app,
      durationMs: result.durationMs,
      findings: result.findings.length,
      ruleIds: [...new Set(result.findings.map((finding) => finding.ruleId))].sort(),
      scanMaxFileMs: result.scan.maxFileMs,
      probeVerdict: result.probe.verdict,
      budgetViolations: result.budget.violations.length,
      budgetStateStripped: result.budget.stateStripped,
      budgetClusters: result.budget.clusters.length,
    };
  });

  const gates: Record<string, boolean> = {
    precision: precision !== null && precision >= thresholds.precisionMin,
    recall: recall !== null && recall >= thresholds.recallMin,
    controlFpr: controlFpr !== null && controlFpr <= thresholds.controlFprMax && controlFindings === 0,
    tdr: tdr !== null && tdr >= thresholds.tdrMin,
    determinism: determinismJaccard >= thresholds.determinismMin,
    admission: admissionPassed === admissionRules.length,
    scanSpeed: scanMaxFileMs < thresholds.scanMaxFileMs,
  };
  const allPassed = Object.values(gates).every(Boolean);

  return {
    schemaVersion: 1,
    suiteId: suite.suiteId,
    measuredAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    fixtures,
    metrics: {
      precision,
      recall,
      controlFpr,
      tdr,
      determinismJaccard,
      confusion,
      controlFindings,
      tamper: { total: tamperCases.length, rejected: tamperRejected },
      scan: { maxFileMs: scanMaxFileMs },
    },
    admission: { total: admissionRules.length, passed: admissionPassed, rules: admissionRules },
    tamper: { total: tamperCases.length, rejected: tamperRejected, cases: tamperCases },
    determinism: { jaccard: determinismJaccard, findingCountA, findingCountB },
    thresholds,
    gates,
    allPassed,
  };
}

/** Write the tamper pack fixture directory (base + cases + index) for static auditability. */
export function writeTamperPackFixture(outDir: string, registry?: RuleRegistry): { files: string[]; total: number } {
  const pack = buildTamperPack(registry);
  mkdirSync(outDir, { recursive: true });
  const files: string[] = [];
  writeFileSync(path.join(outDir, "base-receipt.json"), `${JSON.stringify(pack.base, null, 2)}\n`, "utf8");
  files.push("base-receipt.json");
  const index: Array<{ id: string; description: string; file: string; expectedCodes: string[]; artifactHashes?: Record<string, string> }> = [];
  for (const tamperCase of pack.cases) {
    const file = `${tamperCase.id}.json`;
    writeFileSync(path.join(outDir, file), `${JSON.stringify(tamperCase.receipt, null, 2)}\n`, "utf8");
    files.push(file);
    index.push({
      id: tamperCase.id,
      description: tamperCase.description,
      file,
      expectedCodes: tamperCase.expectedCodes,
      ...(tamperCase.artifactHashes ? { artifactHashes: tamperCase.artifactHashes } : {}),
    });
  }
  writeFileSync(path.join(outDir, "index.json"), `${JSON.stringify({ schemaVersion: 1, base: "base-receipt.json", cases: index }, null, 2)}\n`, "utf8");
  files.push("index.json");
  return { files, total: pack.cases.length };
}

/** Plain benchmark view used by the baseline file and CI gate script. */
export interface EvalBaseline {
  schemaVersion: 1;
  suiteId: string;
  phase: "1";
  measuredAt: string;
  metrics: {
    precision: number | null;
    recall: number | null;
    controlFpr: number | null;
    tdr: number | null;
    determinismJaccard: number;
    controlFindings: number;
    scanMaxFileMs: number;
  };
  fixtures: EvalReport["fixtures"];
  admission: { total: number; passed: number };
  tamper: { total: number; rejected: number };
  allPassed: boolean;
}

export function toBaseline(report: EvalReport): EvalBaseline {
  return {
    schemaVersion: 1,
    suiteId: report.suiteId,
    phase: "1",
    measuredAt: report.measuredAt,
    metrics: {
      precision: report.metrics.precision,
      recall: report.metrics.recall,
      controlFpr: report.metrics.controlFpr,
      tdr: report.metrics.tdr,
      determinismJaccard: report.metrics.determinismJaccard,
      controlFindings: report.metrics.controlFindings,
      scanMaxFileMs: report.metrics.scan.maxFileMs,
    },
    fixtures: report.fixtures,
    admission: { total: report.admission.total, passed: report.admission.passed },
    tamper: report.tamper,
    allPassed: report.allPassed,
  };
}
