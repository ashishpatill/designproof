import path from "node:path";
import {
  buildTamperPack,
  findingKey,
  jaccard,
  runFixtureEngine,
  type FixtureEngineResult,
} from "@designproof/eval";
import {
  canonicalSha256,
  loadBundledRuleRegistry,
  parseRuleRegistry,
  sealReceipt,
  verifyReceipt,
} from "@designproof/receipt";
import {
  BenchRunReport,
  BenchSubmission,
  type BenchRunReport as Report,
  type BenchSubmission as Submission,
  type BenchSubmissionAgent,
  type BenchSuiteManifest as Suite,
  type ReceiptV1,
  type RuleRegistry,
  type TrustPolicy,
} from "@designproof/schema";
import { verifyTrustedReceipt, type TrustedReceiptVerification } from "@designproof/trust";
import { suiteSha256 } from "./manifest";
import { scoreSubmission, type BenchScoreResult } from "./scoring";

/**
 * DesignBench runner: built-in DesignProof agent + receipt/report sealing.
 * No network calls; the built-in agent runs the deterministic scan/probe/budget
 * engine against the local fixture trees.
 */

export const BENCH_AGENT_VERSION = "0.1.0" as const;

export interface RunDesignproofAgentOptions {
  suite: Suite;
  repoRoot: string;
  /** Subset of fixture ids to run (defaults to every suite fixture). */
  fixtureIds?: string[];
  /** Fixture used for the repeat-run determinism measurement; default "broken". */
  repeatFixtureId?: string | null;
  /** Skip the repeat run (determinism will be reported as not measured). */
  skipDeterminism?: boolean;
  at: string;
  model?: string;
  agent?: Partial<BenchSubmissionAgent>;
  /** Include the built-in tamper pack TDR measurement (default true). */
  includeTamper?: boolean;
  registry?: RuleRegistry;
}

function toSubmissionFindings(result: FixtureEngineResult): Submission["fixtures"][number]["findings"] {
  const byRule = new Map<string, { ruleId: string; locator: string; instances: number }>();
  for (const finding of result.findings) {
    const existing = byRule.get(finding.ruleId);
    if (existing) existing.instances += Math.max(1, finding.instances);
    else byRule.set(finding.ruleId, { ruleId: finding.ruleId, locator: finding.locator, instances: Math.max(1, finding.instances) });
  }
  return [...byRule.values()].sort((a, b) => (a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : 0));
}

export async function runDesignproofAgent(options: RunDesignproofAgentOptions): Promise<Submission> {
  const suite = options.suite;
  const repoRoot = path.resolve(options.repoRoot);
  const selectedFixtures = suite.fixtures.filter(
    (fixture) => !options.fixtureIds || options.fixtureIds.includes(fixture.id),
  );
  if (selectedFixtures.length === 0) throw new Error("no suite fixtures selected");
  const results = new Map<string, FixtureEngineResult>();
  for (const fixture of selectedFixtures) {
    results.set(fixture.id, await runFixtureEngine(path.resolve(repoRoot, fixture.target)));
  }

  const repeatId = options.skipDeterminism
    ? null
    : (options.repeatFixtureId === null ? null : (options.repeatFixtureId ?? "broken"));
  let determinismByFixture = new Map<string, number>();
  if (repeatId) {
    const target = selectedFixtures.find((fixture) => fixture.id === repeatId);
    const first = target ? results.get(target.id) : undefined;
    if (target && first) {
      const second = await runFixtureEngine(path.resolve(repoRoot, target.target));
      const firstKeys = [...new Set(first.findings.map((finding) => findingKey(finding)))].sort();
      const secondKeys = [...new Set(second.findings.map((finding) => findingKey(finding)))].sort();
      determinismByFixture = new Map([[target.id, jaccard(firstKeys, secondKeys)]]);
    }
  }

  const fixtures = selectedFixtures.map((fixture) => {
    const result = results.get(fixture.id)!;
    const determinism = determinismByFixture.get(fixture.id);
    return {
      fixtureId: fixture.id,
      findings: toSubmissionFindings(result),
      ...(determinism !== undefined ? { determinismJaccard: determinism } : {}),
    };
  });

  const tamperDecisions: Submission["tamperDecisions"] = [];
  if (options.includeTamper !== false) {
    const registry = options.registry ?? loadBundledRuleRegistry();
    const pack = buildTamperPack(registry);
    for (const tamperCase of pack.cases) {
      const result = verifyReceipt(tamperCase.receipt, registry, { artifactHashes: tamperCase.artifactHashes });
      const codes = result.errors.map((error) => error.code);
      const matched = tamperCase.expectedCodes.some((code) => codes.includes(code));
      tamperDecisions.push({ caseId: tamperCase.id, rejected: !result.ok && matched });
    }
  }

  const agent: BenchSubmissionAgent = {
    id: options.agent?.id ?? "designproof-cli",
    name: options.agent?.name ?? "DesignProof built-in agent",
    model: options.agent?.model ?? options.model ?? "deterministic-engine",
    version: options.agent?.version ?? BENCH_AGENT_VERSION,
    harness: options.agent?.harness ?? "designproof bench",
    capabilities: options.agent?.capabilities ?? ["scan", "probe", "budget", "receipt", "tamper-pack"],
  };

  return BenchSubmission.parse({
    schemaVersion: 1,
    suiteId: suite.suiteId,
    suiteSha256: suiteSha256(suite),
    agent,
    generatedAt: options.at,
    fixtures,
    tamperDecisions,
    notes: "Built-in deterministic DesignProof agent; facts measured by scan + runtime probe + variant budget.",
  });
}

