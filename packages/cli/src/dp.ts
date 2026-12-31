import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { canonicalJson, compileDesignContract, verifyContractLock } from "@designproof/contract";
import { scanDirectory, scanSource, type ScanFinding, type ScanResult } from "@designproof/scan";
import {
  evaluateParity,
  loadParityFixture,
  ProbeError,
  runAccessibilityEvidencePack,
  runAgentUiHarness,
  runMotionQa,
  runProbe,
  runStateMatrix,
  summarizeProbe,
  type AgentUiResult,
  type ParityInputs,
  type ParityResult,
  type ProbeGate,
  type ProbeReport,
  type StateMatrixEnvironment,
  type StateMatrixResult,
  type StateMatrixState,
} from "@designproof/probe";
import { runBudget, type BudgetReport } from "@designproof/budget";
import { cmdEpisode, cmdKit, cmdMemory, cmdStage } from "./dp.phase3";
import { cmdData, cmdSkill } from "./dp.phase4";
import { cmdBench, cmdPack, cmdTeam, cmdTrust } from "./dp.phase5";
import {
  hashRuleRegistry,
  loadBundledRuleRegistry,
  loadRuleRegistryFile,
  sealReceipt,
  verifyReceipt,
  type ReceiptDraft,
} from "@designproof/receipt";

/** Exit-code contract shared by every DesignProof verb. */
export const EXIT = {
  OK: 0,
  ERROR: 1,
  FAIL: 2,
  /** Motion QA only: gate could not be certified (e.g. headless/dev server). */
  SKIPPED_UNVERIFIED: 3,
} as const;

const CLI_VERSION = "0.1.0";

function argValue(args: string[], name: string): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === name) return args[i + 1];
    if (arg.startsWith(`${name}=`)) return arg.slice(name.length + 1);
  }
  return undefined;
}

function hasFlag(args: string[], name: string): boolean {
  return args.includes(name);
}

function listArg(value: string | undefined): string[] | undefined {
  if (!value) return undefined;
  return value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function positionalArgs(args: string[], valueFlags: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg.startsWith("--")) {
      if (valueFlags.includes(arg)) i += 1;
      continue;
    }
    out.push(arg);
  }
  return out;
}

function ensureDir(dir: string): void {
  mkdirSync(dir, { recursive: true });
}

