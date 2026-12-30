import { afterEach, describe, expect, it } from "vitest";
import {
  TeamSyncError,
  aggregateUsage,
  appendTeamOp,
  auditManifestForTest,
  buildAuditArchiveManifest,
  checkQuotas,
  computeAuditChainRoot,
  createTeamApiServer,
  createTeamSyncState,
  cursorForState,
  defaultRbacPolicy,
  evaluatePermission,
  handleSyncRequest,
  ingestMeteringEvents,
  isFeatureEnabled,
  mergeTeamOps,
  parseFeatureFlagsEnv,
  resolveFeatureFlags,
  stateHashOf,
  validateSsoIdentity,
  verifyAuditArchiveManifest,
  type TeamApiServer,
  type TeamSyncState,
} from "./index";

const AT = "2026-12-27T23:00:00.000Z";
const WS = "ws_test";
const servers: TeamApiServer[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
});

function op(state: TeamSyncState, overrides: Partial<Parameters<typeof appendTeamOp>[1]> = {}) {
  const sequence = overrides.sequence ?? state.ops.length + 1;
  return appendTeamOp(state, {
    workspaceId: WS,
    kind: "decision",
    body: { slot: "accent", value: `v${sequence}` },
    author: "alice",
    occurredAt: AT,
    sequence,
    previousHash: null,
    ...overrides,
  });
}

describe("team memory sync protocol", () => {
  it("converges two replicas with LWW slot resolution and deterministic state hash", () => {
    const a = createTeamSyncState(WS);
    const b = createTeamSyncState(WS);
    op(a, { body: { slot: "accent", value: "clay" }, sequence: 1, author: "alice" });
    op(b, { body: { slot: "accent", value: "ink" }, sequence: 2, author: "bob", occurredAt: "2026-12-27T23:05:00.000Z" });
    const ab = mergeTeamOps(a, [...b.ops]);
    const ba = mergeTeamOps(b, [...a.ops]);
    expect(stateHashOf(a.ops)).toBe(stateHashOf(b.ops));
    expect(ab.conflicts.map((c) => c.reason)).toContain("lww-newer-wins");
    expect(a.ops[0]?.body.value).toBe("ink");
  });

  it("resolves equal-sequence conflicts lexicographically by hash and is order independent", () => {
    const a = createTeamSyncState(WS);
    const b = createTeamSyncState(WS);
    const opA = op(a, { body: { slot: "radius", value: "small" }, sequence: 1, author: "alice" });
    const opB = op(b, { body: { slot: "radius", value: "large" }, sequence: 1, author: "bob" });
    mergeTeamOps(a, [opB]);
    mergeTeamOps(b, [opA]);
    expect(stateHashOf(a.ops)).toBe(stateHashOf(b.ops));
    // Equal sequence + occurredAt breaks ties by lexicographically larger hash.
    expect(a.ops[0]?.hash).toBe(opA.hash > opB.hash ? opA.hash : opB.hash);
  });

  it("drops duplicates idempotently, rejects tampered hashes and secrets", () => {
    const a = createTeamSyncState(WS);
    const first = op(a);
    const second = op(a, { sequence: 2 });
    const again = handleSyncRequest(a, { schemaVersion: 1, workspaceId: WS, replicaId: "r1", cursor: null, ops: [first] });
    expect(again.accepted).toEqual([]);
    expect(again.conflicts[0]?.reason).toBe("duplicate");
    expect(again.stateHash).toBe(stateHashOf(a.ops));
    const cursor = cursorForState(a);
    const empty = handleSyncRequest(a, { schemaVersion: 1, workspaceId: WS, replicaId: "r1", cursor, ops: [] });
    expect(empty.ops).toEqual([]);
    expect(empty.cursor).toBe(cursor);

    expect(() =>
      handleSyncRequest(a, { schemaVersion: 1, workspaceId: WS, replicaId: "r1", cursor: null, ops: [{ ...second, body: { slot: "x", value: "tampered" } }] }),
    ).toThrow(TeamSyncError);

    expect(() => op(a, { body: { apiKey: "sk-1234567890abcdef" }, sequence: 5 })).toThrow(/secret/i);
    expect(() => op(a, { body: { note: "Bearer abcdefghijklmnop" }, sequence: 6 })).toThrow(/secret/i);
    expect(() => op(a, { workspaceId: "other", sequence: 7 })).toThrow(/does not match/);
    expect(first.hash).toHaveLength(64);
  });
});