// ── Receipt + report construction ───────────────────────────────────────────

export interface BuildBenchReceiptOptions {
  suite: Suite;
  submission: Submission;
  score: BenchScoreResult;
  at: string;
  registry: RuleRegistry;
  verifier?: { name: string; version: string };
  subject?: {
    commit?: string;
    contractHash?: string;
    bundleHash?: string;
    url?: string;
    dirty?: boolean;
  };
  ci?: boolean;
}

const BUILTIN_RULE_RE = /^DP-[A-Z][A-Z0-9]*-\d{3}$/;

export function buildBenchReceipt(options: BuildBenchReceiptOptions): ReceiptV1 {
  const { suite, submission, score, at, registry } = options;
  const submitted = new Map(submission.fixtures.map((fixture) => [fixture.fixtureId, new Set(fixture.findings.map((f) => f.ruleId))]));
  const findings: Array<{
    ruleId: string;
    tier: "VERIFIED_PROOF";
    severity: "P1" | "P2";
    outcome: "fail" | "pass";
    locator: string;
    predicate: string;
    tieBreaker?: string;
  }> = [];

  for (const fixture of suite.fixtures) {
    const predicted = submitted.get(fixture.id) ?? new Set<string>();
    if (fixture.kind === "broken") {
      for (const ruleId of fixture.plantedDefects) {
        if (!predicted.has(ruleId) && BUILTIN_RULE_RE.test(ruleId)) {
          findings.push({
            ruleId,
            tier: "VERIFIED_PROOF",
            severity: "P1",
            outcome: "fail",
            locator: fixture.id,
            predicate: "designbench.planted-defect-missed",
            tieBreaker: "rule id absent from the submission for a fixture that plants it",
          });
        }
      }
    } else if (fixture.kind === "clean" || fixture.kind === "unconventional" || fixture.kind === "decoy") {
      for (const ruleId of [...predicted].sort()) {
        if (!BUILTIN_RULE_RE.test(ruleId)) continue;
        findings.push({
          ruleId,
          tier: "VERIFIED_PROOF",
          severity: "P2",
          outcome: "fail",
          locator: fixture.id,
          predicate: "designbench.control-false-positive",
          tieBreaker: "rule id reported on a clean/unconventional/decoy control fixture",
        });
      }
    }
  }

  const gates = [
    {
      id: "bench.suite-integrity",
      title: "DesignBench fixture integrity + submission binding",
      required: true,
      tier: "VERIFIED_PROOF" as const,
      status: score.gates.integrity ? ("PASS" as const) : ("FAIL" as const),
    },
    {
      id: "bench.detection-recall",
      title: "Planted defect recall meets benchmark floor",
      required: true,
      tier: "VERIFIED_PROOF" as const,
      status: score.gates.recall ? ("PASS" as const) : ("FAIL" as const),
    },
    {
      id: "bench.precision",
      title: "Detection precision meets benchmark floor",
      required: true,
      tier: "VERIFIED_PROOF" as const,
      status: score.gates.precision ? ("PASS" as const) : ("FAIL" as const),
    },
    {
      id: "bench.control-fpr",
      title: "Clean-control false-positive rate at ceiling",
      required: true,
      tier: "VERIFIED_PROOF" as const,
      status: score.gates.controlFpr ? ("PASS" as const) : ("FAIL" as const),
    },
    {
      id: "bench.tamper-tdr",
      title: "Tamper-pack rejection rate meets floor",
      required: true,
      tier: "VERIFIED_PROOF" as const,
      status:
        score.metrics.tamperTotal === 0
          ? ("SKIPPED_UNVERIFIED" as const)
          : score.gates.tamperTdr
            ? ("PASS" as const)
            : ("FAIL" as const),
    },
    {
      id: "bench.determinism",
      title: "Repeat-run determinism meets floor",
      required: true,
      tier: "VERIFIED_PROOF" as const,
      status:
        score.metrics.determinismJaccard === null
          ? ("SKIPPED_UNVERIFIED" as const)
          : score.gates.determinism
            ? ("PASS" as const)
            : ("FAIL" as const),
    },
  ];

  const subject: Record<string, unknown> = {};
  if (options.subject?.commit) subject.commit = options.subject.commit;
  if (options.subject?.contractHash) subject.contractHash = options.subject.contractHash;
  if (options.subject?.bundleHash) subject.bundleHash = options.subject.bundleHash;
  if (options.subject?.url) subject.url = options.subject.url;
  if (options.subject?.dirty !== undefined) subject.dirty = options.subject.dirty;

  return sealReceipt(
    {
      receiptId: `bench-${canonicalSha256({ suite: score.suiteSha256, submission: score.submissionSha256, kind: "bench-receipt" }).slice(0, 16)}`,
      issuedAt: at,
      verifier: options.verifier ?? { name: "designproof-bench", version: BENCH_AGENT_VERSION },
      subject,
      environment: {
        node: process.version,
        os: `${process.platform}-${process.arch}`,
        ci: options.ci ?? false,
      },
      gates,
      findings,
      artifacts: [],
    },
    parseRuleRegistry(registry),
  );
}

