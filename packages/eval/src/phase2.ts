import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadParityFixture,
  runAgentUiHarness,
  runStateMatrix,
  evaluateParity,
  type StateMatrixResult,
  type AgentUiResult,
  type ParityResult,
} from "@designproof/probe";
import { loadRuleRegistryFile, type RuleRegistry } from "@designproof/receipt";
import { startStaticServer } from "./server";

/**
 * Phase 2 eval: state matrix, Agent-UI grammar pack and mockup parity beta.
 *
 * Admission mirrors Phase 1: every rule needs >= 2 detected positives in a
 * broken/positive fixture and 0 findings in at least one decoy control.
 */

export interface Phase2ControlReport {
  id: string;
  kind: "state" | "agent" | "parity";
  target: string;
  status: string;
  durationMs: number;
  findings: number;
  ruleInstances: Record<string, number>;
  detail: string[];
}

export interface Phase2RuleAdmission {
  ruleId: string;
  subsystem: "state" | "agent" | "parity";
  tieBreaker: string;
  registryEntry: boolean;
  positivesDetected: number;
  requiredPositives: number;
  decoyChecks: Array<{ decoy: string; app: string; ok: boolean }>;
  ok: boolean;
  reasons: string[];
}

export interface Phase2EvalReport {
  schemaVersion: 1;
  phase: "2";
  suiteId: string;
  generatedAt: string;
  durationMs: number;
  controls: Phase2ControlReport[];
  admission: { total: number; passed: number; rules: Phase2RuleAdmission[] };
  stateMatrix: {
    brokenStatus: string;
    cleanStatus: string;
    cleanFindings: number;
    brokenRuleInstances: Record<string, number>;
  };
  agentUi: {
    brokenStatus: string;
    cleanStatus: string;
    cleanFindings: number;
    brokenRuleInstances: Record<string, number>;
  };
  parity: {
    exactStatus: string;
    colorStatus: string;
    spacingStatus: string;
    exactFindings: number;
    ruleInstances: Record<string, number>;
  };
  passed: boolean;
}

export interface Phase2EvalOptions {
  repoRoot?: string;
  /** Override the Phase 2 registry path. */
  registryPath?: string;
}

const STATE_ENVS = ["desktop-1280", "mobile-360", "reflow-320", "rtl", "dark", "light", "zoom-200"] as const;

function stateFindings(result: StateMatrixResult): { findings: number; instances: Record<string, number>; details: string[] } {
  const instances: Record<string, number> = {};
  const details: string[] = [];
  for (const rule of result.rules) {
    instances[rule.ruleId] = rule.status === "FAIL" ? rule.instances : 0;
    if (rule.status === "FAIL") details.push(`${rule.ruleId}:${rule.instances}`);
  }
  return { findings: result.findings.length, instances, details };
}

function agentFindings(result: AgentUiResult): { findings: number; instances: Record<string, number>; details: string[] } {
  const instances: Record<string, number> = {};
  const details: string[] = [];
  for (const rule of result.rules) {
    instances[rule.ruleId] = rule.status === "FAIL" ? rule.instances : 0;
    if (rule.status === "FAIL") details.push(`${rule.ruleId}:${rule.instances}`);
  }
  return { findings: result.findings.length, instances, details };
}

function parityFindings(result: ParityResult): { findings: number; instances: Record<string, number>; details: string[] } {
  const instances: Record<string, number> = {};
  const details: string[] = [];
  for (const rule of result.rules) {
    instances[rule.ruleId] = rule.status === "FAIL" ? rule.instances : 0;
    if (rule.status === "FAIL") details.push(`${rule.ruleId}:${rule.instances}`);
  }
  return { findings: result.findings.length, instances, details };
}

function addInstances(target: Record<string, number>, source: Record<string, number>): void {
  for (const [ruleId, count] of Object.entries(source)) {
    target[ruleId] = (target[ruleId] ?? 0) + count;
  }
}

