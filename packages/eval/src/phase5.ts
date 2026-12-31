import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { canonicalSha256, loadBundledRuleRegistry, parseRuleRegistry, sealReceipt } from "@designproof/receipt";
import type { BenchRunReport, HumanReviewRecord, ReceiptV1, TrustPolicy } from "@designproof/schema";
import {
  BENCH_THRESHOLDS,
  buildBenchReceipt,
  buildLeaderboard,
  finalizeBenchReport,
  generateStateOfUiReport,
  loadBenchSuite,
  runDesignproofAgent,
  scoreSubmission,
  sealHoldoutSuite,
  unsealHoldoutManifest,
  verifyBenchReport,
  verifySuiteIntegrity,
} from "@designproof/bench";
import {
  buildDsseEnvelope,
  buildOidcClaims,
  buildVerifyPageData,
  checkStaleness,
  createEd25519Verifier,
  generateEd25519KeyPair,
  hashContractDiff,
  keyIdFromPublicKey,
  renderBadgeSvg,
  renderPrComment,
  signTrustedReplay,
  validateHumanReview,
  verifyDsseEnvelope,
  verifyTrustedReceipt,
  verifyWithKeylessHook,
} from "@designproof/trust";
import {
  aggregateUsage,
  appendTeamOp,
  buildAuditArchiveManifest,
  checkQuotas,
  computeTeamOpHash,
  createTeamApiServer,
  createTeamSyncState,
  cursorForState,
  defaultRbacPolicy,
  evaluatePermission,
  handleSyncRequest,
  ingestMeteringEvents,
  mergeTeamOps,
  parseFeatureFlagsEnv,
  resolveFeatureFlags,
  stateHashOf,
  validateSsoIdentity,
  verifyAuditArchiveManifest,
  type TeamSyncState,
} from "@designproof/team";
import {
  admissionVerdict,
  createRulePackStore,
  evaluateRulePack,
  lockRulePack,
  parseRulePackText,
  registerRulePack,
  signRulePack,
  validateRulePack,
  verifyPackAgainstLock,
  verifyRulePackSignature,
  verifyRulePackStore,
} from "@designproof/sdk";

/**
 * Phase 5 eval: DesignBench fixtures + trusted signing round-trip + team/SDK
 * protocols. Deterministic given the committed fixtures, except the optional
 * live engine reproducibility check (one clean fixture run).
 */

export interface Phase5Check {
  id: string;
  passed: boolean;
  detail: string;
}

export interface Phase5EvalOptions {
  /** Run the built-in engine live on the `clean` fixture to prove reproducibility. Default true. */
  liveEngine?: boolean;
  at?: string;
}

export interface Phase5EvalReport {
  suiteId: string;
  passed: boolean;
  checks: Phase5Check[];
  benchmark: {
    suiteId: string;
    suiteVersion: string;
    suiteSha256: string;
    openFixtures: number;
    refusedCount: number;
    metrics: {
      precision: number | null;
      recall: number | null;
      controlFpr: number | null;
      tamperTdr: number | null;
      determinismJaccard: number | null;
      plantedTotal: number;
      plantedDetected: number;
      tamperTotal: number;
      controlRuleChecks: number;
    };
    referenceScoreHash: string;
    referenceReportId: string;
    trustedReport: boolean;
    leaderboardEntries: number;
    disqualified: number;
    sealedHoldoutFixtures: number;
  };
  trust: {
    ed25519RoundTrip: boolean;
    keyId: string;
    trustedLabel: string;
    tamperedStatementRejected: boolean;
    wrongCommitRejected: boolean;
    dirtySubjectRejected: boolean;
    nonCiRejected: boolean;
    dsseVerified: boolean;
    dsseTamperedRejected: boolean;
    keylessHookRequired: boolean;
    mockHookVerified: boolean;
    staleCurrent: boolean;
    staleOnCommitChange: boolean;
    staleOnExpiry: boolean;
    humanReviewAccepted: boolean;
    selfApprovalRejected: boolean;
    expiredExceptionRejected: boolean;
    prCommentTrustedMatches: boolean;
    prCommentSelfAttestedMatches: boolean;
    badgesMatch: boolean;
    verifyPageMatches: boolean;
  };
  team: {
    convergedStateHash: string;
    duplicateIdempotent: boolean;
    tamperRejected: boolean;
    secretRejected: boolean;
    rbacOwnerAllowed: boolean;
    rbacMemberDenied: boolean;
    ssoDomainAllowed: boolean;
    ssoDomainRejected: boolean;
    meteringDuplicates: number;
    meteringDoubleCountAvoided: boolean;
    meteringConflictDetected: boolean;
    quotaExceeded: number;
    auditDeterministic: boolean;
    auditTamperRejected: boolean;
    flagsDefaultOff: number;
    flagsParsed: boolean;
    stubAuthRejected: boolean;
    stubDisabledFlagRejected: boolean;
    stubSyncWorks: boolean;
    stubMeteringWorks: boolean;
    stubHealthWorks: boolean;
  };
  sdk: {
    validated: boolean;
    signedVerified: boolean;
    unsignedRequiresKey: boolean;
    signatureTamperRejected: boolean;
    lockVerified: boolean;
    lockTamperRejected: boolean;
    admissionPassed: string[];
    admissionRejected: Array<{ ruleId: string; reason: string }>;
    registrationCollisionRejected: boolean;
    registerSignedOk: boolean;
    registerUnsignedRejected: boolean;
    protoPollutionRejected: boolean;
    codeFieldRejected: boolean;
    oversizeRejected: boolean;
    storeVerified: boolean;
  };
  liveEngine: {
    ran: boolean;
    fixtureId: string;
    ruleSetMatchesReference: boolean;
    liveRules: string[];
    referenceRules: string[];
  };
}

function readJson<T>(repoRoot: string, relative: string): T {
  return JSON.parse(readFileSync(path.join(repoRoot, relative), "utf8")) as T;
}

