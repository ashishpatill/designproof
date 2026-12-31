import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DesignEpisodeV1, type DesignEpisodeV1 as FoundryEpisode } from "@designproof/schema";
import {
  LocalObjectStore,
  approveSkillTrial,
  buildFoundryDataset,
  buildPlannerSftDataset,
  buildRepairSftDataset,
  buildRewardDataset,
  buildRlvrDataset,
  createB2Backend,
  defaultFoundryRoot,
  describeB2Settings,
  grantTrainingConsent,
  ingestSkillSource,
  loadSkillRegistry,
  openFoundryStore,
  promoteSkillVersion,
  publishDatasetToCurated,
  recordFoundryEpisode,
  recordSkillTrial,
  requestDeletion,
  resolveB2Config,
  rollbackSkillVersion,
  runDatasetValueAblation,
  runSkillTrial,
  saveSkillRegistry,
  syncFoundry,
  trainPairwiseRewardModel,
  upsertSkillEntry,
  verifyB2Access,
  writeBuiltDataset,
  writeTrainingFiles,
  foundryStatus,
  listLocalEpisodes,
  listTombstones,
  revokeTrainingConsent,
  type FoundryBuckets,
  type ServerSideEncryption,
} from "@designproof/foundry";

/**
 * Phase 4 CLI surfaces: `designproof data ...` (local outbox, consent,
 * redaction-gated sync, dataset build, training bundles, ablation, B2 check)
 * and `designproof skill ...` (Skill Intelligence registry). MCP catalog stays
 * 11 tools — these are CLI-only.
 */

const EXIT = { OK: 0, ERROR: 1, FAIL: 2 } as const;

function arg(args: string[], name: string): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const value = args[i]!;
    if (value === name) return args[i + 1];
    if (value.startsWith(`${name}=`)) return value.slice(name.length + 1);
  }
  return undefined;
}

function flag(args: string[], name: string): boolean {
  return args.includes(name);
}

function list(values: string | undefined): string[] {
  if (!values) return [];
  return values.split(",").map((v) => v.trim()).filter(Boolean);
}

function positional(args: string[], valueFlags: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const value = args[i]!;
    if (value.startsWith("--")) {
      if (valueFlags.includes(value)) i += 1;
      continue;
    }
    out.push(value);
  }
  return out;
}

function readEpisodes(dir: string): FoundryEpisode[] {
  const resolved = resolve(dir);
  if (!existsSync(resolved)) throw new Error(`episodes directory not found: ${resolved}`);
  return readdirSync(resolved)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => DesignEpisodeV1.parse(JSON.parse(readFileSync(join(resolved, f), "utf8"))));
}

function holdoutProjectsFrom(episodes: FoundryEpisode[]): string[] {
  return [...new Set(episodes.filter((e) => e.holdout?.locked === true).map((e) => e.project.hash))].sort();
}

function failure(scope: string, error: unknown): number {
  console.error(`${scope}: ${error instanceof Error ? error.message : String(error)}`);
  return EXIT.ERROR;
}

function bucketsFrom(args: string[]): Partial<FoundryBuckets> {
  const raw = arg(args, "--bucket-raw");
  const artifacts = arg(args, "--bucket-artifacts");
  const curated = arg(args, "--bucket-curated");
  return {
    ...(raw ? { raw } : {}),
    ...(artifacts ? { artifacts } : {}),
    ...(curated ? { curated } : {}),
  };
}

function mergedBuckets(args: string[]): FoundryBuckets | undefined {
  const b = bucketsFrom(args);
  if (Object.keys(b).length === 0) return undefined;
  if (!b.raw || !b.artifacts || !b.curated) {
    throw new Error("--bucket-raw, --bucket-artifacts and --bucket-curated must be supplied together");
  }
  return b as FoundryBuckets;
}

function sseFrom(args: string[]): ServerSideEncryption | undefined {
  const raw = arg(args, "--sse");
  if (!raw) return undefined;
  if (raw !== "AES256" && raw !== "SSE-B2") throw new Error("--sse must be AES256 or SSE-B2");
  return raw;
}

function createdAt(args: string[]): string {
  return arg(args, "--created-at") ?? arg(args, "--at") ?? new Date().toISOString();
}