function sha256Buffer(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

function printJson(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

function readDeclaredTokensFromFile(filePath: string): string[] | undefined {
  if (!existsSync(filePath)) return undefined;
  try {
    const raw = JSON.parse(readFileSync(filePath, "utf8")) as unknown;
    if (Array.isArray(raw)) return raw.filter((v): v is string => typeof v === "string");
    if (raw && typeof raw === "object" && Array.isArray((raw as { tokens?: unknown }).tokens)) {
      return ((raw as { tokens: unknown[] }).tokens).filter((v): v is string => typeof v === "string");
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function gitInfo(root: string, excludeRelPaths: string[] = []): { commit?: string; dirty?: boolean } {
  try {
    const commit = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const status = execFileSync("git", ["-C", root, "status", "--porcelain", "--untracked-files=all"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const excluded = excludeRelPaths
      .map((rel) => rel.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, ""))
      .filter((rel) => rel.length > 0 && !rel.startsWith("..") && !path.isAbsolute(rel));
    const dirtyLines = status
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter((line) => line.length > 0)
      .filter((line) => {
        const filePart = line.slice(3).replace(/^"|"$/g, "");
        const paths = filePart.split(" -> ").map((p) => p.replace(/^"|"$/g, ""));
        return !paths.every((p) => excluded.some((rel) => p === rel || p.startsWith(`${rel}/`)));
      });
    return { commit: commit || undefined, dirty: dirtyLines.length > 0 };
  } catch {
    return { dirty: true };
  }
}

// ---------------------------------------------------------------------------
// init templates
// ---------------------------------------------------------------------------

const DESIGN_MD_TEMPLATE = (grammar: string): string => `---
name: New Design System
description: Contract for a product surface; edit tokens before shipping.
grammar: ${grammar}
grammars: [${grammar}]
scales:
  spacing: [0, 4, 8, 12, 16, 24, 32]
  radius: [0, 4, 8, 12, 16]
components:
  Button:
    props: [variant, size]
  Card:
    props: [tone]
ruleIds: [raw-hex, alias-flattening, arbitrary-token-bypass]
exceptions: []
---

# New Design System

## Overview

A calm, legible product surface built on declared tokens. Replace this paragraph with real intent.

## Colors

Semantic colours alias primitives in \`design.tokens.json\`; raw hex belongs only in token files.

## Typography

One expressive display face and one readable text face; sizes follow the declared scale.

## Layout

A 4px spacing grid; content wraps rather than overflowing at 360px.

## Elevation & Depth

Depth comes from borders and contrast, not from stacked shadows.

## Shapes

Radii stay on the declared scale and nested radii stay concentric.

## Motion & Micro-interaction

Motion is brief, compositor-friendly and guarded by \`prefers-reduced-motion\`.

## Voice & Content Strategy

Plain nouns and verbs. No KPI theatre, no lorem ipsum, no filler.

## Components

Buttons carry hover, focus-visible and disabled states. Every icon-only control has an accessible name.

## Do's and Don'ts

- Do reference semantic tokens; do not flatten them to literals.
- Do keep touch targets at least 44px; do not hide focus rings.
`;

const TOKENS_TEMPLATE = {
  color: {
    $type: "color",
    paper: { $value: { colorSpace: "srgb", components: [0.97, 0.96, 0.94], hex: "#f7f5f0" } },
    ink: { $value: { colorSpace: "srgb", components: [0.08, 0.09, 0.11], hex: "#14171c" } },
    primary: { $value: { colorSpace: "oklch", components: [0.45, 0.13, 255] } },
  },
  semantic: {
    $type: "color",
    bg: { $value: "{color.paper}" },
    ink: { $value: "{color.ink}" },
    primary: { $value: "{color.primary}" },
  },
  space: {
    $type: "dimension",
    1: { $value: { value: 4, unit: "px" } },
    2: { $value: { value: 8, unit: "px" } },
    4: { $value: { value: 16, unit: "px" } },
    6: { $value: { value: 24, unit: "px" } },
  },
  radius: {
    $type: "dimension",
    sm: { $value: { value: 4, unit: "px" } },
    md: { $value: { value: 8, unit: "px" } },
    lg: { $value: { value: 16, unit: "px" } },
  },
};

const POST_TOOL_USE_HOOK = `#!/usr/bin/env node
// DesignProof PostToolUse hook: fast P0 scan on the edited file.
// Fail-closed on P0 findings: exit 2 with line-anchored hints on stderr.
import { spawnSync } from "node:child_process";

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
let file = process.argv[2] || "";
try {
  const payload = raw.trim() ? JSON.parse(raw) : {};
  file = file || payload?.tool_input?.file_path || payload?.tool_input?.path || "";
} catch {}
if (!file) process.exit(0);
const bin = process.env.DESIGNPROOF_BIN || "designproof";
const result = spawnSync(bin, ["hook", "post-tool-use", "--file", file], {
  input: raw,
  stdio: ["pipe", "inherit", "inherit"],
});
process.exit(result.status ?? 0);
`;

const STOP_HOOK = `#!/usr/bin/env node
// DesignProof Stop hook: fail-closed until a valid PASS receipt exists for HEAD.
// Retry state lives outside the repo (~/.designproof/hook-state or DESIGNPROOF_HOOK_STATE_DIR).
import { spawnSync } from "node:child_process";

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
let root = process.cwd();
try {
  const payload = raw.trim() ? JSON.parse(raw) : {};
  root = payload?.cwd || root;
} catch {}
const bin = process.env.DESIGNPROOF_BIN || "designproof";
const result = spawnSync(bin, ["hook", "stop", "--root", root], {
  input: raw,
  stdio: ["pipe", "inherit", "inherit"],
});
process.exit(result.status ?? 2);
`;

const PRE_COMMIT_HOOK = `#!/bin/sh
# DesignProof git pre-commit template. Copy to .git/hooks/pre-commit and chmod +x.
# Runs the local proof core; exits 2 on FAIL, 1 on tool/integrity error, 0 on PASS/PROVISIONAL.
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
if [ -n "\${DESIGNPROOF_URL:-}" ]; then
  designproof verify --root "$ROOT" --url "$DESIGNPROOF_URL" --receipt
else
  designproof verify --root "$ROOT" --receipt
fi
exit $?
`;

const GITHUB_ACTIONS_TEMPLATE = `# DesignProof example workflow for consumer repositories.
# This repository gates locally only; commit this template to a consumer repo to opt in.
name: designproof
on:
  pull_request:
  schedule:
    - cron: "0 3 * * *"
jobs:
  # Fast headless lane: state/agent/a11y checks + self-attested receipt.
  # Motion QA is intentionally NOT run here: headless runs report SKIPPED_UNVERIFIED.
  verify:
    if: github.event_name == 'pull_request'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - run: pnpm install --frozen-lockfile
      - run: pnpm -r build
      - run: designproof verify --root . --url "\${{ vars.DESIGNPROOF_URL }}" --receipt
      - run: designproof verify-receipt .designproof/verify/receipt.json --trusted-replay .designproof/verify/replay.json || true
  # Nightly headed lane: DPR-2 production-only motion certification under xvfb.
  # Requires DESIGNPROOF_URL to point at a production build; dev-server signatures are rejected.
  motion-headed:
    if: github.event_name == 'schedule'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - run: pnpm install --frozen-lockfile
      - run: pnpm -r build
      - run: xvfb-run -a designproof motion --url "\${{ vars.DESIGNPROOF_URL }}" --out .designproof/motion
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: designproof-motion
          path: .designproof/motion/
`;

const GITLAB_CI_TEMPLATE = `# DesignProof example GitLab CI job for consumer repositories.
designproof:
  image: node:22
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
  script:
    - corepack enable && pnpm install --frozen-lockfile && pnpm -r build
    - designproof verify --root . --url "$DESIGNPROOF_URL" --receipt
  artifacts:
    when: always
    paths:
      - .designproof/verify/

# Nightly headed motion lane (DPR-2, production build only). Headless runs are
# SKIPPED_UNVERIFIED by design; this job is the one that can certify motion.
designproof:motion:
  image: mcr.microsoft.com/playwright:v1.61.1-noble
  rules:
    - if: '$CI_PIPELINE_SOURCE == "schedule"'
  script:
    - corepack enable && pnpm install --frozen-lockfile && pnpm -r build
    - xvfb-run -a designproof motion --url "$DESIGNPROOF_URL" --out .designproof/motion
  artifacts:
    when: always
    paths:
      - .designproof/motion/
`;

// ---------------------------------------------------------------------------
// init
// ---------------------------------------------------------------------------

async function cmdInit(args: string[]): Promise<number> {
  const dir = path.resolve(argValue(args, "--dir") ?? ".");
  const grammar = argValue(args, "--grammar") ?? "dashboard";
  const supported = new Set(["dashboard", "marketing", "editorial", "agent-ui", "mobile-native"]);
  if (!supported.has(grammar)) {
    console.error(`designproof init: unknown grammar "${grammar}" (expected dashboard|marketing|editorial|agent-ui|mobile-native)`);
    return EXIT.ERROR;
  }
  const force = hasFlag(args, "--force");
  ensureDir(dir);
  const written: string[] = [];
  const kept: string[] = [];
  const write = (rel: string, content: string, mode?: number): void => {
    const target = path.join(dir, rel);
    if (existsSync(target) && !force) {
      kept.push(rel);
      return;
    }
    ensureDir(path.dirname(target));
    writeFileSync(target, content, mode ? { encoding: "utf8", mode } : "utf8");
    written.push(rel);
  };
  write("DESIGN.md", DESIGN_MD_TEMPLATE(grammar));
  write("design.tokens.json", `${JSON.stringify(TOKENS_TEMPLATE, null, 2)}\n`);
  write(".designproof/hooks/post-tool-use.mjs", POST_TOOL_USE_HOOK, 0o755);
  write(".designproof/hooks/stop.mjs", STOP_HOOK, 0o755);
  write(".designproof/hooks/pre-commit", PRE_COMMIT_HOOK, 0o755);
  write(".designproof/ci/github-actions.yml", GITHUB_ACTIONS_TEMPLATE);
  write(".designproof/ci/gitlab-ci.yml", GITLAB_CI_TEMPLATE);
  printJson({ ok: true, verb: "init", dir, grammar, written, kept });
  return EXIT.OK;
}

// ---------------------------------------------------------------------------
// compile
// ---------------------------------------------------------------------------

async function cmdCompile(args: string[]): Promise<number> {
  const root = path.resolve(argValue(args, "--root") ?? ".");
  const designPath = path.resolve(root, argValue(args, "--design") ?? "DESIGN.md");
  const outDir = path.resolve(root, argValue(args, "--out") ?? ".designproof/contract");
  if (!existsSync(designPath)) {
    console.error(`designproof compile: missing ${path.relative(process.cwd(), designPath) || designPath}`);
    return EXIT.ERROR;
  }
  const tokensFlag = argValue(args, "--tokens");
  const defaultTokens = path.join(path.dirname(designPath), "design.tokens.json");
  const tokensPath = tokensFlag ? path.resolve(root, tokensFlag) : existsSync(defaultTokens) ? defaultTokens : undefined;
  if (tokensFlag && !tokensPath) {
    console.error("designproof compile: --tokens requires a path");
    return EXIT.ERROR;
  }
  let tokensInput: unknown;
  if (tokensPath) {
    if (!existsSync(tokensPath)) {
      console.error(`designproof compile: missing tokens file ${tokensFlag}`);
      return EXIT.ERROR;
    }
    try {
      tokensInput = JSON.parse(readFileSync(tokensPath, "utf8")) as unknown;
    } catch (error) {
      console.error(`designproof compile: tokens file is not JSON: ${error instanceof Error ? error.message : String(error)}`);
      return EXIT.ERROR;
    }
  }
  const designMd = readFileSync(designPath, "utf8");
  const rel = (target: string): string => path.relative(outDir, target).replace(/\\/g, "/");
  const result = compileDesignContract({
    designMd,
    tokensInput,
    designMdPath: rel(designPath),
    tokensPath: tokensPath ? rel(tokensPath) : undefined,
  });
  if (!result.ok) {
    printJson({ ok: false, verb: "compile", issues: result.issues, dtcgIssues: result.parsed ? undefined : null });
    return EXIT.ERROR;
  }
  ensureDir(outDir);
  for (const file of Object.values(result.bundleFiles)) {
    writeFileSync(path.join(outDir, file.file), file.content, "utf8");
  }
  writeFileSync(path.join(outDir, "contract.lock.json"), `${canonicalJson(result.lock)}\n`, "utf8");
  printJson({
    ok: true,
    verb: "compile",
    outDir: path.relative(process.cwd(), outDir) || ".",
    contractHash: result.lock.contractHash,
    grammars: result.lock.grammars,
    tokens: result.tokens.length,
    bundles: Object.keys(result.bundleFiles).length,
  });
  return EXIT.OK;
}

// ---------------------------------------------------------------------------
// scan
// ---------------------------------------------------------------------------

function formatScanFinding(finding: ScanFinding): string {
  const { file, line, column } = finding.evidenceDetail;
  return `${file}:${line}:${column} ${finding.ruleId} [${finding.severity}] ${finding.slug} — ${finding.evidence}`;
}

async function cmdScan(args: string[]): Promise<number> {
  const roots = positionalArgs(args, ["--tokens", "--out", "--root"]);
  const tokenFlag = argValue(args, "--tokens");
  const scanRoots = roots.length > 0 ? roots.map((root) => path.resolve(root)) : [path.resolve(argValue(args, "--root") ?? ".")];
  const all: ScanFinding[] = [];
  const fileCounts: number[] = [];
  const started = Date.now();
  try {
    for (const scanRoot of scanRoots) {
      if (!existsSync(scanRoot)) {
        console.error(`designproof scan: path not found: ${scanRoot}`);
        return EXIT.ERROR;
      }
      const tokenFile = tokenFlag ? path.resolve(tokenFlag) : path.join(scanRoot, "design.tokens.json");
      const declaredTokens = readDeclaredTokensFromFile(tokenFile);
      const result: ScanResult = scanDirectory(scanRoot, declaredTokens ? { declaredTokens } : {});
      all.push(...result.findings);
      fileCounts.push(...result.files.map((file) => Math.round(file.durationMs)));
    }
  } catch (error) {
    console.error(`designproof scan: ${error instanceof Error ? error.message : String(error)}`);
    return EXIT.ERROR;
  }
  const out = argValue(args, "--out");
  const summary = {
    ok: all.every((finding) => finding.severity !== "P0" && finding.severity !== "P1"),
    verb: "scan",
    findings: all.length,
    byRule: Object.fromEntries(
      [...new Set(all.map((f) => f.ruleId))].sort().map((id) => [id, all.filter((f) => f.ruleId === id).length]),
    ),
    bySeverity: Object.fromEntries(
      ["P0", "P1", "P2", "ADVISORY"].map((sev) => [sev, all.filter((f) => f.severity === sev).length]),
    ),
    maxFileMs: fileCounts.length > 0 ? Math.max(...fileCounts) : 0,
    durationMs: Date.now() - started,
    items: all.map((finding) => ({
      ruleId: finding.ruleId,
      slug: finding.slug,
      severity: finding.severity,
      evidence: finding.evidence,
      file: finding.evidenceDetail.file,
      line: finding.evidenceDetail.line,
      column: finding.evidenceDetail.column,
      snippet: finding.evidenceDetail.snippet,
      remediation: finding.remediation,
    })),
  };
  if (out) {
    const target = path.resolve(out);
    ensureDir(path.dirname(target));
    writeFileSync(target, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  }
  if (hasFlag(args, "--json") || out) {
    printJson(summary);
  } else {
    for (const finding of all) console.log(formatScanFinding(finding));
    console.log(
      `designproof scan: ${all.length} finding(s) (${summary.bySeverity.P0 ?? 0} P0, ${summary.bySeverity.P1 ?? 0} P1) in ${summary.durationMs}ms; max file ${summary.maxFileMs}ms`,
    );
  }
  return all.some((finding) => finding.severity === "P0" || finding.severity === "P1") ? EXIT.FAIL : EXIT.OK;
}

// ---------------------------------------------------------------------------
// probe
// ---------------------------------------------------------------------------

async function cmdProbe(args: string[]): Promise<number> {
  const baseUrl = argValue(args, "--url");
  if (!baseUrl) {
    console.error("designproof probe: --url <http://host:port> is required");
    return EXIT.ERROR;
  }
  const routes = listArg(argValue(args, "--routes")) ?? ["/"];
  const outDir = path.resolve(argValue(args, "--out") ?? ".designproof/probe");
  const executablePath = argValue(args, "--chromium");
  try {
    const report = await runProbe({
      baseUrl,
      routes,
      outDir,
      executablePath,
      allowExternal: !hasFlag(args, "--no-external"),
      allowPrivateNetwork: hasFlag(args, "--allow-private-network"),
      timeoutMs: argValue(args, "--timeout") ? Number(argValue(args, "--timeout")) : undefined,
    });
    const summary = summarizeProbe(report);
    ensureDir(outDir);
    writeFileSync(path.join(outDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
    if (hasFlag(args, "--json")) printJson({ ...report, verdict: summary });
    else {
      for (const gate of report.gates) {
        if (gate.status !== "PASS") console.log(`${gate.viewport} ${gate.id} ${gate.status} — ${gate.title}`);
      }
      console.log(`designproof probe: ${summary.status} (${summary.failed.length} failed, ${summary.notRun.length} not_run) production=${report.production}`);
    }
    if (!report.production) return EXIT.ERROR;
    return summary.failed.length > 0 ? EXIT.FAIL : EXIT.OK;
  } catch (error) {
    if (error instanceof ProbeError) {
      console.error(`designproof probe: [${error.code}] ${error.message}`);
    } else {
      console.error(`designproof probe: ${error instanceof Error ? error.message : String(error)}`);
    }
    return EXIT.ERROR;
  }
}

// ---------------------------------------------------------------------------
// budget
// ---------------------------------------------------------------------------

async function cmdBudget(args: string[]): Promise<number> {
  const baseUrl = argValue(args, "--url");
  if (!baseUrl) {
    console.error("designproof budget: --url <http://host:port> is required");
    return EXIT.ERROR;
  }
  const root = path.resolve(argValue(args, "--root") ?? ".");
  const routes = listArg(argValue(args, "--routes"));
  const outDir = path.resolve(argValue(args, "--out") ?? ".designproof/budget");
  try {
    const report = await runBudget({
      baseUrl,
      routes,
      routesDir: root,
      manifestPath: argValue(args, "--manifest") ? path.resolve(root, argValue(args, "--manifest")!) : undefined,
      outDir,
      executablePath: argValue(args, "--chromium"),
      allowExternal: !hasFlag(args, "--no-external"),
      allowPrivateNetwork: hasFlag(args, "--allow-private-network"),
    });
    ensureDir(outDir);
    writeFileSync(path.join(outDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
    if (hasFlag(args, "--json")) printJson(report);
    else {
      for (const violation of report.violations) {
        console.log(`role ${violation.role}: ${violation.variants} variants > budget ${violation.budget}`);
      }
      console.log(
        `designproof budget: ${report.controls} controls, ${report.clusters.length} clusters, ${report.violations.length} violation(s), state stripped ${report.stateStripped}`,
      );
    }
    return report.violations.length > 0 ? EXIT.FAIL : EXIT.OK;
  } catch (error) {
    if (error instanceof ProbeError) console.error(`designproof budget: [${error.code}] ${error.message}`);
    else console.error(`designproof budget: ${error instanceof Error ? error.message : String(error)}`);
    return EXIT.ERROR;
  }
}

// ---------------------------------------------------------------------------
// Receipt building from scan / probe / budget results
// ---------------------------------------------------------------------------

const PROBE_GATE_RULE: Record<string, { ruleId: string; required: boolean }> = {
  "probe.contrast": { ruleId: "DP-CONTRAST-001", required: true },
  "probe.horizontal-overflow": { ruleId: "DP-OVERFLOW-001", required: true },
  "probe.overlap": { ruleId: "DP-OVERLAP-001", required: true },
  "probe.text-clipping": { ruleId: "DP-CLIP-001", required: true },
  "probe.touch-target": { ruleId: "DP-TARGET-001", required: true },
  "probe.accessible-name": { ruleId: "DP-A11Y-001", required: true },
  "probe.focus-visible": { ruleId: "DP-FOCUS-001", required: true },
  "probe.concentric-radii": { ruleId: "DP-RADIUS-001", required: true },
  "probe.popover-origin": { ruleId: "DP-POPOVER-001", required: false },
  "probe.oklch-ceiling": { ruleId: "DP-COLOR-002", required: true },
};

export interface RunEvidence {
  scan?: ScanResult;
  probe?: ProbeReport;
  budget?: BudgetReport;
}

interface ArtifactRef {
  id: string;
  kind: "screenshot" | "tile-sheet" | "silhouette" | "other";
  path: string;
  sha256: string;
  bytes?: number;
}

export function buildReceiptDraft(options: {
  root: string;
  evidence: RunEvidence;
  contractHash?: string;
  bundleHash?: string;
  url?: string;
  probeNotRunReason?: string;
  includeBudget?: boolean;
  /** Generated output directory excluded from the dirty-worktree check. */
  excludeOutDir?: string;
}): ReceiptDraft {
  const registry = loadBundledRuleRegistry();
  const ruleOf = (ruleId: string): { tier: string; severity: string } => {
    const rule = registry.rules.find((entry) => entry.ruleId === ruleId);
    if (!rule) throw new Error(`unregistered rule ${ruleId}`);
    return { tier: rule.tier, severity: rule.severity };
  };
  const gates: NonNullable<ReceiptDraft["gates"]> = [];
  const findings: NonNullable<ReceiptDraft["findings"]> = [];
  const gaps: NonNullable<ReceiptDraft["unverifiedGaps"]> = [];
  const artifacts: ArtifactRef[] = [];

  const rootAbs = path.resolve(options.root);
  const toRel = (target: string): string => {
    const abs = path.resolve(target);
    const rel = path.relative(rootAbs, abs);
    return rel && !rel.startsWith("..") ? rel.replace(/\\/g, "/") : target;
  };

  // Probe gates + probe findings.
  if (options.evidence.probe) {
    const byId = new Map<string, ProbeGate[]>();
    for (const gate of options.evidence.probe.gates) {
      const list = byId.get(gate.id) ?? [];
      list.push(gate);
      byId.set(gate.id, list);
    }
    for (const [id, rows] of byId) {
      const mapping = PROBE_GATE_RULE[id] ?? { ruleId: "DP-CONTRAST-001", required: true };
      const rules = ruleOf(mapping.ruleId);
      const failed = rows.some((row) => row.status === "FAIL");
      const notRun = rows.some((row) => row.status === "NOT_RUN");
      const status = failed ? "FAIL" : notRun ? "SKIPPED_UNVERIFIED" : "PASS";
      gates.push({
        id,
        title: rows[0]?.title ?? id,
        required: rows.some((row) => row.required),
        tier: "VERIFIED_PROOF",
        status,
      });
      if (status === "SKIPPED_UNVERIFIED") {
        gaps.push({
          gateId: id,
          area: id.replace(/^probe\./, ""),
          reason: rows[0]?.details?.[0] ? JSON.stringify(rows[0].details[0]).slice(0, 160) : "gate was not run",
        });
      }
      if (failed) {
        for (const row of rows.filter((r) => r.status === "FAIL")) {
          findings.push({
            ruleId: mapping.ruleId,
            tier: rules.tier as "VERIFIED_PROOF" | "PROVISIONAL_ESTIMATE" | "TASTE_JUDGMENT",
            severity: rules.severity as "P0" | "P1" | "P2" | "ADVISORY",
            outcome: "fail",
            locator: `${id}@${row.viewport}:${row.route}`,
            predicate: row.title,
            tieBreaker: `Composite probe gate ${id} at ${row.viewport} ${row.route}`,
          });
        }
      }
    }
    for (const artifact of options.evidence.probe.artifacts) {
      artifacts.push({
        id: artifact.id,
        kind: "screenshot",
        path: toRel(artifact.path),
        sha256: artifact.sha256,
        bytes: artifact.bytes,
      });
    }
  } else {
    gates.push({
      id: "probe.runtime",
      title: "Runtime probe executed (not_run ⇒ HOLD, never PASS)",
      required: true,
      tier: "VERIFIED_PROOF",
      status: "SKIPPED_UNVERIFIED",
    });
    gaps.push({
      gateId: "probe.runtime",
      area: "runtime-probe",
      reason: options.probeNotRunReason ?? "no --url supplied; runtime probe not run",
    });
  }

  // Scan findings.
  if (options.evidence.scan) {
    for (const finding of options.evidence.scan.findings) {
      const rule = ruleOf(finding.ruleId);
      findings.push({
        ruleId: finding.ruleId,
        tier: rule.tier as "VERIFIED_PROOF" | "PROVISIONAL_ESTIMATE" | "TASTE_JUDGMENT",
        severity: rule.severity as "P0" | "P1" | "P2" | "ADVISORY",
        outcome: "fail",
        locator: `${finding.evidenceDetail.file}:${finding.evidenceDetail.line}:${finding.evidenceDetail.column}`,
        predicate: `${finding.slug}: ${finding.evidence}`,
        tieBreaker: finding.remediation,
      });
    }
  }

  // Budget violations + artifacts.
  if (options.evidence.budget && options.includeBudget !== false) {
    const rule = ruleOf("DP-BUDGET-001");
    for (const violation of options.evidence.budget.violations) {
      findings.push({
        ruleId: "DP-BUDGET-001",
        tier: rule.tier as "VERIFIED_PROOF" | "PROVISIONAL_ESTIMATE" | "TASTE_JUDGMENT",
        severity: rule.severity as "P0" | "P1" | "P2" | "ADVISORY",
        outcome: "fail",
        locator: `budget:${violation.role}`,
        predicate: `role ${violation.role} has ${violation.variants} variants (budget ${violation.budget})`,
        tieBreaker: `clusters ${violation.clusterIds.join(",")}; state classes/attrs stripped before fingerprint`,
      });
    }
    for (const artifact of [options.evidence.budget.tileSheet, options.evidence.budget.silhouette]) {
      if (!artifact) continue;
      const bytes = existsSync(artifact.path) ? sha256Buffer(readFileSync(artifact.path)) : undefined;
      artifacts.push({
        id: artifact.kind,
        kind: artifact.kind === "tile-sheet" ? "tile-sheet" : "silhouette",
        path: toRel(artifact.path),
        sha256: artifact.sha256,
        bytes: bytes ? readFileSync(artifact.path).length : undefined,
      });
    }
  }

  const exclude = options.excludeOutDir ? [path.relative(rootAbs, path.resolve(options.excludeOutDir))] : [];
  const git = gitInfo(rootAbs, exclude);
  const subject: NonNullable<ReceiptDraft["subject"]> = {};
  if (git.commit) subject.commit = git.commit;
  if (git.dirty !== undefined) subject.dirty = git.dirty;
  if (options.contractHash) subject.contractHash = options.contractHash;
  if (options.bundleHash) subject.bundleHash = options.bundleHash;
  if (options.url) subject.url = options.url;

  return {
    receiptId: `rcpt-${randomUUID()}`,
    issuedAt: new Date().toISOString(),
    verifier: { name: "designproof", version: CLI_VERSION },
    subject,
    environment: {
      node: process.version,
      os: `${process.platform}-${process.arch}`,
      ci: Boolean(process.env.CI && process.env.CI !== "false"),
    },
    gates,
    findings,
    unverifiedGaps: gaps,
    artifacts: artifacts.map((artifact) => ({
      id: artifact.id,
      kind: artifact.kind,
      path: artifact.path,
      sha256: artifact.sha256,
      ...(artifact.bytes !== undefined ? { bytes: artifact.bytes } : {}),
    })),
  };
}

// ---------------------------------------------------------------------------
// verify
// ---------------------------------------------------------------------------

async function cmdVerify(args: string[]): Promise<number> {
  const root = path.resolve(argValue(args, "--root") ?? ".");
  const outDir = path.resolve(argValue(args, "--out") ?? path.join(root, ".designproof/verify"));
  const baseUrl = argValue(args, "--url");
  const routes = listArg(argValue(args, "--routes")) ?? ["/"];
  const started = Date.now();

  // 1. Contract lock check.
  const contractDir = path.resolve(argValue(args, "--contract-dir") ?? path.join(root, ".designproof/contract"));
  let contractHash: string | undefined;
  let contractGateStatus: "PASS" | "FAIL" | "SKIPPED_UNVERIFIED" = "PASS";
  let contractIssueCount = 0;
  let contractTampered = false;
  if (existsSync(path.join(contractDir, "contract.lock.json"))) {
    const verification = verifyContractLock(contractDir);
    contractHash = verification.lock?.contractHash;
    if (!verification.ok) {
      contractTampered = verification.issues.some((issue) => issue.code !== "CONTRACT_LOCK_MISSING");
      contractIssueCount = verification.issues.length;
      contractGateStatus = "FAIL";
    }
  } else {
    contractGateStatus = "SKIPPED_UNVERIFIED";
  }

  // 2. Static scan.
  const tokenCandidate = path.join(root, "design.tokens.json");
  const declaredTokens = hasFlag(args, "--no-scan") ? undefined : readDeclaredTokensFromFile(tokenCandidate);
  const scan = hasFlag(args, "--no-scan")
    ? undefined
    : scanDirectory(root, declaredTokens ? { declaredTokens } : {});

  // 3. Runtime probe.
  let probe: ProbeReport | undefined;
  let probeError: ProbeError | undefined;
  if (baseUrl && !hasFlag(args, "--no-probe")) {
    try {
      probe = await runProbe({
        baseUrl,
        routes,
        outDir: path.join(outDir, "probe"),
        executablePath: argValue(args, "--chromium"),
        allowExternal: !hasFlag(args, "--no-external"),
        allowPrivateNetwork: hasFlag(args, "--allow-private-network"),
        timeoutMs: argValue(args, "--timeout") ? Number(argValue(args, "--timeout")) : undefined,
      });
    } catch (error) {
      if (error instanceof ProbeError) probeError = error;
      else throw error;
    }
  }

  // 4. Budget (optional flag).
  let budget: BudgetReport | undefined;
  if (baseUrl && hasFlag(args, "--budget")) {
    budget = await runBudget({
      baseUrl,
      routes,
      routesDir: root,
      outDir: path.join(outDir, "budget"),
      executablePath: argValue(args, "--chromium"),
      allowExternal: !hasFlag(args, "--no-external"),
      allowPrivateNetwork: hasFlag(args, "--allow-private-network"),
    });
  }

  if (probeError) {
    console.error(`designproof verify: [${probeError.code}] ${probeError.message}`);
    return EXIT.ERROR;
  }

  const draft = buildReceiptDraft({
    root,
    evidence: { scan, probe, budget },
    contractHash,
    bundleHash: contractHash,
    url: baseUrl,
    probeNotRunReason: baseUrl ? "--no-probe requested" : "no --url supplied; runtime probe not run",
    includeBudget: budget !== undefined,
    excludeOutDir: outDir,
  });
  if (!probe && baseUrl && hasFlag(args, "--no-probe")) {
    // already represented by the default not-run gate from buildReceiptDraft
  } else if (baseUrl && probe) {
    // probe gates are present
  }

  // Contract gate attaches to the same receipt.
  draft.gates = draft.gates ?? [];
  draft.gates.push({
    id: "contract.lock",
    title: "Compiled contract lock verified (tamper ⇒ fail)",
    required: false,
    tier: "VERIFIED_PROOF",
    status: contractGateStatus,
  });
  if (contractGateStatus === "SKIPPED_UNVERIFIED") {
    draft.unverifiedGaps = draft.unverifiedGaps ?? [];
    draft.unverifiedGaps.push({
      gateId: "contract.lock",
      area: "contract-lock",
      reason: "no compiled contract at .designproof/contract/contract.lock.json",
    });
  }
  if (contractGateStatus === "FAIL") {
    // A tampered contract lock is an integrity error, not an ordinary design finding.
    draft.unverifiedGaps = draft.unverifiedGaps ?? [];
    contractTampered = true;
    contractIssueCount = Math.max(contractIssueCount, 1);
  }

  const registry = loadBundledRuleRegistry();
  const receipt = sealReceipt(draft, registry);
  ensureDir(outDir);
  const receiptPath = path.join(outDir, "receipt.json");
  writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, "utf8");

  // Artifact hashes verified from disk before we claim integrity.
  const artifactHashes: Record<string, string> = {};
  for (const artifact of receipt.artifacts) {
    const target = path.isAbsolute(artifact.path) ? artifact.path : path.join(root, artifact.path);
    if (existsSync(target)) artifactHashes[artifact.id] = sha256Buffer(readFileSync(target));
  }
  const selfCheck = verifyReceipt(receipt, registry, { artifactHashes, requireArtifactHashes: true });
  ensureDir(outDir);
  writeFileSync(path.join(outDir, "receipt.json"), `${JSON.stringify(receipt, null, 2)}\n`, "utf8");
  const elapsedMs = Date.now() - started;
  const summary = {
    ok: selfCheck.ok && !contractTampered,
    verb: "verify",
    status: selfCheck.ok ? receipt.verdict.status : "INVALID",
    trusted: false,
    attestation: receipt.attestation,
    trustLabel: selfCheck.trustLabel,
    caps: receipt.verdict.caps,
    counts: receipt.counts,
    gates: receipt.gates.map((gate) => ({ id: gate.id, status: gate.status, required: gate.required })),
    findings: receipt.findings.length,
    unverifiedGaps: receipt.unverifiedGaps.length,
    artifacts: receipt.artifacts.length,
    receipt: path.relative(process.cwd(), receiptPath) || "receipt.json",
    durationMs: elapsedMs,
    selfCheckErrors: selfCheck.errors,
    contractIssues: contractIssueCount,
  };
  writeFileSync(path.join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  if (hasFlag(args, "--json")) printJson(summary);
  else {
    console.log(
      `designproof verify: ${summary.status}${summary.ok ? "" : " (INVALID)"} — ${receipt.findings.length} finding(s), ` +
        `${receipt.unverifiedGaps.length} gap(s), ${elapsedMs}ms, receipt ${summary.receipt}`,
    );
    for (const gate of receipt.gates) {
      if (gate.status !== "PASS") console.log(`  gate ${gate.id}: ${gate.status}${gate.required ? " (required)" : ""}`);
    }
    for (const gap of receipt.unverifiedGaps) console.log(`  gap ${gap.gateId ?? gap.area}: ${gap.reason}`);
  }
  if (!selfCheck.ok || contractTampered) return EXIT.ERROR;
  return receipt.verdict.status === "FAIL" ? EXIT.FAIL : EXIT.OK;
}

// ---------------------------------------------------------------------------
// verify-receipt
// ---------------------------------------------------------------------------

async function cmdVerifyReceipt(args: string[]): Promise<number> {
  const positional = positionalArgs(args, ["--receipt", "--registry", "--artifact-root", "--hashes"]);
  const receiptFile = argValue(args, "--receipt") ?? positional[0];
  if (!receiptFile) {
    console.error("designproof verify-receipt <receipt.json> [--registry file] [--artifact-root dir]");
    return EXIT.ERROR;
  }
  const receiptPath = path.resolve(receiptFile);
  if (!existsSync(receiptPath)) {
    console.error(`designproof verify-receipt: missing ${receiptFile}`);
    return EXIT.ERROR;
  }
  let receiptInput: unknown;
  let registry;
  try {
    receiptInput = JSON.parse(readFileSync(receiptPath, "utf8")) as unknown;
    registry = argValue(args, "--registry") ? loadRuleRegistryFile(path.resolve(argValue(args, "--registry")!)) : loadBundledRuleRegistry();
  } catch (error) {
    console.error(`designproof verify-receipt: ${error instanceof Error ? error.message : String(error)}`);
    return EXIT.ERROR;
  }

  const artifactRoot = path.resolve(argValue(args, "--artifact-root") ?? path.dirname(receiptPath));
  const artifactHashes: Record<string, string> = {};
  const artifacts =
    receiptInput && typeof receiptInput === "object" && Array.isArray((receiptInput as { artifacts?: unknown }).artifacts)
      ? ((receiptInput as { artifacts: Array<{ id?: string; path?: string }> }).artifacts)
      : [];
  for (const artifact of artifacts) {
    if (typeof artifact.id !== "string" || typeof artifact.path !== "string") continue;
    const target = path.isAbsolute(artifact.path) ? artifact.path : path.resolve(artifactRoot, artifact.path);
    if (existsSync(target)) artifactHashes[artifact.id] = sha256Buffer(readFileSync(target));
  }
  const suppliedHashes = argValue(args, "--hashes");
  if (suppliedHashes) {
    try {
      Object.assign(artifactHashes, JSON.parse(readFileSync(path.resolve(suppliedHashes), "utf8")) as Record<string, string>);
    } catch (error) {
      console.error(`designproof verify-receipt: bad --hashes file: ${error instanceof Error ? error.message : String(error)}`);
      return EXIT.ERROR;
    }
  }
  const checkArtifacts = hasFlag(args, "--check-artifacts");
  const result = verifyReceipt(receiptInput, registry, {
    artifactHashes,
    requireArtifactHashes: checkArtifacts,
  });
  const receipt = receiptInput as { receiptId?: string; verdict?: { status?: string }; attestation?: string };
  const payload = {
    ok: result.ok,
    status: result.status,
    trusted: result.trusted,
    attestation: result.attestation,
    trustLabel: result.trustLabel,
    receiptId: receipt?.receiptId,
    errors: result.errors,
    registry: { registryId: registry.registryId, registryVersion: registry.registryVersion, sha256: hashRuleRegistry(registry) },
    recomputed: result.recomputed
      ? { status: result.recomputed.status, caps: result.recomputed.caps, counts: result.recomputed.counts }
      : null,
  };
  if (hasFlag(args, "--json")) printJson(payload);
  else {
    console.log(
      `verify-receipt: ${result.ok ? "ok" : "INVALID"} status=${result.status} trusted=${result.trusted} ${result.trustLabel ?? "no-attestation"}`,
    );
    for (const error of result.errors) console.log(`  ${error.code}: ${error.message}${error.path ? ` (${error.path})` : ""}`);
  }
  if (!result.ok) return EXIT.ERROR;
  return result.status === "FAIL" ? EXIT.FAIL : EXIT.OK;
}

// ---------------------------------------------------------------------------
// hooks
// ---------------------------------------------------------------------------

async function readStdin(): Promise<string> {
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk as Buffer;
  return raw;
}

async function cmdHook(args: string[]): Promise<number> {
  const sub = args[0];
  const rest = args.slice(1);
  if (sub === "post-tool-use") return hookPostToolUse(rest);
  if (sub === "stop") return hookStop(rest);
  console.error("designproof hook: expected `post-tool-use` or `stop`");
  return EXIT.ERROR;
}

async function hookPostToolUse(args: string[]): Promise<number> {
  let file = argValue(args, "--file");
  let raw = "";
  if (!file && !process.stdin.isTTY) {
    raw = await readStdin();
    try {
      const payload = raw.trim() ? (JSON.parse(raw) as { tool_input?: { file_path?: string; path?: string } }) : {};
      file = payload.tool_input?.file_path ?? payload.tool_input?.path;
    } catch {
      file = undefined;
    }
  }
  if (!file) return EXIT.OK;
  const target = path.resolve(file);
  if (!existsSync(target)) return EXIT.OK;
  const ext = path.extname(target).toLowerCase();
  if (![".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".css", ".scss"].includes(ext)) return EXIT.OK;
  let text: string;
  try {
    text = readFileSync(target, "utf8");
  } catch {
    return EXIT.OK;
  }
  const tokenFile = argValue(args, "--tokens");
  const declaredTokens = tokenFile ? readDeclaredTokensFromFile(path.resolve(tokenFile)) : undefined;
  const rel = path.relative(process.cwd(), target).replace(/\\/g, "/") || path.basename(target);
  const result = scanSource(rel, text, declaredTokens ? { declaredTokens } : {});
  const p0 = result.findings.filter((finding) => finding.severity === "P0");
  for (const finding of p0) {
    const { line, column } = finding.evidenceDetail;
    console.error(`${rel}:${line}:${column} ${finding.ruleId} [P0] ${finding.slug} — ${finding.evidence}`);
  }
  return p0.length > 0 ? EXIT.FAIL : EXIT.OK;
}

function hookStatePath(root: string): string {
  const dir = process.env.DESIGNPROOF_HOOK_STATE_DIR || path.join(homedir(), ".designproof", "hook-state");
  const key = createHash("sha256").update(root).digest("hex").slice(0, 24);
  return path.join(dir, `${key}.json`);
}

async function hookStop(args: string[]): Promise<number> {
  // Drain stdin (session payload) without blocking when empty.
  if (!process.stdin.isTTY) await readStdin();
  const root = path.resolve(argValue(args, "--root") ?? process.cwd());
  const statePath = hookStatePath(root);
  type State = { failures: number; updatedAt: string; lastReason?: string };
  let state: State = { failures: 0, updatedAt: new Date(0).toISOString() };
  if (existsSync(statePath)) {
    try {
      state = JSON.parse(readFileSync(statePath, "utf8")) as State;
    } catch {
      state = { failures: 0, updatedAt: new Date(0).toISOString() };
    }
  }
  const writeState = (next: State): void => {
    ensureDir(path.dirname(statePath));
    writeFileSync(statePath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  };

  const fail = (reason: string): number => {
    const failures = (state.failures ?? 0) + 1;
    if (failures <= 3) {
      writeState({ failures, updatedAt: new Date().toISOString(), lastReason: reason });
      console.error(`designproof stop hook: blocked (retry ${failures}/3) — ${reason}`);
      console.error("Run `designproof verify --root . --url <url> --receipt` until it reports PASS.");
      return EXIT.FAIL;
    }
    writeState({ failures, updatedAt: new Date().toISOString(), lastReason: reason });
    console.error(`designproof stop hook: max retries (3) reached; allowing stop. Last reason: ${reason}`);
    return EXIT.OK;
  };

  const receiptPath = path.join(root, ".designproof/verify/receipt.json");
  if (!existsSync(receiptPath)) {
    return fail("no verification receipt found at .designproof/verify/receipt.json");
  }
  try {
    const receiptInput = JSON.parse(readFileSync(receiptPath, "utf8")) as unknown;
    const registry = loadBundledRuleRegistry();
    const artifactHashes: Record<string, string> = {};
    const artifacts = (receiptInput as { artifacts?: Array<{ id?: string; path?: string }> }).artifacts ?? [];
    for (const artifact of artifacts) {
      if (typeof artifact.id !== "string" || typeof artifact.path !== "string") continue;
      const target = path.isAbsolute(artifact.path) ? artifact.path : path.join(root, artifact.path);
      if (existsSync(target)) artifactHashes[artifact.id] = sha256Buffer(readFileSync(target));
    }
    const result = verifyReceipt(receiptInput, registry, { artifactHashes, requireArtifactHashes: true });
    if (!result.ok) return fail(`receipt failed verification (${result.errors[0]?.code ?? "INVALID"})`);
    if (result.status !== "PASS") return fail(`receipt status is ${result.status}, not PASS`);
    const receipt = receiptInput as { subject?: { commit?: string; dirty?: boolean } };
    const git = gitInfo(root, [".designproof/verify"]);
    if (receipt.subject?.commit && git.commit && receipt.subject.commit !== git.commit) {
      return fail("receipt commit is stale (HEAD moved since verification)");
    }
    if (git.dirty) return fail("working tree is dirty; re-run verify on a clean tree");
    writeState({ failures: 0, updatedAt: new Date().toISOString() });
    return EXIT.OK;
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}

// ---------------------------------------------------------------------------
// Phase 2 — stateful assurance verbs
// ---------------------------------------------------------------------------

async function cmdState(args: string[]): Promise<number> {
  const baseUrl = argValue(args, "--url");
  if (!baseUrl) {
    console.error("designproof state: --url <http://host:port> is required");
    return EXIT.ERROR;
  }
  const routes = listArg(argValue(args, "--routes")) ?? ["/"];
  const roles = listArg(argValue(args, "--roles"));
  const states = listArg(argValue(args, "--states")) as StateMatrixState[] | undefined;
  const environments = listArg(argValue(args, "--environments")) as StateMatrixEnvironment[] | undefined;
  const outDir = path.resolve(argValue(args, "--out") ?? ".designproof/state");
  try {
    const report: StateMatrixResult = await runStateMatrix({
      baseUrl,
      routes,
      roles,
      states,
      environments,
      executablePath: argValue(args, "--chromium"),
      outDir,
      timeoutMs: argValue(args, "--timeout") ? Number(argValue(args, "--timeout")) : undefined,
    });
    ensureDir(outDir);
    writeFileSync(path.join(outDir, "state-matrix.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
    if (hasFlag(args, "--json")) printJson(report);
    else {
      for (const rule of report.rules) {
        if (rule.status !== "PASS") console.log(`${rule.ruleId} ${rule.status} — ${rule.title}`);
      }
      console.log(
        `designproof state: ${report.status} (${report.rules.filter((r) => r.status === "FAIL").length} failed, ${report.coverage.totals.tested}/${report.coverage.totals.cells} cells tested, ${report.coverage.totals.skipped} skipped) production=${report.production}`,
      );
    }
    if (!report.production) return EXIT.ERROR;
    return report.status === "FAIL" ? EXIT.FAIL : EXIT.OK;
  } catch (error) {
    console.error(
      `designproof state: ${error instanceof ProbeError ? `[${error.code}] ` : ""}${error instanceof Error ? error.message : String(error)}`,
    );
    return EXIT.ERROR;
  }
}

async function cmdAgentUi(args: string[]): Promise<number> {
  const baseUrl = argValue(args, "--url");
  if (!baseUrl) {
    console.error("designproof agent-ui: --url <http://host:port> is required");
    return EXIT.ERROR;
  }
  const outDir = path.resolve(argValue(args, "--out") ?? ".designproof/agent-ui");
  try {
    const report: AgentUiResult = await runAgentUiHarness({
      baseUrl,
      route: argValue(args, "--route") ?? "/",
      executablePath: argValue(args, "--chromium"),
      timeoutMs: argValue(args, "--timeout") ? Number(argValue(args, "--timeout")) : undefined,
      outDir,
    });
    ensureDir(outDir);
    writeFileSync(path.join(outDir, "agent-ui.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
    if (hasFlag(args, "--json")) printJson(report);
    else {
      for (const rule of report.rules) {
        if (rule.status !== "PASS") console.log(`${rule.ruleId} ${rule.status} — ${rule.title}`);
      }
      console.log(
        `designproof agent-ui: ${report.status} (${report.rules.filter((r) => r.status === "FAIL").length} failed, ${report.rules.filter((r) => r.status === "SKIPPED_UNVERIFIED").length} skipped) production=${report.production}`,
      );
    }
    if (!report.production) return EXIT.ERROR;
    return report.status === "FAIL" ? EXIT.FAIL : EXIT.OK;
  } catch (error) {
    console.error(
      `designproof agent-ui: ${error instanceof ProbeError ? `[${error.code}] ` : ""}${error instanceof Error ? error.message : String(error)}`,
    );
    return EXIT.ERROR;
  }
}

async function cmdMotion(args: string[]): Promise<number> {
  const baseUrl = argValue(args, "--url");
  if (!baseUrl) {
    console.error("designproof motion: --url <http://host:port> is required");
    return EXIT.ERROR;
  }
  const outDir = path.resolve(argValue(args, "--out") ?? ".designproof/motion");
  try {
    const report = await runMotionQa({
      baseUrl,
      route: argValue(args, "--route") ?? "/",
      executablePath: argValue(args, "--chromium"),
      headed: hasFlag(args, "--headless") ? false : true,
      deviceScaleFactor: argValue(args, "--dpr") ? Number(argValue(args, "--dpr")) : 2,
      timeoutMs: argValue(args, "--timeout") ? Number(argValue(args, "--timeout")) : undefined,
      outDir,
    });
    ensureDir(outDir);
    writeFileSync(path.join(outDir, "motion-qa.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
    if (hasFlag(args, "--json")) printJson(report);
    else {
      console.log(
        `designproof motion: ${report.status} (headed=${report.environment.headed} dpr=${report.environment.deviceScaleFactor} production=${report.environment.production})`,
      );
      if (report.measurements.p95FrameDeltaMs !== null) {
        console.log(
          `  frames=${report.measurements.frames} p50=${report.measurements.p50FrameDeltaMs}ms p95=${report.measurements.p95FrameDeltaMs}ms longTasks=${report.measurements.longTasks} inp=${report.measurements.inpMs}ms (lab proxy) reducedMotion=${report.measurements.reducedMotion}`,
        );
      }
      for (const gap of report.gaps) console.log(`  gap ${gap.area}: ${gap.reason}`);
      if (report.reason) console.log(`  reason: ${report.reason}`);
    }
    if (report.status === "PASS") return EXIT.OK;
    if (report.status === "FAIL") return EXIT.FAIL;
    return EXIT.SKIPPED_UNVERIFIED;
  } catch (error) {
    console.error(
      `designproof motion: ${error instanceof ProbeError ? `[${error.code}] ` : ""}${error instanceof Error ? error.message : String(error)}`,
    );
    return EXIT.ERROR;
  }
}

async function cmdA11y(args: string[]): Promise<number> {
  const baseUrl = argValue(args, "--url");
  if (!baseUrl) {
    console.error("designproof a11y: --url <http://host:port> is required");
    return EXIT.ERROR;
  }
  const routes = listArg(argValue(args, "--routes")) ?? ["/"];
  const outDir = path.resolve(argValue(args, "--out") ?? ".designproof/a11y");
  try {
    const pack = await runAccessibilityEvidencePack({
      baseUrl,
      routes,
      outDir,
      executablePath: argValue(args, "--chromium"),
      timeoutMs: argValue(args, "--timeout") ? Number(argValue(args, "--timeout")) : undefined,
    });
    if (hasFlag(args, "--json")) printJson(pack);
    else {
      for (const gate of pack.gates) {
        if (gate.status !== "PASS") console.log(`${gate.id} ${gate.status} — ${gate.title}`);
      }
      console.log(
        `designproof a11y: ${pack.status} (${pack.gates.filter((g) => g.status === "FAIL").length} failed, axe=${pack.axe.status} violations=${pack.axe.violations ?? "n/a"}, manual checklist=${pack.manualChecklist.length} pending)`,
      );
      console.log(`  evidence pack: ${outDir} (JSON/HTML/PDF; not legal certification)`);
    }
    return pack.status === "FAIL" ? EXIT.FAIL : EXIT.OK;
  } catch (error) {
    console.error(
      `designproof a11y: ${error instanceof ProbeError ? `[${error.code}] ` : ""}${error instanceof Error ? error.message : String(error)}`,
    );
    return EXIT.ERROR;
  }
}

async function cmdParity(args: string[]): Promise<number> {
  const fixture = argValue(args, "--fixture");
  const caseId = argValue(args, "--case");
  try {
    let inputs: ParityInputs;
    if (fixture) {
      inputs = loadParityFixture(path.resolve(fixture), caseId ?? path.basename(path.resolve(fixture)));
    } else {
      const goal = argValue(args, "--goal");
      const live = argValue(args, "--live");
      const computed = argValue(args, "--computed");
      const regions = argValue(args, "--regions");
      if (!goal || !live || !computed || !regions) {
        console.error(
          "designproof parity: provide --fixture <dir> or all of --goal <png> --live <png> --computed <json> --regions <json>",
        );
        return EXIT.ERROR;
      }
      const geometry = JSON.parse(readFileSync(regions, "utf8")) as {
        goal: Array<{ id: string; x: number; y: number; width: number; height: number }>;
        live: Array<{ id: string; x: number; y: number; width: number; height: number }>;
        tokens?: Record<string, string>;
      };
      inputs = {
        caseId: caseId ?? "parity",
        goalPng: readFileSync(goal),
        livePng: readFileSync(live),
        computedCss: JSON.parse(readFileSync(computed, "utf8")) as Record<string, Record<string, string | number>>,
        geometry: { goal: geometry.goal, live: geometry.live },
        ...(geometry.tokens ? { tokens: geometry.tokens } : {}),
      };
    }
    const report: ParityResult = evaluateParity(inputs);
    const out = argValue(args, "--out");
    if (out) {
      const resolved = path.resolve(out);
      const file = resolved.endsWith(".json") ? resolved : path.join(resolved, "parity.json");
      ensureDir(path.dirname(file));
      writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    }
    if (hasFlag(args, "--json")) printJson(report);
    else {
      for (const rule of report.rules) {
        if (rule.status !== "PASS") console.log(`${rule.ruleId} ${rule.status} — ${rule.title}`);
      }
      for (const action of report.actions) {
        console.log(`${action.property} ${action.region}: ${action.goal} ← ${action.actual} (${action.delta}) — ${action.action}`);
      }
      console.log(`designproof parity: ${report.status} (${report.actions.length} action(s), case=${report.caseId})`);
    }
    return report.status === "FAIL" ? EXIT.FAIL : EXIT.OK;
  } catch (error) {
    console.error(`designproof parity: ${error instanceof Error ? error.message : String(error)}`);
    return EXIT.ERROR;
  }
}

// ---------------------------------------------------------------------------
// Usage + router
// ---------------------------------------------------------------------------

export const DP_USAGE = `designproof — proof core CLI

Usage:
  designproof init [--dir .] [--grammar dashboard|marketing|editorial|agent-ui] [--force]
  designproof compile [--root .] [--design DESIGN.md] [--tokens design.tokens.json] [--out .designproof/contract]
  designproof scan [paths...] [--tokens file] [--json] [--out file]
  designproof probe --url <url> [--routes /] [--out dir] [--json]
  designproof budget --url <url> [--routes /,/pricing] [--root .] [--out dir]
  designproof verify --root . [--url <url>] [--receipt] [--budget] [--routes /] [--json]
  designproof verify-receipt <receipt.json> [--registry file] [--artifact-root dir] [--check-artifacts]
  designproof hook post-tool-use [--file path] [--tokens file]
  designproof hook stop [--root .]
  designproof state --url <url> [--routes /] [--roles guest,member] [--states ...] [--environments ...] [--out dir] [--json]
  designproof agent-ui --url <url> [--route /] [--out dir] [--json]
  designproof motion --url <url> [--route /] [--headless] [--out dir] [--json]
  designproof a11y --url <url> [--routes /] [--out dir] [--json]
  designproof parity --fixture <dir> [--case id] [--out dir|file] [--json]
  designproof parity --goal <png> --live <png> --computed <json> --regions <json> [--out dir|file] [--json]
  designproof stage --stage <brief|concepts|moodboard|art-direction|imagery|key-screen|sections|refinement> [--run file] [--input file] [--at iso]
  designproof kit --name <name> --grammar <grammar> --out <dir> [--grammars a,b] [--tokens file] [--requirements file] [--description text] [--json]
  designproof memory [--dir .designproof/memory] [--at iso]
  designproof episode --record <episode.json> [--out dir] [--allow-incomplete] | --verify <dir>
  designproof data <record|consent|revoke|status|delete|sync|build|train|ablate|verify-b2> [flags]
  designproof skill <ingest|status|trial|approve|promote|rollback> [flags]
  designproof bench <verify-suite|run|score|leaderboard|state-report|holdout-seal|holdout-unseal> [flags]
  designproof trust <keygen|sign-receipt|verify-trusted|badge|comment|verify-page|staleness|review|oidc-claims> [flags]
  designproof team <sync|op|rbac|meter|audit|audit-verify|flags|serve> [flags]
  designproof pack <validate|sign|verify|evaluate|register|lock|verify-lock> [flags]
  designproof help

Exit codes: 0 PASS/PROVISIONAL, 1 tool/integrity error, 2 FAIL, 3 motion SKIPPED_UNVERIFIED.
Receipts are self-attested local unless verified as trusted CI/OIDC replay.
Motion QA requires a headed DPR-2 production run; headless/dev runs return SKIPPED_UNVERIFIED.
Accessibility evidence packs are engineering artifacts, not legal certification.
`;

export const DP_VERBS = new Set([
  "init",
  "compile",
  "scan",
  "probe",
  "budget",
  "verify",
  "verify-receipt",
  "hook",
  "state",
  "agent-ui",
  "motion",
  "a11y",
  "parity",
  "stage",
  "kit",
  "memory",
  "episode",
  "data",
  "skill",
  "bench",
  "trust",
  "team",
  "pack",
]);

export async function runDpVerb(verb: string, args: string[]): Promise<number> {
  switch (verb) {
    case "init":
      return cmdInit(args);
    case "compile":
      return cmdCompile(args);
    case "scan":
      return cmdScan(args);
    case "probe":
      return cmdProbe(args);
    case "budget":
      return cmdBudget(args);
    case "verify":
      return cmdVerify(args);
    case "verify-receipt":
      return cmdVerifyReceipt(args);
    case "hook":
      return cmdHook(args);
    case "state":
      return cmdState(args);
    case "agent-ui":
      return cmdAgentUi(args);
    case "motion":
      return cmdMotion(args);
    case "a11y":
      return cmdA11y(args);
    case "parity":
      return cmdParity(args);
    case "stage":
      return cmdStage(args);
    case "kit":
      return cmdKit(args);
    case "memory":
      return cmdMemory(args);
    case "episode":
      return cmdEpisode(args);
    case "data":
      return cmdData(args);
    case "skill":
      return cmdSkill(args);
    case "bench":
      return cmdBench(args);
    case "trust":
      return cmdTrust(args);
    case "team":
      return cmdTeam(args);
    case "pack":
      return cmdPack(args);
    default:
      console.error(DP_USAGE);
      return EXIT.ERROR;
  }
}
