import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Page } from "playwright";
import { detectDevServer, launchChromium, ProbeError } from "./chromium";
import { runProbe } from "./probe";

/**
 * Accessibility Evidence Vault — WCAG 2.2 AA runtime evidence plus optional
 * axe-core supplementary coverage, a manual-review checklist for undecidable
 * criteria, and a dated, hashed evidence pack with HTML/PDF exports and a
 * VPAT/ACR draft mapped to EAA, ADA Title II and EN 301 549.
 *
 * This is an engineering evidence artifact, NOT legal certification. The pack
 * carries that disclaimer in JSON, HTML and PDF.
 */

export const A11Y_DISCLAIMER =
  "This accessibility evidence pack is a dated, self-attested engineering artifact. It is NOT legal certification, NOT a legal conformance claim, and NOT a certified VPAT/ACR. axe-core coverage is supplementary and does not replace rendered browser checks or qualified manual review. Review with accessibility professionals and legal counsel before making any compliance statement.";

export const A11Y_STANDARDS = {
  eaa: "Directive (EU) 2019/882 (European Accessibility Act), mapped to EN 301 549 V3.2.1 / WCAG 2.2 AA",
  adaTitleII: "28 CFR Part 35 (ADA Title II web/mobile rule), mapped to WCAG 2.1 AA / 2.2 AA",
  en301549: "EN 301 549 V3.2.1 clauses 9/11 mapped to WCAG 2.2 AA",
} as const;

export interface AccessibilityEvidenceOptions {
  baseUrl: string;
  routes?: string[];
  outDir: string;
  executablePath?: string;
  timeoutMs?: number;
  /** Skip running probe/axe (for pure pack-rendering tests). */
  skipRuntime?: boolean;
}

type A11yStatus = "PASS" | "FAIL" | "SKIPPED_UNVERIFIED";

export interface AccessibilityGate {
  id: string;
  title: string;
  wcag: string;
  status: A11yStatus;
  severity?: string;
  details: Array<Record<string, unknown>>;
  reason?: string;
}

export interface ManualChecklistItem {
  id: string;
  wcag: string;
  criterion: string;
  whyManual: string;
  status: "manual_review_required" | "reviewed_pass" | "reviewed_fail" | "not_applicable";
  reviewer: string | null;
  reviewedAt: string | null;
  notes: string;
}

export interface VpatDraftRow {
  criterion: string;
  level: "A" | "AA" | "AAA";
  wcag22: string;
  en301549: string;
  eaa: string;
  adaTitleII: string;
  conformance: "supports" | "partially_supports" | "does_not_support" | "not_evaluated";
  remarks: string;
}

export interface EvidenceArtifactRecord {
  id: string;
  kind: "evidence-json" | "evidence-html" | "evidence-pdf" | "screenshot";
  path: string;
  sha256: string;
  bytes: number;
}

export interface AccessibilityEvidenceResult {
  schemaVersion: 1;
  status: "PASS" | "FAIL" | "PROVISIONAL";
  generatedAt: string;
  baseUrl: string;
  routes: string[];
  verifier: { name: string; version: string };
  disclaimer: string;
  gates: AccessibilityGate[];
  axe: {
    status: "run" | "not_run";
    tool: "axe-core";
    version: string | null;
    violations: number | null;
    reason: string;
    replacesRenderedChecks: false;
  };
  manualChecklist: ManualChecklistItem[];
  vpatDraft: VpatDraftRow[];
  standards: { eaa: string; adaTitleII: string; en301549: string };
  artifacts: EvidenceArtifactRecord[];
  packHash: string;
}

