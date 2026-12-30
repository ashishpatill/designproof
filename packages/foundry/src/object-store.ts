import { createHash, createHmac } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/**
 * Object-store adapter for the Design Data Foundry.
 *
 * One narrow interface (`ObjectStore`) has three implementations:
 *  - MemoryObjectStore: deterministic test double with fault injection;
 *  - LocalObjectStore: filesystem fixture that simulates object lock + SSE;
 *  - S3ObjectStore: Backblaze B2 S3-compatible REST client with AWS SigV4,
 *    Object Lock headers and configurable server-side encryption.
 *
 * No credentials are stored in the repo; the B2 config is built from env at
 * runtime (see `b2.ts`). Network calls only happen when a real S3 store is
 * constructed; unit tests use a local HTTP server to validate request shape.
 */

export const DEFAULT_BUCKETS = {
  raw: "dp-raw",
  artifacts: "dp-artifacts",
  curated: "dp-curated",
} as const;

export interface FoundryBuckets {
  raw: string;
  artifacts: string;
  curated: string;
}

export type ServerSideEncryption = "AES256" | "SSE-B2";

export interface ObjectLockOptions {
  mode: "GOVERNANCE" | "COMPLIANCE";
  /** ISO timestamp; object cannot be deleted before this date. */
  retainUntil: string;
}

export interface PutOptions {
  contentType?: string;
  objectLock?: ObjectLockOptions;
  serverSideEncryption?: ServerSideEncryption;
  metadata?: Record<string, string>;
}

export interface PutResult {
  bucket: string;
  key: string;
  bytes: number;
  sha256: string;
  etag: string;
  sse: boolean;
  sseMode: ServerSideEncryption | "none";
  locked: boolean;
  objectLock?: ObjectLockOptions;
  versionId?: string;
}

export interface StoredObject extends PutResult {
  body: Buffer;
  contentType?: string;
}

export interface ListedObject {
  bucket: string;
  key: string;
  bytes: number;
}

export interface ObjectStore {
  kind: "memory" | "local" | "s3";
  put(bucket: string, key: string, body: Buffer | string, options?: PutOptions): Promise<PutResult>;
  get(bucket: string, key: string): Promise<StoredObject | null>;
  head(bucket: string, key: string): Promise<PutResult | null>;
  delete(bucket: string, key: string, options?: { bypassGovernance?: boolean }): Promise<boolean>;
  list(bucket: string, prefix?: string): Promise<ListedObject[]>;
}

export class ObjectStoreError extends Error {
  readonly status: number;
  readonly retryable: boolean;
  constructor(message: string, status = 0, retryable = false) {
    super(message);
    this.name = "ObjectStoreError";
    this.status = status;
    this.retryable = retryable;
  }
}

export class ObjectLockError extends ObjectStoreError {
  constructor(message: string) {
    super(message, 403, false);
    this.name = "ObjectLockError";
  }
}

export function assertSafeKey(key: string): void {
  if (!key || key.startsWith("/") || key.endsWith("/") || key.includes("\\")) {
    throw new ObjectStoreError(`invalid object key: ${JSON.stringify(key)}`);
  }
  const parts = key.split("/");
  if (parts.some((part) => part.length === 0 || part === "." || part === "..")) {
    throw new ObjectStoreError(`invalid object key segments: ${JSON.stringify(key)}`);
  }
}

export function assertSafeBucket(bucket: string): void {
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) {
    throw new ObjectStoreError(`invalid bucket name: ${JSON.stringify(bucket)}`);
  }
}

function sha256(body: Buffer | string): string {
  return createHash("sha256").update(body).digest("hex");
}

function toBuffer(body: Buffer | string): Buffer {
  return typeof body === "string" ? Buffer.from(body, "utf8") : Buffer.from(body);
}

function isLocked(lock: ObjectLockOptions | undefined, nowIso: string, bypassGovernance: boolean): boolean {
  if (!lock) return false;
  if (Date.parse(lock.retainUntil) <= Date.parse(nowIso)) return false;
  if (bypassGovernance && lock.mode === "GOVERNANCE") return false;
  return true;
}

