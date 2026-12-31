import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import {
  CONSENT_POLICY_VERSION,
  DesignEpisodeV1,
  SyncReport,
  SyncStatusEntry,
  Tombstone,
  WorkspaceConsentRecord,
  type DesignEpisodeV1 as FoundryEpisode,
  type SyncReport as SyncReportType,
  type SyncStatusEntry as SyncStatusEntryType,
  type Tombstone as TombstoneType,
  type WorkspaceConsentRecord as WorkspaceConsentRecordType,
} from "@designproof/schema";
import { canonicalJson, canonicalSha256, sha256Hex } from "@designproof/memory";
import { redactEpisode, verifyEpisodeRedaction } from "./redaction.js";
import {
  DEFAULT_BUCKETS,
  ObjectLockError,
  type FoundryBuckets,
  type ObjectStore,
  type ServerSideEncryption,
} from "./object-store.js";

/**
 * Local-first Design Data Foundry store + sync.
 *
 * Episodes are recorded locally by default in a directory that is refused
 * inside any git worktree. Upload happens only when ALL of these hold:
 *  1. the episode carries `consent.training === true` (scope anonymized/full);
 *  2. an active workspace consent record exists in the local consent ledger;
 *  3. deterministic PII/secret redaction succeeds with zero residuals.
 * Deletion requests remove the local copy, write a tombstone marker to
 * `dp-raw/_tombstones/...`, delete uploaded artifacts/raw objects (or record
 * that Object Lock defers physical deletion) and exclude the episode from any
 * later curated dataset.
 */

export class FoundryError extends Error {}

const SAFE_ID = /[^A-Za-z0-9._-]/g;

function safeFile(id: string): string {
  return id.replace(SAFE_ID, "_");
}

export interface FoundryLocalStore {
  root: string;
  outboxDir: string;
  stateFile: string;
  consentFile: string;
  tombstoneFile: string;
  auditFile: string;
  releasesDir: string;
}

export function defaultFoundryRoot(): string {
  const fromEnv = process.env.DESIGNPROOF_FOUNDRY_DIR;
  return fromEnv && fromEnv.trim() ? resolve(fromEnv) : join(homedir(), ".designproof", "foundry");
}