export async function runPhase2Eval(options: Phase2EvalOptions = {}): Promise<Phase2EvalReport> {
  const started = Date.now();
  const repoRoot = options.repoRoot ?? resolve(fileURLToPath(new URL(".", import.meta.url)), "../../..");
  const registryPath = options.registryPath ?? resolve(repoRoot, "packages/receipt/registry/rules.phase2.v1.json");
  if (!existsSync(registryPath)) {
    throw new Error(`Phase 2 registry not found at ${registryPath}`);
  }
  const registry: RuleRegistry = loadRuleRegistryFile(registryPath);

  const controls: Phase2ControlReport[] = [];
  const resultsByFixture = new Map<string, Record<string, number>>();

  async function serveFixture(name: string): Promise<{ url: string; close: () => Promise<void> }> {
    const dir = resolve(repoRoot, "fixtures/v2", name);
    if (!existsSync(dir)) throw new Error(`fixture not found: ${dir}`);
    const server = await startStaticServer(dir);
    return { url: server.url, close: server.close };
  }

  // ---- State fixtures
  const stateBrokenServer = await serveFixture("state-broken");
  let stateBroken: StateMatrixResult;
  try {
    stateBroken = await runStateMatrix({
      baseUrl: stateBrokenServer.url,
      routes: ["/"],
      roles: ["guest", "member"],
      environments: [...STATE_ENVS],
    });
  } finally {
    await stateBrokenServer.close();
  }
  const stateBrokenStats = stateFindings(stateBroken);
  resultsByFixture.set("state-broken", stateBrokenStats.instances);
  controls.push({
    id: "state-broken",
    kind: "state",
    target: "fixtures/v2/state-broken",
    status: stateBroken.status,
    durationMs: stateBroken.durationMs,
    findings: stateBrokenStats.findings,
    ruleInstances: stateBrokenStats.instances,
    detail: stateBrokenStats.details,
  });

  const stateCleanServer = await serveFixture("state-clean");
  let stateClean: StateMatrixResult;
  try {
    stateClean = await runStateMatrix({
      baseUrl: stateCleanServer.url,
      routes: ["/"],
      roles: ["guest", "member"],
      environments: [...STATE_ENVS],
    });
  } finally {
    await stateCleanServer.close();
  }
  const stateCleanStats = stateFindings(stateClean);
  resultsByFixture.set("state-clean", stateCleanStats.instances);
  controls.push({
    id: "state-clean",
    kind: "state",
    target: "fixtures/v2/state-clean",
    status: stateClean.status,
    durationMs: stateClean.durationMs,
    findings: stateCleanStats.findings,
    ruleInstances: stateCleanStats.instances,
    detail: stateCleanStats.details,
  });

  // ---- Agent-UI fixtures
  const agentBrokenServer = await serveFixture("agent-broken");
  let agentBroken: AgentUiResult;
  try {
    agentBroken = await runAgentUiHarness({ baseUrl: agentBrokenServer.url, route: "/" });
  } finally {
    await agentBrokenServer.close();
  }
  const agentBrokenStats = agentFindings(agentBroken);
  resultsByFixture.set("agent-broken", agentBrokenStats.instances);
  controls.push({
    id: "agent-broken",
    kind: "agent",
    target: "fixtures/v2/agent-broken",
    status: agentBroken.status,
    durationMs: agentBroken.durationMs,
    findings: agentBrokenStats.findings,
    ruleInstances: agentBrokenStats.instances,
    detail: agentBrokenStats.details,
  });

  const agentCleanServer = await serveFixture("agent-clean");
  let agentClean: AgentUiResult;
  try {
    agentClean = await runAgentUiHarness({ baseUrl: agentCleanServer.url, route: "/" });
  } finally {
    await agentCleanServer.close();
  }
  const agentCleanStats = agentFindings(agentClean);
  resultsByFixture.set("agent-clean", agentCleanStats.instances);
  controls.push({
    id: "agent-clean",
    kind: "agent",
    target: "fixtures/v2/agent-clean",
    status: agentClean.status,
    durationMs: agentClean.durationMs,
    findings: agentCleanStats.findings,
    ruleInstances: agentCleanStats.instances,
    detail: agentCleanStats.details,
  });

  // ---- Parity fixtures (pure, no server)
  const parityResults: Record<string, ParityResult> = {};
  for (const fixture of ["parity-exact", "parity-color", "parity-spacing"]) {
    const result = evaluateParity(loadParityFixture(resolve(repoRoot, "fixtures/v2", fixture), fixture));
    parityResults[fixture] = result;
    const stats = parityFindings(result);
    resultsByFixture.set(fixture, stats.instances);
    controls.push({
      id: fixture,
      kind: "parity",
      target: `fixtures/v2/${fixture}`,
      status: result.status,
      durationMs: 0,
      findings: stats.findings,
      ruleInstances: stats.instances,
      detail: stats.details,
    });
  }
  const parityInstances: Record<string, number> = {};
  for (const fixture of ["parity-exact", "parity-color", "parity-spacing"]) {
    addInstances(parityInstances, parityFindings(parityResults[fixture]!).instances);
  }

  // Positive fixtures per subsystem (state-broken, agent-broken, parity-color/spacing).
  const positiveSources: Record<string, string[]> = {
    "DP-STATE": ["state-broken"],
    "DP-AGENT": ["agent-broken"],
    "DP-PARITY": ["parity-color", "parity-spacing"],
  };

  const admissionRules: Phase2RuleAdmission[] = [];
  for (const rule of registry.rules) {
    const prefix = rule.ruleId.replace(/-\d{3}$/, "");
    const subsystem = rule.ruleId.startsWith("DP-STATE")
      ? ("state" as const)
      : rule.ruleId.startsWith("DP-AGENT")
        ? ("agent" as const)
        : ("parity" as const);
    const reasons: string[] = [];
    const sourceIds = positiveSources[prefix] ?? [];
    let positivesDetected = 0;
    for (const sourceId of sourceIds) {
      positivesDetected += resultsByFixture.get(sourceId)?.[rule.ruleId] ?? 0;
    }
    if (positivesDetected < 2) {
      reasons.push(`only ${positivesDetected} detected positive instance(s); need >= 2`);
    }
    if (rule.admission.positives.length < 2) {
      reasons.push(`registry declares only ${rule.admission.positives.length} positive locator(s)`);
    }
    if (rule.admission.decoys.length < 1) {
      reasons.push("registry declares no decoy fixture");
    }
    if (!rule.tieBreaker || rule.tieBreaker.trim().length === 0) {
      reasons.push("tie-breaker is empty");
    }
    const decoyChecks: Phase2RuleAdmission["decoyChecks"] = [];
    for (const decoy of rule.admission.decoys) {
      const app = decoy.split("#")[0]?.split("/")[0] ?? decoy;
      const counts = resultsByFixture.get(app);
      if (!counts) {
        decoyChecks.push({ decoy, app, ok: false });
        reasons.push(`decoy fixture "${app}" has no control result`);
        continue;
      }
      const hits = counts[rule.ruleId] ?? 0;
      const ok = hits === 0;
      decoyChecks.push({ decoy, app, ok });
      if (!ok) reasons.push(`decoy "${decoy}" produced ${hits} finding(s) for ${rule.ruleId}`);
    }
    admissionRules.push({
      ruleId: rule.ruleId,
      subsystem,
      tieBreaker: rule.tieBreaker,
      registryEntry: true,
      positivesDetected,
      requiredPositives: 2,
      decoyChecks,
      ok: reasons.length === 0,
      reasons,
    });
  }
  const admissionPassed = admissionRules.filter((rule) => rule.ok).length;
  const passed =
    admissionPassed === admissionRules.length &&
    stateBrokenStats.findings > 0 &&
    stateCleanStats.findings === 0 &&
    agentBrokenStats.findings > 0 &&
    agentCleanStats.findings === 0 &&
    parityResults["parity-exact"]!.findings.length === 0 &&
    parityResults["parity-color"]!.findings.length > 0 &&
    parityResults["parity-spacing"]!.findings.length > 0;

  return {
    schemaVersion: 1,
    phase: "2",
    suiteId: "designproof-eval-phase2-v1",
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    controls,
    admission: { total: admissionRules.length, passed: admissionPassed, rules: admissionRules },
    stateMatrix: {
      brokenStatus: stateBroken.status,
      cleanStatus: stateClean.status,
      cleanFindings: stateCleanStats.findings,
      brokenRuleInstances: stateBrokenStats.instances,
    },
    agentUi: {
      brokenStatus: agentBroken.status,
      cleanStatus: agentClean.status,
      cleanFindings: agentCleanStats.findings,
      brokenRuleInstances: agentBrokenStats.instances,
    },
    parity: {
      exactStatus: parityResults["parity-exact"]!.status,
      colorStatus: parityResults["parity-color"]!.status,
      spacingStatus: parityResults["parity-spacing"]!.status,
      exactFindings: parityResults["parity-exact"]!.findings.length,
      ruleInstances: parityInstances,
    },
    passed,
  };
}

