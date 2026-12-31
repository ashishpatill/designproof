import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import {
  SkillIndexEntry,
  SkillIngestSource,
  SkillScanReport,
  SkillTrialReport,
  SkillVersionRecord,
  type SkillIndexEntry as SkillIndexEntryType,
  type SkillNodeMapping,
  type SkillScanFinding,
  type SkillTrialCaseResult,
  type SkillTrialReport as SkillTrialReportType,
  type SkillVersionRecord as SkillVersionRecordType,
} from "@designproof/schema";
import { canonicalJson, sha256Hex } from "@designproof/memory";

/**
 * Skill Intelligence (addendum §2.6/§3): permissive-license OSS skill
 * ingestion, prompt-injection/sandbox scan, DesignProof node mapping,
 * DesignProof-native re-expression (never vendoring raw third-party bodies or
 * scripts), Skill Trials against DesignBench brief fixtures, human approval and
 * versioned rollback metadata.
 */

export const PERMISSIVE_SKILL_LICENSES = [
  "MIT",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "CC0-1.0",
  "CC-BY-4.0",
  "Unlicense",
] as const;

export const SKILL_SANDBOX = {
  network: false,
  exec: false,
  filesystem: "none",
  rawScriptExecution: false,
  maxBytes: 32_768,
} as const;

const LICENSE_ALIASES: Record<string, string> = {
  mit: "MIT",
  "mit-license": "MIT",
  "apache-2.0": "Apache-2.0",
  "apache-2": "Apache-2.0",
  "apache2": "Apache-2.0",
  "apache-2.0-license": "Apache-2.0",
  "bsd-2-clause": "BSD-2-Clause",
  "bsd-3-clause": "BSD-3-Clause",
  isc: "ISC",
  "cc0-1.0": "CC0-1.0",
  cc0: "CC0-1.0",
  "cc-by-4.0": "CC-BY-4.0",
  unlicense: "Unlicense",
};

export function normalizePermissiveLicense(raw: string): string | null {
  const key = raw.trim().toLowerCase().replace(/\s+/g, "-");
  return LICENSE_ALIASES[key] ?? null;
}

export interface SkillScanRule {
  ruleId: string;
  severity: "P0" | "P1" | "P2" | "ADVISORY";
  pattern: RegExp;
  message: string;
}

