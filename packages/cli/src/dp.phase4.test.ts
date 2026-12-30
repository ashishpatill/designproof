import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runDpVerb, DP_VERBS, DP_USAGE } from "./dp.js";

const FIXTURE_ROOT = resolve(process.cwd(), "fixtures/v2/foundry");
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

function clearB2Env(): void {
  for (const key of ["B2_APPLICATION_KEY_ID", "B2_APPLICATION_KEY", "B2_ENDPOINT", "B2_REGION", "DESIGNPROOF_B2_APPLICATION_KEY_ID", "DESIGNPROOF_B2_APPLICATION_KEY", "DESIGNPROOF_B2_ENDPOINT", "DESIGNPROOF_B2_REGION"]) {
    if (!(key in savedEnv)) savedEnv[key] = process.env[key];
    delete process.env[key];
  }
}

function restoreB2Env(): void {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

afterEach(() => {
  restoreB2Env();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("CLI registration", () => {
  it("registers data and skill verbs in usage and verb set", () => {
    expect(DP_VERBS.has("data")).toBe(true);
    expect(DP_VERBS.has("skill")).toBe(true);
    expect(DP_USAGE).toContain("designproof data <record|consent|revoke|status|delete|sync|build|train|ablate|verify-b2>");
    expect(DP_USAGE).toContain("designproof skill <ingest|status|trial|approve|promote|rollback>");
  });
});

describe("designproof data", () => {
  it("records an episode, refuses uninformed sync, then uploads only after explicit consent", async () => {
    const storeDir = tempDir("dp-cli-store-");
    const localStore = tempDir("dp-cli-bucket-");
    const episodeFile = join(FIXTURE_ROOT, "episodes/ep_northwind_ops_good.json");
    const at = "2026-12-27T02:00:00.000Z";

    const recorded = await quiet(() => runDpVerb("data", ["record", "--episode", episodeFile, "--dir", storeDir]));
    expect(recorded.value).toBe(0);
    expect(JSON.parse(recorded.out)).toMatchObject({ existed: false, episodeId: "ep_northwind_ops_good" });

    const skipped = await quiet(() => runDpVerb("data", ["sync", "--dir", storeDir, "--local-store", localStore, "--at", at, "--artifact-base-dir", FIXTURE_ROOT]));
    expect(skipped.value).toBe(0);
    const skippedReport = JSON.parse(skipped.out);
    expect(skippedReport.report.uploaded).toEqual([]);
    expect(skippedReport.report.skipped[0].reasons).toEqual(["no_workspace_consent"]);
    expect(skippedReport.backend.kind).toBe("local");
    expect(existsSync(join(localStore, "dp-raw"))).toBe(false);

    const consent = await quiet(() => runDpVerb("data", ["consent", "--dir", storeDir, "--workspace", "ws_fixture", "--granted-by", "cli-fixture-human", "--at", "2026-12-27T01:00:00.000Z"]));
    expect(consent.value).toBe(0);
    expect(JSON.parse(consent.out)).toMatchObject({ trainingConsent: true, scope: "anonymized" });

    const status = await quiet(() => runDpVerb("data", ["status", "--dir", storeDir, "--at", at]));
    expect(status.value).toBe(0);
    expect(JSON.parse(status.out).consents[0]).toMatchObject({ workspaceId: "ws_fixture", active: true });

    const dry = await quiet(() => runDpVerb("data", ["sync", "--dir", storeDir, "--local-store", localStore, "--at", at, "--dry-run"]));
    expect(dry.value).toBe(0);
    expect(JSON.parse(dry.out).report.dryRun).toBe(true);

    const uploaded = await quiet(() => runDpVerb("data", ["sync", "--dir", storeDir, "--local-store", localStore, "--at", at, "--artifact-base-dir", FIXTURE_ROOT]));
    expect(uploaded.value).toBe(0);
    const report = JSON.parse(uploaded.out);
    expect(report.report.uploaded).toEqual(["ep_northwind_ops_good"]);
    expect(existsSync(join(localStore, "dp-raw/_tombstones"))).toBe(false);
    expect(existsSync(join(localStore, "dp-raw/episodes/ws_fixture"))).toBe(true);
  });

  it("refuses to sync when B2 credentials are absent instead of faking an upload", async () => {
    clearB2Env();
    const storeDir = tempDir("dp-cli-store-");
    const result = await quiet(() =>
      runDpVerb("data", ["sync", "--dir", storeDir, "--at", "2026-12-27T02:00:00.000Z"]),
    );
    expect(result.value).toBe(1);
    const body = JSON.parse(result.out);
    expect(body.ok).toBe(false);
    expect(body.error).toMatch(/refusing to fake an upload/);
    expect(body.missing).toEqual(expect.arrayContaining(["B2_APPLICATION_KEY_ID", "B2_APPLICATION_KEY"]));
    expect(JSON.stringify(body)).not.toContain("SECRET");
    const verify = await quiet(() => runDpVerb("data", ["verify-b2"]));
    expect(verify.value).toBe(1);
    expect(JSON.parse(verify.out).ok).toBe(false);
  });

  it("builds and publishes a fixture-backed dataset with explicit workspace consent", async () => {
    const outDir = tempDir("dp-cli-dataset-");
    const curatedStore = tempDir("dp-cli-curated-");
    const episodesDir = join(FIXTURE_ROOT, "episodes");
    const noConsent = await quiet(() =>
      runDpVerb("data", ["build", "--episodes-dir", episodesDir, "--out", outDir, "--dataset", "trainbench-v1", "--version", "1.0.0", "--created-at", "2026-12-27T00:00:00.000Z", "--fixture-backed"]),
    );
    expect(noConsent.value).toBe(1);
    expect(noConsent.err).toContain("--workspaces");

    const built = await quiet(() =>
      runDpVerb("data", [
        "build", "--episodes-dir", episodesDir, "--out", outDir, "--dataset", "trainbench-v1", "--version", "1.0.0",
        "--created-at", "2026-12-27T00:00:00.000Z", "--workspaces", "ws_fixture", "--tombstoned", "ep_ledger_room_retired",
        "--fixture-backed", "--publish-local", curatedStore,
      ]),
    );
    expect(built.value).toBe(0);
    const body = JSON.parse(built.out);
    expect(body.releaseAllowed).toBe(true);
    expect(body.manifest.totals).toMatchObject({ episodes: 15, train: 3, validation: 1, holdout: 3, holdoutEpisodes: 3 });
    expect(body.manifest.totals.drops).toMatchObject({ duplicate: 1, receipt: 6, tombstoned: 1, leakage: 0 });
    expect(body.published[0].objects.length).toBeGreaterThanOrEqual(5);
    expect(existsSync(join(outDir, "trainbench-v1/1.0.0/manifest.json"))).toBe(true);
    expect(existsSync(join(outDir, "trainbench-v1/1.0.0/data-card.md"))).toBe(true);
    expect(existsSync(join(curatedStore, "dp-curated/trainbench-v1/1.0.0/manifest.json"))).toBe(true);
    const manifest = JSON.parse(readFileSync(join(outDir, "trainbench-v1/1.0.0/manifest.json"), "utf8"));
    expect(manifest.checks.every((c: { passed: boolean }) => c.passed)).toBe(true);
  });

  it("builds training bundles, reward model and the ablation report", async () => {
    const outDir = tempDir("dp-cli-training-");
    const episodesDir = join(FIXTURE_ROOT, "episodes");
    const common = [
      "--episodes-dir", episodesDir, "--workspaces", "ws_fixture", "--dataset", "trainbench-v1",
      "--created-at", "2026-12-27T00:00:00.000Z", "--tombstoned", "ep_ledger_room_retired",
    ];
    const trained = await quiet(() => runDpVerb("data", ["train", "--out", outDir, ...common]));
    expect(trained.value).toBe(0);
    const summary = JSON.parse(trained.out);
    expect(summary.rlvr.clean).toBe(true);
    expect(summary.rewardModel.holdoutAccuracy).toBe(1);
    expect(summary.reward).toMatchObject({ train: 4, validation: 1, test: 3 });
    for (const rel of [
      "reward/reward-model.json",
      "reward/reward-pairs.train.jsonl",
      "planner/planner-sft.train.jsonl",
      "repair/repair-sft.train.jsonl",
      "rlvr/rlvr.train.jsonl",
      "rlvr/rlvr-audit.json",
      "episodes/redacted-all.jsonl",
    ]) {
      expect(existsSync(join(outDir, rel)), rel).toBe(true);
    }
    expect(readFileSync(join(outDir, "episodes/redacted-all.jsonl"), "utf8")).not.toContain("ep_ledger_room_retired");
    const audit = JSON.parse(readFileSync(join(outDir, "rlvr/rlvr-audit.json"), "utf8"));
    expect(audit.clean).toBe(true);

    const outFile = join(outDir, "ablation.json");
    const ablated = await quiet(() => runDpVerb("data", ["ablate", "--out", outFile, ...common]));
    expect(ablated.value).toBe(0);
    const report = JSON.parse(ablated.out);
    expect(report.claimAllowed).toBe(true);
    expect(report.arms.find((a: { arm: string }) => a.arm === "designproof-trained").proofPassRate).toBe(1);
    expect(report.arms.find((a: { arm: string }) => a.arm === "generic-trained").proofPassRate).toBe(0);
    expect(JSON.parse(readFileSync(outFile, "utf8"))).toEqual(report);
  });

  it("deletes locally via tombstone and propagates on sync", async () => {
    const storeDir = tempDir("dp-cli-delete-store-");
    const localStore = tempDir("dp-cli-delete-bucket-");
    const episodeFile = join(FIXTURE_ROOT, "episodes/ep_northwind_ops_good.json");
    await quiet(() => runDpVerb("data", ["record", "--episode", episodeFile, "--dir", storeDir]));
    await quiet(() => runDpVerb("data", ["consent", "--dir", storeDir, "--workspace", "ws_fixture", "--granted-by", "human", "--at", "2026-12-27T01:00:00.000Z"]));
    const up = await quiet(() => runDpVerb("data", ["sync", "--dir", storeDir, "--local-store", localStore, "--at", "2026-12-27T02:00:00.000Z"]));
    expect(JSON.parse(up.out).report.uploaded).toEqual(["ep_northwind_ops_good"]);
    const del = await quiet(() => runDpVerb("data", ["delete", "--dir", storeDir, "--episode", "ep_northwind_ops_good", "--reason", "cli fixture deletion", "--at", "2026-12-27T03:00:00.000Z"]));
    expect(del.value).toBe(0);
    expect(JSON.parse(del.out).tombstone).toMatchObject({ episodeId: "ep_northwind_ops_good", workspaceId: "ws_fixture" });
    const sync = await quiet(() => runDpVerb("data", ["sync", "--dir", storeDir, "--local-store", localStore, "--at", "2026-12-27T04:00:00.000Z"]));
    expect(sync.value).toBe(0);
    const report = JSON.parse(sync.out).report;
    expect(report.deleted).toEqual(["ep_northwind_ops_good"]);
    expect(existsSync(join(localStore, "dp-raw/_tombstones/ws_fixture/ep_northwind_ops_good.json"))).toBe(true);
  });
});

describe("designproof skill", () => {
  it("ingests, trials, requires approval, promotes and rolls back", async () => {
    const registry = tempDir("dp-cli-skills-");
    const sources = JSON.parse(readFileSync(join(FIXTURE_ROOT, "skills/sources.json"), "utf8")).sources;
    const sourceFile = join(registry, "contrast-source.json");
    writeFileSync(sourceFile, JSON.stringify(sources[0]), "utf8");
    const at = "2026-12-27T00:00:00.000Z";

    const ingested = await quiet(() => runDpVerb("skill", ["ingest", "--registry", registry, "--source", sourceFile, "--version", "0.1.0", "--at", at]));
    expect(ingested.value).toBe(0);
    const entry = JSON.parse(ingested.out).entry;
    expect(entry).toMatchObject({ id: "skill_contrast-audit-kit", status: "trials_pending", rawBodyStored: false });
    expect(entry.mapping.designProofNode).toBe("scan.contrast");

    const trial = await quiet(() => runDpVerb("skill", ["trial", "--registry", registry, "--skill", entry.id, "--trial", "trial_v1", "--at", at]));
    expect(trial.value).toBe(0);
    const trialBody = JSON.parse(trial.out);
    expect(trialBody).toMatchObject({ passed: true, decision: "promote", regressions: 0 });
    expect(trialBody.improvement).toBeCloseTo(1 / 3, 5);

    const earlyPromote = await quiet(() => runDpVerb("skill", ["promote", "--registry", registry, "--skill", entry.id, "--trial", "trial_v1", "--by", "reviewer", "--at", at]));
    expect(earlyPromote.value).toBe(1);
    expect(earlyPromote.err).toContain("human approval");

    const approve = await quiet(() => runDpVerb("skill", ["approve", "--registry", registry, "--trial", "trial_v1", "--by", "reviewer", "--at", at]));
    expect(approve.value).toBe(0);
    expect(JSON.parse(approve.out).humanApproval).toMatchObject({ approved: true, approvedBy: "reviewer" });

    const promoted = await quiet(() => runDpVerb("skill", ["promote", "--registry", registry, "--skill", entry.id, "--trial", "trial_v1", "--by", "reviewer", "--at", at]));
    expect(promoted.value).toBe(0);
    expect(JSON.parse(promoted.out).entry).toMatchObject({ status: "promoted", version: "0.1.0" });

    const reingest = await quiet(() => runDpVerb("skill", ["ingest", "--registry", registry, "--source", sourceFile, "--version", "0.2.0", "--at", at]));
    expect(reingest.value).toBe(0);
    const trial2 = await quiet(() => runDpVerb("skill", ["trial", "--registry", registry, "--skill", entry.id, "--trial", "trial_v2", "--at", at]));
    expect(trial2.value).toBe(0);
    await quiet(() => runDpVerb("skill", ["approve", "--registry", registry, "--trial", "trial_v2", "--by", "reviewer", "--at", at]));
    const promoted2 = await quiet(() => runDpVerb("skill", ["promote", "--registry", registry, "--skill", entry.id, "--trial", "trial_v2", "--by", "reviewer", "--at", at]));
    expect(promoted2.value).toBe(0);
    expect(JSON.parse(promoted2.out).entry.version).toBe("0.2.0");

    const rolled = await quiet(() => runDpVerb("skill", ["rollback", "--registry", registry, "--skill", entry.id, "--by", "reviewer", "--reason", "cli rollback", "--at", at]));
    expect(rolled.value).toBe(0);
    const rollbackBody = JSON.parse(rolled.out);
    expect(rollbackBody.entry.version).toBe("0.1.0");
    expect(rollbackBody.rolledBackFrom).toBe("0.2.0");

    const status = await quiet(() => runDpVerb("skill", ["status", "--registry", registry]));
    expect(status.value).toBe(0);
    const statusBody = JSON.parse(status.out);
    expect(statusBody.entries[0].status).toBe("promoted");
    expect(statusBody.versions.filter((v: { status: string }) => v.status === "promoted")).toHaveLength(1);
  });

  it("rejects a non-permissive skill at ingest", async () => {
    const registry = tempDir("dp-cli-skills-bad-");
    const sourceFile = join(registry, "gpl.json");
    writeFileSync(sourceFile, JSON.stringify({
      id: "gpl-skill", name: "GPL Skill", repo: "fixture://x", commit: "0000000", path: "SKILL.md",
      license: "GPL-3.0", attribution: "fixture", licenseVerified: true, body: "Plain prose.", fetchedAt: "2026-12-27T00:00:00.000Z",
    }), "utf8");
    const result = await quiet(() => runDpVerb("skill", ["ingest", "--registry", registry, "--source", sourceFile, "--at", "2026-12-27T00:00:00.000Z"]));
    expect(result.value).toBe(2);
    const body = JSON.parse(result.out);
    expect(body.entry.status).toBe("rejected_license");
    expect(body.reasons).toContain("license_not_permissive:GPL-3.0");
  });
});