const MANUAL_CHECKLIST: Array<{ id: string; wcag: string; criterion: string; whyManual: string }> = [
  { id: "manual-alt-quality", wcag: "1.1.1", criterion: "Non-text content has an equivalent text alternative", whyManual: "Automation can detect missing alt but cannot judge whether alt conveys the same purpose." },
  { id: "manual-media", wcag: "1.2.1-1.2.5", criterion: "Prerecorded and live media have captions, audio description or transcripts", whyManual: "Media alternatives and accuracy require human review." },
  { id: "manual-structure", wcag: "1.3.1", criterion: "Information and relationships are programmatically determinable and meaningful", whyManual: "Semantic correctness and reading order need human inspection." },
  { id: "manual-sequence", wcag: "1.3.2", criterion: "Meaningful sequence is preserved when linearised", whyManual: "Depends on content meaning and assistive-technology experience." },
  { id: "manual-orientation", wcag: "1.3.4", criterion: "Content is not restricted to a single display orientation unless essential", whyManual: "Essentiality is a product decision." },
  { id: "manual-input-purpose", wcag: "1.3.5", criterion: "Input purpose is identified programmatically where appropriate", whyManual: "Requires matching fields to user-data purposes." },
  { id: "manual-use-of-color", wcag: "1.4.1", criterion: "Colour is not the only visual means of conveying information", whyManual: "Colour-only meaning needs contextual human review (some cases are covered by diff/state checks)." },
  { id: "manual-images-of-text", wcag: "1.4.5", criterion: "Images of text are avoided except for essential presentation", whyManual: "Essentiality is a design decision." },
  { id: "manual-non-text-contrast", wcag: "1.4.11", criterion: "UI components and graphical objects have 3:1 non-text contrast", whyManual: "Boundary and state contrast requires visual inspection beyond sampled text contrast." },
  { id: "manual-content-on-hover", wcag: "1.4.13", criterion: "Hover/focus content is dismissible, hoverable and persistent", whyManual: "Requires interactive inspection of overlays and tooltips." },
  { id: "manual-keyboard-all", wcag: "2.1.1", criterion: "All functionality is operable through a keyboard interface", whyManual: "Runtime tab checks sample focus order but cannot exercise every custom widget." },
  { id: "manual-no-trap-intent", wcag: "2.1.2", criterion: "Keyboard focus can move away from every component", whyManual: "Modals and intentional focus management need manual review." },
  { id: "manual-timing", wcag: "2.2.1/2.2.2", criterion: "Time limits can be extended and moving content can be paused/stopped", whyManual: "Depends on product behaviour and user control availability." },
  { id: "manual-flashes", wcag: "2.3.1", criterion: "No content flashes more than three times per second", whyManual: "Requires frame-level visual analysis of media." },
  { id: "manual-page-titles", wcag: "2.4.2", criterion: "Pages have titles that describe topic or purpose", whyManual: "Runtime checks title presence; descriptive quality is human judgement." },
  { id: "manual-link-purpose", wcag: "2.4.4", criterion: "Link purpose can be determined from link text or context", whyManual: "Requires semantic reading of surrounding content." },
  { id: "manual-headings", wcag: "2.4.6", criterion: "Headings and labels describe topic or purpose", whyManual: "Descriptive quality needs human review." },
  { id: "manual-focus-not-obscured", wcag: "2.4.11", criterion: "Focus is not entirely hidden by author-created content", whyManual: "Requires inspecting sticky headers, overlays and scroll positions." },
  { id: "manual-language-parts", wcag: "3.1.2", criterion: "Language of parts is programmatically determinable where needed", whyManual: "Requires knowing which passages change language." },
  { id: "manual-consistent-help", wcag: "3.2.6", criterion: "Help mechanisms occur in a consistent relative order", whyManual: "Cross-page consistency needs human comparison." },
  { id: "manual-error-suggestion", wcag: "3.3.3", criterion: "Error messages suggest corrections where known", whyManual: "Quality of suggestions is a content judgement." },
  { id: "manual-error-prevention", wcag: "3.3.4", criterion: "Legal/financial/data submissions are reviewable, correctable or confirmable", whyManual: "Depends on business process and transaction semantics." },
  { id: "manual-redundant-entry", wcag: "3.3.7", criterion: "Previously entered information is auto-populated or available", whyManual: "Requires multi-step flow review." },
  { id: "manual-status-messages", wcag: "4.1.3", criterion: "Status messages are programmatically determinable without receiving focus", whyManual: "Requires screen-reader testing of live regions." },
];

