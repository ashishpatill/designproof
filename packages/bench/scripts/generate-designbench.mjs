#!/usr/bin/env node
/**
 * Regenerates the committed DesignBench + trusted-proof fixtures.
 * Run from the repo root after building @designproof/{schema,receipt,trust,bench}:
 *   node packages/bench/scripts/generate-designbench.mjs
 *
 * The reference run actually executes the deterministic DesignProof engine
 * against the open fixtures. The demo Ed25519 key is generated in memory and
 * its private half is discarded — only the public key + signed evidence are
 * committed, so the committed fixtures are a real verification round-trip that
 * nobody can re-sign. The sealed holdout fixture uses a random passphrase that
 * is never written anywhere (public commitments only).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { loadBundledRuleRegistry } from "../../receipt/dist/index.js";
import {
  generateEd25519KeyPair,
  signTrustedReplay,
  verifyTrustedReceipt,
  buildVerifyPageData,
  renderBadgeSvg,
  renderPrComment,
  badgeStatusFor,
} from "../../trust/dist/index.js";
import {
  buildBenchReceipt,
  buildLeaderboard,
  buildSuiteManifestFromDisk,
  finalizeBenchReport,
  generateStateOfUiReport,
  renderBenchReportMarkdown,
  runDesignproofAgent,
  scoreSubmission,
  sealHoldoutSuite,
  verifySuiteIntegrity,
} from "../dist/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const outDir = path.join(root, "fixtures/v2/bench");
const verifyDir = path.join(root, "fixtures/v2/verify");
const badgeDir = path.join(root, "docs/assets/badges");
mkdirSync(outDir, { recursive: true });
mkdirSync(path.join(verifyDir, "keys"), { recursive: true });
mkdirSync(badgeDir, { recursive: true });

function writeJson(file, value) {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

const AT = "2026-12-27T23:00:00.000Z";
const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const CONTRACT_SHA = "a".repeat(64);
const BUNDLE_SHA = "b".repeat(64);

const plantedRules = [
  "DP-A11Y-001",
  "DP-BUDGET-001",
  "DP-CLIP-001",
  "DP-COLOR-001",
  "DP-COLOR-002",
  "DP-CONTRAST-001",
  "DP-COPY-001",
  "DP-FOCUS-001",
  "DP-LAYOUT-001",
  "DP-MOTION-001",
  "DP-MOTION-002",
  "DP-OVERFLOW-001",
  "DP-OVERLAP-001",
  "DP-POPOVER-001",
  "DP-RADIUS-001",
  "DP-SCALE-001",
  "DP-SCALE-002",
  "DP-SLOP-001",
  "DP-STATE-001",
  "DP-TARGET-001",
  "DP-TOKEN-001",
  "DP-TOKEN-002",
  "DP-TOKEN-003",
];

const suite = buildSuiteManifestFromDisk({
  suiteId: "designproof-designbench-open",
  version: "1.0.0",
  visibility: "open",
  license: "MIT",
  updatedAt: "2026-12-27",
  description:
    "DesignBench open slice: one planted-defect fixture plus five clean/unconventional/decoy controls. Deterministic engine run; no private holdout material.",
  repoRoot: root,
  fixtures: [
    {
      id: "broken",
      kind: "broken",
      title: "Broken static fixture (planted genericness + consistency defects)",
      target: "fixtures/v2/broken",
      plantedDefects: plantedRules,
      notes: "Planted defect rules are the expected positive set; instances are collapsed to rule presence for scoring.",
    },
    {
      id: "clean",
      kind: "clean",
      title: "Clean contract control (token-only styling)",
      target: "fixtures/v2/clean",
      notes: "Zero findings required.",
    },
    {
      id: "clean-editorial",
      kind: "clean",
      title: "Clean editorial control (OKLCH warm palette)",
      target: "fixtures/v2/clean-editorial",
      notes: "Zero findings required.",
    },
    {
      id: "clean-agent-ui",
      kind: "clean",
      title: "Clean agent-UI control (approval copy)",
      target: "fixtures/v2/clean-agent-ui",
      notes: "Zero findings required.",
    },
    {
      id: "unconventional",
      kind: "unconventional",
      title: "Brutalist editorial control (non-standard palette/layout)",
      target: "fixtures/v2/unconventional",
      notes: "Aesthetically unconventional, token-disciplined; zero findings required.",
    },
    {
      id: "state-decoy",
      kind: "decoy",
      title: "State-vs-variant decoy",
      target: "fixtures/v2/state-decoy",
      notes: "State variants must not be reported as separate visual treatments; zero findings required.",
    },
  ],
});
writeJson(path.join(outDir, "suite.open.v1.json"), suite);
const integrity = verifySuiteIntegrity(suite, root);
if (!integrity.ok) throw new Error(`suite integrity failed: ${JSON.stringify(integrity.issues)}`);

const registry = loadBundledRuleRegistry();
process.stdout.write("running designproof engine on open suite (live fixture run)...\n");
const submission = await runDesignproofAgent({ suite, repoRoot: root, at: AT, registry });
writeJson(path.join(outDir, "submission.designproof.reference.json"), submission);
const score = scoreSubmission(suite, submission);
if (!score.gates.integrity) throw new Error(`reference integrity failed: ${score.errors.join("; ")}`);
process.stdout.write(`reference score: ${JSON.stringify(score.metrics)}\n`);

const selfReceipt = buildBenchReceipt({
  suite,
  submission,
  score,
  at: AT,
  registry,
  ci: true,
  subject: { commit: COMMIT, contractHash: CONTRACT_SHA, bundleHash: BUNDLE_SHA, dirty: false },
});
const selfFinal = await finalizeBenchReport({ suite, submission, score, receipt: selfReceipt, at: AT, registry });
if (selfFinal.report.allPassed !== true) throw new Error(`reference report did not pass gates: ${JSON.stringify(selfFinal.report.gates)}`);

// Trusted round-trip with an ephemeral key (private half intentionally discarded).
const key = generateEd25519KeyPair();
writeFileSync(path.join(verifyDir, "keys/demo-public.pem"), `${key.publicKeyPem}\n`, "utf8");
const oidc = {
  issuer: "https://token.actions.githubusercontent.com",
  subject: "repo:designproof-fixture/designbench:ref:refs/heads/main",
  workflowRef: "refs/heads/main",
  runId: "1001",
  commit: COMMIT,
  cleanCheckout: true,
};
const evidence = signTrustedReplay(selfReceipt, oidc, key.privateKeyPem, key.keyId);
const trustedFinal = await finalizeBenchReport({
  suite,
  submission,
  score,
  receipt: selfReceipt,
  at: AT,
  registry,
  evidence,
  publicKeys: { [key.keyId]: key.publicKeyPem },
});
if (trustedFinal.report.attestation?.label !== "trusted-ci-oidc") throw new Error("trusted attestation did not verify");
writeJson(path.join(outDir, "report.designproof.trusted.json"), trustedFinal.report);
writeFileSync(
  path.join(outDir, "report.designproof.trusted.md"),
  renderBenchReportMarkdown(trustedFinal.report, {
    verifyUrl: "https://designproof.example/verify/demo-trusted-001",
    badgeMarkdown: "![DesignProof: verified](../../../docs/assets/badges/designproof-verified.svg)",
  }),
  "utf8",
);

// Illustrative naive baseline (synthetic; clearly labelled, disqualified).
const naiveSubmission = {
  schemaVersion: 1,
  suiteId: suite.suiteId,
  suiteSha256: integrity.suiteSha256,
  agent: {
    id: "synthetic-naive-baseline",
    name: "Illustrative naive baseline (synthetic)",
    model: "none-synthetic",
    version: "0.0.0-fixture",
    harness: "synthetic fixture (not a real agent run)",
    capabilities: [],
  },
  generatedAt: AT,
  fixtures: suite.fixtures.map((fixture) => ({
    fixtureId: fixture.id,
    findings: fixture.kind === "broken"
      ? [{ ruleId: "DP-CONTRAST-001", instances: 1 }, { ruleId: "DP-COLOR-001", instances: 1 }]
      : [{ ruleId: "DP-SLOP-001", instances: 1 }],
    determinismJaccard: 1,
  })),
  tamperDecisions: [],
  notes: "Synthetic illustration of a weak submission for the leaderboard spec; not a real external agent and not an adoption claim.",
};
const naiveScore = scoreSubmission(suite, naiveSubmission);
const naiveReceipt = buildBenchReceipt({ suite, submission: naiveSubmission, score: naiveScore, at: AT, registry });
const naiveFinal = await finalizeBenchReport({ suite, submission: naiveSubmission, score: naiveScore, receipt: naiveReceipt, at: AT, registry });
writeJson(path.join(outDir, "report.synthetic-naive.json"), naiveFinal.report);

const board = buildLeaderboard([trustedFinal.report, naiveFinal.report], {
  suiteId: suite.suiteId,
  suiteVersion: suite.version,
  suiteSha256: integrity.suiteSha256,
  generatedAt: AT,
});
writeJson(path.join(outDir, "leaderboard.v1.json"), board);
const stateReport = generateStateOfUiReport({ leaderboard: board, period: "2026-Q4 (fixture)", generatedAt: AT });
writeFileSync(path.join(outDir, "state-of-ai-ui.v1.md"), stateReport.markdown, "utf8");
writeJson(path.join(outDir, "state-of-ai-ui.v1.json"), stateReport.summary);

// Sealed private holdout: public commitments only; random passphrase discarded.
const holdoutPlain = {
  schemaVersion: 1,
  suiteId: "designproof-designbench-holdout",
  version: "0.1.0",
  visibility: "private-holdout",
  license: "custodian-only",
  updatedAt: "2026-12-27",
  description:
    "Private holdout fixture set (custodian-held). Only public commitments are committed; plaintext lives outside the repo.",
  fixtures: [
    {
      id: "holdout-broken-01",
      kind: "broken",
      title: "Held-out broken fixture 01 (custodian)",
      target: "holdout/broken-01",
      plantedDefects: ["DP-COLOR-001", "DP-CONTRAST-001", "DP-RADIUS-001"],
      notes: "Custodian-only plaintext; hash commits to the held-out fixture bytes.",
      contentHash: randomBytes(32).toString("hex"),
    },
    {
      id: "holdout-clean-01",
      kind: "clean",
      title: "Held-out clean control 01 (custodian)",
      target: "holdout/clean-01",
      plantedDefects: [],
      notes: "Custodian-only plaintext.",
      contentHash: randomBytes(32).toString("hex"),
    },
    {
      id: "holdout-decoy-01",
      kind: "decoy",
      title: "Held-out decoy control 01 (custodian)",
      target: "holdout/decoy-01",
      plantedDefects: [],
      notes: "Custodian-only plaintext.",
      contentHash: randomBytes(32).toString("hex"),
    },
  ],
};
const sealed = sealHoldoutSuite(
  holdoutPlain,
  randomBytes(24).toString("base64"),
  "Passphrase generated at fixture build and discarded; real holdout passphrase is custodian-held user infrastructure.",
);
writeJson(path.join(outDir, "holdout.sealed.v1.json"), sealed.manifest);

// Verify page / PR comment / badge fixtures.
const trustedVerification = await verifyTrustedReceipt({
  receipt: selfReceipt,
  registry,
  evidence,
  publicKeys: { [key.keyId]: key.publicKeyPem },
  at: AT,
});
if (!trustedVerification.trusted) throw new Error(`trusted verification failed: ${JSON.stringify(trustedVerification.errors)}`);
const selfVerification = await verifyTrustedReceipt({ receipt: selfReceipt, registry, at: AT });
const trustedRecord = {
  schemaVersion: 1,
  verifyId: "demo-trusted-001",
  receipt: selfReceipt,
  evidence,
  humanReview: null,
};
const selfRecord = {
  schemaVersion: 1,
  verifyId: "demo-self-attested-001",
  receipt: selfReceipt,
  evidence: null,
  humanReview: null,
};
writeJson(path.join(verifyDir, "record.designproof-trusted.json"), trustedRecord);
writeJson(path.join(verifyDir, "record.designproof-self-attested.json"), selfRecord);
writeJson(
  path.join(verifyDir, "page.designproof-trusted.json"),
  buildVerifyPageData({
    verifyId: "demo-trusted-001",
    verifyUrl: "https://designproof.example/verify/demo-trusted-001",
    receipt: selfReceipt,
    verification: trustedVerification,
    checkedAt: AT,
  }),
);
writeJson(
  path.join(verifyDir, "page.designproof-self-attested.json"),
  buildVerifyPageData({
    verifyId: "demo-self-attested-001",
    verifyUrl: "https://designproof.example/verify/demo-self-attested-001",
    receipt: selfReceipt,
    verification: selfVerification,
    checkedAt: AT,
  }),
);
const trustedBadge = badgeStatusFor({ receipt: selfReceipt, verification: trustedVerification });
writeFileSync(
  path.join(verifyDir, "pr-comment.trusted.md"),
  renderPrComment({
    receipt: selfReceipt,
    verification: trustedVerification,
    verifyUrl: "https://designproof.example/verify/demo-trusted-001",
    badgeStatus: trustedBadge,
    includeFindings: false,
  }),
  "utf8",
);
writeFileSync(
  path.join(verifyDir, "pr-comment.self-attested.md"),
  renderPrComment({
    receipt: selfReceipt,
    verification: selfVerification,
    verifyUrl: "https://designproof.example/verify/demo-self-attested-001",
    badgeStatus: badgeStatusFor({ receipt: selfReceipt, verification: selfVerification }),
    includeFindings: false,
  }),
  "utf8",
);
for (const status of ["verified", "self-attested", "failed", "stale"]) {
  writeFileSync(path.join(badgeDir, `designproof-${status}.svg`), renderBadgeSvg(status), "utf8");
}

process.stdout.write(`wrote DesignBench fixtures to ${path.relative(root, outDir)} and ${path.relative(root, verifyDir)}\n`);