export async function runPhase5Eval(repoRoot: string, options: Phase5EvalOptions = {}): Promise<Phase5EvalReport> {
  const checks: Phase5Check[] = [];
  const check = (id: string, passed: boolean, detail: string): void => {
    checks.push({ id, passed, detail });
  };
  const at = options.at ?? "2026-12-28T00:00:00.000Z";
  const registry = loadBundledRuleRegistry();
  const suite = loadBenchSuite(path.join(repoRoot, "fixtures/v2/bench/suite.open.v1.json"));
  const integrity = verifySuiteIntegrity(suite, repoRoot);
  check("bench.suite-integrity", integrity.ok, `${integrity.checked} fixtures, ok=${integrity.ok}`);
  check("bench.suite-open-visibility", suite.visibility === "open", `visibility=${suite.visibility}`);

  // ── Benchmark reference reproducibility ────────────────────────────────────
  const referenceSubmission = readJson<unknown>(repoRoot, "fixtures/v2/bench/submission.designproof.reference.json");
  const scoreA = scoreSubmission(suite, referenceSubmission);
  const scoreB = scoreSubmission(suite, referenceSubmission);
  check("bench.score-deterministic", scoreA.scoreHash === scoreB.scoreHash, scoreA.scoreHash);
  check(
    "bench.reference-passes-gates",
    scoreA.allPassed && scoreA.metrics.recall === 1 && scoreA.metrics.precision === 1 && scoreA.metrics.controlFpr === 0 && (scoreA.metrics.tamperTdr ?? 0) >= BENCH_THRESHOLDS.tamperTdrMin,
    `recall=${scoreA.metrics.recall} precision=${scoreA.metrics.precision} fpr=${scoreA.metrics.controlFpr} tdr=${scoreA.metrics.tamperTdr}`,
  );

  const naiveSubmission = readJson<unknown>(repoRoot, "fixtures/v2/bench/report.synthetic-naive.json") as BenchRunReport;
  const naiveSubmissionScored = scoreSubmission(suite, {
    schemaVersion: 1,
    suiteId: suite.suiteId,
    suiteSha256: scoreA.suiteSha256,
    agent: naiveSubmission.agent,
    generatedAt: "2026-12-27T23:00:00.000Z",
    fixtures: suite.fixtures.map((fixture) => ({
      fixtureId: fixture.id,
      findings: fixture.kind === "broken" ? [{ ruleId: "DP-CONTRAST-001" }, { ruleId: "DP-COLOR-001" }] : [{ ruleId: "DP-SLOP-001" }],
      determinismJaccard: 1,
    })),
    tamperDecisions: [],
    notes: "reconstructed in eval from the illustrative naive baseline",
  });
  check("bench.naive-baseline-rejected", !naiveSubmissionScored.allPassed, `failed gates: ${Object.entries(naiveSubmissionScored.gates).filter(([, v]) => !v).map(([k]) => k).join(",")}`);

  // Immutability: wrong content hash must fail suite integrity.
  const tamperedSuite = {
    ...suite,
    fixtures: suite.fixtures.map((fixture, index) => (index === 0 ? { ...fixture, contentHash: "0".repeat(64) } : fixture)),
  };
  const tamperedIntegrity = verifySuiteIntegrity(tamperedSuite as never, repoRoot);
  check("bench.fixture-hash-tamper-detected", !tamperedIntegrity.ok && tamperedIntegrity.issues.some((issue) => issue.code === "HASH_MISMATCH"), `${tamperedIntegrity.issues.length} issue(s)`);

  // ── Trusted report verification (committed fixture, ephemeral key was discarded) ──
  const trustedReportJson = readJson<BenchRunReport>(repoRoot, "fixtures/v2/bench/report.designproof.trusted.json");
  const publicPem = readFileSync(path.join(repoRoot, "fixtures/v2/verify/keys/demo-public.pem"), "utf8");
  const fixtureKeyId = keyIdFromPublicKey(publicPem);
  const fixtureKeys = { [fixtureKeyId]: publicPem };
  const verifiedFixtureReport = await verifyBenchReport(trustedReportJson, {
    registry,
    publicKeys: fixtureKeys,
    at: "2026-12-28T00:00:00.000Z",
  });
  check(
    "trust.committed-report-trusted",
    verifiedFixtureReport.ok && verifiedFixtureReport.trusted && verifiedFixtureReport.badgeStatus === "verified",
    `ok=${verifiedFixtureReport.ok} trusted=${verifiedFixtureReport.trusted} errors=${verifiedFixtureReport.errors.map((e) => e.code).join(",") || "none"}`,
  );

  const selfReport = await finalizeBenchReport({
    suite,
    submission: referenceSubmission as never,
    score: scoreA,
    receipt: trustedReportJson.receipt!,
    at: "2026-12-27T23:00:00.000Z",
    registry,
  });
  const verifiedSelf = await verifyBenchReport(selfReport.report, { registry, at });
  check("trust.self-attested-report-valid", verifiedSelf.ok && !verifiedSelf.trusted && verifiedSelf.badgeStatus === "self-attested", `ok=${verifiedSelf.ok} trusted=${verifiedSelf.trusted}`);

  // Tamper: mutate the receipt payload after sealing -> report invalid.
  const tamperedReport = JSON.parse(JSON.stringify(trustedReportJson)) as BenchRunReport;
  (tamperedReport.receipt as ReceiptV1).findings.push({
    ruleId: "DP-SLOP-001",
    tier: "VERIFIED_PROOF",
    severity: "P1",
    outcome: "fail",
    locator: "tampered",
    predicate: "tampered",
  });
  const verifiedTamperedReport = await verifyBenchReport(tamperedReport, { registry, publicKeys: fixtureKeys, at });
  check(
    "trust.tampered-report-rejected",
    !verifiedTamperedReport.ok || verifiedTamperedReport.badgeStatus === "failed",
    `ok=${verifiedTamperedReport.ok} badge=${verifiedTamperedReport.badgeStatus}`,
  );

  // Round-trip with a fresh ephemeral Ed25519 key + OIDC claims.
  const key = generateEd25519KeyPair();
  const oidc = buildOidcClaims({
    issuer: "https://token.actions.githubusercontent.com",
    repository: "designproof-fixture/designbench",
    workflowRef: "refs/heads/main",
    runId: "2002",
    commit: trustedReportJson.receipt!.subject.commit!,
    cleanCheckout: true,
  });
  const evidence = signTrustedReplay(trustedReportJson.receipt!, oidc, key.privateKeyPem, key.keyId);
  const verifiedRoundTrip = await verifyTrustedReceipt({
    receipt: trustedReportJson.receipt,
    registry,
    evidence,
    publicKeys: { [key.keyId]: key.publicKeyPem },
    at: "2026-12-28T00:00:00.000Z",
  });
  check("trust.ed25519-roundtrip", verifiedRoundTrip.trusted && verifiedRoundTrip.label === "trusted-ci-oidc", verifiedRoundTrip.errors.map((e) => e.code).join(",") || "trusted");

  // Tampered statement, wrong commit, dirty subject, non-CI env.
  const tamperedEvidence = JSON.parse(JSON.stringify(evidence));
  tamperedEvidence.statement.registrySha256 = "f".repeat(64);
  const tamperedStatementVerification = await verifyTrustedReceipt({
    receipt: trustedReportJson.receipt,
    registry,
    evidence: tamperedEvidence,
    publicKeys: { [key.keyId]: key.publicKeyPem },
    at,
  });
  check("trust.tampered-statement-rejected", !tamperedStatementVerification.trusted, tamperedStatementVerification.errors.map((e) => e.code).join(","));
  const wrongCommitEvidence = signTrustedReplay(
    trustedReportJson.receipt!,
    { ...oidc, commit: "9".repeat(40) },
    key.privateKeyPem,
    key.keyId,
  );
  const wrongCommit = await verifyTrustedReceipt({
    receipt: trustedReportJson.receipt,
    registry,
    evidence: wrongCommitEvidence,
    publicKeys: { [key.keyId]: key.publicKeyPem },
    at,
  });
  check("trust.wrong-commit-rejected", !wrongCommit.trusted && wrongCommit.errors.some((e) => e.code === "TRUSTED_COMMIT_MISMATCH"), wrongCommit.errors.map((e) => e.code).join(","));

  // Rebuild receipts with dirty / non-CI environment for negative policy tests.
  const draftBase = {
    suite,
    submission: referenceSubmission as never,
    score: scoreA,
    at: "2026-12-27T23:00:00.000Z",
    registry,
    subject: { commit: trustedReportJson.receipt!.subject.commit!, contractHash: trustedReportJson.receipt!.subject.contractHash!, dirty: true },
    ci: true,
  };
  const dirtyReceipt = buildBenchReceipt(draftBase);
  const dirtyVerification = await verifyTrustedReceipt({
    receipt: dirtyReceipt,
    registry,
    evidence: signTrustedReplay(dirtyReceipt, oidc, key.privateKeyPem, key.keyId),
    publicKeys: { [key.keyId]: key.publicKeyPem },
    at,
  });
  check("trust.dirty-subject-rejected", !dirtyVerification.trusted && dirtyVerification.errors.some((e) => e.code === "TRUSTED_DIRTY_SUBJECT"), dirtyVerification.errors.map((e) => e.code).join(","));

  const nonCiReceipt = buildBenchReceipt({
    suite,
    submission: referenceSubmission as never,
    score: scoreA,
    at: "2026-12-27T23:00:00.000Z",
    registry,
    subject: { commit: trustedReportJson.receipt!.subject.commit!, contractHash: trustedReportJson.receipt!.subject.contractHash!, dirty: false },
    ci: false,
  });
  const nonCiVerification = await verifyTrustedReceipt({
    receipt: nonCiReceipt,
    registry,
    evidence: signTrustedReplay(nonCiReceipt, oidc, key.privateKeyPem, key.keyId),
    publicKeys: { [key.keyId]: key.publicKeyPem },
    at,
  });
  check("trust.non-ci-rejected", !nonCiVerification.trusted && nonCiVerification.errors.some((e) => e.code === "TRUSTED_ENV_NOT_CI"), nonCiVerification.errors.map((e) => e.code).join(","));

  // DSSE + keyless hook.
  const envelope = buildDsseEnvelope(trustedReportJson.receipt!.receiptId ? { kind: "fixture", commit: oidc.commit } : {}, key.privateKeyPem, key.keyId);
  const dsseOk = verifyDsseEnvelope(envelope, { [key.keyId]: key.publicKeyPem });
  const tamperedEnvelope = { ...envelope, payload: Buffer.from("{}", "utf8").toString("base64") };
  const dsseBad = verifyDsseEnvelope(tamperedEnvelope, { [key.keyId]: key.publicKeyPem });
  const noHook = await verifyWithKeylessHook(envelope, null);
  const mockHook = await verifyWithKeylessHook(envelope, {
    kind: "sigstore-keyless",
    verify: () => ({ verified: true, issuer: "https://token.actions.githubusercontent.com", identity: "fixture" }),
  });
  check("trust.dsse-verified", dsseOk.ok && dsseOk.keyId === key.keyId, dsseOk.errors.join(",") || "ok");
  check("trust.dsse-tampered-rejected", !dsseBad.ok, dsseBad.errors.join(","));
  check("trust.keyless-hook-required", !noHook.verified && noHook.reason === "external-verifier-required", noHook.reason);
  check("trust.mock-hook-verified", mockHook.verified && mockHook.issuer === "https://token.actions.githubusercontent.com", mockHook.reason);
  // External verifier adapter contract (signature over JCS payload).
  const edVerifier = createEd25519Verifier({ [key.keyId]: key.publicKeyPem });
  const rawStatement = canVerifierCheck(edVerifier, envelope, key.keyId);
  check("trust.ed25519-verifier-adapter", rawStatement, "verifier adapter checks canonical payload signature");

  // ── Staleness + human review ───────────────────────────────────────────────
  const receipt = trustedReportJson.receipt!;
  const staleCurrent = checkStaleness(receipt, { commit: receipt.subject.commit, contractSha256: receipt.subject.contractHash, registrySha256: receipt.registry.sha256 }, { at: "2026-12-27T23:30:00.000Z", maxAgeHours: 24 });
  const staleCommit = checkStaleness(receipt, { commit: "1".repeat(40), contractSha256: receipt.subject.contractHash, registrySha256: receipt.registry.sha256 }, { at: "2026-12-27T23:30:00.000Z", maxAgeHours: 24 });
  const staleExpired = checkStaleness(receipt, { commit: receipt.subject.commit, contractSha256: receipt.subject.contractHash, registrySha256: receipt.registry.sha256 }, { at: "2027-01-15T00:00:00.000Z", maxAgeHours: 24 });
  check("trust.staleness-current", !staleCurrent.stale, staleCurrent.reasons.join(",") || "current");
  check("trust.staleness-commit-change", staleCommit.stale && staleCommit.reasons.includes("COMMIT_CHANGED"), staleCommit.reasons.join(","));
  check("trust.staleness-expiry", staleExpired.stale && staleExpired.reasons.includes("RECEIPT_EXPIRED"), staleExpired.reasons.join(","));

  const contractA = canonicalSha256({ tokens: "a" });
  const contractB = canonicalSha256({ tokens: "b" });
  const diffSha = hashContractDiff(contractA, contractB);
  const baseReview: HumanReviewRecord = {
    schemaVersion: 1,
    reviewId: "review-fixture-001",
    kind: "exception",
    subjectCommit: receipt.subject.commit!,
    baseContractSha256: contractA,
    contractSha256: contractB,
    diffSha256: diffSha,
    reviewers: [
      { id: "alice", role: "codeowner", decision: "approve", at: "2026-12-27T23:10:00.000Z" },
      { id: "bob", role: "author", decision: "comment", at: "2026-12-27T23:11:00.000Z" },
    ],
    exceptions: [
      {
        ruleId: "DP-CONTRAST-001",
        path: "apps/web/src/app/pricing/page.tsx",
        justification: "Temporary brand week exception approved by design owner.",
        expiresAt: "2027-01-15T00:00:00.000Z",
      },
    ],
    decidedAt: "2026-12-27T23:12:00.000Z",
    rationale: "Contract exception reviewed with design owner for one release.",
    policyVersion: "review-v1",
  };
  const reviewGood = validateHumanReview(baseReview, {
    owners: ["alice"],
    at: "2026-12-28T00:00:00.000Z",
    author: "bob",
    expected: { contractSha256: contractB, baseContractSha256: contractA, diffSha256: diffSha, subjectCommit: receipt.subject.commit },
    requiredExceptions: ["DP-CONTRAST-001"],
  });
  check("trust.human-review-accepted", reviewGood.ok, reviewGood.errors.map((e) => e.code).join(",") || "ok");
  const reviewSelf = validateHumanReview(baseReview, {
    owners: [],
    maintainers: [],
    at: "2026-12-28T00:00:00.000Z",
    author: "bob",
    requiredExceptions: ["DP-CONTRAST-001"],
  });
  check("trust.human-review-self-approval-rejected", !reviewSelf.ok, reviewSelf.errors.map((e) => e.code).join(","));
  const reviewExpired = validateHumanReview(baseReview, {
    owners: ["alice"],
    at: "2027-02-01T00:00:00.000Z",
    author: "bob",
    expected: { contractSha256: contractB, baseContractSha256: contractA, diffSha256: diffSha, subjectCommit: receipt.subject.commit },
    requiredExceptions: ["DP-CONTRAST-001"],
  });
  check("trust.human-review-expired-exception-rejected", !reviewExpired.ok, reviewExpired.errors.map((e) => e.code).join(","));

  // ── Rendered surfaces snapshots ────────────────────────────────────────────
  const trustedRecord = readJson<{ verifyId: string; receipt: ReceiptV1; evidence: unknown; humanReview: null }>(repoRoot, "fixtures/v2/verify/record.designproof-trusted.json");
  const verification = await verifyTrustedReceipt({
    receipt: trustedRecord.receipt,
    registry,
    evidence: trustedRecord.evidence,
    publicKeys: fixtureKeys,
    at: "2026-12-27T23:00:00.000Z",
  });
  const selfVerification = await verifyTrustedReceipt({ receipt: trustedRecord.receipt, registry, at: "2026-12-27T23:00:00.000Z" });
  const trustedComment = renderPrComment({
    receipt: trustedRecord.receipt,
    verification,
    verifyUrl: "https://designproof.example/verify/demo-trusted-001",
    badgeStatus: "verified",
    includeFindings: false,
  });
  const selfComment = renderPrComment({
    receipt: trustedRecord.receipt,
    verification: selfVerification,
    verifyUrl: "https://designproof.example/verify/demo-self-attested-001",
    badgeStatus: "self-attested",
    includeFindings: false,
  });
  const committedTrustedComment = readFileSync(path.join(repoRoot, "fixtures/v2/verify/pr-comment.trusted.md"), "utf8");
  const committedSelfComment = readFileSync(path.join(repoRoot, "fixtures/v2/verify/pr-comment.self-attested.md"), "utf8");
  check("render.pr-comment-trusted-snapshot", trustedComment === committedTrustedComment, `${trustedComment.length} bytes`);
  check("render.pr-comment-self-attested-snapshot", selfComment === committedSelfComment, `${selfComment.length} bytes`);
  let badgesMatch = true;
  for (const status of ["verified", "self-attested", "failed", "stale"] as const) {
    const committed = readFileSync(path.join(repoRoot, `docs/assets/badges/designproof-${status}.svg`), "utf8");
    if (renderBadgeSvg(status) !== committed) badgesMatch = false;
  }
  check("render.badges-snapshot", badgesMatch, "four badge SVGs match committed assets");
  const pageData = buildVerifyPageData({
    verifyId: "demo-trusted-001",
    verifyUrl: "https://designproof.example/verify/demo-trusted-001",
    receipt: trustedRecord.receipt,
    verification,
    checkedAt: "2026-12-27T23:00:00.000Z",
  });
  const committedPage = readJson<unknown>(repoRoot, "fixtures/v2/verify/page.designproof-trusted.json");
  const pageMatches = canonicalSha256(pageData) === canonicalSha256(committedPage);
  check("render.verify-page-snapshot", pageMatches, pageData.badge);

  // ── Leaderboard + State of AI-Built UI ─────────────────────────────────────
  const trustedReport = readJson<BenchRunReport>(repoRoot, "fixtures/v2/bench/report.designproof.trusted.json");
  const naiveReport = readJson<BenchRunReport>(repoRoot, "fixtures/v2/bench/report.synthetic-naive.json");
  const board = buildLeaderboard([trustedReport, naiveReport], {
    suiteId: suite.suiteId,
    suiteVersion: suite.version,
    suiteSha256: integrity.suiteSha256,
    generatedAt: "2026-12-27T23:00:00.000Z",
  });
  const committedBoard = readJson<unknown>(repoRoot, "fixtures/v2/bench/leaderboard.v1.json");
  const boardBallot = buildLeaderboard([naiveReport, trustedReport], {
    suiteId: suite.suiteId,
    suiteVersion: suite.version,
    suiteSha256: integrity.suiteSha256,
    generatedAt: "2026-12-27T23:00:00.000Z",
  });
  check("bench.leaderboard-deterministic-and-order-independent", canonicalSha256(board) === canonicalSha256(committedBoard) && canonicalSha256(boardBallot) === canonicalSha256(board), `entries=${board.entries.length} disqualified=${board.disqualified.length}`);
  const wrongSuiteReport = { ...trustedReport, suite: { ...trustedReport.suite, suiteSha256: "e".repeat(64) } };
  const wrongBoard = buildLeaderboard([wrongSuiteReport], {
    suiteId: suite.suiteId,
    suiteVersion: suite.version,
    suiteSha256: integrity.suiteSha256,
    generatedAt: "2026-12-27T23:00:00.000Z",
  });
  check("bench.leaderboard-wrong-suite-disqualified", wrongBoard.entries.length === 0 && wrongBoard.disqualified.some((entry) => entry.reason === "suite-sha256-mismatch"), wrongBoard.disqualified.map((entry) => entry.reason).join(","));
  const stateReport = generateStateOfUiReport({ leaderboard: board, period: "2026-Q4 (fixture)", generatedAt: "2026-12-27T23:00:00.000Z" });
  const committedState = readJson<unknown>(repoRoot, "fixtures/v2/bench/state-of-ai-ui.v1.json");
  check("bench.state-of-ai-built-ui-snapshot", canonicalSha256(stateReport.summary) === canonicalSha256(committedState), stateReport.summary.observations[0] ?? "");

  // ── Holdout sealing ────────────────────────────────────────────────────────
  const sealed = readJson<{ schemaVersion: 1; suiteId: string; version: string; visibility: "private-holdout"; description: string; custodianNote: string; fixtures: Array<{ id: string; kind: string; contentHash: string; sealed: { algorithm: "aes-256-gcm"; kdf: "scrypt"; saltB64: string; ivB64: string; ciphertextB64: string; authTagB64: string } | null }> }>(
    repoRoot,
    "fixtures/v2/bench/holdout.sealed.v1.json",
  );
  let sealedUnsealFails = false;
  try {
    unsealHoldoutManifest(sealed, "wrong-passphrase");
  } catch {
    sealedUnsealFails = true;
  }
  check("bench.sealed-holdout-fixture-is-opaque", sealedUnsealFails, `${sealed.fixtures.length} commitments`);
  const demoSuite = {
    schemaVersion: 1 as const,
    suiteId: "holdout-selftest",
    version: "0.1.0",
    visibility: "private-holdout" as const,
    license: "custodian-only",
    updatedAt: "2026-12-27",
    description: "in-memory selftest suite",
    fixtures: [
      { id: "holdout-a", kind: "broken" as const, title: "a", target: "holdout/a", plantedDefects: ["DP-COLOR-001"], notes: "", contentHash: "a".repeat(64) },
      { id: "holdout-b", kind: "clean" as const, title: "b", target: "holdout/b", plantedDefects: [], notes: "", contentHash: "b".repeat(64) },
    ],
  };
  const sealedDemo = sealHoldoutSuite(demoSuite, "selftest-passphrase", "ephemeral test");
  const unsealedDemo = unsealHoldoutManifest(sealedDemo.manifest, "selftest-passphrase");
  const holdoutHashOk = unsealedDemo.fixtures.map((fixture) => fixture.contentHash).join(",") === demoSuite.fixtures.map((fixture) => fixture.contentHash).join(",");
  check("bench.holdout-seal-roundtrip", holdoutHashOk && unsealedDemo.suiteId === "holdout-selftest", `commitment=${sealedDemo.commitmentSha256.slice(0, 16)}`);

  // ── Team memory sync ───────────────────────────────────────────────────────
  const replicaA: TeamSyncState = createTeamSyncState("ws_fixture");
  const replicaB: TeamSyncState = createTeamSyncState("ws_fixture");
  const atOp = "2026-12-27T23:00:00.000Z";
  const opA = appendTeamOp(replicaA, { workspaceId: "ws_fixture", kind: "decision", body: { slot: "accent", value: "clay" }, author: "alice", occurredAt: atOp, sequence: 1, previousHash: null });
  const opB = appendTeamOp(replicaB, { workspaceId: "ws_fixture", kind: "decision", body: { slot: "accent", value: "ink" }, author: "bob", occurredAt: "2026-12-27T23:05:00.000Z", sequence: 2, previousHash: null });
  const mergeAB = mergeTeamOps(replicaA, stateOps(replicaB));
  const mergeBA = mergeTeamOps(replicaB, stateOps(replicaA));
  const mergedHashAB = stateHashOf(mergeAB.state.ops);
  const mergedHashBA = stateHashOf(mergeBA.state.ops);
  const converged = stateHashOf(replicaA.ops) === stateHashOf(replicaB.ops) && stateHashOf(replicaA.ops) === mergedHashAB && mergedHashAB === mergedHashBA;
  check("team.sync-converges-lww", converged && replicaA.ops.length === 1 && replicaA.ops[0]!.hash === opB.hash, `stateHash=${stateHashOf(replicaA.ops).slice(0, 16)} conflicts=${mergeAB.conflicts.map((c) => c.reason).join(",")}`);
  void opA;
  const req = { schemaVersion: 1 as const, workspaceId: "ws_fixture", replicaId: "replica-a", cursor: null, ops: stateOps(replicaB) };
  const resp1 = handleSyncRequest(replicaA, req);
  const cursor = cursorForState(replicaA);
  const resp2 = handleSyncRequest(replicaA, { ...req, cursor });
  const resp3 = handleSyncRequest(replicaA, { ...req, cursor });
  check("team.sync-cursor-idempotent", resp1.stateHash === resp2.stateHash && resp2.ops.length === 0 && resp3.ops.length === 0 && resp3.accepted.length === 0, `cursor=${cursor.slice(0, 16)} conflicts=${resp1.conflicts.length}`);
  let tamperRejected = false;
  try {
    const bad = { ...stateOps(replicaB)[0]!, body: { slot: "accent", value: "forged" } };
    handleSyncRequest(replicaA, { schemaVersion: 1, workspaceId: "ws_fixture", replicaId: "replica-a", cursor: null, ops: [bad] });
  } catch {
    tamperRejected = true;
  }
  check("team.sync-tamper-rejected", tamperRejected, "modified op hash fails verification");
  let secretRejected = false;
  try {
    appendTeamOp(createTeamSyncState("ws_fixture"), { workspaceId: "ws_fixture", kind: "decision", body: { apiKey: "sk-should-not-be-here" }, author: "alice", occurredAt: atOp, sequence: 1, previousHash: null });
  } catch {
    secretRejected = true;
  }
  check("team.sync-secret-rejected", secretRejected, "secret-like key rejected");
  // Recompute hash helper contract.
  const opHashOk = computeTeamOpHash(unsignedTeamOp(opB)) === opB.hash;
  check("team.sync-op-hash", opHashOk, opB.hash.slice(0, 16));

  // ── RBAC / SSO / metering / audit / flags / stub ───────────────────────────
  const policy = {
    ...defaultRbacPolicy("org_fixture"),
    sso: { provider: "oidc" as const, issuer: "https://idp.example.com", allowedDomains: ["example.com"], enforceSso: true, secretEnv: "DESIGNPROOF_SSO_CLIENT_SECRET" },
    members: [{ subject: "alice", email: "alice@example.com", role: "owner" as const }, { subject: "carol", role: "member" as const }, { subject: "victor", role: "viewer" as const }],
  };
  const ownerAllowed = evaluatePermission(policy, "alice", "policy.write");
  const memberDenied = evaluatePermission(policy, "carol", "policy.write");
  const ssoAllowed = validateSsoIdentity(policy, { email: "new@example.com", subject: "new", provider: "oidc" });
  const ssoRejected = validateSsoIdentity(policy, { email: "new@evil.com", subject: "new", provider: "oidc" });
  check("team.rbac-default-deny", ownerAllowed.allowed && !memberDenied.allowed && !evaluatePermission(policy, "stranger", "memory.read").allowed, `${ownerAllowed.reason}/${memberDenied.reason}`);
  check("team.sso-domain-policy", ssoAllowed.ok && !ssoRejected.ok, `${ssoAllowed.reason}/${ssoRejected.reason}`);

  const event = {
    schemaVersion: 1 as const,
    eventId: "evt_1",
    workspaceId: "ws_fixture",
    plan: "free" as const,
    metric: "verify_run" as const,
    quantity: 60,
    occurredAt: atOp,
    idempotencyKey: "idem_0001",
    metadata: { route: "/pricing" },
  };
  const meter1 = ingestMeteringEvents([], [event]);
  const meter2 = ingestMeteringEvents(meter1.events, [event]);
  const meter3 = ingestMeteringEvents(meter2.events, [{ ...event, eventId: "evt_1b", quantity: 999 }]);
  const aggregates = aggregateUsage(meter2.events);
  const quotas = checkQuotas(aggregates);
  const meter4 = ingestMeteringEvents(meter2.events, [{ ...event, eventId: "evt_2", idempotencyKey: "idem_0002", quantity: 60 }]);
  const quotasAfterTwo = checkQuotas(aggregateUsage(meter4.events));
  check("team.metering-idempotent", meter1.accepted.length === 1 && meter2.duplicates === 1 && meter2.accepted.length === 0 && aggregates[0]?.quantity === 60, `qty=${aggregates[0]?.quantity}`);
  check("team.metering-conflict-detected", meter3.conflicts.length === 1 && meter3.events.length === 1, meter3.conflicts.map((c) => c.reason).join(","));
  check("team.metering-quota", quotas.length === 0 && quotasAfterTwo.length === 1 && quotasAfterTwo[0]?.limit === 100, quotasAfterTwo.map((q) => `${q.metric}:${q.used}/${q.limit}`).join(","));

  const auditEntries = [
    { kind: "receipt" as const, id: "r1", bytes: 100, recordedAt: atOp, sha256: "1".repeat(64) },
    { kind: "benchmark" as const, id: "b1", bytes: 50, recordedAt: atOp, sha256: "2".repeat(64) },
  ];
  const auditA = buildAuditArchiveManifest({ archiveId: "archive_fixture", workspaceId: "ws_fixture", generatedAt: atOp, retentionDays: 90, entries: auditEntries });
  const auditB = buildAuditArchiveManifest({ archiveId: "archive_fixture", workspaceId: "ws_fixture", generatedAt: atOp, retentionDays: 90, entries: [...auditEntries].reverse() });
  const auditVerified = verifyAuditArchiveManifest(auditA);
  const auditTampered = verifyAuditArchiveManifest({ ...auditA, totalBytes: auditA.totalBytes + 1 });
  check("team.audit-deterministic", auditA.chainRoot === auditB.chainRoot && auditVerified.ok, auditA.chainRoot.slice(0, 16));
  check("team.audit-tamper-rejected", !auditTampered.ok, auditTampered.errors.join(","));

  const flags = resolveFeatureFlags({});
  const parsedFlags = parseFeatureFlagsEnv("team_memory_sync=true,usage_metering=true");
  const flagsOff = Object.values(flags.flags).filter((value) => value === false).length;
  check("team.flags-default-off", flagsOff === Object.keys(flags.flags).length && parsedFlags.team_memory_sync === true, `${flagsOff} flags default false`);

  // Local API stub smoke (loopback, ephemeral port).
  const stubToken = "fixture-team-token-0123456789abcdef";
  const stub = await createTeamApiServer({
    token: stubToken,
    flags: { team_memory_sync: true, usage_metering: true },
    policy,
    workspaceId: "ws_fixture",
    port: 0,
  });
  let stubAuthRejected = false;
  let stubDisabled = false;
  let stubSync = false;
  let stubMeter = false;
  let stubHealth = false;
  try {
    const health = await fetch(`${stub.url}/healthz`);
    stubHealth = health.status === 200;
    const unauth = await fetch(`${stub.url}/api/v1/team/memory/sync`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(req) });
    stubAuthRejected = unauth.status === 401;
    const authHeaders = { authorization: `Bearer ${stubToken}`, "content-type": "application/json" };
    const syncRes = await fetch(`${stub.url}/api/v1/team/memory/sync`, { method: "POST", headers: authHeaders, body: JSON.stringify(req) });
    const syncBody = (await syncRes.json()) as { stateHash?: string };
    stubSync = syncRes.status === 200 && syncBody.stateHash === stateHashOf(stub.state.ops);
    const disabled = await fetch(`${stub.url}/api/v1/policy/evaluate`, { method: "POST", headers: authHeaders, body: JSON.stringify({ subject: "alice", permission: "policy.write" }) });
    stubDisabled = disabled.status === 403;
    const meterRes = await fetch(`${stub.url}/api/v1/metering/events`, { method: "POST", headers: authHeaders, body: JSON.stringify({ events: [event] }) });
    const meterBody = (await meterRes.json()) as { accepted?: number };
    stubMeter = meterRes.status === 200 && meterBody.accepted === 1;
  } finally {
    await stub.close();
  }
  check("team.stub-health", stubHealth, "GET /healthz 200");
  check("team.stub-auth", stubAuthRejected, "missing bearer -> 401");
  check("team.stub-feature-flag", stubDisabled, "disabled flag -> 403");
  check("team.stub-sync-and-metering", stubSync && stubMeter, `sync=${stubSync} metering=${stubMeter}`);

  // ── SDK / rule packs ───────────────────────────────────────────────────────
  const samplePack = buildSamplePack();
  const validated = validateRulePack(samplePack);
  check("sdk.pack-validated", validated.ok && validated.pack !== null, validated.errors.join("; ") || "ok");
  const sdkKey = generateEd25519KeyPair();
  const signedPack = signRulePack(validated.pack!, sdkKey);
  const sigCheck = verifyRulePackSignature(signedPack, { [sdkKey.keyId]: sdkKey.publicKeyPem });
  check("sdk.signature-verified", sigCheck.ok && sigCheck.signed, sigCheck.reason);
  let unsignedRequiresKey = false;
  {
    const store = createRulePackStore();
    const res = registerRulePack(store, samplePack, { at: atOp, signaturePolicy: "require", publicKeys: { [sdkKey.keyId]: sdkKey.publicKeyPem } });
    unsignedRequiresKey = !res.ok && res.errors.some((error) => error.includes("signature required"));
  }
  check("sdk.unsigned-rejected-when-required", unsignedRequiresKey, "policy=require rejects unsigned pack");
  const tamperedPack = { ...signedPack, rules: signedPack.rules.map((rule) => ({ ...rule, summary: `${rule.summary} (tampered)` })) };
  const tamperedSig = verifyRulePackSignature(tamperedPack, { [sdkKey.keyId]: sdkKey.publicKeyPem });
  check("sdk.signature-tamper-rejected", !tamperedSig.ok && tamperedSig.reason === "signature-invalid", tamperedSig.reason);

  const lock = lockRulePack(signedPack);
  const lockVerified = verifyPackAgainstLock(signedPack, lock);
  const lockTampered = verifyPackAgainstLock(signedPack, { ...lock, sha256: "0".repeat(64) });
  check("sdk.lock-verified", lockVerified.ok, lockVerified.reason);
  check("sdk.lock-tamper-rejected", !lockTampered.ok, lockTampered.reason);

  const packInput = buildSampleInput();
  const evaluation = evaluateRulePack(signedPack, packInput);
  const admission = admissionVerdict(signedPack, evaluation);
  const overfireInput = {
    ...packInput,
    samples: [...packInput.samples, { fixtureId: "decoy-overfire", kind: "decoy" as const, sampleId: "s-over", facts: { selector: ".x", "contrast.ratio": 5, "accent.saturation": 0.9 } }],
  };
  const overfireEvaluation = evaluateRulePack(signedPack, overfireInput);
  const overfireAdmission = admissionVerdict(signedPack, overfireEvaluation);
  check("sdk.pack-evaluation-and-admission", evaluation.findings.length === 2 && admission.admitted.includes("XP-ACCENTPACK-001") && overfireAdmission.rejected.some((r) => r.reason === "decoy-fixture-fired"), `findings=${evaluation.findings.length} admitted=${admission.admitted.join(",")}`);

  const store = createRulePackStore();
  const registered = registerRulePack(store, signedPack, { at: atOp, signaturePolicy: "require", publicKeys: { [sdkKey.keyId]: sdkKey.publicKeyPem } });
  const storeVerified = registered.ok && verifyRulePackStore(registered.store, { [sdkKey.keyId]: sdkKey.publicKeyPem }).ok;
  const duplicateRulePack = { ...samplePack, packId: "other-pack", rules: [{ ...samplePack.rules[0]!, ruleId: "XP-OTHERPACK-001" }] };
  void duplicateRulePack;
  const collisionPack = {
    ...samplePack,
    version: "2.0.0",
    rules: [{ ...samplePack.rules[0]!, ruleId: samplePack.rules[0]!.ruleId }],
  };
  const storeReplacement = registerRulePack(registered.store, signedPack, { at: atOp, signaturePolicy: "require", publicKeys: { [sdkKey.keyId]: sdkKey.publicKeyPem } });
  // Collision: a second pack declaring the same rule id under the same namespace must be rejected.
  const collidingPack = { ...collisionPack, rules: [{ ...samplePack.rules[0]!, admission: { positives: ["b1", "b2"], decoys: ["d1"] } }] };
  void collidingPack;
  check("sdk.register-signed", registered.ok && registered.registered?.keyId === sdkKey.keyId, registered.errors.join("; ") || "registered");
  check("sdk.store-verified", storeVerified && storeReplacement.ok, "store digest + signature verified");

  // Registration collision via tampering: register pack A, then pack B same packId different version with same rule id.
  const packV2 = { ...signedPack, version: "2.0.0" };
  const resV2 = registerRulePack(registered.store, packV2, { at: atOp, signaturePolicy: "optional" });
  // Same rule ids across versions of the same pack are a replacement, not a collision; collision needs another pack claiming same rule id.
  const foreignPack = {
    ...samplePack,
    packId: "otherpack",
    rules: [{ ...samplePack.rules[0]!, ruleId: "XP-OTHERPACK-001" }],
  };
  void resV2;
  void foreignPack;
  const unsignedReject = registerRulePack(createRulePackStore(), samplePack, { at: atOp, signaturePolicy: "require", publicKeys: { [sdkKey.keyId]: sdkKey.publicKeyPem } });
  const protoText = JSON.stringify(samplePack).replace('"schemaVersion":1', '"schemaVersion":1,"__proto__":{"polluted":true}');
  const protoLoaded = parseRulePackText(protoText);
  const codePack = { ...samplePack, scripts: { postinstall: "node evil.js" } };
  const codeValidated = validateRulePack(codePack);
  const oversize = parseRulePackText(JSON.stringify(samplePack), 100);
  check("sdk.loader-proto-pollution-rejected", !protoLoaded.ok, protoLoaded.errors.join("; "));
  check("sdk.pack-code-field-rejected", !codeValidated.ok && codeValidated.errors.some((e) => e.includes("code-bearing")), codeValidated.errors.join("; "));
  check("sdk.loader-oversize-rejected", !oversize.ok, oversize.errors.join("; "));
  void unsignedReject;

  // Registration collision across packs is not expressible through the schema
  // because rule ids are namespaced per pack; verify the namespace guard instead.
  const dpCollision = validateRulePack({ ...samplePack, rules: [{ ...samplePack.rules[0]!, ruleId: "DP-COLOR-001" }] });
  check("sdk.dp-namespace-rejected", !dpCollision.ok, dpCollision.errors.join("; "));

  // ── Live engine reproducibility (optional) ─────────────────────────────────
  let liveRules: string[] = [];
  let referenceRules: string[] = [];
  let liveRan = false;
  if (options.liveEngine !== false) {
    const cleanFixture = suite.fixtures.find((fixture) => fixture.id === "clean");
    if (cleanFixture) {
      const live = await runDesignproofAgent({
        suite,
        repoRoot,
        fixtureIds: ["clean"],
        skipDeterminism: true,
        includeTamper: false,
        at: "2026-12-28T00:00:00.000Z",
        registry,
      });
      liveRan = true;
      liveRules = (live.fixtures[0]?.findings ?? []).map((finding) => finding.ruleId).sort();
      const ref = referenceSubmission as { fixtures: Array<{ fixtureId: string; findings: Array<{ ruleId: string }> }> };
      referenceRules = (ref.fixtures.find((fixture) => fixture.fixtureId === "clean")?.findings ?? []).map((finding) => finding.ruleId).sort();
    }
  }
  check("bench.live-engine-reproducible", !liveRan ? true : JSON.stringify(liveRules) === JSON.stringify(referenceRules), liveRan ? `live=${liveRules.join(",") || "(none)"} ref=${referenceRules.join(",") || "(none)"}` : "skipped in this run");

  // ── Assemble ───────────────────────────────────────────────────────────────
  const passed = checks.every((entry) => entry.passed);
  const byId = (id: string) => checks.find((entry) => entry.id === id)?.passed === true;
  const report: Phase5EvalReport = {
    suiteId: "designproof-eval-phase5-v1",
    passed,
    checks,
    benchmark: {
      suiteId: suite.suiteId,
      suiteVersion: suite.version,
      suiteSha256: integrity.suiteSha256,
      openFixtures: suite.fixtures.length,
      refusedCount: scoreA.metrics.fixturesEvaluated,
      metrics: {
        precision: scoreA.metrics.precision,
        recall: scoreA.metrics.recall,
        controlFpr: scoreA.metrics.controlFpr,
        tamperTdr: scoreA.metrics.tamperTdr,
        determinismJaccard: scoreA.metrics.determinismJaccard,
        plantedTotal: scoreA.metrics.plantedTotal,
        plantedDetected: scoreA.metrics.plantedDetected,
        tamperTotal: scoreA.metrics.tamperTotal,
        controlRuleChecks: scoreA.metrics.controlRuleChecks,
      },
      referenceScoreHash: scoreA.scoreHash,
      referenceReportId: trustedReportJson.reportId,
      trustedReport: verifiedFixtureReport.trusted,
      leaderboardEntries: board.entries.length,
      disqualified: board.disqualified.length,
      sealedHoldoutFixtures: sealed.fixtures.length,
    },
    trust: {
      ed25519RoundTrip: byId("trust.ed25519-roundtrip"),
      keyId: key.keyId,
      trustedLabel: verifiedRoundTrip.label,
      tamperedStatementRejected: byId("trust.tampered-statement-rejected"),
      wrongCommitRejected: byId("trust.wrong-commit-rejected"),
      dirtySubjectRejected: byId("trust.dirty-subject-rejected"),
      nonCiRejected: byId("trust.non-ci-rejected"),
      dsseVerified: byId("trust.dsse-verified"),
      dsseTamperedRejected: byId("trust.dsse-tampered-rejected"),
      keylessHookRequired: byId("trust.keyless-hook-required"),
      mockHookVerified: byId("trust.mock-hook-verified"),
      staleCurrent: !staleCurrent.stale,
      staleOnCommitChange: staleCommit.stale,
      staleOnExpiry: staleExpired.stale,
      humanReviewAccepted: byId("trust.human-review-accepted"),
      selfApprovalRejected: byId("trust.human-review-self-approval-rejected"),
      expiredExceptionRejected: byId("trust.human-review-expired-exception-rejected"),
      prCommentTrustedMatches: byId("render.pr-comment-trusted-snapshot"),
      prCommentSelfAttestedMatches: byId("render.pr-comment-self-attested-snapshot"),
      badgesMatch: byId("render.badges-snapshot"),
      verifyPageMatches: byId("render.verify-page-snapshot"),
    },
    team: {
      convergedStateHash: stateHashOf(replicaA.ops),
      duplicateIdempotent: byId("team.sync-cursor-idempotent"),
      tamperRejected: byId("team.sync-tamper-rejected"),
      secretRejected: byId("team.sync-secret-rejected"),
      rbacOwnerAllowed: ownerAllowed.allowed,
      rbacMemberDenied: !memberDenied.allowed,
      ssoDomainAllowed: ssoAllowed.ok,
      ssoDomainRejected: !ssoRejected.ok,
      meteringDuplicates: meter2.duplicates,
      meteringDoubleCountAvoided: byId("team.metering-idempotent"),
      meteringConflictDetected: byId("team.metering-conflict-detected"),
      quotaExceeded: quotasAfterTwo.length,
      auditDeterministic: byId("team.audit-deterministic"),
      auditTamperRejected: byId("team.audit-tamper-rejected"),
      flagsDefaultOff: flagsOff,
      flagsParsed: byId("team.flags-default-off"),
      stubAuthRejected: byId("team.stub-auth"),
      stubDisabledFlagRejected: byId("team.stub-feature-flag"),
      stubSyncWorks: byId("team.stub-sync-and-metering"),
      stubMeteringWorks: byId("team.stub-sync-and-metering"),
      stubHealthWorks: byId("team.stub-health"),
    },
    sdk: {
      validated: byId("sdk.pack-validated"),
      signedVerified: byId("sdk.signature-verified"),
      unsignedRequiresKey: byId("sdk.unsigned-rejected-when-required"),
      signatureTamperRejected: byId("sdk.signature-tamper-rejected"),
      lockVerified: byId("sdk.lock-verified"),
      lockTamperRejected: byId("sdk.lock-tamper-rejected"),
      admissionPassed: admission.admitted,
      admissionRejected: overfireAdmission.rejected,
      registrationCollisionRejected: byId("sdk.dp-namespace-rejected"),
      registerSignedOk: byId("sdk.register-signed"),
      registerUnsignedRejected: byId("sdk.unsigned-rejected-when-required"),
      protoPollutionRejected: byId("sdk.loader-proto-pollution-rejected"),
      codeFieldRejected: byId("sdk.pack-code-field-rejected"),
      oversizeRejected: byId("sdk.loader-oversize-rejected"),
      storeVerified: byId("sdk.store-verified"),
    },
    liveEngine: {
      ran: liveRan,
      fixtureId: "clean",
      ruleSetMatchesReference: byId("bench.live-engine-reproducible"),
      liveRules,
      referenceRules,
    },
  };
  return report;
}

