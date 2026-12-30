import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  LocalObjectStore,
  MemoryObjectStore,
  ObjectLockError,
  ObjectStoreError,
  S3ObjectStore,
  amzDate,
  signS3Request,
} from "./object-store";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const sha = (v: Buffer | string) => createHash("sha256").update(v).digest("hex");

describe("MemoryObjectStore", () => {
  it("stores, lists, locks and requires SSE", async () => {
    const store = new MemoryObjectStore({ now: () => "2026-12-27T00:00:00.000Z" });
    const put = await store.put("dp-raw", "ws/a.json", "body", {
      contentType: "application/json",
      objectLock: { mode: "GOVERNANCE", retainUntil: "2027-12-27T00:00:00.000Z" },
    });
    expect(put.sse).toBe(true);
    expect(put.sseMode).toBe("AES256");
    expect(put.sha256).toBe(sha("body"));
    expect(put.locked).toBe(true);
    expect((await store.get("dp-raw", "ws/a.json"))?.body.toString()).toBe("body");
    expect(await store.head("dp-raw", "missing")).toBeNull();

    await expect(store.delete("dp-raw", "ws/a.json")).rejects.toBeInstanceOf(ObjectLockError);
    expect(await store.get("dp-raw", "ws/a.json")).not.toBeNull();
    expect(await store.delete("dp-raw", "ws/a.json", { bypassGovernance: true })).toBe(true);
    expect(await store.get("dp-raw", "ws/a.json")).toBeNull();
    expect(await store.list("dp-raw")).toEqual([]);

    const compat = new MemoryObjectStore({ requireSse: false });
    const unlocked = await compat.put("dp-curated", "x.jsonl", "x", { serverSideEncryption: "SSE-B2" });
    expect(unlocked.sseMode).toBe("SSE-B2");
    expect(compat.putKeys).toEqual(["dp-curated/x.jsonl"]);
  });

  it("rejects traversal keys and bad buckets", async () => {
    const store = new MemoryObjectStore();
    for (const key of ["../escape", "/abs", "a/../b", "a//b", "a\\b", "trailing/"]) {
      await expect(store.put("dp-raw", key, "x")).rejects.toBeInstanceOf(ObjectStoreError);
    }
    await expect(store.put("Bad_Bucket", "a.json", "x")).rejects.toBeInstanceOf(ObjectStoreError);
  });

  it("fault-injects retryable put failures", async () => {
    const store = new MemoryObjectStore();
    store.failNextPuts = 1;
    await expect(store.put("dp-raw", "a.json", "x")).rejects.toMatchObject({ status: 503, retryable: true });
    expect(store.objects.size).toBe(0);
    await expect(store.put("dp-raw", "a.json", "x")).resolves.toMatchObject({ key: "a.json" });
  });
});

describe("LocalObjectStore", () => {
  it("persists objects, metadata and object lock on disk", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dp-local-store-"));
    dirs.push(dir);
    let now = "2026-12-27T00:00:00.000Z";
    const store = new LocalObjectStore(dir, { now: () => now });
    await store.put("dp-raw", "ws/ep.json", "payload", {
      objectLock: { mode: "COMPLIANCE", retainUntil: "2027-01-01T00:00:00.000Z" },
      serverSideEncryption: "SSE-B2",
    });
    const head = await store.head("dp-raw", "ws/ep.json");
    expect(head?.locked).toBe(true);
    expect(head?.sseMode).toBe("SSE-B2");
    expect((await store.get("dp-raw", "ws/ep.json"))?.body.toString()).toBe("payload");
    expect((await store.list("dp-raw", "ws/")).map((o) => o.key)).toEqual(["ws/ep.json"]);
    await expect(store.delete("dp-raw", "ws/ep.json")).rejects.toBeInstanceOf(ObjectLockError);
    now = "2027-01-02T00:00:00.000Z";
    expect(await store.delete("dp-raw", "ws/ep.json")).toBe(true);
    expect(await store.head("dp-raw", "ws/ep.json")).toBeNull();
  });
});