// ── In-memory test double ───────────────────────────────────────────────────

export class MemoryObjectStore implements ObjectStore {
  readonly kind = "memory" as const;
  readonly objects = new Map<string, StoredObject>();
  readonly putKeys: string[] = [];
  readonly deleteKeys: string[] = [];
  /** When > 0, the next N puts throw a retryable 503 (fault injection). */
  failNextPuts = 0;
  /** Optional SDK mode: reject any put without SSE (default true for foundry). */
  requireSse = true;
  now: () => string;

  constructor(options: { now?: () => string; requireSse?: boolean } = {}) {
    this.now = options.now ?? (() => new Date().toISOString());
    this.requireSse = options.requireSse ?? true;
  }

  private id(bucket: string, key: string): string {
    return `${bucket}/${key}`;
  }

  async put(bucket: string, key: string, body: Buffer | string, options: PutOptions = {}): Promise<PutResult> {
    assertSafeBucket(bucket);
    assertSafeKey(key);
    if (this.failNextPuts > 0) {
      this.failNextPuts -= 1;
      throw new ObjectStoreError("simulated transient put failure", 503, true);
    }
    const sseMode = options.serverSideEncryption ?? "AES256";
    if (this.requireSse && sseMode !== "AES256" && sseMode !== "SSE-B2") {
      throw new ObjectStoreError("server-side encryption is required", 400);
    }
    const buf = toBuffer(body);
    const result: PutResult = {
      bucket,
      key,
      bytes: buf.length,
      sha256: sha256(buf),
      etag: sha256(buf).slice(0, 32),
      sse: true,
      sseMode,
      locked: Boolean(options.objectLock),
      objectLock: options.objectLock,
      versionId: `v-${sha256(buf).slice(0, 12)}`,
    };
    this.objects.set(this.id(bucket, key), { ...result, body: buf, contentType: options.contentType });
    this.putKeys.push(`${bucket}/${key}`);
    return result;
  }

  async get(bucket: string, key: string): Promise<StoredObject | null> {
    assertSafeBucket(bucket);
    assertSafeKey(key);
    const found = this.objects.get(this.id(bucket, key));
    return found ? { ...found, body: Buffer.from(found.body) } : null;
  }

  async head(bucket: string, key: string): Promise<PutResult | null> {
    const found = await this.get(bucket, key);
    if (!found) return null;
    const { body: _body, contentType: _contentType, ...meta } = found;
    return meta;
  }

  async delete(bucket: string, key: string, options: { bypassGovernance?: boolean } = {}): Promise<boolean> {
    assertSafeBucket(bucket);
    assertSafeKey(key);
    const found = this.objects.get(this.id(bucket, key));
    if (!found) return false;
    if (isLocked(found.objectLock, this.now(), options.bypassGovernance ?? false)) {
      throw new ObjectLockError(`object ${bucket}/${key} is under object lock until ${found.objectLock?.retainUntil}`);
    }
    this.objects.delete(this.id(bucket, key));
    this.deleteKeys.push(`${bucket}/${key}`);
    return true;
  }

  async list(bucket: string, prefix = ""): Promise<ListedObject[]> {
    assertSafeBucket(bucket);
    return [...this.objects.values()]
      .filter((o) => o.bucket === bucket && o.key.startsWith(prefix))
      .map((o) => ({ bucket: o.bucket, key: o.key, bytes: o.bytes }))
      .sort((a, b) => a.key.localeCompare(b.key));
  }
}

// ── Filesystem fixture (simulates object lock + SSE) ────────────────────────

export class LocalObjectStore implements ObjectStore {
  readonly kind = "local" as const;
  readonly root: string;
  now: () => string;
  requireSse: boolean;

  constructor(root: string, options: { now?: () => string; requireSse?: boolean } = {}) {
    this.root = resolve(root);
    this.now = options.now ?? (() => new Date().toISOString());
    this.requireSse = options.requireSse ?? true;
  }

  private objectPath(bucket: string, key: string): string {
    return join(this.root, bucket, ...key.split("/"));
  }