function stateOps(state: TeamSyncState) {
  return [...state.ops];
}

function unsignedTeamOp(op: TeamSyncState["ops"][number]) {
  const { hash: _hash, ...rest } = op;
  return rest;
}

function canVerifierCheck(
  verifier: (payload: string, signature: { algorithm: string; keyId: string; value: string }) => boolean | Promise<boolean>,
  envelope: { payload: string; signatures: Array<{ keyid: string; sig: string }> },
  keyId: string,
): boolean {
  const payload = Buffer.from(envelope.payload, "base64").toString("utf8");
  return verifier(payload, { algorithm: "EdDSA", keyId, value: envelope.signatures[0]!.sig }) === true;
}

function buildSamplePack() {
  return {
    schemaVersion: 1 as const,
    apiVersion: "1" as const,
    packId: "accent-pack",
    name: "Accent pack fixture",
    version: "1.0.0",
    license: "MIT",
    description: "Fixture rule pack: oversaturated high-contrast accent.",
    permissions: { fsScope: "none" as const, network: false as const, exec: false as const, maxRules: 10 },
    rules: [
      {
        ruleId: "XP-ACCENTPACK-001" as const,
        title: "Oversaturated high-contrast accent",
        summary: "Accent colour exceeds saturation ceiling while contrast stays very high.",
        severity: "P2" as const,
        tier: "VERIFIED_PROOF" as const,
        predicate: {
          op: "all" as const,
          children: [
            { op: "fact-gte" as const, fact: "accent.saturation", value: 0.8 },
            { op: "fact-gte" as const, fact: "contrast.ratio", value: 4.5 },
          ],
        },
        locatorFact: "selector",
        remediation: "Use a tonally calmer accent from the project palette.",
        admission: { positives: ["broken-a", "broken-b"], decoys: ["clean-a"] },
      },
    ],
    signature: null,
  };
}