describe("S3ObjectStore (Backblaze B2 S3-compatible)", () => {
  it("signs SigV4 requests and speaks put/get/head/list/delete", async () => {
    const objects = new Map<string, { body: Buffer; headers: Record<string, string | string[] | undefined> }>();
    const requests: Array<{ method: string; url: string; headers: IncomingMessage["headers"] }> = [];
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      requests.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers });
      const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
      const bucket = parts[0] ?? "";
      const key = parts.slice(1).join("/");
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      req.on("end", () => {
        const body = Buffer.concat(chunks);
        const id = `${bucket}/${key}`;
        if (req.method === "PUT") {
          objects.set(id, { body, headers: req.headers });
          res.writeHead(200, { etag: `"${sha(body).slice(0, 32)}"`, "x-amz-version-id": "v-fixture" });
          res.end();
          return;
        }
        if (req.method === "GET" && url.searchParams.get("list-type") === "2") {
          const prefix = url.searchParams.get("prefix") ?? "";
          const contents = [...objects.entries()]
            .filter(([name]) => name.startsWith(`${bucket}/`) && name.slice(bucket.length + 1).startsWith(prefix))
            .map(([name, value]) => `<Contents><Key>${name.slice(bucket.length + 1).replace(/&/g, "&amp;")}</Key><Size>${value.body.length}</Size></Contents>`)
            .join("");
          res.writeHead(200, { "content-type": "application/xml" });
          res.end(`<?xml version="1.0"?><ListBucketResult>${contents}</ListBucketResult>`);
          return;
        }
        const found = objects.get(id);
        if (!found) {
          res.writeHead(404);
          res.end();
          return;
        }
        if (req.method === "HEAD") {
          res.writeHead(200, {
            "content-length": String(found.body.length),
            etag: `"${sha(found.body).slice(0, 32)}"`,
            "x-amz-object-lock-mode": String(found.headers["x-amz-object-lock-mode"] ?? ""),
            "x-amz-object-lock-retain-until-date": String(found.headers["x-amz-object-lock-retain-until-date"] ?? ""),
          });
          res.end();
          return;
        }
        if (req.method === "GET") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(found.body);
          return;
        }
        if (req.method === "DELETE") {
          objects.delete(id);
          res.writeHead(204);
          res.end();
          return;
        }
        res.writeHead(405);
        res.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    try {
      const store = new S3ObjectStore({
        endpoint: `http://127.0.0.1:${address.port}`,
        region: "us-west-004",
        accessKeyId: "fixture-key-id",
        secretAccessKey: "fixture-secret-key",
        sseHeader: true,
        now: () => new Date("2026-12-27T00:00:00.000Z"),
      });
      const body = '{"hello":"b2"}';
      const put = await store.put("dp-raw", "episodes/ws/proj/ep_1.json", body, {
        contentType: "application/json",
        objectLock: { mode: "GOVERNANCE", retainUntil: "2027-12-27T00:00:00.000Z" },
        serverSideEncryption: "AES256",
        metadata: { "episode-id": "ep_1" },
      });
      expect(put.sha256).toBe(sha(body));
      expect(put.versionId).toBe("v-fixture");
      expect(put.locked).toBe(true);
      // Version host is 127.0.0.1:port, so URL host may be local; still check AWS4 headers.
      const putReq = requests[0]!;
      expect(putReq.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=fixture-key-id\/20261227\/us-west-004\/s3\/aws4_request, SignedHeaders=/);
      expect(putReq.headers["x-amz-date"]).toBe("20261227T000000Z");
      expect(putReq.headers["x-amz-content-sha256"]).toBe(sha(body));
      expect(putReq.headers["x-amz-object-lock-mode"]).toBe("GOVERNANCE");
      expect(putReq.headers["x-amz-object-lock-retain-until-date"]).toBe("2027-12-27T00:00:00.000Z");
      expect(putReq.headers["x-amz-server-side-encryption"]).toBe("AES256");
      expect(putReq.headers["x-amz-meta-episode-id"]).toBe("ep_1");

      const got = await store.get("dp-raw", "episodes/ws/proj/ep_1.json");
      expect(got?.body.toString()).toBe(body);
      const head = await store.head("dp-raw", "episodes/ws/proj/ep_1.json");
      expect(head?.bytes).toBe(Buffer.byteLength(body));
      expect(head?.locked).toBe(true);
      expect(await store.head("dp-raw", "missing.json")).toBeNull();
      const listed = await store.list("dp-raw", "episodes/ws/");
      expect(listed).toEqual([{ bucket: "dp-raw", key: "episodes/ws/proj/ep_1.json", bytes: Buffer.byteLength(body) }]);
      expect(await store.delete("dp-raw", "episodes/ws/proj/ep_1.json")).toBe(true);
      expect(await store.get("dp-raw", "episodes/ws/proj/ep_1.json")).toBeNull();
      expect(await store.delete("dp-raw", "episodes/ws/proj/ep_1.json")).toBe(false);

      // SSE-B2 default: no SSE header when sseHeader is false.
      const noHeaderStore = new S3ObjectStore({
        endpoint: `http://127.0.0.1:${address.port}`,
        region: "us-west-004",
        accessKeyId: "fixture-key-id",
        secretAccessKey: "fixture-secret-key",
        sseHeader: false,
        now: () => new Date("2026-12-27T00:00:00.000Z"),
      });
      await noHeaderStore.put("dp-curated", "x.jsonl", "x");
      expect(requests.at(-1)!.headers["x-amz-server-side-encryption"]).toBeUndefined();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("builds deterministic SigV4 headers and date stamps", () => {
    const date = new Date("2013-05-24T00:00:00.000Z");
    expect(amzDate(date)).toEqual({ long: "20130524T000000Z", short: "20130524" });
    const signed = signS3Request({
      method: "GET",
      endpoint: "https://s3.us-west-004.backblazeb2.com",
      bucket: "dp-curated",
      key: "dataset/part 1.jsonl",
      query: { "list-type": "2", prefix: "dataset/" },
      region: "us-west-004",
      accessKeyId: "AKIDFIXTURE",
      secretAccessKey: "SECRETFIXTURE",
      now: date,
    });
    expect(signed.url).toBe("https://s3.us-west-004.backblazeb2.com/dp-curated/dataset/part%201.jsonl?list-type=2&prefix=dataset%2F");
    expect(signed.headers["x-amz-date"]).toBe("20130524T000000Z");
    expect(signed.headers["x-amz-content-sha256"]).toBe(sha(""));
    expect(signed.headers.authorization).toContain("SignedHeaders=host;x-amz-content-sha256;x-amz-date");
    expect(signed.headers.authorization).toMatch(/Signature=[a-f0-9]{64}$/);
  });

  it("maps HTTP failures to retryable ObjectStoreError", async () => {
    const server = createServer((_req, res) => {
      res.writeHead(503);
      res.end("slow down");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    try {
      const store = new S3ObjectStore({
        endpoint: `http://127.0.0.1:${address.port}`,
        region: "us-west-004",
        accessKeyId: "fixture-key-id",
        secretAccessKey: "fixture-secret-key",
        sseHeader: false,
      });
      await expect(store.list("dp-raw")).rejects.toMatchObject({ status: 503, retryable: true });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