  private metaPath(bucket: string, key: string): string {
    return join(this.root, ".meta", bucket, `${key}.json`);
  }

  async put(bucket: string, key: string, body: Buffer | string, options: PutOptions = {}): Promise<PutResult> {
    assertSafeBucket(bucket);
    assertSafeKey(key);
    const sseMode = options.serverSideEncryption ?? "AES256";
    if (this.requireSse && sseMode !== "AES256" && sseMode !== "SSE-B2") {
      throw new ObjectStoreError("server-side encryption is required", 400);
    }
    const buf = toBuffer(body);
    const file = this.objectPath(bucket, key);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, buf);
    const result: PutResult = {
      bucket,
      key,
      bytes: buf.length,
      sha256: sha256(buf),
      etag: sha256(buf).slice(0, 32),
      sse: true,
      sseMode,
      locked: Boolean(options.objectLock),
      objectLock: options.objectLock,
      versionId: `v-${sha256(buf).slice(0, 12)}`,
    };
    const metaFile = this.metaPath(bucket, key);
    mkdirSync(dirname(metaFile), { recursive: true });
    writeFileSync(metaFile, JSON.stringify({ ...result, contentType: options.contentType }, null, 2));
    return result;
  }

  async head(bucket: string, key: string): Promise<PutResult | null> {
    assertSafeBucket(bucket);
    assertSafeKey(key);
    const metaFile = this.metaPath(bucket, key);
    const file = this.objectPath(bucket, key);
    if (!existsSync(metaFile) || !existsSync(file)) return null;
    return JSON.parse(readFileSync(metaFile, "utf8")) as PutResult;
  }

  async get(bucket: string, key: string): Promise<StoredObject | null> {
    const meta = await this.head(bucket, key);
    if (!meta) return null;
    const body = readFileSync(this.objectPath(bucket, key));
    return { ...meta, body, bytes: body.length };
  }

  async delete(bucket: string, key: string, options: { bypassGovernance?: boolean } = {}): Promise<boolean> {
    const meta = await this.head(bucket, key);
    if (!meta) return false;
    if (isLocked(meta.objectLock, this.now(), options.bypassGovernance ?? false)) {
      throw new ObjectLockError(`object ${bucket}/${key} is under object lock until ${meta.objectLock?.retainUntil}`);
    }
    rmSync(this.objectPath(bucket, key), { force: true });
    rmSync(this.metaPath(bucket, key), { force: true });
    return true;
  }

  async list(bucket: string, prefix = ""): Promise<ListedObject[]> {
    assertSafeBucket(bucket);
    const base = join(this.root, bucket);
    if (!existsSync(base)) return [];
    const out: ListedObject[] = [];
    const walk = (dir: string, rel: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        const nextRel = rel ? `${rel}/${entry}` : entry;
        if (statSync(full).isDirectory()) walk(full, nextRel);
        else if (nextRel.startsWith(prefix)) out.push({ bucket, key: nextRel, bytes: statSync(full).size });
      }
    };
    walk(base, "");
    return out.sort((a, b) => a.key.localeCompare(b.key));
  }
}

// ── AWS SigV4 for S3-compatible endpoints ───────────────────────────────────