function manualChecklist(): ManualChecklistItem[] {
  return MANUAL_CHECKLIST.map((item) => ({
    id: item.id,
    wcag: item.wcag,
    criterion: item.criterion,
    whyManual: item.whyManual,
    status: "manual_review_required",
    reviewer: null,
    reviewedAt: null,
    notes: "Pending qualified human review; automated evidence does not decide this criterion.",
  }));
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    const output: Record<string, unknown> = {};
    for (const [key, val] of entries) output[key] = canonicalize(val);
    return output;
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

export function sha256Hex(content: string | Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

function axeSource(): { version: string; source: string } | null {
  try {
    const require = createRequire(import.meta.url);
    const entry = require.resolve("axe-core");
    const dir = dirname(entry);
    const source = readFileSync(join(dir, "axe.min.js"), "utf8");
    let version = "unknown";
    try {
      version = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version as string;
    } catch {
      // version unknown
    }
    return { version, source };
  } catch {
    return null;
  }
}

function aggregateProbeGate(
  id: string,
  title: string,
  wcag: string,
  severity: string,
  probeGates: Array<{ id: string; status: string; viewport: string; route: string; details?: string; reason?: string }>,
  probeGateId: string = id,
): AccessibilityGate {
  const related = probeGates.filter((gate) => gate.id === probeGateId);
  if (related.length === 0) {
    return {
      id,
      title,
      wcag,
      severity,
      status: "SKIPPED_UNVERIFIED",
      details: [],
      reason: "probe gate was not produced",
    };
  }
  const failed = related.filter((gate) => gate.status === "FAIL");
  const notRun = related.filter((gate) => gate.status === "NOT_RUN");
  const details = (failed.length > 0 ? failed : related).slice(0, 20).map((gate) => ({
    viewport: gate.viewport,
    route: gate.route,
    status: gate.status,
    ...(gate.details ? { details: gate.details } : {}),
    ...(gate.reason ? { reason: gate.reason } : {}),
  }));
  return {
    id,
    title,
    wcag,
    severity,
    status: failed.length > 0 ? "FAIL" : notRun.length > 0 ? "SKIPPED_UNVERIFIED" : "PASS",
    details,
    ...(notRun.length > 0 && failed.length === 0 ? { reason: "some probe gates were NOT_RUN" } : {}),
  };
}

async function runAxe(page: Page): Promise<{ violations: number; details: Array<Record<string, unknown>> } | null> {
  const axe = axeSource();
  if (!axe) return null;
  try {
    await page.addScriptTag({ content: axe.source });
    const results = (await page.evaluate(async () => {
      const w = window as unknown as { axe?: { run: (context: Document, options: Record<string, unknown>) => Promise<{ violations: Array<{ id: string; impact?: string; help: string; nodes: unknown[] }> }> } };
      if (!w.axe) return null;
      const output = await w.axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      });
      return output.violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact ?? "unknown",
        help: violation.help,
        nodes: violation.nodes.length,
      }));
    })) as Array<Record<string, unknown>> | null;
    if (!results) return null;
    return { violations: results.length, details: results.slice(0, 25) };
  } catch {
    return null;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildVpatDraft(gates: AccessibilityGate[], manual: ManualChecklistItem[]): VpatDraftRow[] {
  const byId = new Map(gates.map((gate) => [gate.id, gate]));
  const rows: VpatDraftRow[] = [];
  const addGateRow = (
    id: string,
    criterion: string,
    wcag: string,
    section: string,
    enClause: string,
    eaa: string,
    ada: string,
  ) => {
    const gate = byId.get(id);
    const conformance: VpatDraftRow["conformance"] =
      !gate || gate.status === "SKIPPED_UNVERIFIED"
        ? "not_evaluated"
        : gate.status === "FAIL"
          ? "does_not_support"
          : "supports";
    rows.push({
      criterion,
      level: "AA",
      wcag22: `WCAG 2.2 SC ${wcag}`,
      en301549: `${section} / EN 301 549 ${enClause}`,
      eaa: eaa,
      adaTitleII: ada,
      conformance,
      remarks:
        gate
          ? `${gate.title}. Evidence: ${gate.id}=${gate.status}. Engineering evidence only, not legal certification.`
          : `${criterion}: no automated evidence collected; manual review required.`,
    });
  };

  addGateRow("a11y.contrast", "1.4.3 Contrast (Minimum)", "1.4.3", "9.1.4.3", "9.1.4.3", "Annex I §I.1(c), §I.2", "35.200(b)(1), 35.201");
  addGateRow("a11y.focus-visible", "2.4.7 Focus Visible", "2.4.7", "9.2.4.7", "9.2.4.7", "Annex I §I.1(c)", "35.200(b)(1), 35.201");
  addGateRow("a11y.accessible-name", "4.1.2 Name, Role, Value", "4.1.2", "9.4.1.2", "9.4.1.2", "Annex I §I.1(c)", "35.200(b)(1), 35.201");
  addGateRow("a11y.target-size", "2.5.8 Target Size (Minimum)", "2.5.8", "9.2.5.8", "9.2.5.8", "Annex I §I.2", "35.200(b)(1), 35.201");
  addGateRow("a11y.reflow", "1.4.10 Reflow", "1.4.10", "9.1.4.10", "9.1.4.10", "Annex I §I.2", "35.200(b)(1), 35.201");
  addGateRow("a11y.text-clipping", "1.4.4 Resize Text (clipping proxy)", "1.4.4", "9.1.4.4", "9.1.4.4", "Annex I §I.2", "35.200(b)(1), 35.201");
  addGateRow("a11y.keyboard-trap", "2.1.2 No Keyboard Trap", "2.1.2", "9.2.1.2", "9.2.1.2", "Annex I §I.2", "35.200(b)(1), 35.201");
  addGateRow("a11y.reduced-motion", "2.3.3 Animation from Interactions", "2.3.3", "9.2.3.3", "9.2.3.3", "Annex I §I.2", "35.200(b)(1), 35.201");
  addGateRow("a11y.language", "3.1.1 Language of Page", "3.1.1", "9.3.1.1", "9.3.1.1", "Annex I §I.2", "35.200(b)(1), 35.201");
  addGateRow("a11y.page-title", "2.4.2 Page Titled", "2.4.2", "9.2.4.2", "9.2.4.2", "Annex I §I.2", "35.200(b)(1), 35.201");

  for (const item of manual) {
    rows.push({
      criterion: item.criterion,
      level: "AA",
      wcag22: `WCAG 2.2 SC ${item.wcag}`,
      en301549: `EN 301 549 V3.2.1 mapped clause for SC ${item.wcag}`,
      eaa: "Directive (EU) 2019/882 — Annex I (mapped via EN 301 549)",
      adaTitleII: "28 CFR Part 35 — WCAG 2.1 AA / 2.2 AA (mapped)",
      conformance: item.status === "reviewed_pass" ? "supports" : item.status === "reviewed_fail" ? "does_not_support" : "not_evaluated",
      remarks: `${item.status === "manual_review_required" ? "Manual review required" : `Manual review: ${item.status}`} — ${item.whyManual} Not legal certification.`,
    });
  }
  return rows;
}

export function renderEvidenceHtml(pack: AccessibilityEvidenceResult): string {
  const row = (cells: string[]) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`;
  const gateRows = pack.gates
    .map(
      (gate) =>
        row([
          escapeHtml(gate.id),
          escapeHtml(gate.title),
          escapeHtml(gate.wcag),
          `<span class="status ${gate.status}">${gate.status}</span>`,
          escapeHtml(gate.reason ?? `${gate.details.length} detail(s)`),
        ]),
    )
    .join("\n");
  const manualRows = pack.manualChecklist
    .map(
      (item) =>
        row([
          escapeHtml(item.wcag),
          escapeHtml(item.criterion),
          escapeHtml(item.status),
          escapeHtml(item.whyManual),
        ]),
    )
    .join("\n");
  const vpatRows = pack.vpatDraft
    .map(
      (rowItem) =>
        row([
          escapeHtml(rowItem.criterion),
          escapeHtml(rowItem.wcag22),
          escapeHtml(rowItem.en301549),
          escapeHtml(rowItem.conformance),
          escapeHtml(rowItem.remarks),
        ]),
    )
    .join("\n");
  const axeRows = [
    row(["Status", escapeHtml(pack.axe.status)]),
    row(["Version", escapeHtml(pack.axe.version ?? "not installed")]),
    row(["Violations", pack.axe.violations === null ? "not measured" : String(pack.axe.violations)]),
    row(["Replaces rendered checks", "false"]),
    row(["Note", escapeHtml(pack.axe.reason)]),
  ].join("\n");
  const artifactRows = pack.artifacts
    .map(
      (artifact) =>
        row([
          escapeHtml(artifact.id),
          escapeHtml(artifact.kind),
          escapeHtml(artifact.path),
          `<code>${escapeHtml(artifact.sha256)}</code>`,
          String(artifact.bytes),
        ]),
    )
    .join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>DesignProof accessibility evidence — ${escapeHtml(pack.generatedAt)}</title>
<style>
  body { font: 13px/1.5 -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; color: #16130f; margin: 28px; }
  h1 { font-size: 22px; margin: 0 0 6px; }
  h2 { font-size: 15px; margin: 24px 0 8px; border-bottom: 1px solid #d8d2c6; padding-bottom: 4px; }
  .meta { color: #5d574d; margin-bottom: 14px; }
  .disclaimer { border: 1px solid #8a2b1f; background: #fff4f1; color: #5c1c13; padding: 10px 12px; margin: 14px 0; }
  .notice { border: 1px solid #9a7b2f; background: #fff9e8; padding: 10px 12px; margin: 14px 0; }
  table { border-collapse: collapse; width: 100%; margin-bottom: 12px; }
  th, td { border: 1px solid #d8d2c6; padding: 5px 7px; text-align: left; vertical-align: top; }
  th { background: #f4f0e8; }
  code { font: 11px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; word-break: break-all; }
  .status { font-weight: 600; }
  .PASS { color: #17613a; }
  .FAIL { color: #9b1c1c; }
  .SKIPPED_UNVERIFIED { color: #7a5a12; }
</style>
</head>
<body>
<h1>DesignProof Accessibility Evidence Pack</h1>
<div class="meta">
  Generated: ${escapeHtml(pack.generatedAt)} · Base URL: ${escapeHtml(pack.baseUrl)} · Routes: ${escapeHtml(pack.routes.join(", "))} ·
  Verifier: ${escapeHtml(pack.verifier.name)} ${escapeHtml(pack.verifier.version)} · Status: <strong>${escapeHtml(pack.status)}</strong> ·
  packHash: <code>${escapeHtml(pack.packHash)}</code>
</div>
<div class="disclaimer"><strong>Not legal certification.</strong> ${escapeHtml(pack.disclaimer)}</div>
<h2>Runtime WCAG 2.2 AA gates</h2>
<table>
  <thead><tr><th>Gate</th><th>Title</th><th>WCAG</th><th>Status</th><th>Details</th></tr></thead>
  <tbody>${gateRows}</tbody>
</table>
<h2>axe-core supplementary coverage</h2>
<div class="notice">axe-core is supplementary only and does not replace rendered browser checks or manual review. It does not substitute for the checks above.</div>
<table>
  <tbody>
    ${axeRows}
  </tbody>
</table>
<h2>Manual review checklist (undecidable criteria)</h2>
<table>
  <thead><tr><th>WCAG</th><th>Criterion</th><th>Status</th><th>Why manual</th></tr></thead>
  <tbody>${manualRows}</tbody>
</table>
<h2>VPAT / ACR draft mapping</h2>
<div class="notice">Draft only — not a certified VPAT or ACR and not legal advice. Standards: EAA: ${escapeHtml(pack.standards.eaa)}. ADA Title II: ${escapeHtml(pack.standards.adaTitleII)}. EN 301 549: ${escapeHtml(pack.standards.en301549)}.</div>
<table>
  <thead><tr><th>Criterion</th><th>WCAG 2.2</th><th>EN 301 549</th><th>Conformance (draft)</th><th>Remarks</th></tr></thead>
  <tbody>${vpatRows}</tbody>
</table>
<h2>Artifacts (SHA-256)</h2>
<table>
  <thead><tr><th>ID</th><th>Kind</th><th>Path</th><th>SHA-256</th><th>Bytes</th></tr></thead>
  <tbody>${artifactRows}</tbody>
</table>
</body>
</html>
`;
}

/** Run the accessibility evidence check and write JSON/HTML/PDF artifacts. */
export async function runAccessibilityEvidencePack(options: AccessibilityEvidenceOptions): Promise<AccessibilityEvidenceResult> {
  const generatedAt = new Date().toISOString();
  const routes = options.routes && options.routes.length > 0 ? options.routes : ["/"];
  const timeoutMs = options.timeoutMs ?? 20000;
  let target: URL;
  try {
    target = new URL(options.baseUrl);
  } catch {
    throw new ProbeError("INVALID_BASE_URL", `Invalid baseUrl: ${options.baseUrl}`);
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    throw new ProbeError("INVALID_BASE_URL", `baseUrl must be http(s): ${options.baseUrl}`);
  }
  mkdirSync(options.outDir, { recursive: true });
  const probeOutDir = join(options.outDir, "probe");
  const gates: AccessibilityGate[] = [];
  let screenshotArtifacts: EvidenceArtifactRecord[] = [];
  let axeInfo: AccessibilityEvidenceResult["axe"] = {
    status: "not_run",
    tool: "axe-core",
    version: null,
    violations: null,
    reason: "runtime skipped by option; axe-core was not executed",
    replacesRenderedChecks: false,
  };

  if (!options.skipRuntime) {
    // 1. DOM/rendered probe gates (contrast, focus, names, target size, clipping, overflow).
    const probe = await runProbe({
      baseUrl: options.baseUrl,
      routes,
      outDir: probeOutDir,
      executablePath: options.executablePath,
      timeoutMs,
    });
    screenshotArtifacts = probe.artifacts
      .filter((artifact) => artifact.path && artifact.sha256)
      .slice(0, 40)
      .map((artifact, index) => {
        let bytes = 0;
        try {
          bytes = readFileSync(artifact.path).length;
        } catch {
          bytes = 0;
        }
        return {
          id: `probe-${artifact.id ?? index}`,
          kind: "screenshot" as const,
          path: artifact.path,
          sha256: artifact.sha256,
          bytes,
        };
      });
    const probeGates = probe.gates as Array<{ id: string; status: string; viewport: string; route: string; details?: string; reason?: string }>;
    gates.push(aggregateProbeGate("a11y.contrast", "Composited text contrast meets 4.5:1 / 3:1 large text", "1.4.3", "P0", probeGates, "probe.contrast"));
    gates.push(aggregateProbeGate("a11y.focus-visible", "Focus indicator is visible on keyboard focus", "2.4.7", "P0", probeGates, "probe.focus-visible"));
    gates.push(aggregateProbeGate("a11y.accessible-name", "Interactive controls expose an accessible name", "4.1.2", "P0", probeGates, "probe.accessible-name"));
    gates.push(aggregateProbeGate("a11y.target-size", "Interactive target size meets 24px minimum", "2.5.8", "P1", probeGates, "probe.touch-target"));
    gates.push(aggregateProbeGate("a11y.text-clipping", "Text is not clipped in fixed-height containers", "1.4.4", "P1", probeGates, "probe.text-clipping"));

    // 2. Custom runtime checks + axe-core + PDF rendering in one browser.
    const axe = axeSource();
    let browser: Awaited<ReturnType<typeof launchChromium>> | null = null;
    try {
      browser = await launchChromium({ executablePath: options.executablePath });
      const context = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: 1,
        colorScheme: "light",
        reducedMotion: "no-preference",
        locale: "en-US",
        timezoneId: "UTC",
      });
      try {
        let production = true;
        const devReasons: string[] = [];
        let axeViolations = 0;
        const axeDetails: Array<Record<string, unknown>> = [];
        let axeRan = false;
        let axeVersion: string | null = null;
        let axeFailureReason = "";
        const langDetails: Array<Record<string, unknown>> = [];
        const titleDetails: Array<Record<string, unknown>> = [];
        const reflowDetails: Array<Record<string, unknown>> = [];
        const zoomDetails: Array<Record<string, unknown>> = [];
        const trapDetails: Array<Record<string, unknown>> = [];
        let trapTested = 0;
        const motionDetails: Array<Record<string, unknown>> = [];
        for (const route of routes) {
          const url = new URL(route, target).toString();
          const page = await context.newPage();
          page.setDefaultTimeout(timeoutMs);
          try {
            await page.goto(url, { waitUntil: "load", timeout: timeoutMs });
            const html = await page.content();
            const srcs = await page.evaluate(() => Array.from(document.scripts).map((s) => s.src).filter(Boolean));
            const devCheck = detectDevServer(html, srcs);
            if (!devCheck.production) {
              production = false;
              devReasons.push(...devCheck.reasons.map((reason) => reason.id));
            }
            // Language + page title.
            const meta = await page.evaluate(() => ({
              lang: document.documentElement.getAttribute("lang") ?? "",
              title: document.title.trim(),
            }));
            if (!meta.lang || meta.lang.trim().length === 0) {
              langDetails.push({ route, message: "html[lang] is missing or empty" });
            }
            if (meta.title.length === 0) {
              titleDetails.push({ route, message: "document.title is empty" });
            }
            // Keyboard trap probe.
            const focusables = await page.evaluate(() => {
              const nodes = Array.from(
                document.querySelectorAll<HTMLElement>(
                  "a[href], button, input:not([type='hidden']), select, textarea, [tabindex]:not([tabindex='-1'])",
                ),
              );
              return nodes.filter((el) => {
                const rect = el.getBoundingClientRect();
                return rect.width > 0 && rect.height > 0 && !(el as HTMLButtonElement).disabled;
              }).length;
            });
            if (focusables > 0) {
              trapTested += 1;
              await page.evaluate(() => (document.body as HTMLElement).focus?.());
              let sameSignatureStreak = 0;
              let lastSignature = "";
              let trappedSignature = "";
              let trappedCount = 0;
              for (let i = 0; i < Math.min(60, focusables + 12); i += 1) {
                await page.keyboard.press("Tab");
                const signature = await page.evaluate(() => {
                  const el = document.activeElement as HTMLElement | null;
                  if (!el || el === document.body) return "body";
                  return `${el.tagName.toLowerCase()}#${el.id}|${el.getAttribute("aria-label") ?? ""}|${el.textContent?.trim().slice(0, 24) ?? ""}`;
                });
                if (signature === lastSignature && signature !== "body") {
                  sameSignatureStreak += 1;
                } else {
                  sameSignatureStreak = 1;
                  lastSignature = signature;
                }
                if (sameSignatureStreak >= 5) {
                  trappedSignature = signature;
                  trappedCount += 1;
                  break;
                }
              }
              if (trappedSignature) {
                trapDetails.push({
                  route,
                  message: "focus stayed on the same control across repeated Tab presses",
                  control: trappedSignature,
                });
              }
            }
            // Axe-core supplementary coverage (per route).
            if (production && axe) {
              const axeResult = await runAxe(page);
              if (axeResult) {
                axeRan = true;
                axeVersion = axe.version;
                axeViolations += axeResult.violations;
                axeDetails.push(...axeResult.details.map((detail) => ({ route, ...detail })));
              } else {
                axeFailureReason = "axe-core script failed to execute in the page";
              }
            } else if (!axe) {
              axeFailureReason = "axe-core is not installed; supplementary scan skipped";
            }
          } finally {
            await page.close().catch(() => undefined);
          }
        }

        // Reflow at 320 CSS px.
        const reflowContext = await browser.newContext({
          viewport: { width: 320, height: 800 },
          deviceScaleFactor: 1,
          colorScheme: "light",
          reducedMotion: "no-preference",
          locale: "en-US",
          timezoneId: "UTC",
        });
        try {
          for (const route of routes) {
            const page = await reflowContext.newPage();
            try {
              await page.goto(new URL(route, target).toString(), { waitUntil: "domcontentloaded", timeout: timeoutMs });
              await page.waitForTimeout(80);
              const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
              if (overflow > 1) reflowDetails.push({ route, viewport: "320x800", overflowPx: overflow });
            } finally {
              await page.close().catch(() => undefined);
            }
          }
        } finally {
          await reflowContext.close().catch(() => undefined);
        }

        // 200% zoom equivalent: 640x400 CSS px at DPR 2.
        const zoomContext = await browser.newContext({
          viewport: { width: 640, height: 400 },
          deviceScaleFactor: 2,
          colorScheme: "light",
          reducedMotion: "no-preference",
          locale: "en-US",
          timezoneId: "UTC",
        });
        try {
          for (const route of routes) {
            const page = await zoomContext.newPage();
            try {
              await page.goto(new URL(route, target).toString(), { waitUntil: "domcontentloaded", timeout: timeoutMs });
              await page.waitForTimeout(80);
              const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
              if (overflow > 1) zoomDetails.push({ route, viewport: "640x400@2x", overflowPx: overflow });
            } finally {
              await page.close().catch(() => undefined);
            }
          }
        } finally {
          await zoomContext.close().catch(() => undefined);
        }

        // Reduced motion respected.
        const reducedContext = await browser.newContext({
          viewport: { width: 1280, height: 800 },
          deviceScaleFactor: 1,
          colorScheme: "light",
          reducedMotion: "reduce",
          locale: "en-US",
          timezoneId: "UTC",
        });
        let reducedTested = 0;
        try {
          for (const route of routes) {
            const page = await reducedContext.newPage();
            try {
              await page.goto(new URL(route, target).toString(), { waitUntil: "load", timeout: timeoutMs });
              await page.waitForTimeout(150);
              reducedTested += 1;
              const running = await page.evaluate(() => document.getAnimations().filter((animation) => animation.playState === "running").length);
              if (running > 0) {
                motionDetails.push({ route, runningAnimations: running, message: "animations still running under prefers-reduced-motion: reduce" });
              }
            } finally {
              await page.close().catch(() => undefined);
            }
          }
        } finally {
          await reducedContext.close().catch(() => undefined);
        }

        // Combine probe overflow with custom reflow.
        const overflowGate = aggregateProbeGate("probe.horizontal-overflow", "No horizontal overflow at 360px", "1.4.10", "P0", probe.gates as never);
        const probeOverflowFailed = overflowGate.status === "FAIL";
        const reflowFailed = reflowDetails.length > 0 || zoomDetails.length > 0 || probeOverflowFailed;
        gates.push({
          id: "a11y.reflow",
          title: "Content reflows at 320 CSS px and 200% zoom without horizontal scrolling",
          wcag: "1.4.10",
          severity: "P0",
          status: reflowFailed ? "FAIL" : "PASS",
          details: [
            ...reflowDetails,
            ...zoomDetails,
            ...(probeOverflowFailed ? (overflowGate.details as Array<Record<string, unknown>>) : []),
          ],
        });

        gates.push({
          id: "a11y.keyboard-trap",
          title: "Keyboard focus is not trapped on a single control across Tab presses",
          wcag: "2.1.2",
          severity: "P0",
          status: trapDetails.length > 0 ? "FAIL" : trapTested === 0 ? "SKIPPED_UNVERIFIED" : "PASS",
          details: trapDetails,
          ...(trapDetails.length === 0 && trapTested === 0 ? { reason: "no focusable controls found" } : {}),
        });

        gates.push({
          id: "a11y.reduced-motion",
          title: "prefers-reduced-motion: reduce stops running animations",
          wcag: "2.3.3",
          severity: "P1",
          status: reducedTested === 0 ? "SKIPPED_UNVERIFIED" : motionDetails.length > 0 ? "FAIL" : "PASS",
          details: motionDetails,
          ...(reducedTested === 0 ? { reason: "reduced-motion route not tested" } : {}),
        });

        gates.push({
          id: "a11y.language",
          title: "html[lang] declares the page language",
          wcag: "3.1.1",
          severity: "P1",
          status: langDetails.length > 0 ? "FAIL" : "PASS",
          details: langDetails,
        });

        gates.push({
          id: "a11y.page-title",
          title: "Document has a non-empty title",
          wcag: "2.4.2",
          severity: "P1",
          status: titleDetails.length > 0 ? "FAIL" : "PASS",
          details: titleDetails,
        });

        gates.push({
          id: "a11y.axe-core",
          title: "axe-core supplementary automated scan (does not replace rendered checks)",
          wcag: "supplementary",
          severity: "P1",
          status: !production
            ? "SKIPPED_UNVERIFIED"
            : !axeRan
              ? "SKIPPED_UNVERIFIED"
              : axeViolations > 0
                ? "FAIL"
                : "PASS",
          details: [{ routeCount: routes.length, violations: axeRan ? axeViolations : null }, ...axeDetails.slice(0, 20)],
          reason: !production
            ? `dev-server signatures detected (${devReasons.join(", ")}); supplementary axe scan skipped`
            : !axeRan
              ? axeFailureReason || "axe-core did not run"
              : axeViolations > 0
                ? "axe-core reported violations (supplementary signal only; rendered gates above remain authoritative)"
                : "axe-core reported no violations; supplementary only and does not replace rendered checks",
        });

        axeInfo = axeRan
          ? {
              status: "run",
              tool: "axe-core",
              version: axeVersion,
              violations: axeViolations,
              reason:
                "axe-core is supplementary automated coverage only; it does not replace rendered browser checks, keyboard testing or manual review.",
              replacesRenderedChecks: false,
            }
          : {
              status: "not_run",
              tool: "axe-core",
              version: axeVersion,
              violations: null,
              reason: axeFailureReason || "axe-core did not run",
              replacesRenderedChecks: false,
            };
      } finally {
        await context.close().catch(() => undefined);
      }
    } finally {
      if (browser) await browser.close().catch(() => undefined);
    }
  } else {
    // Minimal static gates for export-only tests.
    gates.push({
      id: "a11y.runtime",
      title: "Runtime checks skipped by caller option",
      wcag: "runtime",
      severity: "P0",
      status: "SKIPPED_UNVERIFIED",
      details: [],
      reason: "runtime skipped; evidence pack is incomplete",
    });
  }

  const manual = manualChecklist();
  const vpatDraft = buildVpatDraft(gates, manual);
  const anyFail = gates.some((gate) => gate.status === "FAIL");
  const anySkip = gates.some((gate) => gate.status === "SKIPPED_UNVERIFIED");
  const status: AccessibilityEvidenceResult["status"] = anyFail ? "FAIL" : anySkip || manual.length > 0 ? "PROVISIONAL" : "PASS";

  const core = {
    schemaVersion: 1 as const,
    status,
    generatedAt,
    baseUrl: target.toString(),
    routes,
    verifier: { name: "designproof.accessibility-evidence", version: "0.2.0" },
    disclaimer: A11Y_DISCLAIMER,
    gates,
    axe: axeInfo,
    manualChecklist: manual,
    vpatDraft,
    standards: { ...A11Y_STANDARDS },
  };
  const packHash = sha256Hex(canonicalJson({ ...core, artifacts: screenshotArtifacts }));
  const htmlDraft: AccessibilityEvidenceResult = {
    ...core,
    artifacts: screenshotArtifacts,
    packHash,
  };
  const html = renderEvidenceHtml(htmlDraft);
  const jsonPath = join(options.outDir, "accessibility-evidence.json");
  const htmlPath = join(options.outDir, "accessibility-evidence.html");
  const pdfPath = join(options.outDir, "accessibility-evidence.pdf");
  writeFileSync(htmlPath, html, "utf8");
  const htmlArtifact: EvidenceArtifactRecord = {
    id: "evidence-html",
    kind: "evidence-html",
    path: htmlPath,
    sha256: sha256Hex(html),
    bytes: Buffer.byteLength(html),
  };

  // Render PDF from the HTML with a headless Chromium page.
  let pdfArtifact: EvidenceArtifactRecord | null = null;
  let browser: Awaited<ReturnType<typeof launchChromium>> | null = null;
  try {
    browser = await launchChromium({ executablePath: options.executablePath });
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load" });
    const pdf = await page.pdf({ format: "A4", printBackground: true, margin: { top: "14mm", bottom: "14mm", left: "12mm", right: "12mm" } });
    writeFileSync(pdfPath, pdf);
    pdfArtifact = {
      id: "evidence-pdf",
      kind: "evidence-pdf",
      path: pdfPath,
      sha256: sha256Hex(pdf),
      bytes: pdf.length,
    };
    await page.close().catch(() => undefined);
  } catch {
    pdfArtifact = null;
  } finally {
    if (browser) await browser.close().catch(() => undefined);
  }

  const finalArtifacts = [...screenshotArtifacts, htmlArtifact, ...(pdfArtifact ? [pdfArtifact] : [])];
  const pack: AccessibilityEvidenceResult = {
    ...core,
    artifacts: finalArtifacts,
    packHash,
  };
  writeFileSync(jsonPath, `${JSON.stringify(pack, null, 2)}\n`, "utf8");
  return pack;
}
