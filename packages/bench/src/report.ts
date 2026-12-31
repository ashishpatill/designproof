import { canonicalizeJcs, sha256Hex } from "@designproof/receipt";
import type { BenchRunReport as Report, Leaderboard as LeaderboardT } from "@designproof/schema";

/**
 * Deterministic Markdown renderers: per-run DesignBench report and the
 * periodic "State of AI-Built UI" report template. No timestamps are invented;
 * everything comes from the report/leaderboard input.
 */

function fmt(value: number | null, digits = 3): string {
  return value === null ? "n/a" : value.toFixed(digits);
}

export function renderBenchReportMarkdown(
  report: Report,
  options: { verifyUrl?: string; badgeMarkdown?: string } = {},
): string {
  const lines: string[] = [];
  lines.push(`# DesignBench report — ${report.agent.name}`);
  lines.push("");
  if (options.badgeMarkdown) lines.push(options.badgeMarkdown);
  if (options.badgeMarkdown) lines.push("");
  lines.push(`- Report: \`${report.reportId}\``);
  lines.push(`- Suite: \`${report.suite.suiteId}@${report.suite.version}\` (${report.suite.visibility})`);
  lines.push(`- Suite SHA-256: \`${report.suite.suiteSha256}\``);
  lines.push(`- Agent: \`${report.agent.id}\` · model \`${report.agent.model}\` · version \`${report.agent.version}\` · harness \`${report.agent.harness}\``);
  lines.push(`- Generated: ${report.generatedAt}`);
  lines.push(`- Attestation: ${report.attestation?.label ?? "none"}`);
  lines.push(`- All gates passed: ${report.allPassed ? "yes" : "no"}`);
  lines.push("");
  lines.push("## Metrics");
  lines.push("");
  lines.push("| Metric | Value |");
  lines.push("|---|---|");
  lines.push(`| Precision | ${fmt(report.metrics.precision)} |`);
  lines.push(`| Recall | ${fmt(report.metrics.recall)} |`);
  lines.push(`| Control FPR | ${fmt(report.metrics.controlFpr)} |`);
  lines.push(`| Tamper TDR | ${fmt(report.metrics.tamperTdr)} (${report.metrics.tamperRejected}/${report.metrics.tamperTotal}) |`);
  lines.push(`| Determinism Jaccard | ${fmt(report.metrics.determinismJaccard)} |`);
  lines.push(`| Planted defects detected | ${report.metrics.plantedDetected}/${report.metrics.plantedTotal} |`);
  lines.push(`| Control false positives | ${report.metrics.controlFalsePositives}/${report.metrics.controlRuleChecks} |`);
  lines.push(`| Fixtures evaluated | ${report.metrics.fixturesEvaluated} |`);
  lines.push("");
  lines.push("## Gates");
  lines.push("");
  lines.push("| Gate | Result |");
  lines.push("|---|---|");
  for (const [name, passed] of Object.entries(report.gates)) {
    lines.push(`| ${name} | ${passed ? "PASS" : "FAIL"} |`);
  }
  lines.push("");
  if (report.receipt) {
    lines.push("## Receipt");
    lines.push("");
    lines.push(`- Receipt: \`${report.receipt.receiptId}\` · verdict ${report.receipt.verdict.status} · self-attestation \`${report.receipt.attestation}\``);
    lines.push(`- Payload hash: \`${report.receipt.payloadHash}\``);
    lines.push(`- Registry: \`${report.receipt.registry.registryId}@${report.receipt.registry.registryVersion}\` · \`${report.receipt.registry.sha256}\``);
    if (report.receipt.subject.commit) lines.push(`- Subject commit: \`${report.receipt.subject.commit}\``);
    lines.push("");
  }
  if (options.verifyUrl) {
    lines.push(`Verify: ${options.verifyUrl}`);
    lines.push("");
  }
  lines.push("## Reading notes");
  lines.push("");
  lines.push("- Receipts are `self-attested` locally until a trusted CI replay signature (Ed25519/OIDC or Sigstore-style hook) verifies against a pinned public key and clean checkout.");
  lines.push("- Benchmark scores are fixture-scale measurements on the open DesignBench slice, not product-wide or human-preference claims.");
  lines.push("- External agents submit a `BenchSubmission` JSON; the runner scores presence-level detections deterministically.");
  lines.push("");
  return lines.join("\n");
}

export interface StateOfUiSummary {
  schemaVersion: 1;
  kind: "state-of-ai-built-ui/v1";
  period: string;
  generatedAt: string;
  suite: { suiteId: string; suiteVersion: string; suiteSha256: string };
  rankedAgents: number;
  trustedAgents: number;
  disqualifiedAgents: number;
  topAgent: {
    agentId: string;
    agentName: string;
    model: string;
    recall: number | null;
    precision: number | null;
    controlFpr: number | null;
  } | null;
  medianRecall: number | null;
  observations: string[];
  limitations: string[];
}