function sharedDatasetOptions(args: string[]): {
  episodes: FoundryEpisode[];
  episodesDir: string;
  workspaces: string[];
  holdoutProjects: string[];
  tombstoned: string[];
  datasetId: string;
  at: string;
} {
  const episodesDir = resolve(arg(args, "--episodes-dir") ?? join(process.cwd(), "fixtures/v2/foundry/episodes"));
  const episodes = readEpisodes(episodesDir);
  const workspaces = list(arg(args, "--workspaces"));
  if (workspaces.length === 0) {
    throw new Error("explicit --workspaces <comma-separated active consent workspaces> is required");
  }
  const holdoutProjects = [...new Set([...holdoutProjectsFrom(episodes), ...list(arg(args, "--holdout-projects"))])].sort();
  const tombstoned = new Set(list(arg(args, "--tombstoned")));
  const storeDir = arg(args, "--from-store");
  if (storeDir) {
    const store = openFoundryStore(resolve(storeDir));
    for (const tombstone of listTombstones(store)) tombstoned.add(tombstone.episodeId);
  }
  return {
    episodes,
    episodesDir,
    workspaces,
    holdoutProjects,
    tombstoned: [...tombstoned].sort(),
    datasetId: arg(args, "--dataset") ?? "trainbench-v1",
    at: createdAt(args),
  };
}

// ── data ────────────────────────────────────────────────────────────────────