describe("RBAC + SSO policy", () => {
  it("enforces default deny and role permissions", () => {
    const policy = {
      ...defaultRbacPolicy("org_1"),
      members: [
        { subject: "owner", role: "owner" as const },
        { subject: "admin", role: "admin" as const },
        { subject: "maint", role: "maintainer" as const },
        { subject: "member", role: "member" as const },
        { subject: "viewer", role: "viewer" as const },
      ],
    };
    expect(evaluatePermission(policy, "owner", "policy.write").allowed).toBe(true);
    expect(evaluatePermission(policy, "owner", "members.manage").allowed).toBe(true);
    expect(evaluatePermission(policy, "admin", "policy.write").allowed).toBe(false);
    expect(evaluatePermission(policy, "member", "memory.write").allowed).toBe(true);
    expect(evaluatePermission(policy, "member", "audit.read").allowed).toBe(false);
    expect(evaluatePermission(policy, "viewer", "memory.write").allowed).toBe(false);
    expect(evaluatePermission(policy, "ghost", "memory.read")).toMatchObject({ allowed: false, reason: "unknown-member-default-deny" });
  });

  it("validates SSO domains + provider and rejects removing owner safety permissions", () => {
    const base = defaultRbacPolicy("org_2");
    expect(validateSsoIdentity(base, { email: "a@b.com", subject: "a", provider: "oidc" })).toMatchObject({ ok: false, reason: "sso-not-configured" });
    expect(validateSsoIdentity(base, { email: "a@b.com", subject: "a", provider: "local" })).toMatchObject({ ok: true });
    const sso = {
      ...base,
      sso: { provider: "oidc" as const, issuer: "https://idp.example.com", allowedDomains: ["Example.com"], enforceSso: true, secretEnv: "SSO_CLIENT_SECRET" },
    };
    expect(validateSsoIdentity(sso, { email: "new@example.com", subject: "new", provider: "oidc" }).ok).toBe(true);
    expect(validateSsoIdentity(sso, { email: "new@evil.com", subject: "new", provider: "oidc" })).toMatchObject({ ok: false, reason: "email-domain-not-allowed" });
    expect(validateSsoIdentity(sso, { email: "new@example.com", subject: "new", provider: "saml" })).toMatchObject({ ok: false, reason: "provider-mismatch" });
    expect(validateSsoIdentity(sso, { email: "new@example.com", subject: "new", provider: "local" })).toMatchObject({ ok: false, reason: "sso-required" });
    expect(() => defaultRbacPolicy("org_3" as never)).not.toThrow();
    expect(() =>
      resolveFeatureFlags({ made_up_flag: true }),
    ).toThrow(/unknown feature flag/);
    const weakOwner = {
      ...base,
      roles: { ...base.roles, owner: ["memory.read"] },
    };
    expect(() => evaluatePermission(weakOwner, "x", "memory.read")).toThrow();
  });
});

