#!/usr/bin/env node
// Eval v1 gate: runs the fixture suite, checks all Phase 1 thresholds, measures
// CLI `designproof verify` wall time on a clean copy of the clean fixture, and
// compares/writes the committed baseline JSON.
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(here, "..");
const distIndex = path.join(pkgDir, "dist/index.js");
const { runEvalSuite, toBaseline, findEvalRepoRoot, startStaticServer } = await import(distIndex);

const args = process.argv.slice(2);
const writeBaseline = args.includes("--write-baseline");
const baselineArg = args[args.indexOf("--baseline") + 1];
const repoRoot = findEvalRepoRoot(process.cwd());
const baselinePath = baselineArg && !baselineArg.startsWith("--")
  ? path.resolve(baselineArg)
  : path.join(repoRoot, "fixtures/v2/eval-baseline.v1.json");

function run(cmd, cmdArgs, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, cmdArgs, { encoding: "utf8", ...options });
    let out = "";
    let err = "";
    child.stdout?.on("data", (d) => (out += d));
    child.stderr?.on("data", (d) => (err += d));
    child.on("close", (code) => resolve({ code, out, err }));
  });
}

async function measureVerifySeconds() {
  const cli = path.join(repoRoot, "packages/cli/dist/cli.js");
  if (!existsSync(cli)) return { ok: false, seconds: null, error: "packages/cli/dist/cli.js missing; run pnpm -r build first" };
  const root = mkdtempSync(path.join(tmpdir(), "dp-eval-verify-"));
  try {
    cpSync(path.join(repoRoot, "fixtures/v2/clean"), root, { recursive: true });
    await run("git", ["-C", root, "init", "-q"]);
    await run("git", ["-C", root, "config", "user.email", "eval@designproof.local"]);
    await run("git", ["-C", root, "config", "user.name", "DesignProof Eval"]);
    let result = await run("node", [cli, "init", "--dir", root]);
    if (result.code !== 0) return { ok: false, seconds: null, error: `init failed: ${result.err.slice(0, 200)}` };
    result = await run("node", [cli, "compile", "--root", root]);
    if (result.code !== 0) return { ok: false, seconds: null, error: `compile failed: ${result.err.slice(0, 200)}` };
    await run("git", ["-C", root, "add", "-A"]);
    await run("git", ["-C", root, "commit", "-qm", "eval fixture"]);
    const server = await startStaticServer(root);
    try {
      const started = Date.now();
      result = await run("node", [cli, "verify", "--root", root, "--url", server.url, "--receipt", "--json"]);
      const seconds = (Date.now() - started) / 1000;
      let summary = null;
      try {
        summary = JSON.parse(result.out);
      } catch {
        // ignored; error message below carries stderr
      }
      return {
        ok: result.code === 0 && summary?.status === "PASS",
        seconds: Math.round(seconds * 100) / 100,
        status: summary?.status ?? "UNPARSEABLE",
        error: result.code === 0 && summary?.status === "PASS" ? undefined : result.err.slice(0, 300) || result.out.slice(0, 300),
      };
    } finally {
      await server.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const report = await runEvalSuite({ repoRoot });
const baseline = toBaseline(report);
const verifyTiming = await measureVerifySeconds();

const thresholds = {
  precisionMin: 0.98,
  recallMin: 0.98,
  controlFprMax: 0,
  tdrMin: 0.97,
  determinismMin: 1,
  admissionAll: true,
  tamperAll: true,
  verifySecondsMax: 20,
};

const checks = {
  ...report.gates,
  verifySeconds: verifyTiming.ok && typeof verifyTiming.seconds === "number" && verifyTiming.seconds <= thresholds.verifySecondsMax,
  evalAllPassed: report.allPassed,
};

let baselineCheck = { checked: false, ok: true, detail: "no baseline yet" };
if (!writeBaseline && existsSync(baselinePath)) {
  const previous = JSON.parse(readFileSync(baselinePath, "utf8"));
  const prevMetrics = previous.metrics ?? {};
  const prevGates = {
    precision: prevMetrics.precision === null || prevMetrics.precision === undefined ? false : prevMetrics.precision >= thresholds.precisionMin,
    recall: prevMetrics.recall === null || prevMetrics.recall === undefined ? false : prevMetrics.recall >= thresholds.recallMin,
    controlFpr: prevMetrics.controlFpr === 0,
    tdr: prevMetrics.tdr === null || prevMetrics.tdr === undefined ? false : prevMetrics.tdr >= thresholds.tdrMin,
    determinism: prevMetrics.determinismJaccard === 1,
  };
  baselineCheck = {
    checked: true,
    ok: previous.allPassed === true && Object.values(prevGates).every(Boolean),
    detail: previous.allPassed === true ? "baseline passed thresholds" : "baseline did not pass thresholds",
  };
}

const allPassed = Object.values(checks).every(Boolean) && baselineCheck.ok;
const measured = {
  ...baseline,
  metrics: {
    ...baseline.metrics,
    tamperTdr: report.metrics.tdr,
  },
  tamper: report.tamper,
  admission: report.admission,
  verify: {
    seconds: verifyTiming.seconds,
    status: verifyTiming.status ?? null,
    ok: verifyTiming.ok,
    ...(verifyTiming.error ? { error: verifyTiming.error } : {}),
  },
  thresholds,
  gates: checks,
  baseline: baselineCheck,
  allPassed,
};

if (writeBaseline) {
  writeFileSync(baselinePath, `${JSON.stringify(measured, null, 2)}\n`, "utf8");
}

const summary = {
  suiteId: report.suiteId,
  allPassed,
  gates: checks,
  baseline: baselineCheck,
  metrics: {
    precision: report.metrics.precision,
    recall: report.metrics.recall,
    controlFpr: report.metrics.controlFpr,
    controlFindings: report.metrics.controlFindings,
    tdr: report.metrics.tdr,
    determinismJaccard: report.metrics.determinismJaccard,
    tamper: report.metrics.tamper,
    admission: {
      total: report.admission.total,
      passed: report.admission.passed,
      failures: report.admission.rules.filter((rule) => !rule.ok),
    },
    scanMaxFileMs: report.metrics.scan.maxFileMs,
    confusion: report.metrics.confusion,
    verify: { seconds: verifyTiming.seconds, status: verifyTiming.status ?? null, ok: verifyTiming.ok, error: verifyTiming.error },
  },
  fixtures: report.fixtures,
  durationMs: report.durationMs,
  baselinePath: path.relative(process.cwd(), baselinePath),
};
console.log(JSON.stringify(summary, null, 2));
process.exit(allPassed ? 0 : 2);