/** designproof data <record|consent|revoke|status|sync|delete|build|train|ablate|verify-b2> ... */
export async function cmdData(args: string[]): Promise<number> {
  const sub = positional(args, [
    "--dir", "--workspace", "--workspace-id", "--scope", "--granted-by", "--revoked-by", "--expires-at", "--at",
    "--reason", "--episode", "--local-store", "--artifact-base-dir", "--max-attempts", "--retention-days", "--sse",
    "--bucket-raw", "--bucket-artifacts", "--bucket-curated", "--episodes-dir", "--out", "--dataset", "--version",
    "--workspaces", "--holdout-projects", "--tombstoned", "--from-store", "--created-at", "--model-version",
    "--publish-local",
  ])[0] ?? "status";
  const storeDir = arg(args, "--dir");
  const openStore = () => openFoundryStore(storeDir ? resolve(storeDir) : defaultFoundryRoot());
  try {
    switch (sub) {
      case "record": {
        const file = arg(args, "--episode");
        if (!file) throw new Error("data record requires --episode <episode.json>");
        const store = openStore();
        const result = recordFoundryEpisode(store, JSON.parse(readFileSync(resolve(file), "utf8")));
        console.log(JSON.stringify({ path: result.path, sha256: result.sha256, existed: result.existed, episodeId: result.episode.episodeId }, null, 2));
        return EXIT.OK;
      }
      case "consent": {
        const workspaceId = arg(args, "--workspace");
        const grantedBy = arg(args, "--granted-by");
        if (!workspaceId || !grantedBy) throw new Error("data consent requires --workspace <id> --granted-by <actor> [--scope anonymized|full]");
        const scopeRaw = arg(args, "--scope") ?? "anonymized";
        if (scopeRaw !== "anonymized" && scopeRaw !== "full") throw new Error("--scope must be anonymized or full");
        const store = openStore();
        const record = grantTrainingConsent(store, {
          workspaceId,
          scope: scopeRaw,
          grantedBy,
          at: arg(args, "--at") ?? new Date().toISOString(),
          ...(arg(args, "--expires-at") ? { expiresAt: arg(args, "--expires-at")! } : {}),
        });
        console.log(JSON.stringify(record, null, 2));
        return EXIT.OK;
      }
      case "revoke": {
        const workspaceId = arg(args, "--workspace");
        const revokedBy = arg(args, "--revoked-by");
        if (!workspaceId || !revokedBy) throw new Error("data revoke requires --workspace <id> --revoked-by <actor> --reason <text>");
        const store = openStore();
        const record = revokeTrainingConsent(store, {
          workspaceId,
          revokedBy,
          at: arg(args, "--at") ?? new Date().toISOString(),
          reason: arg(args, "--reason") ?? "operator revocation",
        });
        console.log(JSON.stringify(record, null, 2));
        return EXIT.OK;
      }
      case "status": {
        const store = openStore();
        const at = arg(args, "--at") ?? new Date().toISOString();
        console.log(JSON.stringify({ ...foundryStatus(store, at), episodes: listLocalEpisodes(store).map((e) => e.episodeId) }, null, 2));
        return EXIT.OK;
      }
      case "delete": {
        const episodeId = arg(args, "--episode");
        if (!episodeId) throw new Error("data delete requires --episode <episodeId> --reason <text>");
        const store = openStore();
        const tombstone = requestDeletion(store, {
          episodeId,
          at: arg(args, "--at") ?? new Date().toISOString(),
          reason: arg(args, "--reason") ?? "operator deletion request",
        });
        console.log(JSON.stringify({ tombstone, hint: "run `designproof data sync` to propagate deletion to dp-raw/_tombstones and purge artifacts" }, null, 2));
        return EXIT.OK;
      }
      case "sync": {
        const store = openStore();
        const at = arg(args, "--at") ?? new Date().toISOString();
        const dryRun = flag(args, "--dry-run");
        const buckets = mergedBuckets(args);
        const sseMode = sseFrom(args);
        const localStore = arg(args, "--local-store");
        const artifactBaseDir = arg(args, "--artifact-base-dir");
        const maxAttempts = arg(args, "--max-attempts");
        const retentionDays = arg(args, "--retention-days");
        const workspaceId = arg(args, "--workspace");
        let objectStore;
        let backendInfo: Record<string, unknown>;
        if (localStore) {
          objectStore = new LocalObjectStore(resolve(localStore));
          backendInfo = { kind: "local", root: resolve(localStore) };
        } else {
          const resolved = resolveB2Config(process.env);
          if (!resolved.ok) {
            console.log(JSON.stringify({
              ok: false,
              error: "B2 credentials are not configured; refusing to fake an upload",
              missing: resolved.missing,
              notes: resolved.notes,
              hint: "Set B2_APPLICATION_KEY_ID, B2_APPLICATION_KEY, B2_REGION (or B2_ENDPOINT) at runtime, or pass --local-store <dir> for a local S3-compatible fixture.",
            }, null, 2));
            return EXIT.ERROR;
          }
          const backend = createB2Backend(resolved.settings);
          objectStore = backend.store;
          backendInfo = { kind: "s3", ...describeB2Settings(resolved.settings) };
        }
        const report = await syncFoundry(store, objectStore, {
          at,
          dryRun,
          ...(buckets ? { buckets } : {}),
          ...(sseMode ? { sseMode } : {}),
          ...(artifactBaseDir ? { artifactBaseDir: resolve(artifactBaseDir) } : {}),
          ...(maxAttempts ? { maxAttempts: Number(maxAttempts) } : {}),
          ...(retentionDays ? { retentionDays: Number(retentionDays) } : {}),
          ...(workspaceId ? { workspaceId } : {}),
          ...(flag(args, "--retry-failed") ? { retryFailed: true } : {}),
        });
        console.log(JSON.stringify({ report, backend: backendInfo }, null, 2));
        return report.failed.length === 0 ? EXIT.OK : EXIT.FAIL;
      }
      case "build": {
        const shared = sharedDatasetOptions(args);
        const built = buildFoundryDataset(shared.episodes, {
          datasetId: shared.datasetId,
          version: arg(args, "--version") ?? "1.0.0",
          createdAt: shared.at,
          consentedWorkspaceIds: shared.workspaces,
          holdoutProjectHashes: shared.holdoutProjects,
          tombstonedEpisodeIds: shared.tombstoned,
          fixtureBacked: flag(args, "--fixture-backed"),
        });
        const out = arg(args, "--out") ?? join(process.cwd(), "fixtures/v2/foundry/dataset");
        const written = writeBuiltDataset(resolve(out), built);
        const published: unknown[] = [];
        if (arg(args, "--publish-local")) {
          const local = new LocalObjectStore(resolve(arg(args, "--publish-local")!));
          published.push(await publishDatasetToCurated(local, built, {
            ...(mergedBuckets(args) ? { buckets: mergedBuckets(args)! } : {}),
            ...(sseFrom(args) ? { sseMode: sseFrom(args)! } : {}),
          }));
        } else if (flag(args, "--publish-b2")) {
          const resolved = resolveB2Config(process.env);
          if (!resolved.ok) throw new Error(`B2 credentials are not configured (missing: ${resolved.missing.join(", ")}); refusing to fake an upload`);
          const backend = createB2Backend(resolved.settings);
          published.push(await publishDatasetToCurated(backend.store, built, {
            buckets: backend.buckets,
            sseMode: resolved.settings.sseMode,
          }));
        }
        console.log(JSON.stringify({
          manifest: built.manifest,
          releaseAllowed: built.releaseAllowed,
          files: written.files,
          manifestPath: written.manifestPath,
          dataCardSha256: built.dataCardSha256,
          checks: built.checks,
          published,
        }, null, 2));
        return built.releaseAllowed ? EXIT.OK : EXIT.FAIL;
      }
      case "train": {
        const shared = sharedDatasetOptions(args);
        const out = resolve(arg(args, "--out") ?? join(process.cwd(), "fixtures/v2/foundry/training"));
        const options = {
          createdAt: shared.at,
          datasetId: shared.datasetId,
          consentedWorkspaceIds: shared.workspaces,
          holdoutProjectHashes: shared.holdoutProjects,
          tombstonedEpisodeIds: shared.tombstoned,
        };
        const reward = buildRewardDataset(shared.episodes, options);
        const planner = buildPlannerSftDataset(shared.episodes, options);
        const repair = buildRepairSftDataset(shared.episodes, options);
        const rlvr = buildRlvrDataset(shared.episodes, options);
        const model = trainPairwiseRewardModel(reward.examples, {
          modelVersion: arg(args, "--model-version") ?? "foundry-reward-linear-v1",
          datasetId: `${shared.datasetId}@${arg(args, "--version") ?? "1.0.0"}`,
        });
        const files: Record<string, string> = {
          ...reward.files,
          ...planner.files,
          ...repair.files,
          ...rlvr.files,
          "reward/reward-model.json": `${JSON.stringify(model, null, 2)}\n`,
        };
        const corpus = shared.episodes.filter((e) => !shared.tombstoned.includes(e.episodeId));
        files["episodes/redacted-all.jsonl"] = corpus.map((e) => JSON.stringify(e)).join("\n") + "\n";
        files["training-build-summary.json"] = JSON.stringify({
          schemaVersion: 1,
          createdAt: shared.at,
          datasetId: shared.datasetId,
          inputs: shared.episodes.length,
          tombstoned: shared.tombstoned,
          holdoutProjects: shared.holdoutProjects,
          reward: reward.stats,
          planner: planner.stats,
          repair: repair.stats,
          rlvr: { rows: rlvr.audit.rows, clean: rlvr.audit.clean },
          rewardModel: model.metrics,
        }, null, 2) + "\n";
        const written = writeTrainingFiles(out, files);
        console.log(JSON.stringify({
          out,
          files: written,
          reward: reward.stats,
          planner: planner.stats,
          repair: repair.stats,
          rlvr: rlvr.audit,
          rewardModel: model.metrics,
        }, null, 2));
        return rlvr.audit.clean ? EXIT.OK : EXIT.FAIL;
      }
      case "ablate": {
        const shared = sharedDatasetOptions(args);
        const report = runDatasetValueAblation({
          episodes: shared.episodes,
          createdAt: shared.at,
          datasetId: shared.datasetId,
          consentedWorkspaceIds: shared.workspaces,
          holdoutProjectHashes: shared.holdoutProjects,
          tombstonedEpisodeIds: shared.tombstoned,
        });
        const out = arg(args, "--out");
        if (out) {
          mkdirSync(dirname(resolve(out)), { recursive: true });
          writeFileSync(resolve(out), `${JSON.stringify(report, null, 2)}\n`, "utf8");
        }
        console.log(JSON.stringify(report, null, 2));
        return report.claimAllowed ? EXIT.OK : EXIT.FAIL;
      }
      case "verify-b2": {
        const resolved = resolveB2Config(process.env);
        if (!resolved.ok) {
          console.log(JSON.stringify({ ok: false, missing: resolved.missing, notes: resolved.notes }, null, 2));
          return EXIT.ERROR;
        }
        const backend = createB2Backend(resolved.settings);
        const verified = await verifyB2Access(backend);
        console.log(JSON.stringify({ ok: verified.ok, checkedAt: verified.checkedAt, detail: verified.detail, settings: describeB2Settings(backend.settings) }, null, 2));
        return verified.ok ? EXIT.OK : EXIT.FAIL;
      }
      default:
        console.error(`unknown data subcommand: ${sub}\nusage: designproof data <record|consent|revoke|status|delete|sync|build|train|ablate|verify-b2> ...`);
        return EXIT.ERROR;
    }
  } catch (error) {
    return failure(`data ${sub}`, error);
  }
}