describe("usage metering", () => {
  const event = {
    schemaVersion: 1 as const,
    eventId: "evt_1",
    workspaceId: WS,
    plan: "free" as const,
    metric: "verify_run" as const,
    quantity: 60,
    occurredAt: AT,
    idempotencyKey: "idem_0001",
    metadata: { route: "/" },
  };

  it("is idempotent by idempotency key, flags payload conflicts and computes quotas", () => {
    const first = ingestMeteringEvents([], [event]);
    expect(first.accepted).toHaveLength(1);
    const dup = ingestMeteringEvents(first.events, [event]);
    expect(dup.duplicates).toBe(1);
    expect(dup.accepted).toHaveLength(0);
    expect(dup.events).toHaveLength(1);
    const conflict = ingestMeteringEvents(first.events, [{ ...event, quantity: 1 }]);
    expect(conflict.conflicts[0]?.reason).toBe("payload-conflict");
    const second = ingestMeteringEvents(first.events, [{ ...event, eventId: "evt_2", idempotencyKey: "idem_0002" }]);
    const aggregates = aggregateUsage(second.events);
    expect(aggregates).toHaveLength(1);
    expect(aggregates[0]).toMatchObject({ quantity: 120, eventCount: 2 });
    expect(checkQuotas(aggregates)).toEqual([{ workspaceId: WS, plan: "free", metric: "verify_run", used: 120, limit: 100 }]);
    expect(() => ingestMeteringEvents([], [{ ...event, metadata: { password: "x" } }])).toThrow(/secret-like/);
  });
});

describe("audit archive manifests", () => {
  it("builds a deterministic chain root regardless of entry order and detects tampering", () => {
    const entries = [
      { kind: "receipt" as const, id: "r1", bytes: 10, recordedAt: AT, content: "0123456789" },
      { kind: "benchmark" as const, id: "b1", bytes: 20, recordedAt: "2026-12-27T23:01:00.000Z", content: "01234567890123456789" },
    ];
    const a = buildAuditArchiveManifest({ archiveId: "a1", workspaceId: WS, generatedAt: AT, retentionDays: 365, entries });
    const b = buildAuditArchiveManifest({ archiveId: "a1", workspaceId: WS, generatedAt: AT, retentionDays: 365, entries: [...entries].reverse() });
    expect(a.chainRoot).toBe(b.chainRoot);
    expect(a.totalBytes).toBe(30);
    expect(verifyAuditArchiveManifest(a)).toMatchObject({ ok: true, recomputedTotalBytes: 30 });
    expect(verifyAuditArchiveManifest({ ...a, entries: [a.entries[0]!, { ...a.entries[1]!, bytes: 21 }] }).ok).toBe(false);
    expect(verifyAuditArchiveManifest({ ...a, chainRoot: "0".repeat(64) }).errors).toContain("chainRoot mismatch");
    expect(() =>
      buildAuditArchiveManifest({ archiveId: "a1", workspaceId: WS, generatedAt: AT, retentionDays: 1, entries: [{ ...entries[0]!, bytes: 999 }] }),
    ).toThrow(/does not match content size/);
    expect(computeAuditChainRoot({ archiveId: "a1", workspaceId: WS, retentionDays: 365, entries: a.entries })).toBe(a.chainRoot);
    const helper = auditManifestForTest({ archiveId: "a1", workspaceId: WS, generatedAt: AT, retentionDays: 365, entries: [{ kind: "metering", id: "m", bytes: 1, recordedAt: AT, sha256: "1".repeat(64) }] });
    expect(verifyAuditArchiveManifest(helper).ok).toBe(true);
  });
});

