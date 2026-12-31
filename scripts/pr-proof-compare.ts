#!/usr/bin/env tsx
/**
 * Compare two DesignProofReport JSON files (or a live preview vs a committed baseline)
 * using the same compareProofReports verdict as /api/proof/verify mode=compare.
 *
 * Env:
 *   DESIGNPROOF_BEFORE_REPORT  path to before DesignProofReport JSON (default: fixtures/reports/designproof-report.json)
 *   DESIGNPROOF_AFTER_REPORT   path to after DesignProofReport JSON (optional if DESIGNPROOF_PREVIEW_URL set)
 *   DESIGNPROOF_PREVIEW_URL    if set and DESIGNPROOF_AFTER_REPORT unset, diagnose this URL as "after"
 *   DESIGNPROOF_PROOF_URL      URL label recorded in proof (defaults to preview or before capture url)
 *   DESIGNPROOF_FAIL_ON        comma list of statuses that fail the job (default: failed)
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { captureUrl, compareProofReports, diagnoseCapture, loadDesignDoc, shouldApplyDesignDoc } from "@designproof/core";
import { DesignProofReport } from "@designproof/schema";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, "..");

function resolveRepoPath(p: string): string {
  if (isAbsolute(p)) return p;
  const fromCwd = resolve(process.cwd(), p);
  if (existsSync(fromCwd)) return fromCwd;
  return join(repoRoot, p);
}

async function loadReport(path: string): Promise<DesignProofReport> {
  return DesignProofReport.parse(JSON.parse(readFileSync(resolveRepoPath(path), "utf8")));
}

async function main(): Promise<void> {
  const beforePath = process.env.DESIGNPROOF_BEFORE_REPORT ?? "fixtures/reports/designproof-report.json";
  const afterPath = process.env.DESIGNPROOF_AFTER_REPORT;
  const previewUrl = process.env.DESIGNPROOF_PREVIEW_URL ?? process.env.PREVIEW_URL ?? "";
  const failOn = new Set(
    (process.env.DESIGNPROOF_FAIL_ON ?? "failed")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );

  const compareSelf = process.env.DESIGNPROOF_COMPARE_SELF === "1" || process.env.DESIGNPROOF_COMPARE_SELF === "true";

  let beforeReport: DesignProofReport;
  let afterReport: DesignProofReport;

  if (compareSelf && previewUrl) {
    // Live smoke: diagnose the preview once and compare the report to itself.
    // Avoid scoring the generic-app fixture against an unrelated DesignProof web preview.
    const capture = await captureUrl(previewUrl);
    const designDoc = shouldApplyDesignDoc(previewUrl) ? await loadDesignDoc() : undefined;
    const live = diagnoseCapture(capture, undefined, designDoc);
    beforeReport = live;
    afterReport = live;
  } else {
    beforeReport = await loadReport(beforePath);
    if (afterPath) {
      afterReport = await loadReport(afterPath);
    } else if (previewUrl) {
      const capture = await captureUrl(previewUrl);
      const designDoc = shouldApplyDesignDoc(previewUrl) ? await loadDesignDoc() : undefined;
      afterReport = diagnoseCapture(capture, undefined, designDoc);
    } else {
      console.error("Set DESIGNPROOF_AFTER_REPORT or DESIGNPROOF_PREVIEW_URL for the after report.");
      process.exit(1);
    }
  }

  const url = process.env.DESIGNPROOF_PROOF_URL || previewUrl || afterReport.capture.url || beforeReport.capture.url;
  const { status, proof } = compareProofReports(beforeReport, afterReport, url);

  const outPath = resolveRepoPath(process.env.DESIGNPROOF_PROOF_REPORT_PATH ?? "designproof-proof-compare.json");
  writeFileSync(outPath, JSON.stringify({ status, proof, beforeScore: proof.beforeScore, afterScore: proof.afterScore }, null, 2));

  const lines = [
    "## DesignProof — report compare",
    "",
    `**Status:** \`${status}\``,
    `**URL:** ${url}`,
    `**Score:** ${proof.beforeScore.toFixed(1)} → ${proof.afterScore.toFixed(1)} (Δ ${proof.scoreDelta.toFixed(1)})`,
    `**Findings:** ${proof.findingsBefore} → ${proof.findingsAfter}`,
    `**Focus coverage:** ${proof.focusBefore.toFixed(2)} → ${proof.focusAfter.toFixed(2)}`,
    `**Screenshot changed:** ${proof.screenshotsDiffer ? "yes" : "no"}`,
    `**Structure regressed:** ${proof.structureRegressed ? "yes" : "no"}`,
    "",
  ];
  const markdown = lines.join("\n");
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
  }

  if (failOn.has(status)) {
    console.error(`Proof compare status "${status}" is in DESIGNPROOF_FAIL_ON (${[...failOn].join(", ")}).`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