/** True when `dir` (or any ancestor) contains a `.git` directory or file. */
export function isInsideGitWorktree(dir: string): boolean {
  let current = resolve(dir);
  for (;;) {
    if (existsSync(join(current, ".git"))) return true;
    const parent = dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

export function openFoundryStore(root?: string, options: { allowInsideGit?: boolean } = {}): FoundryLocalStore {
  const resolved = resolve(root ?? defaultFoundryRoot());
  if (!options.allowInsideGit && isInsideGitWorktree(resolved)) {
    throw new FoundryError(
      `refusing to keep foundry episodes under a git worktree (${resolved}); use a path outside the repo or set DESIGNPROOF_FOUNDRY_DIR`,
    );
  }
  const store: FoundryLocalStore = {
    root: resolved,
    outboxDir: join(resolved, "outbox"),
    stateFile: join(resolved, "sync-state.json"),
    consentFile: join(resolved, "consents.json"),
    tombstoneFile: join(resolved, "tombstones.json"),
    auditFile: join(resolved, "audit.jsonl"),
    releasesDir: join(resolved, "releases"),
  };
  mkdirSync(store.outboxDir, { recursive: true });
  mkdirSync(store.releasesDir, { recursive: true });
  return store;
}

function readJsonFile<T>(file: string, fallback: T): T {
  if (!existsSync(file)) return fallback;
  return JSON.parse(readFileSync(file, "utf8")) as T;
}

function writeJsonFile(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function audit(store: FoundryLocalStore, event: Record<string, unknown>): void {
  appendFileSync(store.auditFile, `${JSON.stringify(event)}\n`, "utf8");
}

// ── Consent ledger ──────────────────────────────────────────────────────────

interface ConsentLedgerFile {
  schemaVersion: 1;
  records: WorkspaceConsentRecordType[];
}

export function listConsentRecords(store: FoundryLocalStore): WorkspaceConsentRecordType[] {
  const file = readJsonFile<ConsentLedgerFile>(store.consentFile, { schemaVersion: 1, records: [] });
  return file.records.map((record) => WorkspaceConsentRecord.parse(record));
}

function appendConsent(store: FoundryLocalStore, record: WorkspaceConsentRecordType): void {
  const records = listConsentRecords(store);
  records.push(record);
  writeJsonFile(store.consentFile, { schemaVersion: 1, records });
}

export function grantTrainingConsent(
  store: FoundryLocalStore,
  input: {
    workspaceId: string;
    scope: "anonymized" | "full";
    grantedBy: string;
    at: string;
    expiresAt?: string;
    policyVersion?: string;
  },
): WorkspaceConsentRecordType {
  const record = WorkspaceConsentRecord.parse({
    schemaVersion: 1,
    workspaceId: input.workspaceId,
    trainingConsent: true,
    scope: input.scope,
    policyVersion: input.policyVersion ?? CONSENT_POLICY_VERSION,
    grantedBy: input.grantedBy,
    grantedAt: input.at,
    expiresAt: input.expiresAt,
  });
  appendConsent(store, record);
  audit(store, { event: "consent_granted", workspaceId: record.workspaceId, at: record.grantedAt, scope: record.scope, policyVersion: record.policyVersion });
  return record;
}

export function revokeTrainingConsent(
  store: FoundryLocalStore,
  input: { workspaceId: string; revokedBy: string; at: string; reason: string },
): WorkspaceConsentRecordType {
  const prior = latestConsentRecord(store, input.workspaceId);
  if (!prior) throw new FoundryError(`no consent record for workspace ${input.workspaceId}`);
  const record = WorkspaceConsentRecord.parse({
    ...prior,
    trainingConsent: false,
    revokedAt: input.at,
    revokedBy: input.revokedBy,
    revocationReason: input.reason,
  });
  appendConsent(store, record);
  audit(store, { event: "consent_revoked", workspaceId: input.workspaceId, at: input.at, reason: input.reason });
  return record;
}

function latestConsentRecord(store: FoundryLocalStore, workspaceId: string): WorkspaceConsentRecordType | undefined {
  const records = listConsentRecords(store).filter((r) => r.workspaceId === workspaceId);
  return records.length > 0 ? records[records.length - 1] : undefined;
}

export interface ConsentCheck {
  active: boolean;
  reasons: string[];
  record?: WorkspaceConsentRecordType;
}

export function checkConsent(store: FoundryLocalStore, workspaceId: string, at: string): ConsentCheck {
  const record = latestConsentRecord(store, workspaceId);
  if (!record) return { active: false, reasons: ["no_workspace_consent"] };
  const reasons: string[] = [];
  if (!record.trainingConsent) reasons.push("workspace_training_consent_false");
  if (record.revokedAt) reasons.push("consent_revoked");
  if (record.expiresAt && Date.parse(record.expiresAt) <= Date.parse(at)) reasons.push("consent_expired");
  if (record.policyVersion !== CONSENT_POLICY_VERSION) reasons.push("consent_policy_stale");
  if (record.scope === "none") reasons.push("consent_scope_none");
  return { active: reasons.length === 0, reasons, record };
}

// ── Local outbox ────────────────────────────────────────────────────────────

export interface RecordFoundryEpisodeResult {
  path: string;
  sha256: string;
  episode: FoundryEpisode;
  existed: boolean;
}

export function recordFoundryEpisode(store: FoundryLocalStore, raw: unknown): RecordFoundryEpisodeResult {
  const episode = DesignEpisodeV1.parse(raw);
  const line = `${canonicalJson(episode)}\n`;
  const sha = sha256Hex(line);
  const path = join(store.outboxDir, `${safeFile(episode.episodeId)}.json`);
  let existed = false;
  if (existsSync(path)) {
    if (sha256Hex(readFileSync(path, "utf8")) !== sha) {
      throw new FoundryError(`episode ${episode.episodeId} already exists with different content; episodes are immutable`);
    }
    existed = true;
  } else {
    writeFileSync(path, line, { encoding: "utf8", flag: "wx" });
  }
  const state = readSyncState(store);
  if (!state[episode.episodeId]) {
    state[episode.episodeId] = SyncStatusEntry.parse({
      episodeId: episode.episodeId,
      workspaceId: episode.workspaceId,
      status: "pending",
      attempts: 0,
      sha256: canonicalSha256(episode),
      reasons: [],
      artifactKeys: [],
    });
    writeSyncState(store, state);
  }
  audit(store, { event: "episode_recorded", episodeId: episode.episodeId, workspaceId: episode.workspaceId, sha256: sha, existed });
  return { path, sha256: sha, episode, existed };
}

export function listLocalEpisodes(store: FoundryLocalStore): FoundryEpisode[] {
  if (!existsSync(store.outboxDir)) return [];
  return readdirSync(store.outboxDir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => DesignEpisodeV1.parse(JSON.parse(readFileSync(join(store.outboxDir, name), "utf8"))));
}

export function readSyncState(store: FoundryLocalStore): Record<string, SyncStatusEntryType> {
  const raw = readJsonFile<Record<string, SyncStatusEntryType>>(store.stateFile, {});
  const out: Record<string, SyncStatusEntryType> = {};
  for (const [id, entry] of Object.entries(raw)) out[id] = SyncStatusEntry.parse(entry);
  return out;
}

export function writeSyncState(store: FoundryLocalStore, state: Record<string, SyncStatusEntryType>): void {
  writeJsonFile(store.stateFile, state);
}

// ── Deletion + tombstones ───────────────────────────────────────────────────

export function listTombstones(store: FoundryLocalStore): TombstoneType[] {
  const raw = readJsonFile<TombstoneType[]>(store.tombstoneFile, []);
  return raw.map((t) => Tombstone.parse(t));
}

function writeTombstones(store: FoundryLocalStore, tombstones: TombstoneType[]): void {
  writeJsonFile(store.tombstoneFile, tombstones);
}

export function requestDeletion(
  store: FoundryLocalStore,
  input: { episodeId: string; at: string; reason: string; workspaceId?: string },
): TombstoneType {
  const state = readSyncState(store);
  const entry = state[input.episodeId];
  let workspaceId = input.workspaceId ?? entry?.workspaceId;
  if (!workspaceId) {
    const localPath = join(store.outboxDir, `${safeFile(input.episodeId)}.json`);
    if (existsSync(localPath)) workspaceId = DesignEpisodeV1.parse(JSON.parse(readFileSync(localPath, "utf8"))).workspaceId;
  }
  if (!workspaceId) throw new FoundryError(`unknown episode ${input.episodeId}; cannot address deletion`);
  const tombstones = listTombstones(store);
  const existing = tombstones.find((t) => t.episodeId === input.episodeId);
  const tombstone: TombstoneType = existing
    ? existing
    : Tombstone.parse({
        episodeId: input.episodeId,
        workspaceId,
        requestedAt: input.at,
        reason: input.reason,
      });
  if (!existing) tombstones.push(tombstone);
  writeTombstones(store, tombstones);
  // Purge local copy immediately; the tombstone drives remote propagation.
  const localPath = join(store.outboxDir, `${safeFile(input.episodeId)}.json`);
  if (existsSync(localPath)) rmSync(localPath, { force: true });
  state[input.episodeId] = SyncStatusEntry.parse({
    ...(entry ?? {
      episodeId: input.episodeId,
      workspaceId,
      attempts: 0,
      reasons: [],
      artifactKeys: [],
    }),
    status: "deleted",
    lastAttemptAt: input.at,
    reasons: ["deletion_requested"],
  });
  writeSyncState(store, state);
  audit(store, { event: "deletion_requested", episodeId: input.episodeId, workspaceId, at: input.at, reason: input.reason });
  return tombstone;
}

// ── Sync ────────────────────────────────────────────────────────────────────

interface RawUpload {
  episode: FoundryEpisode;
  redacted: FoundryEpisode;
  body: string;
  sha256: string;
  workspaceId: string;
  projectHash: string;
  episodeId: string;
}

export interface SyncOptions {
  at?: string;
  buckets?: FoundryBuckets;
  workspaceId?: string;
  dryRun?: boolean;
  maxAttempts?: number;
  retentionDays?: number;
  sseMode?: ServerSideEncryption;
  artifactBaseDir?: string;
  /** Reset the attempt counter for failed entries before syncing. */
  retryFailed?: boolean;
}

function objectKeyRaw(buckets: FoundryBuckets, episode: FoundryEpisode): string {
  const month = episode.createdAt.slice(0, 7);
  return `episodes/${episode.workspaceId}/${episode.project.hash}/${month}/${episode.episodeId}.json`;
}

function tombstoneKey(buckets: FoundryBuckets, tombstone: TombstoneType): string {
  return `_tombstones/${tombstone.workspaceId}/${tombstone.episodeId}.json`;
}

function artifactKey(buckets: FoundryBuckets, episode: FoundryEpisode, sha256: string, ext: string): string {
  return `artifacts/${episode.workspaceId}/${episode.episodeId}/${sha256}${ext}`;
}

export async function syncFoundry(
  store: FoundryLocalStore,
  objectStore: ObjectStore,
  options: SyncOptions = {},
): Promise<SyncReportType> {
  const at = options.at ?? new Date().toISOString();
  const buckets = options.buckets ?? DEFAULT_BUCKETS;
  const maxAttempts = options.maxAttempts ?? 3;
  const retentionDays = options.retentionDays ?? 365;
  const sseMode = options.sseMode ?? "SSE-B2";
  const state = readSyncState(store);
  if (options.retryFailed) {
    for (const entry of Object.values(state)) {
      if (entry.status === "failed") {
        entry.status = "pending";
        entry.attempts = 0;
        entry.error = undefined;
        entry.reasons = [];
      }
    }
  }
  const report: SyncReportType = {
    schemaVersion: 1,
    at,
    storeKind: objectStore.kind,
    scanned: 0,
    uploaded: [],
    alreadyUploaded: [],
    skipped: [],
    failed: [],
    deleted: [],
    dryRun: options.dryRun ?? false,
  };

  // 1) Deletion propagation first, so a tombstoned episode is never (re)uploaded.
  const tombstones = listTombstones(store);
  let tombstonesChanged = false;
  for (const tombstone of tombstones) {
    if (tombstone.propagatedAt) continue;
    const marker = {
      episodeId: tombstone.episodeId,
      workspaceId: tombstone.workspaceId,
      requestedAt: tombstone.requestedAt,
      reason: tombstone.reason,
      at,
    };
    if (options.dryRun) {
      report.deleted.push(tombstone.episodeId);
      continue;
    }
    try {
      await objectStore.put(buckets.raw, tombstoneKey(buckets, tombstone), JSON.stringify(marker), {
        contentType: "application/json",
        serverSideEncryption: sseMode,
      });
      let remoteDeleted = false;
      const entry = state[tombstone.episodeId];
      const remoteKeys: string[] = [];
      if (entry?.remoteKey) remoteKeys.push(entry.remoteKey);
      for (const artifactKeyFull of entry?.artifactKeys ?? []) remoteKeys.push(artifactKeyFull);
      let lockDeferred = false;
      for (const key of remoteKeys) {
        const isArtifact = (entry?.artifactKeys ?? []).includes(key);
        const bucket = isArtifact ? buckets.artifacts : buckets.raw;
        try {
          const removed = await objectStore.delete(bucket, key);
          if (removed) remoteDeleted = true;
        } catch (error) {
          if (error instanceof ObjectLockError) {
            // Raw objects are immutable under Object Lock: the tombstone marker
            // is what propagates the purge (catalog + curated re-release) and
            // the bucket lifecycle removes the bytes once retention expires.
            lockDeferred = true;
            continue;
          }
          throw error;
        }
      }
      tombstone.propagatedAt = at;
      tombstone.remoteDeleted = remoteDeleted && !lockDeferred ? true : lockDeferred ? false : remoteDeleted;
      tombstonesChanged = true;
      report.deleted.push(tombstone.episodeId);
      if (entry) {
        entry.status = "deleted";
        entry.reasons = lockDeferred ? ["deletion_propagated_tombstone", "object_lock_defers_physical_delete"] : ["deletion_propagated"];
      }
      audit(store, {
        event: "deletion_propagated",
        episodeId: tombstone.episodeId,
        at,
        remoteDeleted: tombstone.remoteDeleted,
        objectLockDeferred: lockDeferred,
      });
    } catch (error) {
      report.failed.push({
        episodeId: tombstone.episodeId,
        error: error instanceof Error ? error.message : String(error),
        attempts: state[tombstone.episodeId]?.attempts ?? 0,
      });
    }
  }
  if (tombstonesChanged) writeTombstones(store, tombstones);

  // 2) Episode uploads.
  const tombstoned = new Set(tombstones.map((t) => t.episodeId));
  const files = existsSync(store.outboxDir) ? readdirSync(store.outboxDir).filter((f) => f.endsWith(".json")).sort() : [];
  for (const file of files) {
    const rawText = readFileSync(join(store.outboxDir, file), "utf8");
    const episode = DesignEpisodeV1.parse(JSON.parse(rawText));
    if (tombstoned.has(episode.episodeId)) continue;
    if (options.workspaceId && episode.workspaceId !== options.workspaceId) continue;
    report.scanned += 1;
    let entry = state[episode.episodeId];
    if (!entry) {
      entry = SyncStatusEntry.parse({
        episodeId: episode.episodeId,
        workspaceId: episode.workspaceId,
        status: "pending",
        attempts: 0,
        sha256: canonicalSha256(episode),
        reasons: [],
        artifactKeys: [],
      });
      state[episode.episodeId] = entry;
    }
    if (entry.status === "uploaded") {
      report.alreadyUploaded.push(episode.episodeId);
      continue;
    }
    if (entry.status === "failed" && entry.attempts >= maxAttempts) {
      report.skipped.push({ episodeId: episode.episodeId, reasons: ["retry_budget_exhausted"] });
      continue;
    }

    const reasons: string[] = [];
    if (!episode.consent.training) reasons.push("episode_training_consent_false");
    if (episode.consent.scope === "none") reasons.push("episode_consent_scope_none");
    const consent = checkConsent(store, episode.workspaceId, at);
    if (!consent.active) reasons.push(...consent.reasons);
    if (reasons.length > 0) {
      entry.status = "skipped";
      entry.reasons = reasons;
      entry.lastAttemptAt = at;
      report.skipped.push({ episodeId: episode.episodeId, reasons });
      audit(store, { event: "episode_skipped", episodeId: episode.episodeId, at, reasons });
      continue;
    }

    let upload: RawUpload;
    try {
      const already = episode.redaction && verifyEpisodeRedaction(episode).ok;
      const redactedResult = already ? { episode, report: episode.redaction! } : redactEpisode(episode, { at });
      if (!redactedResult.report.clean || redactedResult.report.residualCount > 0) {
        const reasonsRedact = [`redaction_residual_${redactedResult.report.residualCount}`];
        entry.status = "skipped";
        entry.reasons = reasonsRedact;
        entry.lastAttemptAt = at;
        report.skipped.push({ episodeId: episode.episodeId, reasons: reasonsRedact });
        audit(store, { event: "episode_skipped", episodeId: episode.episodeId, at, reasons: reasonsRedact });
        continue;
      }
      const body = `${canonicalJson(redactedResult.episode)}\n`;
      upload = {
        episode,
        redacted: redactedResult.episode,
        body,
        sha256: sha256Hex(body),
        workspaceId: episode.workspaceId,
        projectHash: episode.project.hash,
        episodeId: episode.episodeId,
      };
    } catch (error) {
      entry.status = "failed";
      entry.attempts += 1;
      entry.error = error instanceof Error ? error.message : String(error);
      entry.lastAttemptAt = at;
      report.failed.push({ episodeId: episode.episodeId, error: entry.error, attempts: entry.attempts });
      continue;
    }

    // Pre-verify resolvable artifact files before uploading the raw episode.
    const artifactUploads: Array<{ key: string; body: Buffer; ext: string }> = [];
    let artifactProblem: string | null = null;
    if (options.artifactBaseDir) {
      for (const artifact of episode.artifacts) {
        if (/^[a-z][a-z0-9+.-]*:\/\//i.test(artifact.uri)) {
          if (!artifact.uri.startsWith("file://")) continue;
        }
        const localPath = artifact.uri.startsWith("file://")
          ? artifact.uri.slice("file://".length)
          : join(options.artifactBaseDir, artifact.uri);
        if (!existsSync(localPath) || !statSync(localPath).isFile()) continue;
        const fileBody = readFileSync(localPath);
        const actual = sha256Hex(fileBody);
        if (actual !== artifact.sha256) {
          artifactProblem = `artifact_hash_mismatch:${artifact.uri}`;
          break;
        }
        const ext = extname(artifact.uri) || ".bin";
        artifactUploads.push({ key: artifactKey(buckets, episode, artifact.sha256, ext), body: fileBody, ext });
      }
    }
    if (artifactProblem) {
      entry.status = "skipped";
      entry.reasons = [artifactProblem];
      entry.lastAttemptAt = at;
      report.skipped.push({ episodeId: episode.episodeId, reasons: [artifactProblem] });
      continue;
    }

    if (options.dryRun) {
      report.uploaded.push(episode.episodeId);
      continue;
    }

    try {
      const key = objectKeyRaw(buckets, episode);
      const retainUntil = new Date(Date.parse(at) + retentionDays * 86_400_000).toISOString();
      await objectStore.put(buckets.raw, key, upload.body, {
        contentType: "application/json",
        objectLock: retentionDays > 0 ? { mode: "GOVERNANCE", retainUntil } : undefined,
        serverSideEncryption: sseMode,
        metadata: { "episode-id": episode.episodeId, "sha256": upload.sha256 },
      });
      const uploadedArtifacts: string[] = [];
      for (const artifact of artifactUploads) {
        await objectStore.put(buckets.artifacts, artifact.key, artifact.body, {
          contentType: "application/octet-stream",
          serverSideEncryption: sseMode,
          metadata: { "episode-id": episode.episodeId, "sha256": artifact.ext ? sha256Hex(artifact.body) : "" },
        });
        uploadedArtifacts.push(artifact.key);
      }
      entry.status = "uploaded";
      entry.attempts += 1;
      entry.uploadedAt = at;
      entry.lastAttemptAt = at;
      entry.sha256 = upload.sha256;
      entry.remoteKey = key;
      entry.artifactKeys = uploadedArtifacts;
      entry.reasons = [];
      entry.error = undefined;
      report.uploaded.push(episode.episodeId);
      audit(store, { event: "episode_uploaded", episodeId: episode.episodeId, at, key, sha256: upload.sha256, artifacts: uploadedArtifacts.length });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      entry.status = "failed";
      entry.attempts += 1;
      entry.lastAttemptAt = at;
      entry.error = message;
      entry.reasons = ["upload_failed"];
      report.failed.push({ episodeId: episode.episodeId, error: message, attempts: entry.attempts });
      audit(store, { event: "episode_upload_failed", episodeId: episode.episodeId, at, attempts: entry.attempts, error: message });
    }
  }
  writeSyncState(store, state);
  return SyncReport.parse(report);
}

// ── Status ──────────────────────────────────────────────────────────────────

export interface FoundryStatus {
  root: string;
  outboxEpisodes: number;
  sync: Record<string, number>;
  consents: { workspaceId: string; active: boolean; scope: string; reasons: string[] }[];
  tombstones: { total: number; pendingPropagation: number };
}

export function foundryStatus(store: FoundryLocalStore, at = new Date().toISOString()): FoundryStatus {
  const state = readSyncState(store);
  const sync: Record<string, number> = { pending: 0, uploaded: 0, skipped: 0, failed: 0, deleted: 0 };
  for (const entry of Object.values(state)) sync[entry.status] = (sync[entry.status] ?? 0) + 1;
  const workspaces = [...new Set(listConsentRecords(store).map((r) => r.workspaceId))].sort();
  return {
    root: store.root,
    outboxEpisodes: existsSync(store.outboxDir) ? readdirSync(store.outboxDir).filter((f) => f.endsWith(".json")).length : 0,
    sync,
    consents: workspaces.map((workspaceId) => {
      const check = checkConsent(store, workspaceId, at);
      return { workspaceId, active: check.active, scope: check.record?.scope ?? "none", reasons: check.reasons };
    }),
    tombstones: {
      total: listTombstones(store).length,
      pendingPropagation: listTombstones(store).filter((t) => !t.propagatedAt).length,
    },
  };
}
