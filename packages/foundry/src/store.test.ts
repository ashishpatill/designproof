import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryObjectStore } from "./object-store";
import {
  FoundryError,
  checkConsent,
  grantTrainingConsent,
  isInsideGitWorktree,
  listConsentRecords,
  listLocalEpisodes,
  listTombstones,
  openFoundryStore,
  readSyncState,
  recordFoundryEpisode,
  requestDeletion,
  revokeTrainingConsent,
  syncFoundry,
  foundryStatus,
} from "./store";
import { FIXTURE_CREATED_AT, FIXTURE_ROOT, fixtureById, fixtureEpisodes } from "./test-helpers";

const dirs: string[] = [];
function freshStore(): ReturnType<typeof openFoundryStore> {
  const dir = mkdtempSync(join(tmpdir(), "dp-foundry-store-"));
  dirs.push(dir);
  return openFoundryStore(dir);
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("foundry store safety", () => {
  it("refuses to keep episodes inside a git worktree", () => {
    expect(isInsideGitWorktree(process.cwd())).toBe(true);
    expect(() => openFoundryStore(join(process.cwd(), "fixtures/v2/foundry/outbox-inside-git"))).toThrow(FoundryError);
  });

  it("records episodes write-once and refuses mutation", () => {
    const store = freshStore();
    const first = recordFoundryEpisode(store, fixtureById("ep_northwind_ops_good"));
    expect(first.existed).toBe(false);
    expect(existsSync(first.path)).toBe(true);
    const again = recordFoundryEpisode(store, fixtureById("ep_northwind_ops_good"));
    expect(again.existed).toBe(true);
    expect(again.sha256).toBe(first.sha256);
    const changed = fixtureById("ep_northwind_ops_good");
    changed.outcome.costUsd += 1;
    expect(() => recordFoundryEpisode(store, changed)).toThrow(/immutable/);
    expect(listLocalEpisodes(store)).toHaveLength(1);
  });
});

describe("consent and sync gates", () => {
  it("skips uploads without workspace consent, then uploads only after explicit consent", async () => {
    const store = freshStore();
    recordFoundryEpisode(store, fixtureById("ep_northwind_ops_good"));
    const mem = new MemoryObjectStore({ now: () => "2026-12-27T00:00:00.000Z" });
    const before = await syncFoundry(store, mem, { at: "2026-12-27T00:00:00.000Z" });
    expect(before.uploaded).toEqual([]);
    expect(before.skipped).toEqual([{ episodeId: "ep_northwind_ops_good", reasons: ["no_workspace_consent"] }]);
    expect(mem.objects.size).toBe(0);
    expect(readSyncState(store)["ep_northwind_ops_good"]?.status).toBe("skipped");

    grantTrainingConsent(store, { workspaceId: "ws_fixture", scope: "anonymized", grantedBy: "fixture-human", at: "2026-12-27T01:00:00.000Z" });
    expect(checkConsent(store, "ws_fixture", "2026-12-27T02:00:00.000Z").active).toBe(true);
    const after = await syncFoundry(store, mem, { at: "2026-12-27T02:00:00.000Z" });
    expect(after.uploaded).toEqual(["ep_northwind_ops_good"]);
    expect(after.failed).toEqual([]);
    const state = readSyncState(store)["ep_northwind_ops_good"]!;
    expect(state.status).toBe("uploaded");
    expect(state.remoteKey).toMatch(/^episodes\/ws_fixture\/[a-f0-9]{64}\/2026-12\/ep_northwind_ops_good\.json$/);
    const raw = [...mem.objects.values()][0]!;
    expect(raw.objectLock?.mode).toBe("GOVERNANCE");
    expect(Date.parse(raw.objectLock!.retainUntil)).toBeGreaterThan(Date.parse("2026-12-27T02:00:00.000Z"));
    expect(raw.sse).toBe(true);
    expect(raw.sseMode).toBe("SSE-B2");
    // raw object payload is redacted and carries a clean report
    const uploadedEpisode = JSON.parse(raw.body.toString("utf8"));
    expect(uploadedEpisode.redaction.clean).toBe(true);
    expect(raw.body.toString("utf8")).not.toMatch(/example\.test/);

    const rerun = await syncFoundry(store, mem, { at: "2026-12-27T03:00:00.000Z" });
    expect(rerun.alreadyUploaded).toEqual(["ep_northwind_ops_good"]);
    expect(rerun.uploaded).toEqual([]);
    expect(mem.putKeys).toHaveLength(1);
  });

  it("redacts synthetic PII before upload and stores no raw email", async () => {
    const store = freshStore();
    const episode = fixtureById("ep_field_trace_good");
    expect(JSON.stringify(episode)).not.toContain("alex.fixture@example.test");
    expect(JSON.stringify(episode)).toContain("[REDACTED_EMAIL]");
    recordFoundryEpisode(store, episode);
    grantTrainingConsent(store, { workspaceId: "ws_fixture", scope: "anonymized", grantedBy: "fixture-human", at: "2026-12-27T00:00:00.000Z" });
    const mem = new MemoryObjectStore({ now: () => "2026-12-28T00:00:00.000Z" });
    const report = await syncFoundry(store, mem, { at: "2026-12-28T00:00:00.000Z", artifactBaseDir: FIXTURE_ROOT });
    expect(report.uploaded).toEqual(["ep_field_trace_good"]);
    expect(report.skipped).toEqual([]);
    for (const object of mem.objects.values()) {
      const text = object.body.toString("utf8");
      expect(text).not.toContain("alex.fixture@example.test");
      expect(text).not.toContain("+1 415 555 0134");
      expect(text).not.toContain("/home/ubuntu/client-secret");
    }
    const entry = readSyncState(store)["ep_field_trace_good"]!;
    expect(entry.artifactKeys).toHaveLength(1);
    expect(entry.artifactKeys[0]).toMatch(/^artifacts\/ws_fixture\/ep_field_trace_good\/[a-f0-9]{64}\.txt$/);
    expect(mem.objects.has(`dp-artifacts/${entry.artifactKeys[0]}`)).toBe(true);
  });

  it("blocks upload when episode consent is false, workspace consent is revoked/expired, or artifact hash mismatches", async () => {
    const store = freshStore();
    const noEpisodeConsent = fixtureById("ep_northwind_ops_good");
    noEpisodeConsent.episodeId = "ep_no_episode_consent";
    noEpisodeConsent.consent = { ...noEpisodeConsent.consent, training: false, scope: "none" };
    noEpisodeConsent.provenance = { ...noEpisodeConsent.provenance, consentPolicyVersion: noEpisodeConsent.consent.policyVersion };
    const storeWithNo = freshStore();
    recordFoundryEpisode(storeWithNo, noEpisodeConsent);
    grantTrainingConsent(storeWithNo, { workspaceId: "ws_fixture", scope: "anonymized", grantedBy: "fixture-human", at: "2026-12-27T00:00:00.000Z" });
    const mem = new MemoryObjectStore();
    const r1 = await syncFoundry(storeWithNo, mem, { at: "2026-12-27T02:00:00.000Z" });
    expect(r1.skipped[0]?.reasons).toEqual(expect.arrayContaining(["episode_training_consent_false", "episode_consent_scope_none"]));
    expect(mem.putKeys).toEqual([]);

    const revoked = freshStore();
    recordFoundryEpisode(revoked, fixtureById("ep_northwind_ops_good"));
    grantTrainingConsent(revoked, { workspaceId: "ws_fixture", scope: "full", grantedBy: "fixture-human", at: "2026-12-27T00:00:00.000Z" });
    revokeTrainingConsent(revoked, { workspaceId: "ws_fixture", revokedBy: "fixture-human", at: "2026-12-27T01:00:00.000Z", reason: "fixture revocation" });
    const r2 = await syncFoundry(revoked, mem, { at: "2026-12-27T02:00:00.000Z" });
    expect(r2.skipped[0]?.reasons).toEqual(expect.arrayContaining(["workspace_training_consent_false", "consent_revoked"]));
    expect(mem.putKeys).toEqual([]);

    const expired = freshStore();
    grantTrainingConsent(expired, { workspaceId: "ws_fixture", scope: "anonymized", grantedBy: "fixture-human", at: "2026-12-27T00:00:00.000Z", expiresAt: "2026-12-27T01:00:00.000Z" });
    expect(checkConsent(expired, "ws_fixture", "2026-12-27T02:00:00.000Z").reasons).toContain("consent_expired");
    expect(listConsentRecords(expired)).toHaveLength(1);

    const mismatch = freshStore();
    const badArtifact = fixtureById("ep_northwind_ops_good");
    badArtifact.episodeId = "ep_artifact_mismatch";
    badArtifact.artifacts = [{ ...badArtifact.artifacts[0]!, sha256: "0".repeat(64) }];
    badArtifact.receipt = { ...badArtifact.receipt, artifactHashes: [{ kind: "screenshot", sha256: "0".repeat(64) }] };
    recordFoundryEpisode(mismatch, badArtifact);
    grantTrainingConsent(mismatch, { workspaceId: "ws_fixture", scope: "anonymized", grantedBy: "fixture-human", at: "2026-12-27T00:00:00.000Z" });
    const r3 = await syncFoundry(mismatch, mem, { at: "2026-12-27T02:00:00.000Z", artifactBaseDir: FIXTURE_ROOT });
    expect(r3.skipped[0]?.reasons).toEqual(["artifact_hash_mismatch:artifacts/ep_northwind_ops_good-tile-sheet.txt"]);
    expect(mem.putKeys).toEqual([]);

    const stale = freshStore();
    grantTrainingConsent(stale, { workspaceId: "ws_fixture", scope: "anonymized", grantedBy: "fixture-human", at: "2026-12-27T00:00:00.000Z", policyVersion: "consent-v0" });
    expect(checkConsent(stale, "ws_fixture", "2026-12-27T02:00:00.000Z").reasons).toContain("consent_policy_stale");
  });

  it("dry-run reports would-be uploads without touching the remote store", async () => {
    const store = freshStore();
    recordFoundryEpisode(store, fixtureById("ep_northwind_ops_good"));
    grantTrainingConsent(store, { workspaceId: "ws_fixture", scope: "anonymized", grantedBy: "fixture-human", at: "2026-12-27T00:00:00.000Z" });
    const mem = new MemoryObjectStore();
    const report = await syncFoundry(store, mem, { at: "2026-12-27T02:00:00.000Z", dryRun: true });
    expect(report.dryRun).toBe(true);
    expect(report.uploaded).toEqual(["ep_northwind_ops_good"]);
    expect(mem.putKeys).toEqual([]);
    expect(readSyncState(store)["ep_northwind_ops_good"]?.status).toBe("pending");
  });
});

describe("resumable retries", () => {
  it("retries transient failures on the next sync and preserves attempt counts", async () => {
    const store = freshStore();
    recordFoundryEpisode(store, fixtureById("ep_northwind_ops_good"));
    grantTrainingConsent(store, { workspaceId: "ws_fixture", scope: "anonymized", grantedBy: "fixture-human", at: "2026-12-27T00:00:00.000Z" });
    const mem = new MemoryObjectStore();
    mem.failNextPuts = 1;
    const first = await syncFoundry(store, mem, { at: "2026-12-27T02:00:00.000Z" });
    expect(first.uploaded).toEqual([]);
    expect(first.failed).toHaveLength(1);
    expect(first.failed[0]).toMatchObject({ episodeId: "ep_northwind_ops_good", attempts: 1 });
    expect(readSyncState(store)["ep_northwind_ops_good"]?.status).toBe("failed");
    const second = await syncFoundry(store, mem, { at: "2026-12-27T02:01:00.000Z" });
    expect(second.uploaded).toEqual(["ep_northwind_ops_good"]);
    expect(readSyncState(store)["ep_northwind_ops_good"]?.attempts).toBe(2);
    expect(readSyncState(store)["ep_northwind_ops_good"]?.status).toBe("uploaded");
  });

  it("stops retrying after maxAttempts until retryFailed is requested", async () => {
    const store = freshStore();
    recordFoundryEpisode(store, fixtureById("ep_northwind_ops_good"));
    grantTrainingConsent(store, { workspaceId: "ws_fixture", scope: "anonymized", grantedBy: "fixture-human", at: "2026-12-27T00:00:00.000Z" });
    const mem = new MemoryObjectStore();
    mem.failNextPuts = 5;
    await syncFoundry(store, mem, { at: "2026-12-27T02:00:00.000Z", maxAttempts: 1 });
    const blocked = await syncFoundry(store, mem, { at: "2026-12-27T02:01:00.000Z", maxAttempts: 1 });
    expect(blocked.skipped[0]?.reasons).toEqual(["retry_budget_exhausted"]);
    expect(blocked.failed).toEqual([]);
    mem.failNextPuts = 0;
    const resumed = await syncFoundry(store, mem, { at: "2026-12-27T02:02:00.000Z", maxAttempts: 1, retryFailed: true });
    expect(resumed.uploaded).toEqual(["ep_northwind_ops_good"]);
    expect(readSyncState(store)["ep_northwind_ops_good"]?.attempts).toBe(1);
  });
});

describe("deletion propagation", () => {
  it("propagates tombstones even when object lock defers physical raw deletion", async () => {
    const store = freshStore();
    recordFoundryEpisode(store, fixtureById("ep_northwind_ops_good"));
    grantTrainingConsent(store, { workspaceId: "ws_fixture", scope: "anonymized", grantedBy: "fixture-human", at: "2026-12-27T00:00:00.000Z" });
    let now = "2026-12-27T02:00:00.000Z";
    const mem = new MemoryObjectStore({ now: () => now });
    const up = await syncFoundry(store, mem, { at: now, artifactBaseDir: FIXTURE_ROOT, retentionDays: 365 });
    expect(up.uploaded).toEqual(["ep_northwind_ops_good"]);
    const stateAfterUpload = readSyncState(store)["ep_northwind_ops_good"]!;
    const rawKey = stateAfterUpload.remoteKey!;
    const artifactKey = stateAfterUpload.artifactKeys[0]!;
    expect(mem.objects.has(`dp-raw/${rawKey}`)).toBe(true);
    expect(mem.objects.has(`dp-artifacts/${artifactKey}`)).toBe(true);

    const tombstone = requestDeletion(store, { episodeId: "ep_northwind_ops_good", at: "2026-12-28T00:00:00.000Z", reason: "fixture erasure request" });
    expect(tombstone.workspaceId).toBe("ws_fixture");
    expect(foundryStatus(store, "2026-12-28T00:00:00.000Z").outboxEpisodes).toBe(0);
    expect(existsSync(join(store.outboxDir, "ep_northwind_ops_good.json"))).toBe(false);

    now = "2026-12-28T00:00:00.000Z";
    const sync = await syncFoundry(store, mem, { at: now });
    expect(sync.deleted).toEqual(["ep_northwind_ops_good"]);
    // artifact purged immediately; raw object is locked and marked for lock-aware deletion
    expect(mem.objects.has(`dp-artifacts/${artifactKey}`)).toBe(false);
    expect(mem.objects.has(`dp-raw/${rawKey}`)).toBe(true);
    expect(mem.objects.has("dp-raw/_tombstones/ws_fixture/ep_northwind_ops_good.json")).toBe(true);
    const tombstones = listTombstones(store);
    expect(tombstones[0]?.propagatedAt).toBe(now);
    expect(tombstones[0]?.remoteDeleted).toBe(false);
    const state = readSyncState(store)["ep_northwind_ops_good"]!;
    expect(state.status).toBe("deleted");
    expect(state.reasons).toEqual(expect.arrayContaining(["deletion_propagated_tombstone", "object_lock_defers_physical_delete"]));
    expect(foundryStatus(store, now).sync.deleted).toBe(1);
    expect(foundryStatus(store, now).tombstones.pendingPropagation).toBe(0);

    // After lock expiry the same raw object is physically deletable.
    now = "2028-01-01T00:00:00.000Z";
    expect(await mem.delete("dp-raw", rawKey)).toBe(true);
    expect(await mem.get("dp-raw", rawKey)).toBeNull();
  });

  it("physically deletes unlocked raw + artifacts and never re-uploads a tombstoned episode", async () => {
    const store = freshStore();
    recordFoundryEpisode(store, fixtureById("ep_field_trace_good"));
    grantTrainingConsent(store, { workspaceId: "ws_fixture", scope: "anonymized", grantedBy: "fixture-human", at: "2026-12-27T00:00:00.000Z" });
    let now = "2026-12-27T02:00:00.000Z";
    const mem = new MemoryObjectStore({ now: () => now });
    const up = await syncFoundry(store, mem, { at: now, artifactBaseDir: FIXTURE_ROOT, retentionDays: 1, buckets: { raw: "dp-raw-test", artifacts: "dp-artifacts-test", curated: "dp-curated-test" } });
    expect(up.uploaded).toEqual(["ep_field_trace_good"]);
    const entry = readSyncState(store)["ep_field_trace_good"]!;
    expect(entry.remoteKey).toMatch(/^episodes\//);
    expect(mem.objects.has(`dp-raw-test/${entry.remoteKey}`)).toBe(true);
    requestDeletion(store, { episodeId: "ep_field_trace_good", at: "2026-12-27T03:00:00.000Z", reason: "fixture erase" });
    now = "2026-12-29T00:00:00.000Z";
    const sync = await syncFoundry(store, mem, { at: now, buckets: { raw: "dp-raw-test", artifacts: "dp-artifacts-test", curated: "dp-curated-test" } });
    expect(sync.deleted).toEqual(["ep_field_trace_good"]);
    expect(mem.objects.has(`dp-raw-test/${entry.remoteKey}`)).toBe(false);
    expect(mem.objects.has(`dp-raw-test/_tombstones/ws_fixture/ep_field_trace_good.json`)).toBe(true);
    expect(listTombstones(store)[0]?.remoteDeleted).toBe(true);
    // Even if a stale outbox file re-appeared, the tombstone prevents re-upload.
    recordFoundryEpisode(store, fixtureById("ep_field_trace_good"));
    expect(listLocalEpisodes(store)).toHaveLength(1);
    const again = await syncFoundry(store, mem, { at: now, buckets: { raw: "dp-raw-test", artifacts: "dp-artifacts-test", curated: "dp-curated-test" } });
    expect(again.uploaded).toEqual([]);
  });
});
