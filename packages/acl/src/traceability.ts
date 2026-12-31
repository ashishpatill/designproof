import {
  TraceabilityReport,
  TraceabilityRow,
  type RequirementGraph,
} from "@designproof/schema";

/**
 * Requirement-to-Pixel Traceability.
 *
 * Every requirement maps to a component/state and rendered evidence. Gaps,
 * orphan UI and unverified assumptions are reported — never smoothed over.
 */

export interface UiMapping {
  nodeId: string;
  component: string;
  state?: string;
  /** Requirement node ids this UI node claims to satisfy. */
  requirements: string[];
  /** Rendered evidence pointers (screenshot path, probe receipt id, DOM probe). */
  evidence: string[];
  verified: boolean;
}

export interface BuildTraceabilityOptions {
  graph: RequirementGraph;
  ui: UiMapping[];
  generatedAt?: string;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function buildTraceabilityReport(options: BuildTraceabilityOptions): TraceabilityReport {
  const requirements = options.graph.nodes.filter((node) => node.kind !== "unknown");
  const knownIds = new Set(options.graph.nodes.map((n) => n.id));
  const rows: TraceabilityRow[] = [];
  const orphanRequirements: string[] = [];
  const unverifiedAssumptions: string[] = [];
  let covered = 0;
  let verifiedCount = 0;
  for (const req of requirements) {
    const matches = options.ui.filter((ui) => ui.requirements.includes(req.id));
    const evidence = [...new Set(matches.flatMap((m) => m.evidence))];
    const component = matches[0]?.component;
    const state = matches.find((m) => m.state)?.state;
    const linked = matches.length > 0 && Boolean(component);
    const verified = linked && evidence.length > 0 && matches.every((m) => m.verified);
    if (linked && evidence.length > 0) covered += 1;
    if (verified) verifiedCount += 1;
    if (!linked) orphanRequirements.push(req.id);
    if (req.source === "assumption" && !verified) unverifiedAssumptions.push(req.id);
    const gap = !linked
      ? "no component/state maps to this requirement"
      : !verified
        ? "mapped but not backed by verified rendered evidence"
        : undefined;
    rows.push({
      requirementId: req.id,
      requirementTitle: req.title,
      source: req.source === "repo_fact" || req.source === "assumption" ? req.source : "user",
      ...(component ? { component } : {}),
      ...(state ? { state } : {}),
      evidence,
      verified,
      ...(gap ? { gap } : {}),
    });
  }
  const orphanUi: string[] = [];
  for (const ui of options.ui) {
    if (ui.requirements.length === 0) orphanUi.push(`${ui.nodeId}: UI node is not linked to any requirement`);
    for (const reqId of ui.requirements) {
      if (!knownIds.has(reqId)) orphanUi.push(`${ui.nodeId}: references unknown requirement ${reqId}`);
    }
  }
  const total = requirements.length;
  return TraceabilityReport.parse({
    schemaVersion: 1,
    graphId: options.graph.id,
    generatedAt: options.generatedAt ?? new Date(0).toISOString(),
    rows,
    coverage: total === 0 ? 0 : round3(covered / total),
    verifiedCoverage: total === 0 ? 0 : round3(verifiedCount / total),
    orphanRequirements,
    orphanUi,
    unverifiedAssumptions,
    totalRequirements: total,
    coveredRequirements: covered,
  });
}

export interface TraceabilityGate {
  id: "requirement-coverage";
  status: "PASS" | "FAIL";
  coverage: number;
  verifiedCoverage: number;
  detail: string;
  unverifiedAssumptions: string[];
}

/** Receipt-shaped gate fragment: coverage >= 0.95 and no orphan UI/requirements. */
export function traceabilityReceiptGate(report: TraceabilityReport, minCoverage = 0.95): TraceabilityGate {
  const clean = report.coverage >= minCoverage && report.orphanRequirements.length === 0 && report.orphanUi.length === 0;
  return {
    id: "requirement-coverage",
    status: clean ? "PASS" : "FAIL",
    coverage: report.coverage,
    verifiedCoverage: report.verifiedCoverage,
    detail: `${report.coveredRequirements}/${report.totalRequirements} requirements covered (${Math.round(report.coverage * 100)}%), ${report.orphanRequirements.length} unmapped, ${report.orphanUi.length} orphan UI, ${report.unverifiedAssumptions.length} unverified assumption(s).`,
    unverifiedAssumptions: [...report.unverifiedAssumptions],
  };
}