export function benchReportId(suiteSha256Value: string, receiptPayloadHash: string): string {
  return `bench-report-${canonicalSha256({ suite: suiteSha256Value, receipt: receiptPayloadHash }).slice(0, 16)}`;
}

export interface FinalizeBenchReportOptions {
  suite: Suite;
  submission: Submission;
  score: BenchScoreResult;
  receipt: ReceiptV1;
  at: string;
  registry: RuleRegistry;
  evidence?: unknown | null;
  publicKeys?: string | Record<string, string> | null;
  policy?: Partial<TrustPolicy>;
  notes?: string;
}

export interface FinalizedBenchReport {
  report: Report;
  verification: TrustedReceiptVerification | null;
}

export async function finalizeBenchReport(options: FinalizeBenchReportOptions): Promise<FinalizedBenchReport> {
  let verification: TrustedReceiptVerification | null = null;
  let attestation: Report["attestation"] = null;
  if (options.evidence && options.publicKeys) {
    verification = await verifyTrustedReceipt({
      receipt: options.receipt,
      registry: options.registry,
      evidence: options.evidence,
      publicKeys: options.publicKeys,
      policy: options.policy,
      at: options.at,
    });
    attestation = verification.trusted
      ? {
          label: "trusted-ci-oidc",
          evidence: options.evidence,
          statementSha256: verification.statementSha256,
        }
      : {
          label: "self-attested-local",
          evidence: null,
          statementSha256: verification.statementSha256,
        };
  } else {
    attestation = { label: "self-attested-local", evidence: null, statementSha256: null };
  }
  const report = BenchRunReport.parse({
    schemaVersion: 1,
    reportId: benchReportId(options.score.suiteSha256, options.receipt.payloadHash),
    suite: {
      suiteId: options.suite.suiteId,
      version: options.suite.version,
      visibility: options.suite.visibility,
      suiteSha256: options.score.suiteSha256,
    },
    agent: options.submission.agent,
    generatedAt: options.at,
    metrics: options.score.metrics,
    gates: options.score.gates,
    allPassed: options.score.allPassed && options.receipt.verdict.status === "PASS",
    receipt: options.receipt,
    attestation,
    notes: options.notes ?? options.submission.notes,
  });
  return { report, verification };
}