export function toPhase2Baseline(report: Phase2EvalReport): Record<string, unknown> {
  return {
    schemaVersion: 1,
    phase: "2",
    suiteId: report.suiteId,
    generatedAt: report.generatedAt,
    passed: report.passed,
    admission: { total: report.admission.total, passed: report.admission.passed },
    stateMatrix: {
      brokenStatus: report.stateMatrix.brokenStatus,
      cleanStatus: report.stateMatrix.cleanStatus,
      cleanFindings: report.stateMatrix.cleanFindings,
      brokenRuleInstances: report.stateMatrix.brokenRuleInstances,
    },
    agentUi: {
      brokenStatus: report.agentUi.brokenStatus,
      cleanStatus: report.agentUi.cleanStatus,
      cleanFindings: report.agentUi.cleanFindings,
      brokenRuleInstances: report.agentUi.brokenRuleInstances,
    },
    parity: {
      exactStatus: report.parity.exactStatus,
      colorStatus: report.parity.colorStatus,
      spacingStatus: report.parity.spacingStatus,
      exactFindings: report.parity.exactFindings,
      ruleInstances: report.parity.ruleInstances,
    },
    controls: report.controls.map((control) => ({
      id: control.id,
      kind: control.kind,
      status: control.status,
      findings: control.findings,
      ruleInstances: control.ruleInstances,
    })),
    rules: report.admission.rules.map((rule) => ({
      ruleId: rule.ruleId,
      subsystem: rule.subsystem,
      positivesDetected: rule.positivesDetected,
      decoyChecks: rule.decoyChecks,
      ok: rule.ok,
    })),
  };
}

export function loadPhase2Baseline(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}
