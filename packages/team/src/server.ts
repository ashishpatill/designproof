import { timingSafeEqual, createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { TeamSyncResponse, type FeatureFlagMap, type RbacPolicy, type TeamSyncResponse as SyncResp } from "@designproof/schema";
import { buildAuditArchiveManifest, verifyAuditArchiveManifest } from "./audit";
import { resolveFeatureFlags, type FeatureFlagName } from "./flags";
import { aggregateUsage, checkQuotas, ingestMeteringEvents, type MeteringIngestResult } from "./metering";
import { evaluatePermission } from "./rbac";
import { handleSyncRequest, createTeamSyncState, TeamSyncError, type TeamSyncState } from "./sync";

/**
 * Local-only Team API stub (node:http, zero framework deps). It exists to
 * exercise the team memory sync protocol, RBAC decisions, usage metering and
 * audit manifests end to end without any hosted service or database.
 *
 * Security posture:
 * - binds 127.0.0.1 by default; non-loopback requires an explicit flag;
 * - bearer token is required on every /api/v1 route (value is never logged);
 * - request bodies are capped at 1 MB and must be JSON;
 * - every capability is behind a feature flag (default off → 403 disabled).
 */

export interface TeamApiServerOptions {
  /** Shared bearer token; caller supplies from env/secret store. Minimum 16 chars. */
  token: string;
  flags?: Partial<Record<FeatureFlagName, boolean>>;
  policy?: unknown;
  host?: string;
  port?: number;
  allowNonLoopback?: boolean;
  workspaceId?: string;
  meteringLedger?: unknown[];
  auditManifests?: unknown[];
}

export interface TeamApiServer {
  server: Server;
  url: string;
  port: number;
  workspaceId: string;
  state: TeamSyncState;
  flags: FeatureFlagMap;
  policy: RbacPolicy | null;
  meteringLedger: unknown[];
  auditManifests: unknown[];
  close: () => Promise<void>;
}

const MAX_BODY_BYTES = 1024 * 1024;

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(payload);
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function authorize(req: IncomingMessage, token: string): boolean {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return false;
  const presented = header.slice("Bearer ".length);
  const a = digest(presented);
  const b = digest(token);
  return timingSafeEqual(a, b);
}

async function readJsonBody(req: IncomingMessage): Promise<{ ok: true; body: unknown } | { ok: false; status: number; error: string }> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > MAX_BODY_BYTES) return { ok: false, status: 413, error: "payload_too_large" };
    chunks.push(buffer);
  }
  if (total === 0) return { ok: true, body: {} };
  try {
    return { ok: true, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) };
  } catch {
    return { ok: false, status: 400, error: "invalid_json" };
  }
}

function flagEnabled(flags: FeatureFlagMap, name: FeatureFlagName): boolean {
  return flags.flags[name] === true;
}