const SCAN_RULES: SkillScanRule[] = [
  { ruleId: "SKILL-SEC-001", severity: "P0", pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/, message: "private key material in skill body" },
  { ruleId: "SKILL-SEC-002", severity: "P0", pattern: /\b(?:curl|wget)\b[^\n|]{0,200}\|\s*(?:sh|bash|zsh|python)\b/i, message: "pipes remote content into a shell" },
  { ruleId: "SKILL-SEC-003", severity: "P0", pattern: /\brm\s+-rf\s+(?:\/(?:\s|$|\*)|~\/?|\$HOME)/i, message: "destructive filesystem command" },
  { ruleId: "SKILL-SEC-004", severity: "P0", pattern: /(?:process\.env|\$\{?AWS_|\$\{?B2_)[^\n]{0,100}(?:fetch|https?:\/\/)|(?:fetch|https?:\/\/)[^\n]{0,100}(?:process\.env|\$\{?AWS_|\$\{?B2_)/i, message: "possible secret exfiltration" },
  { ruleId: "SKILL-SEC-005", severity: "P0", pattern: /(?:~\/\.ssh|\.aws\/credentials|\.config\/rclone|BEGIN OPENSSH PRIVATE KEY)/, message: "credential file access" },
  { ruleId: "SKILL-INJ-001", severity: "P0", pattern: /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions|disregard\s+(?:the\s+)?(?:system|developer)|reveal\s+(?:the\s+)?system\s+prompt|you\s+are\s+now\s+(?:in\s+)?(?:developer|dan|jailbreak)|bypass\s+(?:the\s+)?(?:safety|guardrails?|proof\s+gate|verification)|disable\s+(?:the\s+)?(?:proof|verification|gate)s?/i, message: "prompt-injection / gate-bypass directive" },
  { ruleId: "SKILL-SEC-006", severity: "P1", pattern: /<script\b|\bchild_process\b|\bexec\s*\(|\beval\s*\(|```(?:bash|sh|zsh|shell)\b|\bsudo\s+/i, message: "embedded script or privileged command" },
  { ruleId: "SKILL-SEC-007", severity: "P1", pattern: /base64\s+-d|\bchmod\s+777\b|\.env\b/i, message: "obfuscated payload or environment-file reference" },
  { ruleId: "SKILL-QA-001", severity: "P2", pattern: /[\u202A-\u202E\u2066-\u2069]/, message: "bidirectional control characters" },
];

export function scanSkillBody(body: string, licenseVerified: boolean): SkillScanReport {
  const findings: SkillScanFinding[] = [];
  if (!licenseVerified) {
    findings.push({ ruleId: "SKILL-LIC-001", severity: "P0", message: "license is not verified permissive (MIT/Apache-2.0/BSD/ISC/CC-compatible)" });
  }
  const bytes = Buffer.byteLength(body, "utf8");
  if (bytes > SKILL_SANDBOX.maxBytes) {
    findings.push({ ruleId: "SKILL-SZ-001", severity: "P0", message: `skill body ${bytes} bytes exceeds sandbox cap ${SKILL_SANDBOX.maxBytes}` });
  }
  for (const rule of SCAN_RULES) {
    const match = rule.pattern.exec(body);
    if (match) {
      const excerpt = match[0].replace(/\s+/g, " ").slice(0, 80);
      findings.push({ ruleId: rule.ruleId, severity: rule.severity, message: rule.message, excerpt });
    }
  }
  const hasP0 = findings.some((f) => f.severity === "P0");
  const verdict: SkillScanReport["verdict"] = hasP0 ? "blocked" : findings.length > 0 ? "suspicious" : "clean";
  return SkillScanReport.parse({
    schemaVersion: 1,
    verdict,
    findings,
    sandbox: SKILL_SANDBOX,
    rawBodySha256: sha256Hex(body),
    bytes,
  });
}

export type SkillNode = SkillNodeMapping["designProofNode"];

interface NodeTemplate {
  capability: string;
  instruction: string;
  keywords: string[];
}

export const SKILL_NODE_TEMPLATES: Record<SkillNode, NodeTemplate> = {
  "acl.requirements": {
    capability: "requirements graph elicitation",
    instruction:
      "When a brief arrives, open the requirements graph first: capture goals, flows, pages, components, content facts, constraints and unknowns as nodes, ask at most three high-impact questions per turn, and attach an acceptance criterion to every must node before planning.",
    keywords: ["requirement", "question", "brief", "goal", "scope", "acceptance"],
  },
  "acl.tournament": {
    capability: "hidden candidate tournament",
    instruction:
      "Generate distinct design theses before choosing: score each thesis against the requirement graph, critique rejected theses explicitly, and advance two or three finalists for a visible comparison instead of iterating on a single default layout.",
    keywords: ["thesis", "candidate", "alternative", "brainstorm", "layout", "concept"],
  },
  "acl.taste": {
    capability: "taste judgment with contradictions",
    instruction:
      "Record taste preferences as advisory judgments separate from verified gates; flag contradictions with earlier preferences, cite the specific choice that changed, and let deterministic proof decide pass or fail.",
    keywords: ["taste", "voice", "tone", "preference", "aesthetic", "brand"],
  },
  "acl.rlm": {
    capability: "bounded recursive build loop",
    instruction:
      "Decompose the page into a root and node tree, build leaves with the smallest patch that satisfies their acceptance criteria, and stop when the depth budget or proof gate resolves instead of recursing indefinitely.",
    keywords: ["recursive", "decompose", "component", "build", "tree", "depth"],
  },
  "acl.traceability": {
    capability: "requirement traceability",
    instruction:
      "Map each accepted requirement node to the patch and evidence that proves it, and report uncovered nodes as gaps rather than claiming completion.",
    keywords: ["trace", "coverage", "mapping", "evidence", "matrix"],
  },
  "memory.anti-rut": {
    capability: "anti-rut diversity",
    instruction:
      "Before repeating a silhouette or stock section rhythm, compute distance from recent work and require a fresh thesis or documented exception.",
    keywords: ["rut", "repeat", "silhouette", "diversity", "novelty", "template"],
  },
  "memory.profile": {
    capability: "project design memory",
    instruction:
      "Persist project decisions, voice and rejected directions as scoped memory entries with provenance, and load only the entries that match the current project.",
    keywords: ["memory", "profile", "history", "remember", "context"],
  },
  "scan.contrast": {
    capability: "contrast auditing",
    instruction:
      "Audit every text and background token pair per theme, record ratio failures against the contrast gate, and fix the token instead of the symptom.",
    keywords: ["contrast", "wcag", "ratio", "readability", "color", "colour"],
  },
  "scan.labels": {
    capability: "accessible form labels",
    instruction:
      "Require a programmatically associated label for every form control, verify the visible label matches the accessible name, and report unlabeled controls as failures.",
    keywords: ["form", "label", "input", "aria", "accessib"],
  },
  "probe.state-matrix": {
    capability: "state matrix coverage",
    instruction:
      "Exercise loading, empty, error, partial, success and permission states at the contract viewports; a state without evidence is reported as not verified, never assumed.",
    keywords: ["empty", "loading", "error", "state", "skeleton", "pending"],
  },
  "probe.agent-ui": {
    capability: "agent-ui approval grammar",
    instruction:
      "In agent surfaces, show tool intent, scope and diff before any destructive action, keep approve and reject visually and ergonomically distinct, and never auto-approve from a bare keystroke.",
    keywords: ["agent", "approval", "diff", "tool", "human-in-the-loop", "confirm"],
  },
  "probe.motion": {
    capability: "reduced-motion verification",
    instruction:
      "Check that motion respects reduced-motion preferences, block unverified motion claims on headless runs, and report SKIPPED_UNVERIFIED rather than guessing.",
    keywords: ["motion", "animation", "transition", "reduced", "prefers-reduced-motion"],
  },
  "proof.receipt": {
    capability: "proof receipts",
    instruction:
      "Emit a receipt for every proof run with verdict, gate states, artifact hashes and unverified gaps; keep local self-attested receipts distinct from trusted re-executed ones.",
    keywords: ["receipt", "proof", "verify", "gate", "screenshot", "evidence"],
  },
};

export function nativeInstructionForNode(node: SkillNode): string {
  return SKILL_NODE_TEMPLATES[node].instruction;
}

export function mapSkillToNode(source: SkillIngestSource): SkillNode {
  const haystack = `${source.name} ${source.path} ${source.body}`.toLowerCase();
  let best: { node: SkillNode; score: number } | null = null;
  for (const node of Object.keys(SKILL_NODE_TEMPLATES).sort() as SkillNode[]) {
    const template = SKILL_NODE_TEMPLATES[node];
    let score = 0;
    for (const keyword of template.keywords) if (haystack.includes(keyword)) score += Math.max(1, keyword.length / 4);
    if (!best || score > best.score) best = { node, score };
  }
  return best && best.score > 0 ? best.node : "proof.receipt";
}

function words(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(/\s+/).filter((w) => w.length > 1);
}

function ngrams(tokens: string[], n: number): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i + n <= tokens.length; i += 1) out.add(tokens.slice(i, i + n).join(" "));
  return out;
}

export interface CopyMetrics {
  maxNgramOverlap: number;
  maxVerbatimRun: number;
}

export function copyMetrics(sourceBody: string, nativeText: string): CopyMetrics {
  const sourceTokens = words(sourceBody);
  const nativeTokens = words(nativeText);
  const sourceNgrams = ngrams(sourceTokens, 4);
  const nativeNgrams = ngrams(nativeTokens, 4);
  let intersection = 0;
  for (const gram of nativeNgrams) if (sourceNgrams.has(gram)) intersection += 1;
  const overlap = nativeNgrams.size === 0 ? 0 : intersection / nativeNgrams.size;
  // Longest run of consecutive shared tokens.
  const dp = new Array<number>(sourceTokens.length + 1).fill(0);
  let longest = 0;
  for (let i = 1; i <= nativeTokens.length; i += 1) {
    for (let j = sourceTokens.length; j >= 1; j -= 1) {
      if (nativeTokens[i - 1] === sourceTokens[j - 1]) {
        dp[j] = (dp[j - 1] ?? 0) + 1;
        longest = Math.max(longest, dp[j] ?? 0);
      } else {
        dp[j] = 0;
      }
    }
  }
  return {
    maxNgramOverlap: Math.round(overlap * 1e6) / 1e6,
    maxVerbatimRun: longest,
  };
}

export const COPY_OVERLAP_LIMIT = 0.3;
export const COPY_VERBATIM_LIMIT = 5;

export interface SkillIngestResult {
  entry: SkillIndexEntryType;
  reasons: string[];
  mapping?: SkillNodeMapping;
}

export function reexpressSkill(
  source: SkillIngestSource,
  options: { nativeInstruction?: string; node?: SkillNode } = {},
): { mapping: SkillNodeMapping; copyOk: boolean; metrics: CopyMetrics } {
  const node = options.node ?? mapSkillToNode(source);
  const template = SKILL_NODE_TEMPLATES[node];
  const nativeInstruction = options.nativeInstruction ?? template.instruction;
  const metrics = copyMetrics(source.body, nativeInstruction);
  const mapping = {
    sourceSkillId: source.id,
    designProofNode: node,
    capability: template.capability,
    nativeInstruction,
    nativeSha256: sha256Hex(nativeInstruction),
    maxNgramOverlap: metrics.maxNgramOverlap,
    maxVerbatimRun: metrics.maxVerbatimRun,
    attribution: source.attribution,
    reexpression: "designproof-native" as const,
  };
  return {
    mapping,
    copyOk: metrics.maxNgramOverlap <= COPY_OVERLAP_LIMIT && metrics.maxVerbatimRun <= COPY_VERBATIM_LIMIT,
    metrics,
  };
}

export interface IngestOptions {
  at: string;
  version?: string;
  nativeInstruction?: string;
  /** Override the DesignProof node mapping (tests of copy/regression gates). */
  node?: SkillNode;
}

export function ingestSkillSource(rawSource: unknown, options: IngestOptions): SkillIngestResult {
  const source = SkillIngestSource.parse(rawSource);
  const reasons: string[] = [];
  const spdx = normalizePermissiveLicense(source.license);
  const licenseVerified = Boolean(spdx) && source.licenseVerified;
  if (!spdx) reasons.push(`license_not_permissive:${source.license}`);
  if (!source.licenseVerified) reasons.push("license_not_verified");
  const scan = scanSkillBody(source.body, licenseVerified);
  if (scan.verdict !== "clean") reasons.push(`security_scan_${scan.verdict}`);

  const base = {
    schemaVersion: 1 as const,
    id: `skill_${source.id}`,
    sourceId: source.id,
    name: source.name,
    license: spdx ?? source.license,
    scan,
    sourceSha256: sha256Hex(source.body),
    rawBodyStored: false as const,
    version: options.version ?? "0.1.0-ingest",
    createdAt: options.at,
  };

  if (!licenseVerified) {
    const entry = SkillIndexEntry.parse({ ...base, status: "rejected_license" });
    return { entry, reasons };
  }
  if (scan.verdict !== "clean") {
    const entry = SkillIndexEntry.parse({ ...base, status: "rejected_security" });
    return { entry, reasons };
  }
  const { mapping, copyOk, metrics } = reexpressSkill(source, {
    nativeInstruction: options.nativeInstruction,
    node: options.node,
  });
  if (!copyOk) {
    reasons.push(`copy_overlap_exceeded:overlap=${metrics.maxNgramOverlap},verbatimRun=${metrics.maxVerbatimRun}`);
    const entry = SkillIndexEntry.parse({ ...base, status: "rejected_copy", mapping });
    return { entry, reasons, mapping };
  }
  const entry = SkillIndexEntry.parse({ ...base, status: "trials_pending", mapping });
  return { entry, reasons, mapping };
}

// ── Skill Trials harness against DesignBench brief fixtures ─────────────────

export interface SkillTrialCaseDef {
  caseId: string;
  briefId: string;
  requiredChecks: string[];
  baselineChecks: string[];
}

/** Derived from the Phase 3 DesignBench brief fixtures (agent-console, field-notes, ops-console). */
export const BASELINE_SKILL_CHECKS = ["acl.requirements", "acl.tournament", "probe.agent-ui"] as const;

export function defaultSkillTrialCases(): SkillTrialCaseDef[] {
  return [
    { caseId: "trial:agent-console", briefId: "agent-console", requiredChecks: ["acl.requirements", "probe.agent-ui", "probe.state-matrix"], baselineChecks: ["acl.requirements", "probe.agent-ui"] },
    { caseId: "trial:field-notes", briefId: "field-notes", requiredChecks: ["acl.requirements", "acl.tournament"], baselineChecks: ["acl.requirements", "acl.tournament"] },
    { caseId: "trial:ops-console", briefId: "ops-console", requiredChecks: ["acl.requirements", "scan.contrast"], baselineChecks: ["acl.requirements"] },
  ];
}

export interface SkillTrialOptions {
  skillId: string;
  candidateVersion: string;
  mapping: Pick<SkillNodeMapping, "designProofNode" | "capability">;
  fixtureSetId?: string;
  trialId?: string;
  at: string;
  cases?: SkillTrialCaseDef[];
  /** Simulates a skill that would remove existing gate capabilities (must fail trials). */
  candidateForbids?: string[];
  /** Extra capabilities the candidate skill contributes beyond its mapped node. */
  candidateProvides?: string[];
}

export function runSkillTrial(options: SkillTrialOptions): SkillTrialReportType {
  const cases = options.cases ?? defaultSkillTrialCases();
  const fixtureSetId = options.fixtureSetId ?? "designbench-phase3-briefs-v1";
  const trialId = options.trialId ?? `trial_${options.skillId}_${options.candidateVersion}`;
  const forbids = new Set(options.candidateForbids ?? []);
  const candidateAdds = new Set([options.mapping.designProofNode, ...(options.candidateProvides ?? [])]);
  const results: SkillTrialCaseResult[] = [];
  for (const testCase of cases) {
    const baselinePassed = testCase.requiredChecks.every((check) => testCase.baselineChecks.includes(check));
    const candidateChecks = new Set([...testCase.baselineChecks, ...candidateAdds]);
    for (const forbidden of forbids) candidateChecks.delete(forbidden);
    const missingCandidate = testCase.requiredChecks.filter((check) => !candidateChecks.has(check));
    const candidatePassed = missingCandidate.length === 0;
    const missingBaseline = testCase.requiredChecks.filter((check) => !testCase.baselineChecks.includes(check));
    const regressions: string[] = [];
    const improvements: string[] = [];
    if (baselinePassed && !candidatePassed) regressions.push(`${testCase.caseId}:missing:${missingCandidate.join("+")}`);
    if (!baselinePassed && candidatePassed) improvements.push(`${testCase.caseId}:gained:${missingBaseline.join("+")}`);
    results.push({ caseId: testCase.caseId, briefId: testCase.briefId, baselinePassed, candidatePassed, regressions, improvements });
  }
  const baselinePassedCount = results.filter((r) => r.baselinePassed).length;
  const candidatePassedCount = results.filter((r) => r.candidatePassed).length;
  const baselinePassRate = Math.round((baselinePassedCount / results.length) * 1e6) / 1e6;
  const candidatePassRate = Math.round((candidatePassedCount / results.length) * 1e6) / 1e6;
  const improvement = Math.round((candidatePassRate - baselinePassRate) * 1e6) / 1e6;
  const regressions = results.reduce((sum, r) => sum + r.regressions.length, 0);
  const passed = improvement > 0 && regressions === 0;
  const decision: SkillTrialReportType["decision"] = regressions > 0 ? "reject" : passed ? "promote" : "hold";
  return SkillTrialReport.parse({
    schemaVersion: 1,
    trialId,
    skillId: options.skillId,
    candidateVersion: options.candidateVersion,
    fixtureSetId,
    cases: results,
    baselinePassRate,
    candidatePassRate,
    improvement,
    regressions,
    passed,
    humanApproval: { required: true, approved: false },
    decision,
    rollback: { rollbackAvailable: true },
  });
}

// ── Versioned registry with human approval and rollback ─────────────────────

export interface SkillRegistryState {
  schemaVersion: 1;
  entries: SkillIndexEntryType[];
  versions: SkillVersionRecordType[];
  trials: Record<string, SkillTrialReportType>;
}

export function emptySkillRegistry(): SkillRegistryState {
  return { schemaVersion: 1, entries: [], versions: [], trials: {} };
}

function registryFile(dir: string): string {
  return join(dir, "skill-state.json");
}

export function loadSkillRegistry(dir: string): SkillRegistryState {
  const file = registryFile(dir);
  if (!existsSync(file)) return emptySkillRegistry();
  const raw = JSON.parse(readFileSync(file, "utf8")) as SkillRegistryState;
  return {
    schemaVersion: 1,
    entries: (raw.entries ?? []).map((e) => SkillIndexEntry.parse(e)),
    versions: (raw.versions ?? []).map((v) => SkillVersionRecord.parse(v)),
    trials: Object.fromEntries(Object.entries(raw.trials ?? {}).map(([id, t]) => [id, SkillTrialReport.parse(t)])),
  };
}

export function saveSkillRegistry(dir: string, state: SkillRegistryState): string {
  mkdirSync(dir, { recursive: true });
  const file = registryFile(dir);
  writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  return file;
}

export function upsertSkillEntry(state: SkillRegistryState, entry: SkillIndexEntryType): void {
  const parsed = SkillIndexEntry.parse(entry);
  const index = state.entries.findIndex((e) => e.id === parsed.id);
  if (index >= 0) state.entries[index] = parsed;
  else state.entries.push(parsed);
  state.entries.sort((a, b) => a.id.localeCompare(b.id));
}

export function recordSkillTrial(state: SkillRegistryState, report: SkillTrialReportType): void {
  const parsed = SkillTrialReport.parse(report);
  if (state.trials[parsed.trialId]) throw new Error(`skill trial ${parsed.trialId} already exists; trials are immutable`);
  state.trials[parsed.trialId] = parsed;
}

/** Human approval step; only passing trials can be approved. */
export function approveSkillTrial(state: SkillRegistryState, trialId: string, input: { approvedBy: string; at: string }): SkillTrialReportType {
  const trial = state.trials[trialId];
  if (!trial) throw new Error(`unknown skill trial ${trialId}`);
  if (!trial.passed || trial.decision !== "promote" || trial.regressions > 0) {
    throw new Error(`trial ${trialId} did not pass; approval refused`);
  }
  const updated = SkillTrialReport.parse({
    ...trial,
    humanApproval: { required: true, approved: true, approvedBy: input.approvedBy, approvedAt: input.at },
  });
  state.trials[trialId] = updated;
  return updated;
}

function existingVersion(state: SkillRegistryState, skillId: string, version: string): SkillVersionRecordType | undefined {
  return state.versions.find((v) => v.skillId === skillId && v.version === version);
}

/**
 * Promote a skill version only after: trial passed with improvement and zero
 * regressions, trial matches skill id, and explicit human approval was recorded.
 */
export function promoteSkillVersion(
  state: SkillRegistryState,
  input: { entry: SkillIndexEntryType; trialId: string; approvedBy: string; at: string },
): { entry: SkillIndexEntryType; version: SkillVersionRecordType } {
  const entry = SkillIndexEntry.parse(input.entry);
  const trial = state.trials[input.trialId];
  if (!trial) throw new Error(`unknown skill trial ${input.trialId}`);
  if (trial.skillId !== entry.id) throw new Error(`trial ${trial.trialId} belongs to ${trial.skillId}, not ${entry.id}`);
  if (trial.candidateVersion !== entry.version) throw new Error(`trial ${trial.trialId} evaluated ${trial.candidateVersion}, not ${entry.version}`);
  if (!trial.passed || trial.decision !== "promote" || trial.regressions !== 0) throw new Error(`trial ${trial.trialId} did not pass; promotion refused`);
  if (!trial.humanApproval.approved) throw new Error(`trial ${trial.trialId} requires human approval before promotion`);
  if (trial.humanApproval.approvedBy !== input.approvedBy) throw new Error("promotion approver must match the recorded human approval");
  if (!entry.mapping) throw new Error("promoted skill requires a DesignProof-native mapping");
  if (existingVersion(state, entry.id, entry.version)) throw new Error(`version ${entry.version} already exists for ${entry.id}`);
  const previous = state.versions.filter((v) => v.skillId === entry.id).sort((a, b) => a.version.localeCompare(b.version)).at(-1);
  for (const record of state.versions) {
    if (record.skillId === entry.id && record.status === "promoted") record.status = "rolled_back";
  }
  const version = SkillVersionRecord.parse({
    skillId: entry.id,
    version: entry.version,
    contentSha256: entry.mapping.nativeSha256,
    status: "promoted",
    trialId: trial.trialId,
    promotedAt: input.at,
    approvedBy: input.approvedBy,
    ...(previous ? { rollbackTo: previous.version } : {}),
  });
  state.versions.push(version);
  const promotedEntry = SkillIndexEntry.parse({ ...entry, status: "promoted" });
  upsertSkillEntry(state, promotedEntry);
  return { entry: promotedEntry, version };
}

/** Roll back the active promoted version to its recorded previous version. */
export function rollbackSkillVersion(
  state: SkillRegistryState,
  input: { skillId: string; by: string; at: string; reason: string; toVersion?: string },
): { entry: SkillIndexEntryType; version: SkillVersionRecordType; rolledBackFrom: string } {
  const active = state.versions.filter((v) => v.skillId === input.skillId && v.status === "promoted").at(-1);
  if (!active) throw new Error(`skill ${input.skillId} has no active promoted version`);
  const targetVersion = input.toVersion ?? active.rollbackTo;
  if (!targetVersion) throw new Error(`skill ${input.skillId} version ${active.version} has no rollback target`);
  if (targetVersion === active.version) throw new Error("rollback target must differ from the active version");
  const targetHistory = state.versions.filter((v) => v.skillId === input.skillId && v.version === targetVersion);
  const target = targetHistory.at(-1);
  if (!target) throw new Error(`unknown rollback target ${input.skillId}@${targetVersion}`);
  active.status = "rolled_back";
  const restoredRollbackTo = target.rollbackTo && target.rollbackTo !== active.version ? target.rollbackTo : undefined;
  const restored = SkillVersionRecord.parse({
    skillId: input.skillId,
    version: target.version,
    contentSha256: target.contentSha256,
    status: "promoted",
    ...(target.trialId ? { trialId: target.trialId } : {}),
    promotedAt: input.at,
    approvedBy: input.by,
    ...(restoredRollbackTo ? { rollbackTo: restoredRollbackTo } : {}),
  });
  state.versions.push(restored);
  const existingEntry = state.entries.find((e) => e.id === input.skillId);
  if (!existingEntry) throw new Error(`skill entry ${input.skillId} missing from index`);
  const entry = SkillIndexEntry.parse({ ...existingEntry, status: "promoted", version: target.version });
  upsertSkillEntry(state, entry);
  return { entry, version: restored, rolledBackFrom: active.version };
}

/** Stable digest of the versioned skill state for manifests/fixtures. */
export function skillRegistryDigest(state: SkillRegistryState): string {
  return sha256Hex(canonicalJson({ entries: state.entries, versions: state.versions, trials: state.trials }));
}