export interface S3StoreConfig {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  /** Send `x-amz-server-side-encryption: AES256` on put when true. */
  sseHeader: boolean;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

export interface SignedRequestInput {
  method: "GET" | "HEAD" | "PUT" | "DELETE";
  endpoint: string;
  bucket: string;
  key?: string;
  query?: Record<string, string>;
  body?: Buffer;
  headers?: Record<string, string>;
  region: string;
  service?: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  now: Date;
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

function awsEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function encodeS3Path(key: string): string {
  return key.split("/").map((part) => awsEncode(part)).join("/");
}

export function amzDate(date: Date): { long: string; short: string } {
  const iso = date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  return { long: iso, short: iso.slice(0, 8) };
}

export function signS3Request(input: SignedRequestInput): { url: string; headers: Record<string, string> } {
  const url = new URL(input.endpoint);
  const basePath = url.pathname.replace(/\/+$/, "");
  const keyPath = input.key ? `/${encodeS3Path(input.key)}` : "";
  const canonicalUri = `${basePath}/${awsEncode(input.bucket)}${keyPath}`;
  const queryEntries = Object.entries(input.query ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const canonicalQuery = queryEntries.map(([k, v]) => `${awsEncode(k)}=${awsEncode(v)}`).join("&");
  const { long, short } = amzDate(input.now);
  const body = input.body ?? Buffer.alloc(0);
  const payloadHash = sha256(body);
  const host = url.host;
  const headers: Record<string, string> = {
    ...(input.headers ?? {}),
    host,
    "x-amz-date": long,
    "x-amz-content-sha256": payloadHash,
  };
  if (input.sessionToken) headers["x-amz-security-token"] = input.sessionToken;
  const normalized = Object.entries(headers)
    .map(([k, v]) => [k.toLowerCase(), v.trim().replace(/\s+/g, " ")] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const signedHeaders = normalized.map(([k]) => k).join(";");
  const canonicalHeaders = normalized.map(([k, v]) => `${k}:${v}\n`).join("");
  const service = input.service ?? "s3";
  const canonicalRequest = [
    input.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const credentialScope = `${short}/${input.region}/${service}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", long, credentialScope, sha256(canonicalRequest)].join("\n");
  const kDate = hmac(`AWS4${input.secretAccessKey}`, short);
  const kRegion = hmac(kDate, input.region);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");
  const authorization = `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const finalHeaders: Record<string, string> = {};
  for (const [k, v] of normalized) finalHeaders[k] = v;
  delete finalHeaders.host;
  finalHeaders.authorization = authorization;
  const fullUrl = `${url.origin}${canonicalUri}${canonicalQuery ? `?${canonicalQuery}` : ""}`;
  return { url: fullUrl, headers: finalHeaders };
}

function xmlValue(xml: string, tag: string): string | null {
  const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml);
  return match ? match[1]! : null;
}

function xmlUnescape(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

/**
 * Minimal S3-compatible client for Backblaze B2. Only the five operations the
 * foundry needs are implemented. Credentials come from config (runtime env).
 */
export class S3ObjectStore implements ObjectStore {
  readonly kind = "s3" as const;
  readonly config: S3StoreConfig;
  readonly endpoint: string;

  constructor(config: S3StoreConfig) {
    this.config = config;
    this.endpoint = config.endpoint.replace(/\/+$/, "");
  }

  private request(
    method: "GET" | "HEAD" | "PUT" | "DELETE",
    bucket: string,
    key?: string,
    options: { body?: Buffer; headers?: Record<string, string>; query?: Record<string, string> } = {},
  ): { url: string; headers: Record<string, string> } {
    assertSafeBucket(bucket);
    if (key !== undefined) assertSafeKey(key);
    const now = this.config.now ? this.config.now() : new Date();
    return signS3Request({
      method,
      endpoint: this.endpoint,
      bucket,
      key,
      query: options.query,
      body: options.body,
      headers: options.headers,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      sessionToken: this.config.sessionToken,
      now,
    });
  }

  private async send(
    method: "GET" | "HEAD" | "PUT" | "DELETE",
    bucket: string,
    key?: string,
    options: { body?: Buffer; headers?: Record<string, string>; query?: Record<string, string> } = {},
  ): Promise<Response> {
    const fetchImpl = this.config.fetchImpl ?? fetch;
    const signed = this.request(method, bucket, key, options);
    const init: RequestInit = { method, headers: signed.headers };
    if (options.body) init.body = new Uint8Array(options.body);
    return fetchImpl(signed.url, init);
  }

  private async fail(response: Response, what: string): Promise<never> {
    const text = await response.text().catch(() => "");
    throw new ObjectStoreError(
      `${what} failed with HTTP ${response.status}${text ? `: ${text.slice(0, 200)}` : ""}`,
      response.status,
      response.status >= 500 || response.status === 429,
    );
  }

  async put(bucket: string, key: string, body: Buffer | string, options: PutOptions = {}): Promise<PutResult> {
    const buf = toBuffer(body);
    const headers: Record<string, string> = {};
    if (options.contentType) headers["content-type"] = options.contentType;
    const sseMode = options.serverSideEncryption ?? (this.config.sseHeader ? "AES256" : "SSE-B2");
    if (this.config.sseHeader) headers["x-amz-server-side-encryption"] = sseMode === "SSE-B2" ? "AES256" : sseMode;
    if (options.objectLock) {
      headers["x-amz-object-lock-mode"] = options.objectLock.mode;
      headers["x-amz-object-lock-retain-until-date"] = options.objectLock.retainUntil;
    }
    for (const [metaKey, value] of Object.entries(options.metadata ?? {})) {
      headers[`x-amz-meta-${metaKey.toLowerCase()}`] = value;
    }
    const response = await this.send("PUT", bucket, key, { body: buf, headers });
    if (!response.ok) await this.fail(response, `PUT ${bucket}/${key}`);
    const result: PutResult = {
      bucket,
      key,
      bytes: buf.length,
      sha256: sha256(buf),
      etag: (response.headers.get("etag") ?? sha256(buf).slice(0, 32)).replace(/"/g, ""),
      sse: true,
      sseMode,
      locked: Boolean(options.objectLock),
      objectLock: options.objectLock,
      versionId: response.headers.get("x-amz-version-id") ?? undefined,
    };
    return result;
  }

  async get(bucket: string, key: string): Promise<StoredObject | null> {
    const response = await this.send("GET", bucket, key);
    if (response.status === 404) return null;
    if (!response.ok) await this.fail(response, `GET ${bucket}/${key}`);
    const body = Buffer.from(await response.arrayBuffer());
    const meta = await this.head(bucket, key);
    if (!meta) throw new ObjectStoreError(`HEAD after GET ${bucket}/${key} returned no metadata`, 500, true);
    return { ...meta, body, contentType: response.headers.get("content-type") ?? undefined };
  }

  async head(bucket: string, key: string): Promise<PutResult | null> {
    const response = await this.send("HEAD", bucket, key);
    if (response.status === 404) return null;
    if (!response.ok) await this.fail(response, `HEAD ${bucket}/${key}`);
    const lockMode = response.headers.get("x-amz-object-lock-mode");
    const lockUntil = response.headers.get("x-amz-object-lock-retain-until-date");
    return {
      bucket,
      key,
      bytes: Number(response.headers.get("content-length") ?? 0),
      sha256: "",
      etag: (response.headers.get("etag") ?? "").replace(/"/g, ""),
      sse: true,
      sseMode: response.headers.get("x-amz-server-side-encryption") ? "AES256" : "SSE-B2",
      locked: Boolean(lockMode && lockUntil),
      objectLock: lockMode && lockUntil ? { mode: lockMode as "GOVERNANCE" | "COMPLIANCE", retainUntil: lockUntil } : undefined,
      versionId: response.headers.get("x-amz-version-id") ?? undefined,
    };
  }

  async delete(bucket: string, key: string, options: { bypassGovernance?: boolean } = {}): Promise<boolean> {
    const headers: Record<string, string> = {};
    if (options.bypassGovernance) headers["x-amz-bypass-governance-retention"] = "true";
    const response = await this.send("DELETE", bucket, key, { headers });
    if (response.status === 404) return false;
    if (!response.ok) await this.fail(response, `DELETE ${bucket}/${key}`);
    return true;
  }

  async list(bucket: string, prefix = ""): Promise<ListedObject[]> {
    const response = await this.send("GET", bucket, undefined, {
      query: { "list-type": "2", prefix, "max-keys": "1000" },
    });
    if (!response.ok) await this.fail(response, `LIST ${bucket}`);
    const xml = await response.text();
    const out: ListedObject[] = [];
    const contents = xml.match(/<Contents>[\s\S]*?<\/Contents>/g) ?? [];
    for (const block of contents) {
      const key = xmlValue(block, "Key");
      const size = xmlValue(block, "Size");
      if (key && size !== null) out.push({ bucket, key: xmlUnescape(key), bytes: Number(size) });
    }
    return out.sort((a, b) => a.key.localeCompare(b.key));
  }
}
