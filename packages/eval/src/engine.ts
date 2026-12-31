import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { runBudget, type BudgetReport } from "@designproof/budget";
import { runProbe, summarizeProbe, type ProbeReport, type ProbeVerdict } from "@designproof/probe";
import { scanDirectory, type ScanResult } from "@designproof/scan";
import { startStaticServer } from "./server";

export interface NormalizedFinding {
  ruleId: string;
  subsystem: "scan" | "probe" | "budget";
  severity: string;
  locator: string;
  predicate: string;
  /** How many distinct defect instances this finding represents (for admission counts). */
  instances: number;
}

export interface FixtureEngineResult {
  app: string;
  findings: NormalizedFinding[];
  scan: { files: number; findings: number; maxFileMs: number; durationMs: number };
  probe: { verdict: ProbeVerdict; gates: ProbeReport["gates"] };
  budget: Pick<BudgetReport, "controls" | "stateStripped" | "clusters" | "violations">;
  durationMs: number;
}

export const PROBE_GATE_RULE: Record<string, string> = {
  "probe.contrast": "DP-CONTRAST-001",
  "probe.horizontal-overflow": "DP-OVERFLOW-001",
  "probe.overlap": "DP-OVERLAP-001",
  "probe.text-clipping": "DP-CLIP-001",
  "probe.touch-target": "DP-TARGET-001",
  "probe.accessible-name": "DP-A11Y-001",
  "probe.focus-visible": "DP-FOCUS-001",
  "probe.concentric-radii": "DP-RADIUS-001",
  "probe.popover-origin": "DP-POPOVER-001",
  "probe.oklch-ceiling": "DP-COLOR-002",
};

function scanSeverityFor(root: string, ruleId: string): string {
  const declarations: Record<string, string> = {
    "DP-COLOR-001": "P0",
    "DP-TOKEN-001": "P0",
    "DP-TOKEN-002": "P0",
    "DP-TOKEN-003": "P0",
    "DP-SCALE-001": "P1",
    "DP-SCALE-002": "P1",
    "DP-MOTION-001": "P1",
    "DP-MOTION-002": "P1",
    "DP-LAYOUT-001": "P1",
    "DP-STATE-001": "P1",
    "DP-COPY-001": "P1",
    "DP-SLOP-001": "P1",
  };
  return declarations[ruleId] ?? "P1";
}

export function declaredTokensFor(root: string): string[] | undefined {
  const file = path.join(root, "design.tokens.json");
  if (!existsSync(file)) return undefined;
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as unknown;
    if (Array.isArray(raw)) return raw.filter((v): v is string => typeof v === "string");
    if (raw && typeof raw === "object" && Array.isArray((raw as { tokens?: unknown }).tokens)) {
      return (raw as { tokens: unknown[] }).tokens.filter((v): v is string => typeof v === "string");
    }
  } catch {
    // fall through
  }
  return undefined;
}

/** Run static scan + runtime probe + variant budget for one fixture app. */
export async function runFixtureEngine(appRoot: string, options: { keepArtifactsDir?: string } = {}): Promise<FixtureEngineResult> {
  const root = path.resolve(appRoot);
  const app = path.basename(root);
  const started = Date.now();
  const scratch = options.keepArtifactsDir ?? mkdtempSync(path.join(tmpdir(), "dp-eval-"));
  const probeOut = path.join(scratch, "probe");
  const budgetOut = path.join(scratch, "budget");

  const declaredTokens = declaredTokensFor(root);
  const scanStarted = Date.now();
  const scan: ScanResult = scanDirectory(root, declaredTokens ? { declaredTokens } : {});
  const scanDurationMs = Date.now() - scanStarted;
  const findings: NormalizedFinding[] = [];
  for (const finding of scan.findings) {
    findings.push({
      ruleId: finding.ruleId,
      subsystem: "scan",
      severity: finding.severity,
      locator: `${finding.evidenceDetail.file}:${finding.evidenceDetail.line}:${finding.evidenceDetail.column}`,
      predicate: `${finding.slug}: ${finding.evidence}`,
      instances: 1,
    });
  }

  const server = await startStaticServer(root);
  let probe: ProbeReport | undefined;
  let budget: BudgetReport | undefined;
  try {
    probe = await runProbe({ baseUrl: server.url, routes: ["/"], outDir: probeOut, timeoutMs: 20000 });
    for (const gate of probe.gates) {
      if (gate.status !== "FAIL") continue;
      const ruleId = PROBE_GATE_RULE[gate.id];
      if (!ruleId) continue;
      const details = Array.isArray(gate.details) ? gate.details.length : 0;
      const undersized =
        typeof gate.metrics === "object" && gate.metrics && "undersized" in gate.metrics
          ? Number((gate.metrics as { undersized?: unknown }).undersized) || 0
          : 0;
      findings.push({
        ruleId,
        subsystem: "probe",
        severity: gate.severity === "P0" ? "P0" : gate.severity === "P2" ? "P2" : "P1",
        locator: `${gate.id}@${gate.viewport}:${gate.route}`,
        predicate: gate.title,
        instances: Math.max(1, details, undersized),
      });
    }
    budget = await runBudget({ baseUrl: server.url, routes: ["/"], routesDir: root, outDir: budgetOut, timeoutMs: 20000 });
    for (const violation of budget.violations) {
      findings.push({
        ruleId: "DP-BUDGET-001",
        subsystem: "budget",
        severity: "P1",
        locator: `budget:${violation.role}`,
        predicate: `role ${violation.role} has ${violation.variants} variants (budget ${violation.budget})`,
        instances: 1,
      });
    }
  } finally {
    await server.close().catch(() => undefined);
    if (!options.keepArtifactsDir) rmSync(scratch, { recursive: true, force: true });
  }
  if (!probe || !budget) throw new Error(`fixture engine did not complete for ${app}`);
  probe = probe as ProbeReport;
  budget = budget as BudgetReport;
  return {
    app,
    findings,
    scan: {
      files: scan.files.length,
      findings: scan.findings.length,
      maxFileMs: Math.round(Math.max(0, ...scan.files.map((f) => f.durationMs))),
      durationMs: scanDurationMs,
    },
    probe: { verdict: summarizeProbe(probe), gates: probe.gates },
    budget: {
      controls: budget.controls,
      stateStripped: budget.stateStripped,
      clusters: budget.clusters,
      violations: budget.violations,
    },
    durationMs: Date.now() - started,
  };
}

export function findingKey(finding: Pick<NormalizedFinding, "ruleId" | "subsystem" | "locator">): string {
  return `${finding.ruleId}|${finding.subsystem}|${finding.locator}`;
}