describe("feature flags + local API stub", () => {
  it("defaults all flags false and parses env specs strictly", () => {
    const flags = resolveFeatureFlags();
    expect(isFeatureEnabled(flags, "team_memory_sync")).toBe(false);
    expect(Object.values(flags.flags).every((value) => value === false)).toBe(true);
    expect(parseFeatureFlagsEnv("team_memory_sync=true,usage_metering=false")).toEqual({ team_memory_sync: true, usage_metering: false });
    expect(() => parseFeatureFlagsEnv("team_memory_sync=yes")).toThrow();
    expect(() => parseFeatureFlagsEnv("nope=true")).toThrow();
    expect(resolveFeatureFlags({ usage_metering: true }).flags.usage_metering).toBe(true);
  });

  it("serves health, enforces bearer auth + feature flags, and syncs/meters over HTTP", async () => {
    const token = "team-token-0123456789abcdef";
    const policy = { ...defaultRbacPolicy("org_http"), members: [{ subject: "alice", role: "owner" as const }] };
    const server = await createTeamApiServer({
      token,
      flags: { team_memory_sync: true, usage_metering: true, audit_archive: true },
      policy,
      workspaceId: WS,
      port: 0,
    });
    servers.push(server);
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);

    const health = await fetch(`${server.url}/healthz`);
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ ok: true, localOnly: true });

    const noAuth = await fetch(`${server.url}/api/v1/flags`);
    expect(noAuth.status).toBe(401);
    const wrongToken = await fetch(`${server.url}/api/v1/flags`, { headers: { authorization: "Bearer wrong-token-0123456789" } });
    expect(wrongToken.status).toBe(401);
    const auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    const flags = await (await fetch(`${server.url}/api/v1/flags`, { headers: auth })).json();
    expect(flags.flags.team_memory_sync).toBe(true);

    // Disabled feature (sso_rbac off) -> 403.
    const disabled = await fetch(`${server.url}/api/v1/policy/evaluate`, { method: "POST", headers: auth, body: JSON.stringify({ subject: "alice", permission: "policy.write" }) });
    expect(disabled.status).toBe(403);

    const op1 = op(createTeamSyncState(WS), { sequence: 1 });
    const syncRes = await fetch(`${server.url}/api/v1/team/memory/sync`, { method: "POST", headers: auth, body: JSON.stringify({ schemaVersion: 1, workspaceId: WS, replicaId: "r1", cursor: null, ops: [op1] }) });
    expect(syncRes.status).toBe(200);
    const syncBody = (await syncRes.json()) as { stateHash: string; accepted: unknown[]; ops: unknown[] };
    expect(syncBody.accepted).toHaveLength(1);
    expect(syncBody.ops).toHaveLength(1);
    expect(syncBody.stateHash).toBe(stateHashOf(server.state.ops));

    const tampered = { ...op1, body: { slot: "accent", value: "forged" } };
    const tamperRes = await fetch(`${server.url}/api/v1/team/memory/sync`, { method: "POST", headers: auth, body: JSON.stringify({ schemaVersion: 1, workspaceId: WS, replicaId: "r1", cursor: null, ops: [tampered] }) });
    expect(tamperRes.status).toBe(400);

    const event = { schemaVersion: 1, eventId: "e1", workspaceId: WS, plan: "free", metric: "verify_run", quantity: 10, occurredAt: AT, idempotencyKey: "idem_0001", metadata: {} };
    const meterRes = await fetch(`${server.url}/api/v1/metering/events`, { method: "POST", headers: auth, body: JSON.stringify({ events: [event, event] }) });
    expect(meterRes.status).toBe(200);
    expect(await meterRes.json()).toMatchObject({ accepted: 1, duplicates: 1 });

    const manifest = auditManifestForTest({ archiveId: "arc", workspaceId: WS, generatedAt: AT, retentionDays: 90, entries: [{ kind: "receipt", id: "r1", bytes: 10, recordedAt: AT, sha256: "1".repeat(64) }] });
    const auditPost = await fetch(`${server.url}/api/v1/audit/manifests`, { method: "POST", headers: auth, body: JSON.stringify({ manifest }) });
    expect(auditPost.status).toBe(201);
    const auditGet = await fetch(`${server.url}/api/v1/audit/manifests`, { headers: auth });
    expect(((await auditGet.json()) as { manifests: unknown[] }).manifests).toHaveLength(1);

    const badJson = await fetch(`${server.url}/api/v1/team/memory/sync`, { method: "POST", headers: auth, body: "{" });
    expect(badJson.status).toBe(400);
    const unknown = await fetch(`${server.url}/api/v1/nope`, { headers: auth });
    expect(unknown.status).toBe(404);
  });

  it("refuses short tokens and non-loopback binds", async () => {
    await expect(createTeamApiServer({ token: "short", port: 0 })).rejects.toThrow(/at least 16/);
    await expect(createTeamApiServer({ token: "team-token-0123456789abcdef", host: "0.0.0.0", port: 0 })).rejects.toThrow(/non-loopback/);
  });
});
