import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { EXIT, runDpVerb } from "./dp";

const REPO_ROOT = path.resolve(process.cwd());

async function quiet<T>(fn: () => Promise<T>): Promise<{ value: T; stdout: string; stderr: string }> {
  let stdout = "";
  let stderr = "";
  const log = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
    stdout += `${args.join(" ")}\n`;
  });
  const error = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    stderr += `${args.join(" ")}\n`;
  });
  try {
    const value = await fn();
    return { value, stdout, stderr };
  } finally {
    log.mockRestore();
    error.mockRestore();
  }
}

describe("designproof Phase 2 CLI verbs", () => {
  it("parity passes exact fixture and fails colour/spacing fixtures with exit 2", async () => {
    const exact = await quiet(() =>
      runDpVerb("parity", ["--fixture", path.join(REPO_ROOT, "fixtures/v2/parity-exact"), "--json"]),
    );
    expect(exact.value).toBe(EXIT.OK);
    expect(JSON.parse(exact.stdout).status).toBe("PASS");

    const color = await quiet(() =>
      runDpVerb("parity", ["--fixture", path.join(REPO_ROOT, "fixtures/v2/parity-color"), "--json"]),
    );
    expect(color.value).toBe(EXIT.FAIL);
    const colorReport = JSON.parse(color.stdout);
    expect(colorReport.status).toBe("FAIL");
    expect(colorReport.actions.filter((a: { property: string }) => a.property === "color").length).toBeGreaterThanOrEqual(2);

    const spacing = await quiet(() =>
      runDpVerb("parity", ["--fixture", path.join(REPO_ROOT, "fixtures/v2/parity-spacing")]),
    );
    expect(spacing.value).toBe(EXIT.FAIL);
    expect(spacing.stdout).toContain("spacing");
  });

  it("state/agent-ui/a11y require --url and return tool error without it", async () => {
    for (const verb of ["state", "agent-ui", "a11y"]) {
      const result = await quiet(() => runDpVerb(verb, []));
      expect(result.value).toBe(EXIT.ERROR);
      expect(result.stderr).toContain("--url");
    }
  });

  it("motion with --headless reports SKIPPED_UNVERIFIED and exits 3, never PASS", async () => {
    const outDir = mkdtempSync(path.join(tmpdir(), "dp-cli-motion-"));
    try {
      const result = await quiet(() =>
        runDpVerb("motion", ["--url", "http://127.0.0.1:9", "--headless", "--json", "--out", outDir]),
      );
      expect(result.value).toBe(EXIT.SKIPPED_UNVERIFIED);
      const report = JSON.parse(result.stdout);
      expect(report.status).toBe("SKIPPED_UNVERIFIED");
      expect(report.gaps.some((gap: { area: string }) => gap.area === "motion:headless")).toBe(true);
      expect(existsSync(path.join(outDir, "motion-qa.json"))).toBe(true);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("parity requires all four inputs without --fixture", async () => {
    const result = await quiet(() => runDpVerb("parity", ["--goal", "missing.png"]));
    expect(result.value).toBe(EXIT.ERROR);
    expect(result.stderr).toContain("--fixture");
  });

  it("does not write a default receipt or touch existing Phase 1 registry", () => {
    const v1 = readFileSync(path.join(REPO_ROOT, "packages/receipt/registry/rules.v1.json"), "utf8");
    const tenant = JSON.parse(v1) as { rules: unknown[] };
    expect(tenant.rules).toHaveLength(23);
    const phase2 = JSON.parse(
      readFileSync(path.join(REPO_ROOT, "packages/receipt/registry/rules.phase2.v1.json"), "utf8"),
    ) as { rules: unknown[] };
    expect(phase2.rules).toHaveLength(15);
    expect(existsSync(path.join(REPO_ROOT, "fixtures/v2/eval-baseline.phase2.v1.json"))).toBe(true);
  });
});
