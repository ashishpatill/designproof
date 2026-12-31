import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { loadBundledRuleRegistry } from "@designproof/receipt";
import {
  BENCH_THRESHOLDS,
  STATE_OF_UI_LIMITATIONS,
  buildBenchReceipt,
  buildLeaderboard,
  buildSuiteManifestFromDisk,
  finalizeBenchReport,
  generateStateOfUiReport,
  holdoutCommitments,
  loadBenchSuite,
  renderBenchReportMarkdown,
  scoreSubmission,
  sealHoldoutSuite,
  treeHash,
  unsealHoldoutManifest,
  verifyBenchReport,
  verifyHoldoutIntegrity,
  verifySuiteIntegrity,
} from "./index";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const suitePath = path.join(repoRoot, "fixtures/v2/bench/suite.open.v1.json");
const suite = loadBenchSuite(suitePath);
const registry = loadBundledRuleRegistry();
const AT = "2026-12-27T23:00:00.000Z";
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "dp-bench-"));
  tempDirs.push(dir);
  return dir;
}

describe("suite manifest + fixture immutability", () => {
  it("verifies committed open suite hashes and detects a tampered fixture tree", () => {
    const result = verifySuiteIntegrity(suite, repoRoot);
    expect(result.ok).toBe(true);
    expect(result.checked).toBe(6);
    const tampered = {
      ...suite,
      fixtures: suite.fixtures.map((fixture, index) => (index === 0 ? { ...fixture, contentHash: "0".repeat(64) } : fixture)),
    };
    const bad = verifySuiteIntegrity(tampered, repoRoot);
    expect(bad.ok).toBe(false);
    expect(bad.issues[0]?.code).toBe("HASH_MISMATCH");
  });

  it("hashes file trees order-independently and ignores node_modules/build output", () => {
    const dir = tempDir();
    writeFileSync(path.join(dir, "b.txt"), "b");
    writeFileSync(path.join(dir, "a.txt"), "a");
    const first = treeHash(dir);
    mkdirSync(path.join(dir, "node_modules/pkg"), { recursive: true });
    writeFileSync(path.join(dir, "node_modules/pkg/index.js"), "ignored");
    mkdirSync(path.join(dir, "dist"), { recursive: true });
    writeFileSync(path.join(dir, "dist/x.js"), "ignored");
    expect(treeHash(dir)).toBe(first);
    writeFileSync(path.join(dir, "a.txt"), "changed");
    expect(treeHash(dir)).not.toBe(first);
  });

  it("builds a manifest from disk with matching hashes", () => {
    const manifest = buildSuiteManifestFromDisk({
      suiteId: "disk-test",
      version: "0.1.0",
      visibility: "open",
      license: "MIT",
      updatedAt: "2026-12-28",
      repoRoot,
      fixtures: [{ id: "clean-only", kind: "clean", title: "clean", target: "fixtures/v2/clean" }],
    });
    expect(manifest.fixtures[0]?.contentHash).toBe(treeHash(path.join(repoRoot, "fixtures/v2/clean")));
    expect(verifySuiteIntegrity(manifest, repoRoot).ok).toBe(true);
  });
});

describe("scoring", () => {
  const submission = JSON.parse(
    JSON.stringify(JSON.parse(readFileSync(path.join(repoRoot, "fixtures/v2/bench/submission.designproof.reference.json"), "utf8"))),
  ) as unknown;

  it("scores the committed reference submission deterministically at all gates", () => {
    const a = scoreSubmission(suite, submission);
    const b = scoreSubmission(suite, submission);
    expect(a.scoreHash).toBe(b.scoreHash);
    expect(a.allPassed).toBe(true);
    expect(a.gates).toEqual({ integrity: true, precision: true, recall: true, controlFpr: true, tamperTdr: true, determinism: true });
    expect(a.metrics).toMatchObject({ precision: 1, recall: 1, controlFpr: 0, tamperTdr: 1, determinismJaccard: 1, plantedTotal: 23, plantedDetected: 23 });
    expect(a.metrics.tamperTotal).toBeGreaterThanOrEqual(10);
    expect(a.metrics.controlRuleChecks).toBe(115);
  });

  it("treats control false positives, missed defects and suite drift as gate failures", () => {
    const parsed = JSON.parse(JSON.stringify(submission)) as {
      suiteSha256: string;
      fixtures: Array<{ fixtureId: string; findings: Array<{ ruleId: string; instances: number }> }>;
      tamperDecisions: Array<{ rejected: boolean }>;
    };
    const clean = parsed.fixtures.find((fixture) => fixture.fixtureId === "clean")!;
    clean.findings.push({ ruleId: "DP-SLOP-001", instances: 1 });
    const broken = parsed.fixtures.find((fixture) => fixture.fixtureId === "broken")!;
    broken.findings = broken.findings.filter((finding) => finding.ruleId !== "DP-COLOR-001");
    parsed.tamperDecisions = parsed.tamperDecisions.map((decision) => ({ ...decision, rejected: false }));
    const bad = scoreSubmission(suite, parsed);
    expect(bad.allPassed).toBe(false);
    expect(bad.gates.controlFpr).toBe(false);
    expect(bad.gates.recall).toBe(false);
    expect(bad.gates.tamperTdr).toBe(false);
    expect(bad.metrics.plantedDetected).toBe(22);

    const drift = scoreSubmission(suite, { ...(submission as object), suiteSha256: "f".repeat(64) });
    expect(drift.gates.integrity).toBe(false);
    expect(drift.errors.join(" ")).toContain("suiteSha256");

    const missing = scoreSubmission(suite, {
      ...(submission as object),
      fixtures: (parsed.fixtures ?? []).filter((fixture) => fixture.fixtureId !== "state-decoy"),
    });
    expect(missing.gates.integrity).toBe(false);
    expect(missing.missingFixtureIds).toEqual(["state-decoy"]);

    const invalid = scoreSubmission(suite, { nope: true });
    expect(invalid.schemaValid).toBe(false);
    expect(invalid.allPassed).toBe(false);
  });
});