export async function createTeamApiServer(options: TeamApiServerOptions): Promise<TeamApiServer> {
  if (typeof options.token !== "string" || options.token.length < 16) {
    throw new Error("team API stub requires a bearer token of at least 16 characters");
  }
  const host = options.host ?? "127.0.0.1";
  const loopback = host === "127.0.0.1" || host === "::1" || host === "localhost";
  if (!loopback && options.allowNonLoopback !== true) {
    throw new Error("refusing to bind the team API stub to a non-loopback address without allowNonLoopback");
  }
  const flags = resolveFeatureFlags(options.flags);
  const workspaceId = options.workspaceId ?? "local-workspace";
  const state = createTeamSyncState(workspaceId);
  const policy = options.policy ? (options.policy as RbacPolicy) : null;
  const meteringLedger = [...(options.meteringLedger ?? [])];
  const auditManifests = [...(options.auditManifests ?? [])];

  const server = createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? "/", "http://localhost");
        const method = req.method ?? "GET";
        if (url.pathname === "/healthz") {
          if (method !== "GET") return json(res, 405, { error: "method_not_allowed" });
          return json(res, 200, { ok: true, service: "designproof-team-api-stub", localOnly: true, flags });
        }
        if (!url.pathname.startsWith("/api/v1/")) return json(res, 404, { error: "not_found" });
        if (!authorize(req, options.token)) {
          res.setHeader("www-authenticate", 'Bearer realm="designproof-team"');
          return json(res, 401, { error: "unauthorized" });
        }
        if (method !== "POST" && method !== "GET") return json(res, 405, { error: "method_not_allowed" });

        if (url.pathname === "/api/v1/flags" && method === "GET") {
          return json(res, 200, flags);
        }
        if (url.pathname === "/api/v1/team/memory/sync") {
          if (method !== "POST") return json(res, 405, { error: "method_not_allowed" });
          if (!flagEnabled(flags, "team_memory_sync")) return json(res, 403, { error: "feature_disabled", flag: "team_memory_sync" });
          const body = await readJsonBody(req);
          if (!body.ok) return json(res, body.status, { error: body.error });
          try {
            const response: SyncResp = handleSyncRequest(state, body.body);
            return json(res, 200, TeamSyncResponse.parse(response));
          } catch (error) {
            if (error instanceof TeamSyncError) return json(res, 400, { error: "sync_error", message: error.message });
            return json(res, 400, { error: "invalid_request", message: error instanceof Error ? error.message : "bad request" });
          }
        }
        if (url.pathname === "/api/v1/metering/events") {
          if (method !== "POST") return json(res, 405, { error: "method_not_allowed" });
          if (!flagEnabled(flags, "usage_metering")) return json(res, 403, { error: "feature_disabled", flag: "usage_metering" });
          const body = await readJsonBody(req);
          if (!body.ok) return json(res, body.status, { error: body.error });
          const raw = body.body as { events?: unknown } | null;
          if (!raw || !Array.isArray(raw.events)) return json(res, 400, { error: "events_array_required" });
          try {
            const result: MeteringIngestResult = ingestMeteringEvents(meteringLedger as never[], raw.events);
            meteringLedger.length = 0;
            meteringLedger.push(...result.events);
            const aggregates = aggregateUsage(result.events);
            return json(res, 200, {
              accepted: result.accepted.length,
              duplicates: result.duplicates,
              conflicts: result.conflicts,
              aggregates,
              quotasExceeded: checkQuotas(aggregates),
            });
          } catch (error) {
            return json(res, 400, { error: "invalid_request", message: error instanceof Error ? error.message : "bad request" });
          }
        }
        if (url.pathname === "/api/v1/policy/evaluate") {
          if (method !== "POST") return json(res, 405, { error: "method_not_allowed" });
          if (!flagEnabled(flags, "sso_rbac")) return json(res, 403, { error: "feature_disabled", flag: "sso_rbac" });
          if (!policy) return json(res, 409, { error: "rbac_policy_not_configured" });
          const body = await readJsonBody(req);
          if (!body.ok) return json(res, body.status, { error: body.error });
          const raw = body.body as { subject?: unknown; permission?: unknown } | null;
          if (!raw || typeof raw.subject !== "string" || typeof raw.permission !== "string") {
            return json(res, 400, { error: "subject_and_permission_required" });
          }
          try {
            return json(res, 200, evaluatePermission(policy, raw.subject, raw.permission));
          } catch (error) {
            return json(res, 400, { error: "invalid_request", message: error instanceof Error ? error.message : "bad request" });
          }
        }
        if (url.pathname === "/api/v1/audit/manifests") {
          if (!flagEnabled(flags, "audit_archive")) return json(res, 403, { error: "feature_disabled", flag: "audit_archive" });
          if (method === "GET") return json(res, 200, { manifests: auditManifests });
          const body = await readJsonBody(req);
          if (!body.ok) return json(res, body.status, { error: body.error });
          const raw = body.body as { manifest?: unknown } | null;
          if (!raw || raw.manifest === undefined) return json(res, 400, { error: "manifest_required" });
          const verified = verifyAuditArchiveManifest(raw.manifest);
          if (!verified.ok) return json(res, 400, { error: "manifest_invalid", errors: verified.errors });
          auditManifests.push(raw.manifest);
          return json(res, 201, { stored: true, chainRoot: verified.recomputedChainRoot });
        }
        return json(res, 404, { error: "not_found" });
      } catch (error) {
        return json(res, 500, { error: "internal_error" });
      }
    })();
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, host, () => resolve());
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : (options.port ?? 0);
  return {
    server,
    url: `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port}`,
    port,
    workspaceId,
    state,
    flags,
    policy,
    meteringLedger,
    auditManifests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

/** Helper for tests/CLI: build a manifest and hand it to the stub. */
export function auditManifestForTest(input: {
  archiveId: string;
  workspaceId: string;
  generatedAt: string;
  retentionDays: number;
  entries: Array<{ kind: "receipt" | "human-review" | "team-sync" | "metering" | "benchmark"; id: string; bytes: number; recordedAt: string; sha256: string }>;
}) {
  return buildAuditArchiveManifest(input);
}