// ── skill ───────────────────────────────────────────────────────────────────

/** designproof skill <ingest|status|trial|approve|promote|rollback> ... */
export async function cmdSkill(args: string[]): Promise<number> {
  const sub = positional(args, [
    "--registry", "--source", "--version", "--at", "--skill", "--trial", "--node", "--by", "--to", "--reason", "--cases", "--forbid",
  ])[0] ?? "status";
  const registryDir = resolve(arg(args, "--registry") ?? join(process.cwd(), ".designproof", "skills"));
  try {
    switch (sub) {
      case "ingest": {
        const file = arg(args, "--source");
        if (!file) throw new Error("skill ingest requires --source <source.json>");
        const state = loadSkillRegistry(registryDir);
        const result = ingestSkillSource(JSON.parse(readFileSync(resolve(file), "utf8")), {
          at: arg(args, "--at") ?? new Date().toISOString(),
          version: arg(args, "--version") ?? "0.1.0",
        });
        upsertSkillEntry(state, result.entry);
        const filePath = saveSkillRegistry(registryDir, state);
        console.log(JSON.stringify({ registry: filePath, entry: result.entry, reasons: result.reasons, mapping: result.mapping }, null, 2));
        return result.entry.status === "trials_pending" ? EXIT.OK : EXIT.FAIL;
      }
      case "status": {
        const state = loadSkillRegistry(registryDir);
        console.log(JSON.stringify({
          registry: registryDir,
          entries: state.entries.map((e) => ({ id: e.id, name: e.name, license: e.license, status: e.status, version: e.version, node: e.mapping?.designProofNode ?? null })),
          versions: state.versions,
          trials: Object.values(state.trials).map((t) => ({ trialId: t.trialId, skillId: t.skillId, candidateVersion: t.candidateVersion, passed: t.passed, decision: t.decision, improvement: t.improvement, regressions: t.regressions, approved: t.humanApproval.approved })),
        }, null, 2));
        return EXIT.OK;
      }
      case "trial": {
        const skillId = arg(args, "--skill");
        if (!skillId) throw new Error("skill trial requires --skill <id>");
        const state = loadSkillRegistry(registryDir);
        const entry = state.entries.find((e) => e.id === skillId);
        if (!entry) throw new Error(`unknown skill ${skillId}`);
        if (!entry.mapping) throw new Error(`skill ${skillId} has no DesignProof-native mapping (status ${entry.status})`);
        const version = arg(args, "--version") ?? entry.version;
        const trial = runSkillTrial({
          skillId,
          candidateVersion: version,
          mapping: entry.mapping,
          trialId: arg(args, "--trial"),
          at: arg(args, "--at") ?? new Date().toISOString(),
          ...(list(arg(args, "--forbid")).length > 0 ? { candidateForbids: list(arg(args, "--forbid")) } : {}),
        });
        recordSkillTrial(state, trial);
        saveSkillRegistry(registryDir, state);
        console.log(JSON.stringify(trial, null, 2));
        return trial.passed ? EXIT.OK : EXIT.FAIL;
      }
      case "approve": {
        const trialId = arg(args, "--trial");
        const by = arg(args, "--by");
        if (!trialId || !by) throw new Error("skill approve requires --trial <trialId> --by <human>");
        const state = loadSkillRegistry(registryDir);
        const trial = approveSkillTrial(state, trialId, { approvedBy: by, at: arg(args, "--at") ?? new Date().toISOString() });
        saveSkillRegistry(registryDir, state);
        console.log(JSON.stringify(trial, null, 2));
        return EXIT.OK;
      }
      case "promote": {
        const skillId = arg(args, "--skill");
        const trialId = arg(args, "--trial");
        const by = arg(args, "--by");
        if (!skillId || !trialId || !by) throw new Error("skill promote requires --skill <id> --trial <trialId> --by <approver>");
        const state = loadSkillRegistry(registryDir);
        const entry = state.entries.find((e) => e.id === skillId);
        if (!entry) throw new Error(`unknown skill ${skillId}`);
        const version = arg(args, "--version") ?? entry.version;
        const promoted = promoteSkillVersion(state, { entry: { ...entry, version }, trialId, approvedBy: by, at: arg(args, "--at") ?? new Date().toISOString() });
        saveSkillRegistry(registryDir, state);
        console.log(JSON.stringify(promoted, null, 2));
        return EXIT.OK;
      }
      case "rollback": {
        const skillId = arg(args, "--skill");
        const by = arg(args, "--by");
        if (!skillId || !by) throw new Error("skill rollback requires --skill <id> --by <actor> [--to <version>]");
        const state = loadSkillRegistry(registryDir);
        const result = rollbackSkillVersion(state, {
          skillId,
          by,
          at: arg(args, "--at") ?? new Date().toISOString(),
          reason: arg(args, "--reason") ?? "operator rollback",
          ...(arg(args, "--to") ? { toVersion: arg(args, "--to")! } : {}),
        });
        saveSkillRegistry(registryDir, state);
        console.log(JSON.stringify(result, null, 2));
        return EXIT.OK;
      }
      default:
        console.error(`unknown skill subcommand: ${sub}\nusage: designproof skill <ingest|status|trial|approve|promote|rollback> ...`);
        return EXIT.ERROR;
    }
  } catch (error) {
    return failure(`skill ${sub}`, error);
  }
}