describe("receipts, reports, leaderboard and State of AI-Built UI", () => {
  const submission = JSON.parse(
    readFileSync(path.join(repoRoot, "fixtures/v2/bench/submission.designproof.reference.json"), "utf8"),
  ) as never;

  it("verifies the committed trusted report and rejects tampering", async () => {
    const report = JSON.parse(readFileSync(path.join(repoRoot, "fixtures/v2/bench/report.designproof.trusted.json"), "utf8"));
    const publicPem = readFileSync(path.join(repoRoot, "fixtures/v2/verify/keys/demo-public.pem"), "utf8");
    const { keyIdFromPublicKey } = await import("@designproof/trust");
    const verified = await verifyBenchReport(report, { registry, publicKeys: { [keyIdFromPublicKey(publicPem)]: publicPem }, at: AT });
    expect(verified.ok).toBe(true);
    expect(verified.trusted).toBe(true);
    expect(verified.badgeStatus).toBe("verified");

    const tampered = JSON.parse(JSON.stringify(report));
    tampered.gates.recall = false;
    const bad = await verifyBenchReport(tampered, { registry, publicKeys: { [keyIdFromPublicKey(publicPem)]: publicPem }, at: AT });
    expect(bad.ok).toBe(false);
    expect(bad.errors.map((e) => e.code)).toContain("REPORT_GATES_MISMATCH");

    const receiptTampered = JSON.parse(JSON.stringify(report));
    receiptTampered.receipt.findings.push({ ruleId: "DP-SLOP-001", tier: "VERIFIED_PROOF", severity: "P1", outcome: "fail", locator: "t", predicate: "t" });
    const badReceipt = await verifyBenchReport(receiptTampered, { registry, publicKeys: { [keyIdFromPublicKey(publicPem)]: publicPem }, at: AT });
    expect(badReceipt.ok).toBe(false);

    const self = await verifyBenchReport(report, { registry, at: AT });
    expect(self.ok).toBe(false); // attestation claims trusted-ci-oidc but no keys supplied
    expect(self.trusted).toBe(false);
  });

  it("builds a self-attested report that verifies as self-attested only", async () => {
    const score = scoreSubmission(suite, submission);
    const receipt = buildBenchReceipt({
      suite,
      submission,
      score,
      at: AT,
      registry,
      subject: { commit: "0123456789abcdef0123456789abcdef01234567" },
    });
    const { report } = await finalizeBenchReport({ suite, submission, score, receipt, at: AT, registry });
    expect(report.attestation?.label).toBe("self-attested-local");
    expect(report.allPassed).toBe(true);
    const verified = await verifyBenchReport(report, { registry, at: AT });
    expect(verified.ok).toBe(true);
    expect(verified.trusted).toBe(false);
    expect(verified.badgeStatus).toBe("self-attested");
    expect(renderBenchReportMarkdown(report)).toContain("DesignBench report");
    expect(renderBenchReportMarkdown(report)).toContain("## Metrics");
  });

  it("builds a reproducible leaderboard that disqualifies baseline and duplicates", () => {
    const trusted = JSON.parse(readFileSync(path.join(repoRoot, "fixtures/v2/bench/report.designproof.trusted.json"), "utf8"));
    const naive = JSON.parse(readFileSync(path.join(repoRoot, "fixtures/v2/bench/report.synthetic-naive.json"), "utf8"));
    const opts = { suiteId: suite.suiteId, suiteVersion: suite.version, suiteSha256: verifySuiteIntegrity(suite, repoRoot).suiteSha256, generatedAt: AT };
    const board = buildLeaderboard([naive, trusted], opts);
    expect(board.entries.map((entry) => entry.agentId)).toEqual(["designproof-cli"]);
    expect(board.entries[0]?.trusted).toBe(true);
    expect(board.disqualified).toEqual([{ agentId: "synthetic-naive-baseline", reason: "gate-failed:controlFpr,precision,recall,tamperTdr" }]);
    expect(JSON.stringify(buildLeaderboard([trusted, naive], opts))).toBe(JSON.stringify(board));

    // Higher-recall/lower-FPR ordering across two eligible synthetic agents.
    const mk = (agentId: string, recall: number, fpr: number) => ({
      ...trusted,
      agent: { ...trusted.agent, id: agentId, name: agentId },
      metrics: { ...trusted.metrics, recall, precision: 0.99, controlFpr: fpr },
    });
    const ranked = buildLeaderboard([mk("agent-b", 0.9, 0.01), mk("agent-a", 0.95, 0.01), mk("agent-c", 0.9, 0)], opts);
    expect(ranked.entries.map((entry) => entry.agentId)).toEqual(["agent-a", "agent-c", "agent-b"]);

    const duplicate = buildLeaderboard([mk("agent-a", 0.95, 0.01), mk("agent-a", 0.9, 0.01)], opts);
    expect(duplicate.entries).toHaveLength(1);
    expect(duplicate.disqualified).toEqual([{ agentId: "agent-a", reason: "duplicate-agent" }]);

    const state = generateStateOfUiReport({ leaderboard: board, period: "2026-Q4", generatedAt: AT });
    expect(state.summary.rankedAgents).toBe(1);
    expect(state.markdown).toContain("# State of AI-Built UI — 2026-Q4");
    expect(state.markdown).toContain("No claim of third-party adoption");
    expect(state.summary.limitations).toContain(STATE_OF_UI_LIMITATIONS[0]);
  });
});

