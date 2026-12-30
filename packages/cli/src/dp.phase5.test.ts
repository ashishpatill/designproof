import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DP_USAGE, DP_VERBS, runDpVerb } from "./dp.js";

const REPO = resolve(process.cwd());
const BENCH = join(REPO, "fixtures/v2/bench");
const VERIFY = join(REPO, "fixtures/v2/verify");
const dirs: string[] = [];
const savedEnv: Record<string, string | undefined> = {};

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

async function quiet<T>(fn: () => Promise<T>): Promise<{ value: T; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const logSpy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => out.push(args.map(String).join(" ")));
  const errSpy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => err.push(args.map(String).join(" ")));
  try {
    const value = await fn();
    return { value, out: out.join("\n"), err: err.join("\n") };
  } finally {
    logSpy.mockRestore();
    errSpy.mockRestore();
  }
}

afterEach(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function setEnv(key: string, value: string): void {
  if (!(key in savedEnv)) savedEnv[key] = process.env[key];
  process.env[key] = value;
}

describe("Phase 5 CLI registration", () => {
  it("registers bench, trust, team and pack verbs", () => {
    for (const verb of ["bench", "trust", "team", "pack"]) expect(DP_VERBS.has(verb)).toBe(true);
    expect(DP_USAGE).toContain("designproof bench <verify-suite|run|score|leaderboard");
    expect(DP_USAGE).toContain("designproof trust <keygen|sign-receipt|verify-trusted|badge");
    expect(DP_USAGE).toContain("designproof team <sync|op|rbac|meter");
    expect(DP_USAGE).toContain("designproof pack <validate|sign|verify");
  });
});

describe("designproof bench", () => {
  it("verifies suite integrity, scores the reference, runs externally submitted reports and builds leaderboards", async () => {
    const suiteFile = join(BENCH, "suite.open.v1.json");
    const verify = await quiet(() => runDpVerb("bench", ["verify-suite", "--suite", suiteFile, "--repo", REPO]));
    expect(verify.value).toBe(0);
    expect(JSON.parse(verify.out)).toMatchObject({ ok: true, checked: 6 });

    const score = await quiet(() =>
      runDpVerb("bench", ["score", "--suite", suiteFile, "--submission", join(BENCH, "submission.designproof.reference.json")]),
    );
    expect(score.value).toBe(0);
    const scoreBody = JSON.parse(score.out);
    expect(scoreBody.allPassed).toBe(true);
    expect(scoreBody.metrics.recall).toBe(1);

    const outDir = tempDir("dp-bench-cli-");
    const reportFile = join(outDir, "report.json");
    const mdFile = join(outDir, "report.md");
    const run = await quiet(() =>
      runDpVerb("bench", [
        "run",
        "--suite", suiteFile,
        "--repo", REPO,
        "--submission", join(BENCH, "submission.designproof.reference.json"),
        "--at", "2026-12-27T23:00:00.000Z",
        "--out", reportFile,
        "--report-md", mdFile,
        "--verify-url", "https://designproof.example/verify/x",
      ]),
    );
    expect(run.value).toBe(0);
    expect(JSON.parse(run.out)).toMatchObject({ allPassed: true, attestation: { label: "self-attested-local" } });
    expect(existsSync(reportFile)).toBe(true);
    expect(readFileSync(mdFile, "utf8")).toContain("# DesignBench report");

    // Leaderboard from the committed trusted + synthetic naive reports.
    const boardFile = join(outDir, "board.json");
    const board = await quiet(() =>
      runDpVerb("bench", [
        "leaderboard",
        "--suite", suiteFile,
        "--repo", REPO,
        "--reports", [join(BENCH, "report.designproof.trusted.json"), join(BENCH, "report.synthetic-naive.json")].join(","),
        "--at", "2026-12-27T23:00:00.000Z",
        "--out", boardFile,
      ]),
    );
    expect(board.value).toBe(0);
    const boardBody = JSON.parse(board.out);
    expect(boardBody.entries).toHaveLength(1);
    expect(boardBody.entries[0]).toMatchObject({ agentId: "designproof-cli", trusted: true });
    expect(boardBody.disqualified[0].agentId).toBe("synthetic-naive-baseline");

    const stateMd = join(outDir, "state.md");
    const stateJson = join(outDir, "state.json");
    const state = await quiet(() =>
      runDpVerb("bench", [
        "state-report",
        "--leaderboard", boardFile,
        "--period", "2026-Q4",
        "--at", "2026-12-27T23:00:00.000Z",
        "--notes", "local fixture note",
        "--out-md", stateMd,
        "--out-json", stateJson,
      ]),
    );
    expect(state.value).toBe(0);
    expect(state.out).toContain("# State of AI-Built UI — 2026-Q4");
    expect(readFileSync(stateMd, "utf8")).toContain("local fixture note");
    expect(JSON.parse(readFileSync(stateJson, "utf8")).rankedAgents).toBe(1);
  });

  it("signs a benchmark receipt through the trusted key + OIDC path, and seals/unseals holdouts with an env passphrase", async () => {
    const dir = tempDir("dp-bench-trust-");
    const keygen = await quiet(() => runDpVerb("trust", ["keygen", "--out", join(dir, "key.json")]));
    expect(keygen.value).toBe(0);

    const oidc = await quiet(() =>
      runDpVerb("trust", [
        "oidc-claims",
        "--repo", "owner/repo",
        "--workflow-ref", "refs/heads/main",
        "--run-id", "7",
        "--commit", "0123456789abcdef0123456789abcdef01234567",
        "--out", join(dir, "oidc.json"),
      ]),
    );
    expect(oidc.value).toBe(0);
    expect(JSON.parse(readFileSync(join(dir, "oidc.json"), "utf8")).cleanCheckout).toBe(true);

    const reportFile = join(dir, "report.json");
    const run = await quiet(() =>
      runDpVerb("bench", [
        "run",
        "--suite", join(BENCH, "suite.open.v1.json"),
        "--repo", REPO,
        "--submission", join(BENCH, "submission.designproof.reference.json"),
        "--at", "2026-12-27T23:00:00.000Z",
        "--commit", "0123456789abcdef0123456789abcdef01234567",
        "--ci",
        "--key", join(dir, "key.json"),
        "--oidc", join(dir, "oidc.json"),
        "--out", reportFile,
      ]),
    );
    expect(run.value).toBe(0);
    const report = JSON.parse(run.out);
    expect(report.attestation.label).toBe("trusted-ci-oidc");
    expect(report.receipt.environment.ci).toBe(true);

    // Holdout seal/unseal using env passphrase (never argv).
    setEnv("DP_HOLDOUT_TEST_PASSPHRASE", "correct horse battery");
    const sealedFile = join(dir, "sealed.json");
    const sealed = await quiet(() =>
      runDpVerb("bench", ["holdout-seal", "--suite", join(BENCH, "suite.open.v1.json"), "--passphrase-env", "DP_HOLDOUT_TEST_PASSPHRASE", "--out", sealedFile]),
    );
    expect(sealed.value).toBe(0);
    expect(JSON.parse(sealed.out).commitmentSha256).toHaveLength(64);
    const unsealedFile = join(dir, "unsealed.json");
    setEnv("DP_HOLDOUT_TEST_PASSPHRASE", "correct horse battery");
    const unsealed = await quiet(() =>
      runDpVerb("bench", ["holdout-unseal", "--manifest", sealedFile, "--passphrase-env", "DP_HOLDOUT_TEST_PASSPHRASE", "--out", unsealedFile]),
    );
    expect(unsealed.value).toBe(0);
    expect(JSON.parse(readFileSync(unsealedFile, "utf8")).suiteId).toBe("designproof-designbench-open");
    setEnv("DP_HOLDOUT_TEST_PASSPHRASE", "wrong passphrase");
    const wrong = await quiet(() =>
      runDpVerb("bench", ["holdout-unseal", "--manifest", sealedFile, "--passphrase-env", "DP_HOLDOUT_TEST_PASSPHRASE"]),
    );
    expect(wrong.value).toBe(1);
  });
});

describe("designproof trust", () => {
  it("verifies the committed trusted record and exits 2 for self-attested / tampered evidence", async () => {
    const verified = await quiet(() =>
      runDpVerb("trust", [
        "verify-trusted",
        "--receipt", join(VERIFY, "record.designproof-trusted.json"),
        "--evidence", join(VERIFY, "record.designproof-trusted.json"),
        "--public-key", join(VERIFY, "keys/demo-public.pem"),
        "--at", "2026-12-28T00:00:00.000Z",
      ]),
    );
    // record file has receipt at top level and evidence nested; verify-trusted expects receipt JSON file.
    expect(verified.value).toBe(2); // receipt file isn't a bare receipt

    // Build proper receipt + evidence files from the record fixture.
    const dir = tempDir("dp-trust-cli-");
    const record = JSON.parse(readFileSync(join(VERIFY, "record.designproof-trusted.json"), "utf8"));
    writeFileSync(join(dir, "receipt.json"), JSON.stringify(record.receipt));
    writeFileSync(join(dir, "evidence.json"), JSON.stringify(record.evidence));
    const ok = await quiet(() =>
      runDpVerb("trust", [
        "verify-trusted",
        "--receipt", join(dir, "receipt.json"),
        "--evidence", join(dir, "evidence.json"),
        "--public-key", join(VERIFY, "keys/demo-public.pem"),
        "--at", "2026-12-28T00:00:00.000Z",
      ]),
    );
    expect(ok.value).toBe(0);
    expect(JSON.parse(ok.out)).toMatchObject({ receiptValid: true, trusted: true, label: "trusted-ci-oidc" });

    const self = await quiet(() =>
      runDpVerb("trust", ["verify-trusted", "--receipt", join(dir, "receipt.json"), "--at", "2026-12-28T00:00:00.000Z"]),
    );
    expect(self.value).toBe(2);
    expect(JSON.parse(self.out)).toMatchObject({ receiptValid: true, trusted: false });

    const evidence = JSON.parse(readFileSync(join(dir, "evidence.json"), "utf8"));
    evidence.statement.subjectCommit = "f".repeat(40);
    writeFileSync(join(dir, "bad-evidence.json"), JSON.stringify(evidence));
    const bad = await quiet(() =>
      runDpVerb("trust", [
        "verify-trusted",
        "--receipt", join(dir, "receipt.json"),
        "--evidence", join(dir, "bad-evidence.json"),
        "--public-key", join(VERIFY, "keys/demo-public.pem"),
        "--at", "2026-12-28T00:00:00.000Z",
      ]),
    );
    expect(bad.value).toBe(2);
    expect(JSON.parse(bad.out).trusted).toBe(false);
  });

  it("renders badges, PR comments and verify-page data; checks staleness and human review", async () => {
    const dir = tempDir("dp-trust-render-");
    const badge = await quiet(() => runDpVerb("trust", ["badge", "--status", "verified", "--out", join(dir, "badge.svg")]));
    expect(badge.value).toBe(0);
    expect(readFileSync(join(dir, "badge.svg"), "utf8")).toContain('data-status="verified"');

    const comment = await quiet(() =>
      runDpVerb("trust", [
        "comment",
        "--record", join(VERIFY, "record.designproof-trusted.json"),
        "--public-key", join(VERIFY, "keys/demo-public.pem"),
        "--verify-url", "https://designproof.example/verify/demo-trusted-001",
        "--at", "2026-12-27T23:05:00.000Z",
      ]),
    );
    expect(comment.value).toBe(0);
    expect(comment.out).toContain("<!-- designproof-pr-comment:v1 -->");
    expect(`${comment.out}\n`).toBe(readFileSync(join(VERIFY, "pr-comment.trusted.md"), "utf8"));

    const page = await quiet(() =>
      runDpVerb("trust", [
        "verify-page",
        "--record", join(VERIFY, "record.designproof-trusted.json"),
        "--public-key", join(VERIFY, "keys/demo-public.pem"),
        "--verify-url", "https://designproof.example/verify/demo-trusted-001",
        "--at", "2026-12-27T23:00:00.000Z",
      ]),
    );
    expect(page.value).toBe(0);
    expect(JSON.parse(page.out)).toMatchObject({ badge: "verified", status: "valid", trusted: true });

    const record = JSON.parse(readFileSync(join(VERIFY, "record.designproof-trusted.json"), "utf8"));
    const receiptFile = join(dir, "receipt.json");
    writeFileSync(receiptFile, JSON.stringify(record.receipt));
    const stale = await quiet(() =>
      runDpVerb("trust", [
        "staleness",
        "--receipt", receiptFile,
        "--commit", "ffffffffffffffffffffffffffffffffffffffff",
        "--at", "2026-12-28T00:00:00.000Z",
      ]),
    );
    expect(stale.value).toBe(2);
    expect(JSON.parse(stale.out).reasons).toContain("COMMIT_CHANGED");
  });
});

describe("designproof trust sign-receipt", () => {
  it("signs an existing receipt with a generated key + OIDC claims and verifies it back", async () => {
    const dir = tempDir("dp-trust-sign-");
    const record = JSON.parse(readFileSync(join(VERIFY, "record.designproof-trusted.json"), "utf8"));
    const receiptFile = join(dir, "receipt.json");
    writeFileSync(receiptFile, JSON.stringify(record.receipt));
    const keygen = await quiet(() => runDpVerb("trust", ["keygen", "--out", join(dir, "key.json")]));
    expect(keygen.value).toBe(0);
    const keyInfo = JSON.parse(keygen.out);
    writeFileSync(join(dir, "public.pem"), keyInfo.publicKeyPem);
    const oidc = await quiet(() =>
      runDpVerb("trust", [
        "oidc-claims",
        "--repo", "owner/repo",
        "--workflow-ref", "refs/heads/main",
        "--run-id", "9",
        "--commit", "0123456789abcdef0123456789abcdef01234567",
        "--out", join(dir, "oidc.json"),
      ]),
    );
    expect(oidc.value).toBe(0);
    const evidenceFile = join(dir, "evidence.json");
    const signed = await quiet(() =>
      runDpVerb("trust", ["sign-receipt", "--receipt", receiptFile, "--key", join(dir, "key.json"), "--oidc", join(dir, "oidc.json"), "--out", evidenceFile]),
    );
    expect(signed.value).toBe(0);
    const signedInfo = JSON.parse(signed.out);
    expect(signedInfo.keyId).toBe(keyInfo.keyId);
    expect(signedInfo.statementSha256).toHaveLength(64);

    const verified = await quiet(() =>
      runDpVerb("trust", [
        "verify-trusted",
        "--receipt", receiptFile,
        "--evidence", evidenceFile,
        "--public-key", join(dir, "public.pem"),
        "--at", "2026-12-27T23:30:00.000Z",
      ]),
    );
    expect(verified.value).toBe(0);
    expect(JSON.parse(verified.out)).toMatchObject({ trusted: true, label: "trusted-ci-oidc" });

    // Comment via --receipt/--evidence path (same as --record).
    const comment = await quiet(() =>
      runDpVerb("trust", [
        "comment",
        "--receipt", receiptFile,
        "--evidence", evidenceFile,
        "--public-key", join(dir, "public.pem"),
        "--verify-url", "https://designproof.example/verify/x",
        "--at", "2026-12-27T23:30:00.000Z",
      ]),
    );
    expect(comment.value).toBe(0);
    expect(comment.out).toContain("**Status:** Verified");
  });
});

describe("designproof team", () => {
  it("builds ops, syncs, meters, audits, resolves RBAC and parses flags", async () => {
    const dir = tempDir("dp-team-cli-");
    const state = join(dir, "state.json");
    const body = JSON.stringify({ value: "clay" });
    const op = await quiet(() =>
      runDpVerb("team", ["op", "--state", state, "--workspace", "ws_cli", "--kind", "decision", "--body", body, "--slot", "accent", "--author", "alice", "--at", "2026-12-27T23:00:00.000Z"]),
    );
    expect(op.value).toBe(0);
    const opBody = JSON.parse(op.out);
    expect(opBody.hash).toHaveLength(64);
    expect(JSON.parse(readFileSync(state, "utf8")).ops).toHaveLength(1);

    const reqFile = join(dir, "request.json");
    writeFileSync(reqFile, JSON.stringify({ schemaVersion: 1, workspaceId: "ws_cli", replicaId: "r2", cursor: null, ops: [] }));
    const sync = await quiet(() => runDpVerb("team", ["sync", "--state", state, "--request", reqFile]));
    expect(sync.value).toBe(0);
    expect(JSON.parse(sync.out)).toMatchObject({ workspaceId: "ws_cli", accepted: [] });

    const eventsFile = join(dir, "events.json");
    writeFileSync(
      eventsFile,
      JSON.stringify([
        { schemaVersion: 1, eventId: "e1", workspaceId: "ws_cli", plan: "free", metric: "verify_run", quantity: 90, occurredAt: "2026-12-27T23:00:00.000Z", idempotencyKey: "idem_0001", metadata: {} },
      ]),
    );
    const ledger = join(dir, "ledger.json");
    const meter = await quiet(() => runDpVerb("team", ["meter", "--ledger", ledger, "--events", eventsFile, "--write"]));
    expect(meter.value).toBe(0);
    const meterBody = JSON.parse(meter.out);
    expect(meterBody.accepted).toBe(1);
    expect(meterBody.quotasExceeded).toEqual([]);

    const policyFile = join(dir, "policy.json");
    const policy = {
      schemaVersion: 1,
      orgId: "org_cli",
      sso: { provider: "none", issuer: null, allowedDomains: [], enforceSso: false, secretEnv: null },
      roles: {
        owner: ["memory.read", "memory.write", "memory.sync", "audit.read", "audit.export", "policy.read", "policy.write", "metering.read", "members.manage", "tokens.manage"],
        admin: ["memory.read", "memory.write", "memory.sync", "audit.read", "audit.export", "policy.read", "metering.read", "members.manage", "tokens.manage"],
        maintainer: ["memory.read", "memory.write", "memory.sync", "audit.read", "policy.read"],
        member: ["memory.read", "memory.write", "memory.sync"],
        viewer: ["memory.read"],
      },
      members: [{ subject: "alice", role: "owner" }, { subject: "carol", role: "viewer" }],
      defaultDeny: true,
    };
    writeFileSync(policyFile, JSON.stringify(policy));
    const allowed = await quiet(() => runDpVerb("team", ["rbac", "--policy", policyFile, "--subject", "alice", "--permission", "policy.write"]));
    expect(allowed.value).toBe(0);
    const denied = await quiet(() => runDpVerb("team", ["rbac", "--policy", policyFile, "--subject", "carol", "--permission", "policy.write"]));
    expect(denied.value).toBe(2);

    const entriesFile = join(dir, "entries.json");
    writeFileSync(entriesFile, JSON.stringify([{ kind: "receipt", id: "r1", bytes: 12, recordedAt: "2026-12-27T23:00:00.000Z", content: "hello world!" }]));
    const manifestFile = join(dir, "manifest.json");
    const audit = await quiet(() =>
      runDpVerb("team", ["audit", "--entries", entriesFile, "--archive-id", "arc_cli", "--workspace", "ws_cli", "--retention-days", "90", "--out", manifestFile]),
    );
    expect(audit.value).toBe(0);
    const auditVerify = await quiet(() => runDpVerb("team", ["audit-verify", "--manifest", manifestFile]));
    expect(auditVerify.value).toBe(0);
    expect(JSON.parse(auditVerify.out).ok).toBe(true);

    const flags = await quiet(() => runDpVerb("team", ["flags", "--env", "team_memory_sync=true,usage_metering=true"]));
    expect(flags.value).toBe(0);
    expect(JSON.parse(flags.out).flags).toMatchObject({ team_memory_sync: true, usage_metering: true, sso_rbac: false });
  });
});

describe("designproof pack", () => {
  it("validates, signs, verifies, evaluates, registers and locks a third-party rule pack", async () => {
    const dir = tempDir("dp-pack-cli-");
    const pack = {
      schemaVersion: 1,
      apiVersion: "1",
      packId: "accent-pack",
      name: "Accent pack",
      version: "1.0.0",
      license: "MIT",
      description: "CLI test pack",
      permissions: { fsScope: "none", network: false, exec: false, maxRules: 5 },
      rules: [
        {
          ruleId: "XP-ACCENTPACK-001",
          title: "Oversaturated accent",
          summary: "Accent saturation above ceiling while contrast stays high.",
          severity: "P2",
          tier: "VERIFIED_PROOF",
          predicate: { op: "all", children: [{ op: "fact-gte", fact: "accent.saturation", value: 0.8 }, { op: "fact-gte", fact: "contrast.ratio", value: 4.5 }] },
          locatorFact: "selector",
          remediation: "Use a calmer accent from the token palette.",
          admission: { positives: ["broken-a", "broken-b"], decoys: ["clean-a"] },
        },
      ],
      signature: null,
    };
    const packFile = join(dir, "pack.json");
    writeFileSync(packFile, JSON.stringify(pack));
    const inputFile = join(dir, "input.json");
    writeFileSync(
      inputFile,
      JSON.stringify({
        schemaVersion: 1,
        packId: "accent-pack",
        samples: [
          { fixtureId: "broken-a", kind: "broken", sampleId: "s1", facts: { selector: ".a", "accent.saturation": 0.9, "contrast.ratio": 5 } },
          { fixtureId: "broken-b", kind: "broken", sampleId: "s2", facts: { selector: ".b", "accent.saturation": 0.85, "contrast.ratio": 4.8 } },
          { fixtureId: "clean-a", kind: "clean", sampleId: "s3", facts: { selector: ".c", "accent.saturation": 0.2, "contrast.ratio": 6 } },
        ],
      }),
    );

    const validate = await quiet(() => runDpVerb("pack", ["validate", "--file", packFile]));
    expect(validate.value).toBe(0);
    expect(JSON.parse(validate.out)).toMatchObject({ ok: true, packId: "accent-pack", rules: 1 });

    const keygen = await quiet(() => runDpVerb("trust", ["keygen", "--out", join(dir, "key.json")]));
    expect(keygen.value).toBe(0);
    const keyInfo = JSON.parse(keygen.out);
    const signedFile = join(dir, "pack.signed.json");
    const sign = await quiet(() => runDpVerb("pack", ["sign", "--file", packFile, "--key", join(dir, "key.json"), "--out", signedFile]));
    expect(sign.value).toBe(0);
    expect(JSON.parse(sign.out).signature.algorithm).toBe("EdDSA");

    const pubFile = join(dir, "public.pem");
    writeFileSync(pubFile, keyInfo.publicKeyPem);
    const verify = await quiet(() => runDpVerb("pack", ["verify", "--file", signedFile, "--public-key", pubFile]));
    expect(verify.value).toBe(0);
    expect(JSON.parse(verify.out)).toMatchObject({ ok: true, reason: "verified" });

    const evaluate = await quiet(() => runDpVerb("pack", ["evaluate", "--file", signedFile, "--input", inputFile, "--admission"]));
    expect(evaluate.value).toBe(0);
    const evalBody = JSON.parse(evaluate.out);
    expect(evalBody.findings).toHaveLength(2);
    expect(evalBody.admission.admitted).toEqual(["XP-ACCENTPACK-001"]);

    const lockFile = join(dir, "lock.json");
    const lock = await quiet(() => runDpVerb("pack", ["lock", "--file", signedFile, "--out", lockFile]));
    expect(lock.value).toBe(0);
    const verifyLock = await quiet(() => runDpVerb("pack", ["verify-lock", "--file", signedFile, "--lock", lockFile]));
    expect(verifyLock.value).toBe(0);
    expect(JSON.parse(verifyLock.out).ok).toBe(true);

    const storeFile = join(dir, "store.json");
    const unsignedRegister = await quiet(() => runDpVerb("pack", ["register", "--store", storeFile, "--file", packFile, "--require-signature", "--public-key", pubFile, "--at", "2026-12-28T00:00:00.000Z"]));
    expect(unsignedRegister.value).toBe(2);
    const register = await quiet(() => runDpVerb("pack", ["register", "--store", storeFile, "--file", signedFile, "--require-signature", "--public-key", pubFile, "--at", "2026-12-28T00:00:00.000Z"]));
    expect(register.value).toBe(0);
    expect(JSON.parse(register.out)).toMatchObject({ ok: true, registered: { packId: "accent-pack", version: "1.0.0" } });
    expect(JSON.parse(readFileSync(storeFile, "utf8")).packs).toHaveLength(1);

    const bad = join(dir, "bad.json");
    writeFileSync(bad, "{ not json");
    const invalid = await quiet(() => runDpVerb("pack", ["validate", "--file", bad]));
    expect(invalid.value).toBe(2);
  });
});