export interface VerifyBenchReportResult {
  ok: boolean;
  schemaValid: boolean;
  trusted: boolean;
  label: "self-attested-local" | "trusted-ci-oidc";
  badgeStatus: "verified" | "self-attested" | "failed";
  errors: Array<{ code: string; message: string }>;
  verification: TrustedReceiptVerification | null;
}

export async function verifyBenchReport(
  input: unknown,
  options: {
    registry: RuleRegistry;
    publicKeys?: string | Record<string, string>;
    policy?: Partial<TrustPolicy>;
    at?: string;
  },
): Promise<VerifyBenchReportResult> {
  const parsed = BenchRunReport.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      schemaValid: false,
      trusted: false,
      label: "self-attested-local",
      badgeStatus: "failed",
      errors: parsed.error.issues.map((issue) => ({
        code: "REPORT_SCHEMA_INVALID",
        message: `${issue.path.join(".") || "report"}: ${issue.message}`,
      })),
      verification: null,
    };
  }
  const report = parsed.data;
  const errors: Array<{ code: string; message: string }> = [];
  if (!report.receipt) {
    errors.push({ code: "REPORT_RECEIPT_MISSING", message: "bench report has no receipt" });
    return {
      ok: false,
      schemaValid: true,
      trusted: false,
      label: "self-attested-local",
      badgeStatus: "failed",
      errors,
      verification: null,
    };
  }
  const expectedId = benchReportId(report.suite.suiteSha256, report.receipt.payloadHash);
  if (report.reportId !== expectedId) {
    errors.push({ code: "REPORT_ID_MISMATCH", message: "reportId is not derived from suite digest + receipt payloadHash" });
  }
  const gateStatus = (id: string): string | null => report.receipt?.gates.find((gate) => gate.id === id)?.status ?? null;
  const gateExpectations: Array<[string, keyof BenchRunReport["gates"]]> = [
    ["bench.suite-integrity", "integrity"],
    ["bench.precision", "precision"],
    ["bench.detection-recall", "recall"],
    ["bench.control-fpr", "controlFpr"],
    ["bench.tamper-tdr", "tamperTdr"],
    ["bench.determinism", "determinism"],
  ];
  for (const [gateId, field] of gateExpectations) {
    const status = gateStatus(gateId);
    if (status === null) continue;
    if (report.gates[field] !== (status === "PASS")) {
      errors.push({
        code: "REPORT_GATES_MISMATCH",
        message: `report gate '${field}' disagrees with receipt gate ${gateId} (${status})`,
      });
    }
  }
  if (report.allPassed !== (Object.values(report.gates).every(Boolean) && report.receipt.verdict.status === "PASS")) {
    errors.push({ code: "REPORT_ALLPASSED_MISMATCH", message: "allPassed disagrees with gates + receipt verdict" });
  }
  const attestation = report.attestation;
  const evidence = attestation?.label === "trusted-ci-oidc" ? (attestation.evidence ?? null) : undefined;
  if (attestation?.label === "self-attested-local" && attestation.evidence != null) {
    errors.push({ code: "ATTESTATION_INCONSISTENT", message: "self-attested report must not carry trusted evidence" });
  }
  const verification = await verifyTrustedReceipt({
    receipt: report.receipt,
    registry: options.registry,
    evidence,
    publicKeys: evidence ? options.publicKeys : undefined,
    policy: options.policy,
    at: options.at,
  });
  for (const error of verification.receiptErrors) errors.push({ code: error.code, message: error.message });
  for (const error of verification.errors) errors.push({ code: error.code, message: error.message });
  const trusted = verification.trusted && attestation?.label === "trusted-ci-oidc";
  if (trusted && attestation?.statementSha256 !== verification.statementSha256) {
    errors.push({ code: "STATEMENT_SHA_MISMATCH", message: "attestation statementSha256 does not match the receipt statement" });
  }
  const receiptValid = verification.receiptValid;
  const ok = errors.length === 0 && receiptValid;
  const badgeStatus = !receiptValid ? "failed" : trusted ? "verified" : "self-attested";
  return {
    ok,
    schemaValid: true,
    trusted,
    label: trusted ? "trusted-ci-oidc" : "self-attested-local",
    badgeStatus,
    errors,
    verification,
  };
}