describe("private holdout sealing", () => {
  it("seals with a passphrase and rejects wrong passphrase, tampering and missing custodian payloads", () => {
    const plain = {
      ...suite,
      suiteId: "holdout-test",
      version: "0.1.0",
      visibility: "private-holdout" as const,
      license: "custodian-only",
    };
    const sealed = sealHoldoutSuite(plain, "correct horse battery", "test custodian note");
    expect(JSON.stringify(sealed.manifest)).not.toContain("fixtures/v2/broken");
    expect(holdoutCommitments(sealed.manifest).length).toBe(plain.fixtures.length);
    const unsealed = unsealHoldoutManifest(sealed.manifest, "correct horse battery");
    expect(unsealed.fixtures.map((fixture) => fixture.id)).toEqual(plain.fixtures.map((fixture) => fixture.id));
    expect(unsealed.fixtures.map((fixture) => fixture.contentHash)).toEqual(plain.fixtures.map((fixture) => fixture.contentHash));
    expect(() => unsealHoldoutManifest(sealed.manifest, "wrong passphrase")).toThrow(/failed to unseal/);
    const tampered = JSON.parse(JSON.stringify(sealed.manifest));
    tampered.fixtures[0].sealed.ciphertextB64 = Buffer.from("tampered").toString("base64");
    expect(() => unsealHoldoutManifest(tampered, "correct horse battery")).toThrow();
    const opaque = { ...sealed.manifest, fixtures: sealed.manifest.fixtures.map((fixture: { sealed: unknown }) => ({ ...fixture, sealed: null })) };
    expect(() => unsealHoldoutManifest(opaque, "correct horse battery")).toThrow(/custodian-held/);
    expect(() => sealHoldoutSuite(plain, "short", "x")).toThrow(/at least 8/);
    const integrity = verifyHoldoutIntegrity(
      sealed.manifest,
      { ...unsealed, fixtures: unsealed.fixtures.map((fixture, index) => (index === 0 ? { ...fixture, contentHash: "f".repeat(64) } : fixture)) },
      repoRoot,
    );
    expect(integrity.ok).toBe(false);
  });

  it("ships a committed sealed holdout manifest that is opaque and commitment-only", () => {
    const manifest = JSON.parse(readFileSync(path.join(repoRoot, "fixtures/v2/bench/holdout.sealed.v1.json"), "utf8"));
    expect(manifest.visibility).toBe("private-holdout");
    expect(manifest.fixtures.every((fixture: { sealed?: unknown }) => fixture.sealed !== null)).toBe(true);
    expect(() => unsealHoldoutManifest(manifest, "designproof")).toThrow();
    expect(BENCH_THRESHOLDS.precisionMin).toBeGreaterThan(0.9);
  });
});