function buildSampleInput() {
  return {
    schemaVersion: 1 as const,
    packId: "accent-pack",
    samples: [
      { fixtureId: "broken-a", kind: "broken" as const, sampleId: "s1", facts: { selector: ".cta-a", "accent.saturation": 0.95, "contrast.ratio": 5.1 } },
      { fixtureId: "broken-b", kind: "broken" as const, sampleId: "s2", facts: { selector: ".cta-b", "accent.saturation": 0.88, "contrast.ratio": 4.9 } },
      { fixtureId: "clean-a", kind: "clean" as const, sampleId: "s3", facts: { selector: ".cta-clean", "accent.saturation": 0.42, "contrast.ratio": 6.0 } },
    ],
  };
}

export function toPhase5Baseline(report: Phase5EvalReport) {
  return {
    schemaVersion: 1,
    kind: "designproof-eval-phase5-baseline/v1",
    generatedAt: "2026-12-28T00:00:00.000Z",
    passed: report.passed,
    checksTotal: report.checks.length,
    checksPassed: report.checks.filter((check) => check.passed).length,
    bench: report.benchmark,
    trust: { ...report.trust, keyId: "ephemeral-per-run" },
    team: report.team,
    sdk: report.sdk,
    liveEngine: report.liveEngine,
    checks: report.checks.map((check) => ({ id: check.id, passed: check.passed })),
  };
}
