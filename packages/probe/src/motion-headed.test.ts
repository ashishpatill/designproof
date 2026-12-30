import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runMotionQa } from "./index";

const FIXTURES = path.resolve(process.cwd(), "fixtures/v2");
const HAS_DISPLAY =
  process.platform === "darwin" ||
  process.platform === "win32" ||
  Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);

async function serve(rootDir: string): Promise<{ url: string; close: () => Promise<void> }> {
  const root = path.resolve(rootDir);
  const server = createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url ?? "/", "http://fixture.local").pathname);
    let target = path.resolve(root, pathname.replace(/^\/+/, ""));
    if (target !== root && !target.startsWith(root + path.sep)) {
      res.writeHead(403);
      res.end("forbidden");
      return;
    }
    if (existsSync(target) && statSync(target).isDirectory()) target = path.join(target, "index.html");
    if (!existsSync(target) || !statSync(target).isFile()) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    const mime: Record<string, string> = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
    };
    res.writeHead(200, { "content-type": mime[path.extname(target)] ?? "application/octet-stream", "cache-control": "no-store" });
    createReadStream(target).pipe(res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("server did not bind");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe("motion QA headed DPR-2 lane (requires DISPLAY or xvfb-run)", () => {
  it.skipIf(!HAS_DISPLAY)(
    "certifies the clean motion fixture with p95 frames, long tasks, INP proxy and reduced-motion",
    async () => {
      const server = await serve(path.join(FIXTURES, "motion-clean"));
      const outDir = mkdtempSync(path.join(tmpdir(), "dp-motion-"));
      try {
        const result = await runMotionQa({ baseUrl: server.url, headed: true, outDir, sampleMs: 1200 });
        expect(result.environment.headed).toBe(true);
        expect(result.environment.deviceScaleFactor).toBe(2);
        expect(result.environment.production).toBe(true);
        expect(result.measurements.frames).toBeGreaterThan(20);
        expect(result.measurements.p95FrameDeltaMs).not.toBeNull();
        expect(result.measurements.longTasks).toBe(0);
        expect(result.measurements.inpMs).not.toBeNull();
        expect(result.measurements.inpMeasurement).toContain("lab proxy");
        expect(result.measurements.reducedMotion).toBe("respected");
        expect(result.gates.frames).toBe("PASS");
        expect(result.gates.longTasks).toBe("PASS");
        expect(result.gates.inp).toBe("PASS");
        expect(result.gates.reducedMotion).toBe("PASS");
        expect(result.gates.production).toBe("PASS");
        expect(result.status).toBe("PASS");
        expect(result.artifacts.some((artifact) => artifact.id === "motion-final")).toBe(true);
      } finally {
        await server.close();
        rmSync(outDir, { recursive: true, force: true });
      }
    },
    120000,
  );

  it.skipIf(!HAS_DISPLAY)(
    "fails the broken motion fixture on reduced-motion gate",
    async () => {
      const server = await serve(path.join(FIXTURES, "motion-broken"));
      try {
        const result = await runMotionQa({ baseUrl: server.url, headed: true, sampleMs: 800 });
        expect(result.environment.production).toBe(true);
        expect(result.gates.reducedMotion).toBe("FAIL");
        expect(result.measurements.reducedMotion).toBe("ignored");
        expect(result.status).toBe("FAIL");
      } finally {
        await server.close();
      }
    },
    120000,
  );
});
