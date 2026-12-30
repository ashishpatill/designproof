import {
  DEFAULT_BUCKETS,
  S3ObjectStore,
  type FoundryBuckets,
  type ServerSideEncryption,
} from "./object-store.js";

/**
 * Backblaze B2 S3-compatible configuration from runtime env.
 *
 * Required env (no defaults, never committed):
 *   B2_ENDPOINT or B2_REGION             (e.g. us-west-004 → s3.us-west-004.backblazeb2.com)
 *   B2_APPLICATION_KEY_ID                (least-privilege application key id)
 *   B2_APPLICATION_KEY                   (application key; injected by secret store)
 * Optional:
 *   B2_BUCKET_RAW / B2_BUCKET_ARTIFACTS / B2_BUCKET_CURATED  (defaults dp-raw/dp-artifacts/dp-curated)
 *   B2_RAW_RETENTION_DAYS                (default 365; Object Lock window on dp-raw)
 *   B2_SSE                               (SSE-B2 default; AES256 adds x-amz-server-side-encryption)
 *   DESIGNPROOF_B2_* mirrors the same names (preferred prefix when both are set)
 *
 * Secrets never appear in reports, errors, fixtures or git. `describeB2Settings`
 * only exposes non-secret coordinates.
 */

export interface B2Settings {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  buckets: FoundryBuckets;
  rawRetentionDays: number;
  sseMode: ServerSideEncryption;
  sseHeader: boolean;
}

export type ResolvedB2Config =
  | { ok: true; settings: B2Settings }
  | { ok: false; missing: string[]; notes: string[] };

function pick(env: Record<string, string | undefined>, suffix: string, fallback?: string): string | undefined {
  const prefixed = env[`DESIGNPROOF_${suffix}`];
  if (prefixed && prefixed.trim()) return prefixed.trim();
  const plain = env[suffix];
  if (plain && plain.trim()) return plain.trim();
  return fallback;
}

function regionFromEndpoint(endpoint: string): string | null {
  const match = /s3\.([a-z0-9-]+)\.backblazeb2\.com/i.exec(endpoint);
  return match ? match[1]! : null;
}

export function resolveB2Config(env: Record<string, string | undefined> = process.env): ResolvedB2Config {
  const missing: string[] = [];
  const notes: string[] = [];
  const keyId = pick(env, "B2_APPLICATION_KEY_ID");
  const appKey = pick(env, "B2_APPLICATION_KEY");
  const rawEndpoint = pick(env, "B2_ENDPOINT");
  const rawRegion = pick(env, "B2_REGION");
  if (!keyId) missing.push("B2_APPLICATION_KEY_ID");
  if (!appKey) missing.push("B2_APPLICATION_KEY");
  if (!rawEndpoint && !rawRegion) missing.push("B2_ENDPOINT (or B2_REGION)");
  if (missing.length > 0) {
    notes.push("Set least-privilege B2 application key env vars at runtime; never commit them.");
    notes.push("Bucket layout: dp-raw (Object Lock + SSE), dp-artifacts (SSE), dp-curated (SSE).");
    return { ok: false, missing, notes };
  }
  const region = rawRegion ?? (rawEndpoint ? regionFromEndpoint(rawEndpoint) : null);
  if (!region) {
    return {
      ok: false,
      missing: ["B2_REGION"],
      notes: ["B2_ENDPOINT must be a Backblaze S3 endpoint (s3.<region>.backblazeb2.com) or B2_REGION must be set."],
    };
  }
  const endpoint = rawEndpoint ?? `https://s3.${region}.backblazeb2.com`;
  if (!/^https:\/\//.test(endpoint)) {
    return { ok: false, missing: [], notes: ["B2_ENDPOINT must use https://."] };
  }
  const retentionRaw = pick(env, "B2_RAW_RETENTION_DAYS", "365")!;
  const retentionDays = Number(retentionRaw);
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 36500) {
    return { ok: false, missing: [], notes: [`B2_RAW_RETENTION_DAYS must be an integer 1..36500, got ${retentionRaw}`] };
  }
  const sseRaw = (pick(env, "B2_SSE", "SSE-B2") ?? "SSE-B2").toUpperCase();
  const sseMode: ServerSideEncryption = sseRaw === "AES256" ? "AES256" : "SSE-B2";
  return {
    ok: true,
    settings: {
      endpoint,
      region,
      accessKeyId: keyId!,
      secretAccessKey: appKey!,
      buckets: {
        raw: pick(env, "B2_BUCKET_RAW", DEFAULT_BUCKETS.raw)!,
        artifacts: pick(env, "B2_BUCKET_ARTIFACTS", DEFAULT_BUCKETS.artifacts)!,
        curated: pick(env, "B2_BUCKET_CURATED", DEFAULT_BUCKETS.curated)!,
      },
      rawRetentionDays: retentionDays,
      sseMode,
      // B2 encrypts all objects at rest (SSE-B2) without a request header. Only
      // send the S3 SSE header when AES256 is explicitly configured.
      sseHeader: sseMode === "AES256",
    },
  };
}

export function describeB2Settings(settings: B2Settings): Record<string, unknown> {
  return {
    endpoint: settings.endpoint,
    region: settings.region,
    buckets: settings.buckets,
    rawRetentionDays: settings.rawRetentionDays,
    sseMode: settings.sseMode,
    sseHeader: settings.sseHeader,
    credentials: "present (not displayed)",
  };
}

export interface B2Backend {
  store: S3ObjectStore;
  buckets: FoundryBuckets;
  settings: B2Settings;
}

export function createB2Backend(settings: B2Settings, options: { fetchImpl?: typeof fetch; now?: () => Date } = {}): B2Backend {
  const store = new S3ObjectStore({
    endpoint: settings.endpoint,
    region: settings.region,
    accessKeyId: settings.accessKeyId,
    secretAccessKey: settings.secretAccessKey,
    sseHeader: settings.sseHeader,
    fetchImpl: options.fetchImpl,
    now: options.now,
  });
  return { store, buckets: settings.buckets, settings };
}

/** Non-destructive credential/permission check (LIST on a sentinel prefix). */
export async function verifyB2Access(backend: B2Backend): Promise<{ ok: boolean; checkedAt: string; detail: string }> {
  const checkedAt = new Date().toISOString();
  try {
    await backend.store.list(backend.buckets.raw, "__designproof_healthcheck__/");
    return { ok: true, checkedAt, detail: "LIST on dp-raw sentinel prefix succeeded" };
  } catch (error) {
    return {
      ok: false,
      checkedAt,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}
