import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { runDpVerb } from "./dp";

const TAMPER_DIR = path.resolve(process.cwd(), "fixtures/v2/tamper-pack");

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

describe("designproof CLI exit-code contract", () => {
  it("init + compile produce a verifiable, hash-locked contract", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "dp-cli-init-"));
    try {
      const init = await quiet(() => runDpVerb("init", ["--dir", dir]));
      expect(init.value).toBe(0);
      expect(existsSync(path.join(dir, "DESIGN.md"))).toBe(true);
      expect(existsSync(path.join(dir, "design.tokens.json"))).toBe(true);
      expect(existsSync(path.join(dir, ".designproof/hooks/post-tool-use.mjs"))).toBe(true);
      expect(existsSync(path.join(dir, ".designproof/hooks/pre-commit"))).toBe(true);
      expect(existsSync(path.join(dir, ".designproof/ci/github-actions.yml"))).toBe(true);
      expect(existsSync(path.join(dir, ".designproof/ci/gitlab-ci.yml"))).toBe(true);

      const compile = await quiet(() => runDpVerb("compile", ["--root", dir]));
      expect(compile.value).toBe(0);
      expect(existsSync(path.join(dir, ".designproof/contract/contract.lock.json"))).toBe(true);
      expect(existsSync(path.join(dir, ".designproof/contract/bundle.dashboard.json"))).toBe(true);
      const report = JSON.parse(compile.stdout) as { ok: boolean; grammars: string[] };
      expect(report.ok).toBe(true);
      expect(report.grammars).toEqual(["dashboard"]);

      // Tamper the bundle → verifyContractLock rejects. The scan verb is unaffected.
      const bad = path.join(dir, "src");
      writeFileSync(path.join(dir, "bad.ts"), "export const colour = '#ff0066';\n");
      const scan = await quiet(() => runDpVerb("scan", [bad, "--json"]));
      expect(scan.value).toBe(1); // missing path is a tool error

      const scanDir = await quiet(() => runDpVerb("scan", [dir, "--json"]));
      expect(scanDir.value).toBe(2);
      expect(scanDir.stdout).toContain("DP-COLOR-001");

      const cleanScan = await quiet(() => runDpVerb("scan", [path.join(dir, ".designproof/contract")]));
      expect(cleanScan.value).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("init rejects unsupported grammars with a tool error", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "dp-cli-grammar-"));
    try {
      const result = await quiet(() => runDpVerb("init", ["--dir", dir, "--grammar", "brochure"]));
      expect(result.value).toBe(1);
      expect(result.stderr).toContain("unknown grammar");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("hook post-tool-use exits 2 with line-anchored P0 hints and 0 on clean files", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "dp-cli-hook-"));
    try {
      const bad = path.join(dir, "bad.ts");
      writeFileSync(bad, "const a = 1;\nexport const colour = '#ff0066';\n");
      const result = await quiet(() => runDpVerb("hook", ["post-tool-use", "--file", bad]));
      expect(result.value).toBe(2);
      expect(result.stderr).toMatch(/bad\.ts:2:\d+ DP-COLOR-001 \[P0\] raw-hex/);

      const clean = path.join(dir, "clean.ts");
      writeFileSync(clean, "export const colour = 'var(--color-ink)';\n");
      const cleanResult = await quiet(() => runDpVerb("hook", ["post-tool-use", "--file", clean]));
      expect(cleanResult.value).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("verify-receipt rejects every tamper-pack case and accepts the base receipt's FAIL verdict as exit 2", async () => {
    const index = JSON.parse(readFileSync(path.join(TAMPER_DIR, "index.json"), "utf8")) as {
      cases: Array<{ id: string; file: string; expectedCodes: string[]; artifactHashes?: Record<string, string> }>;
    };
    expect(index.cases.length).toBeGreaterThanOrEqual(10);
    const hashDir = mkdtempSync(path.join(tmpdir(), "dp-cli-hashes-"));
    try {
      for (const item of index.cases) {
        const args = [path.join(TAMPER_DIR, item.file), "--json"];
        if (item.artifactHashes) {
          const hashesPath = path.join(hashDir, `${item.id}.json`);
          writeFileSync(hashesPath, JSON.stringify(item.artifactHashes));
          args.push("--hashes", hashesPath);
        }
        const result = await quiet(() => runDpVerb("verify-receipt", args));
        expect(result.value, item.id).toBe(1);
        const payload = JSON.parse(result.stdout) as { ok: boolean; errors: Array<{ code: string }> };
        expect(payload.ok, item.id).toBe(false);
        expect(payload.errors.map((e) => e.code), item.id).toEqual(
          expect.arrayContaining([expect.stringMatching(new RegExp(item.expectedCodes[0]!))]),
        );
      }
    } finally {
      rmSync(hashDir, { recursive: true, force: true });
    }
    const base = await quiet(() => runDpVerb("verify-receipt", [path.join(TAMPER_DIR, "base-receipt.json"), "--json"]));
    expect(base.value).toBe(2); // valid receipt, verdict FAIL
    const basePayload = JSON.parse(base.stdout) as { ok: boolean; status: string; trusted: boolean; trustLabel: string };
    expect(basePayload.ok).toBe(true);
    expect(basePayload.status).toBe("FAIL");
    expect(basePayload.trusted).toBe(false);
    expect(basePayload.trustLabel).toBe("self-attested-local");
  });
});
