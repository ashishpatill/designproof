import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MotionQaReport, ParityReport, StateMatrixReport } from "@designproof/schema";
import {
  aggregateStateRules,
  evaluateParity,
  loadParityFixture,
  runMotionQa,
  runStateMatrix,
} from "./index";

const FIXTURES = path.resolve(process.cwd(), "fixtures/v2");

async function serve(rootDir: string): Promise<{ url: string; close: () => Promise<void> }> {
  const root = path.resolve(rootDir);
  const server = createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url ?? "/", "http://fixture.local").pathname);
    let target = path.resolve(root, pathname.replace(/^\/+/, ""));
    if (!target.startsWith(root)) {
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
    const ext = path.extname(target);
    const mime: Record<string, string> = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".json": "application/json; charset=utf-8",
      ".png": "image/png",
    };
    res.writeHead(200, { "content-type": mime[ext] ?? "application/octet-stream", "cache-control": "no-store" });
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

describe("state matrix harness (DP-STATE)", () => {
  it("aggregates state rule outcomes deterministically", () => {
    const rules = aggregateStateRules([
      { ruleId: "DP-STATE-002", status: "FAIL", details: [{ locator: "a" }, { locator: "b" }] },
      { ruleId: "DP-STATE-003", status: "PASS", details: [] },
    ]);
    expect(rules.find((rule) => rule.ruleId === "DP-STATE-002")?.instances).toBe(2);
    expect(rules.find((rule) => rule.ruleId === "DP-STATE-003")?.status).toBe("PASS");
    expect(rules.find((rule) => rule.ruleId === "DP-STATE-006")?.status).toBe("SKIPPED_UNVERIFIED");
  });

  it("clean fixture passes state probes; broken fixture fails with >=2 instances", async () => {
    const clean = await serve(path.join(FIXTURES, "state-clean"));
    let cleanResult;
    try {
      cleanResult = await runStateMatrix({
        baseUrl: clean.url,
        routes: ["/"],
        roles: ["guest"],
        environments: ["desktop-1280", "mobile-360", "reflow-320", "dark", "light"],
      });
    } finally {
      await clean.close();
    }
    expect(cleanResult.production).toBe(true);
    expect(cleanResult.status).toBe("PASS");
    expect(StateMatrixReport.parse(cleanResult).status).toBe("PASS");
    expect(cleanResult.coverage.missing.routes).toEqual([]);
    expect(cleanResult.coverage.missing.states).toEqual([]);
    for (const rule of cleanResult.rules) expect(rule.status).toBe("PASS");

    const broken = await serve(path.join(FIXTURES, "state-broken"));
    let brokenResult;
    try {
      brokenResult = await runStateMatrix({
        baseUrl: broken.url,
        routes: ["/"],
        roles: ["guest"],
        environments: ["desktop-1280", "reflow-320", "dark", "light"],
      });
    } finally {
      await broken.close();
    }
    expect(brokenResult.status).toBe("FAIL");
    for (const rule of brokenResult.rules) {
      expect(rule.status).toBe("FAIL");
      expect(rule.instances).toBeGreaterThanOrEqual(2);
    }
    expect(brokenResult.coverage.totals.cells).toBeGreaterThan(0);
  }, 120000);

  it("reports coverage gaps honestly when roles/states are not testable", async () => {
    const server = await serve(path.join(FIXTURES, "state-clean"));
    try {
      const result = await runStateMatrix({
        baseUrl: server.url,
        routes: ["/", "/missing-route"],
        roles: ["guest"],
        states: ["validation"],
        environments: ["desktop-1280"],
      });
      expect(result.coverage.missing.routes).toContain("/missing-route");
      expect(result.status).not.toBe("PASS");
      expect(result.gaps.length).toBeGreaterThan(0);
    } finally {
      await server.close();
    }
  }, 60000);
});

describe("mockup parity beta (DP-PARITY)", () => {
  it("exact fixture passes with zero actions", () => {
    const result = evaluateParity(loadParityFixture(path.join(FIXTURES, "parity-exact")));
    expect(result.status).toBe("PASS");
    expect(ParityReport.parse(result).status).toBe("PASS");
    expect(result.actions).toHaveLength(0);
    expect(result.inputs).toEqual({ goalPng: true, livePng: true, computedCss: true, regionGeometry: true });
    expect(result.accuracyLimits.length).toBeGreaterThan(3);
  });

  it("colour fixture reports DP-PARITY-001 with >=2 colour actions", () => {
    const result = evaluateParity(loadParityFixture(path.join(FIXTURES, "parity-color")));
    expect(result.status).toBe("FAIL");
    const colorRule = result.rules.find((rule) => rule.ruleId === "DP-PARITY-001")!;
    expect(colorRule.status).toBe("FAIL");
    expect(colorRule.instances).toBeGreaterThanOrEqual(2);
    expect(result.actions.filter((action) => action.property === "color").length).toBeGreaterThanOrEqual(2);
    expect(result.findings.some((finding) => finding.ruleId === "DP-PARITY-001")).toBe(true);
  });

  it("spacing fixture reports DP-PARITY-002 with property-level spacing actions", () => {
    const result = evaluateParity(loadParityFixture(path.join(FIXTURES, "parity-spacing")));
    expect(result.status).toBe("FAIL");
    const spacingRule = result.rules.find((rule) => rule.ruleId === "DP-PARITY-002")!;
    expect(spacingRule.status).toBe("FAIL");
    expect(spacingRule.instances).toBeGreaterThanOrEqual(2);
    expect(result.actions.every((action) => action.property === "spacing")).toBe(true);
    expect(result.rules.find((rule) => rule.ruleId === "DP-PARITY-001")?.status).toBe("PASS");
  });

  it("missing inputs return PROVISIONAL and never PASS", () => {
    const inputs = loadParityFixture(path.join(FIXTURES, "parity-exact"));
    const result = evaluateParity({ ...inputs, computedCss: {}, geometry: { goal: [], live: [] } });
    expect(result.status).toBe("PROVISIONAL");
    expect(result.inputs.computedCss).toBe(false);
    expect(result.inputs.regionGeometry).toBe(false);
    expect(result.rules.every((rule) => rule.status === "SKIPPED_UNVERIFIED")).toBe(true);
    expect(result.gaps.length).toBeGreaterThanOrEqual(2);
  });
});

describe("motion QA honesty gate", () => {
  it("headless runs are always SKIPPED_UNVERIFIED, never PASS", async () => {
    const result = await runMotionQa({ baseUrl: "http://127.0.0.1:9", headed: false });
    expect(result.status).toBe("SKIPPED_UNVERIFIED");
    expect(MotionQaReport.parse(result).status).toBe("SKIPPED_UNVERIFIED");
    expect(result.gaps.some((gap) => gap.area === "motion:headless")).toBe(true);
    expect(Object.values(result.gates).every((gate) => gate === "SKIPPED_UNVERIFIED")).toBe(true);
  });

  it("non-DPR-2 requests are SKIPPED_UNVERIFIED", async () => {
    const result = await runMotionQa({ baseUrl: "http://127.0.0.1:9", headed: true, deviceScaleFactor: 1 });
    expect(result.status).toBe("SKIPPED_UNVERIFIED");
    expect(result.gaps.some((gap) => gap.area === "motion:dpr")).toBe(true);
  });
});
