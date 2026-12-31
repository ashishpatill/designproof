import { canonicalSha256 } from "@designproof/receipt";
import {
  BenchRunReport,
  Leaderboard,
  type BenchRunReport as Report,
  type Leaderboard as LeaderboardT,
  type LeaderboardEntry,
} from "@designproof/schema";

/**
 * Reproducible leaderboard spec.
 *
 * 1. Each report must be schema-valid, for the same suite digest, and pass
 *    every DesignBench gate (integrity, recall, precision, control FPR, tamper
 *    TDR, determinism). Failing or mismatched reports are listed as
 *    disqualified with a reason instead of being ranked.
 * 2. Reports from the same agent id are de-duplicated by report digest; the
 *    others are disqualified (`duplicate-agent`).
 * 3. Rank order: recall desc, control FPR asc, precision desc, tamper TDR desc,
 *    determinism desc, agent id asc. Null metrics sort last. Ties break on
 *    agent id so the ordering is total and reproducible.
 */

export const LEADERBOARD_RANKING_RULE =
  "eligible: all gates pass; rank: recall DESC, controlFpr ASC, precision DESC, tamperTdr DESC, determinismJaccard DESC, agentId ASC (null last)";

export interface BuildLeaderboardOptions {
  suiteId: string;
  suiteVersion: string;
  suiteSha256: string;
  generatedAt: string;
}

function reportDigest(report: Report): string {
  return canonicalSha256(report);
}

function nz(value: number | null, fallback: number): number {
  return value === null ? fallback : value;
}

function compareEligible(a: Report, b: Report): number {
  const recallDiff = nz(b.metrics.recall, -1) - nz(a.metrics.recall, -1);
  if (recallDiff !== 0) return recallDiff;
  const fprDiff = nz(a.metrics.controlFpr, 2) - nz(b.metrics.controlFpr, 2);
  if (fprDiff !== 0) return fprDiff;
  const precisionDiff = nz(b.metrics.precision, -1) - nz(a.metrics.precision, -1);
  if (precisionDiff !== 0) return precisionDiff;
  const tdrDiff = nz(b.metrics.tamperTdr, -1) - nz(a.metrics.tamperTdr, -1);
  if (tdrDiff !== 0) return tdrDiff;
  const detDiff = nz(b.metrics.determinismJaccard, -1) - nz(a.metrics.determinismJaccard, -1);
  if (detDiff !== 0) return detDiff;
  return a.agent.id < b.agent.id ? -1 : a.agent.id > b.agent.id ? 1 : 0;
}

export function buildLeaderboard(reportsInput: unknown[], options: BuildLeaderboardOptions): LeaderboardT {
  const disqualified: LeaderboardT["disqualified"] = [];
  const candidates: Array<{ report: Report; digest: string }> = [];
  for (const raw of reportsInput) {
    const parsed = BenchRunReport.safeParse(raw);
    if (!parsed.success) {
      const agentId =
        raw && typeof raw === "object" && (raw as { agent?: { id?: unknown } }).agent?.id
          ? String((raw as { agent: { id: unknown } }).agent.id)
          : "unknown";
      disqualified.push({ agentId, reason: "schema-invalid" });
      continue;
    }
    const report = parsed.data;
    if (report.suite.suiteSha256 !== options.suiteSha256) {
      disqualified.push({ agentId: report.agent.id, reason: "suite-sha256-mismatch" });
      continue;
    }
    if (report.suite.suiteId !== options.suiteId) {
      disqualified.push({ agentId: report.agent.id, reason: "suite-id-mismatch" });
      continue;
    }
    const failedGates = Object.entries(report.gates)
      .filter(([, passed]) => !passed)
      .map(([name]) => name)
      .sort();
    if (failedGates.length > 0 || !report.allPassed) {
      disqualified.push({
        agentId: report.agent.id,
        reason: failedGates.length > 0 ? `gate-failed:${failedGates.join(",")}` : "gates-reported-failed",
      });
      continue;
    }
    candidates.push({ report, digest: reportDigest(report) });
  }

  // De-duplicate by agent id after sorting by digest for determinism.
  const sortedByDigest = [...candidates].sort((a, b) => (a.digest < b.digest ? -1 : a.digest > b.digest ? 1 : 0));
  const seenAgent = new Set<string>();
  const eligible: Array<{ report: Report; digest: string }> = [];
  for (const candidate of sortedByDigest) {
    if (seenAgent.has(candidate.report.agent.id)) {
      disqualified.push({ agentId: candidate.report.agent.id, reason: "duplicate-agent" });
      continue;
    }
    seenAgent.add(candidate.report.agent.id);
    eligible.push(candidate);
  }

  eligible.sort((a, b) => compareEligible(a.report, b.report));
  const entries: LeaderboardEntry[] = eligible.map((candidate, index) => ({
    rank: index + 1,
    agentId: candidate.report.agent.id,
    agentName: candidate.report.agent.name,
    model: candidate.report.agent.model,
    version: candidate.report.agent.version,
    precision: candidate.report.metrics.precision,
    recall: candidate.report.metrics.recall,
    controlFpr: candidate.report.metrics.controlFpr,
    tamperTdr: candidate.report.metrics.tamperTdr,
    determinismJaccard: candidate.report.metrics.determinismJaccard,
    reportSha256: candidate.digest,
    trusted: candidate.report.attestation?.label === "trusted-ci-oidc",
    submittedAt: candidate.report.generatedAt,
  }));

  disqualified.sort((a, b) => (a.agentId < b.agentId ? -1 : a.agentId > b.agentId ? 1 : a.reason < b.reason ? -1 : a.reason > b.reason ? 1 : 0));

  return Leaderboard.parse({
    schemaVersion: 1,
    kind: "designproof-leaderboard/v1",
    suiteId: options.suiteId,
    suiteVersion: options.suiteVersion,
    suiteSha256: options.suiteSha256,
    generatedAt: options.generatedAt,
    rankingRule: LEADERBOARD_RANKING_RULE,
    entries,
    disqualified,
  });
}