export const STATE_OF_UI_LIMITATIONS = [
  "Submissions are self-reported outputs scored deterministically by the open runner; unless an entry is marked trusted, its run was not independently re-executed in a clean CI checkout.",
  "Only the open DesignBench slice is ranked; held-out fixtures are sealed and not included in public leaderboards.",
  "Fixture-scale detection metrics do not measure human preference, brand fit or production readiness.",
  "No claim of third-party adoption, endorsement or independent audit is made by this report.",
] as const;

export function median(values: number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  const a = sorted[mid - 1] ?? 0;
  const b = sorted[mid] ?? 0;
  return (a + b) / 2;
}

export function generateStateOfUiReport(input: {
  leaderboard: LeaderboardT;
  period: string;
  generatedAt: string;
  editorialNotes?: string[];
}): { summary: StateOfUiSummary; markdown: string } {
  const board = input.leaderboard;
  const recalls = board.entries
    .map((entry) => entry.recall)
    .filter((value): value is number => typeof value === "number");
  const medianRecall = median(recalls);
  const top = board.entries[0] ?? null;
  const topAgent = top
    ? {
        agentId: top.agentId,
        agentName: top.agentName,
        model: top.model,
        recall: top.recall,
        precision: top.precision,
        controlFpr: top.controlFpr,
      }
    : null;
  const trustedAgents = board.entries.filter((entry) => entry.trusted).length;
  const observations: string[] = [];
  if (board.entries.length === 0) {
    observations.push("No eligible entries were submitted for this period.");
  } else {
    observations.push(
      `${board.entries.length} eligible entr${board.entries.length === 1 ? "y" : "ies"}; ${trustedAgents} trusted (signed) and ${board.entries.length - trustedAgents} self-attested.`,
    );
    if (top && top.recall !== null) {
      observations.push(
        `Top entry: ${top.agentName} (\`${top.agentId}\`, model \`${top.model}\`) at recall ${fmt(top.recall)} and control FPR ${fmt(top.controlFpr)}.`,
      );
    }
    if (medianRecall !== null) observations.push(`Median recall across eligible entries: ${fmt(medianRecall)}.`);
    observations.push(`${board.disqualified.length} submission${board.disqualified.length === 1 ? "" : "s"} disqualified (see leaderboard JSON for reasons).`);
  }
  const summary: StateOfUiSummary = {
    schemaVersion: 1,
    kind: "state-of-ai-built-ui/v1",
    period: input.period,
    generatedAt: input.generatedAt,
    suite: { suiteId: board.suiteId, suiteVersion: board.suiteVersion, suiteSha256: board.suiteSha256 },
    rankedAgents: board.entries.length,
    trustedAgents,
    disqualifiedAgents: board.disqualified.length,
    topAgent,
    medianRecall,
    observations,
    limitations: [...STATE_OF_UI_LIMITATIONS],
  };

  const lines: string[] = [];
  lines.push(`# State of AI-Built UI — ${input.period}`);
  lines.push("");
  lines.push(`_Generated ${input.generatedAt} from DesignBench suite \`${board.suiteId}@${board.suiteVersion}\`._`);
  lines.push("");
  lines.push("## Summary");
  lines.push("");
  for (const observation of observations) lines.push(`- ${observation}`);
  if (input.editorialNotes && input.editorialNotes.length > 0) {
    lines.push("");
    lines.push("## Editorial notes");
    lines.push("");
    for (const note of input.editorialNotes) lines.push(`- ${note}`);
  }
  lines.push("");
  lines.push("## Leaderboard");
  lines.push("");
  if (board.entries.length === 0) {
    lines.push("_No eligible submissions._");
  } else {
    lines.push("| Rank | Agent | Model | Recall | Precision | Control FPR | Tamper TDR | Trust |");
    lines.push("|---:|---|---|---:|---:|---:|---:|---|");
    for (const entry of board.entries) {
      lines.push(
        `| ${entry.rank} | ${entry.agentName} (\`${entry.agentId}\`) | \`${entry.model}\` | ${fmt(entry.recall)} | ${fmt(entry.precision)} | ${fmt(entry.controlFpr)} | ${fmt(entry.tamperTdr)} | ${entry.trusted ? "trusted" : "self-attested"} |`,
      );
    }
  }
  lines.push("");
  if (board.disqualified.length > 0) {
    lines.push("## Disqualified submissions");
    lines.push("");
    for (const entry of board.disqualified) lines.push(`- \`${entry.agentId}\`: ${entry.reason}`);
    lines.push("");
  }
  lines.push("## Method");
  lines.push("");
  lines.push(`Ranking rule: ${board.rankingRule}.`);
  lines.push("");
  lines.push("## Limitations");
  lines.push("");
  for (const limitation of STATE_OF_UI_LIMITATIONS) lines.push(`- ${limitation}`);
  lines.push("");
  lines.push(`Methodology and participation: docs/features/designbench.md · Verify a receipt locally with \`designproof trust verify-trusted\`.`);
  lines.push("");
  return { summary, markdown: lines.join("\n") };
}

/** Canonical hash helper for snapshot tests / report registry. */
export function reportHash(report: Report): string {
  return sha256Hex(canonicalizeJcs(report));
}
