import { z } from "zod";
import { GateStatus, Severity } from "./epistemic";

/**
 * DesignProof 2.0 Phase 2 — Stateful assurance contracts.
 *
 * Additive schema only: the Phase 1 v1 receipt/registry contracts are
 * unchanged. Phase 2 outputs carry their own deterministic reports and a
 * separate rule-pack registry so the v1 23-rule registry stays pinned.
 */

export const Phase2Subsystem = z.enum(["state", "agent", "motion", "a11y", "parity"]);
export type Phase2Subsystem = z.infer<typeof Phase2Subsystem>;

export const Phase2RuleResult = z
  .object({
    ruleId: z.string().min(1),
    title: z.string().min(1),
    severity: Severity,
    status: GateStatus,
    instances: z.number().int().nonnegative(),
    tieBreaker: z.string().min(1),
    details: z.array(z.record(z.unknown())).default([]),
    reason: z.string().min(1).optional(),
  })
  .strict();
export type Phase2RuleResult = z.infer<typeof Phase2RuleResult>;

export const Phase2Finding = z
  .object({
    ruleId: z.string().min(1),
    subsystem: Phase2Subsystem,
    severity: Severity,
    locator: z.string().min(1),
    predicate: z.string().min(1),
    instances: z.number().int().nonnegative(),
  })
  .strict();
export type Phase2Finding = z.infer<typeof Phase2Finding>;

// ---------------------------------------------------------------------------
// State / environment matrix
// ---------------------------------------------------------------------------

export const StateMatrixCellStatus = z.enum([
  "tested_pass",
  "tested_fail",
  "skipped_unverified",
  "not_applicable",
]);
export type StateMatrixCellStatus = z.infer<typeof StateMatrixCellStatus>;

export const StateMatrixCell = z
  .object({
    route: z.string(),
    role: z.string(),
    state: z.string(),
    environment: z.string(),
    status: StateMatrixCellStatus,
    reason: z.string().optional(),
  })
  .strict();
export type StateMatrixCell = z.infer<typeof StateMatrixCell>;

export const StateMatrixCoverage = z
  .object({
    routes: z.array(z.string()),
    roles: z.array(z.string()),
    states: z.array(z.string()),
    environments: z.array(z.string()),
    cells: z.array(StateMatrixCell),
    totals: z.object({
      cells: z.number().int().nonnegative(),
      tested: z.number().int().nonnegative(),
      failed: z.number().int().nonnegative(),
      skipped: z.number().int().nonnegative(),
      notApplicable: z.number().int().nonnegative(),
    }),
    missing: z.object({
      routes: z.array(z.string()),
      roles: z.array(z.string()),
      states: z.array(z.string()),
      environments: z.array(z.string()),
    }),
  })
  .strict();
export type StateMatrixCoverage = z.infer<typeof StateMatrixCoverage>;

export const StateMatrixReport = z
  .object({
    schemaVersion: z.literal(1),
    baseUrl: z.string(),
    production: z.boolean(),
    generatedAt: z.string(),
    durationMs: z.number().int().nonnegative(),
    status: z.enum(["PASS", "FAIL", "PROVISIONAL"]),
    coverage: StateMatrixCoverage,
    rules: z.array(Phase2RuleResult),
    findings: z.array(Phase2Finding),
    mock: z.object({
      latencyMs: z.number().int().nonnegative(),
      urlPattern: z.string(),
      scenarios: z.array(z.string()),
    }),
    gaps: z.array(z.object({ area: z.string(), reason: z.string() })),
  })
  .strict();
export type StateMatrixReport = z.infer<typeof StateMatrixReport>;

// ---------------------------------------------------------------------------
// Agent-UI grammar pack
// ---------------------------------------------------------------------------

export const AgentUiScenarioResult = z
  .object({
    id: z.string().min(1),
    ruleId: z.string().min(1),
    status: GateStatus,
    metrics: z.record(z.union([z.number(), z.string(), z.boolean()])).default({}),
    details: z.array(z.record(z.unknown())).default([]),
    reason: z.string().optional(),
  })
  .strict();
export type AgentUiScenarioResult = z.infer<typeof AgentUiScenarioResult>;

export const AgentUiReport = z
  .object({
    schemaVersion: z.literal(1),
    baseUrl: z.string(),
    route: z.string(),
    production: z.boolean(),
    generatedAt: z.string(),
    durationMs: z.number().int().nonnegative(),
    status: z.enum(["PASS", "FAIL", "PROVISIONAL"]),
    rules: z.array(Phase2RuleResult),
    scenarios: z.array(AgentUiScenarioResult),
    findings: z.array(Phase2Finding),
    gaps: z.array(z.object({ area: z.string(), reason: z.string() })),
  })
  .strict();
export type AgentUiReport = z.infer<typeof AgentUiReport>;

// ---------------------------------------------------------------------------
// Motion QA
// ---------------------------------------------------------------------------

export const MotionQaReport = z
  .object({
    schemaVersion: z.literal(1),
    generatedAt: z.string(),
    baseUrl: z.string(),
    route: z.string(),
    durationMs: z.number().int().nonnegative(),
    environment: z
      .object({
        headed: z.boolean(),
        deviceScaleFactor: z.number().positive(),
        display: z.boolean(),
        production: z.boolean(),
        browser: z.string().optional(),
      })
      .strict(),
    status: GateStatus,
    reason: z.string().optional(),
    measurements: z
      .object({
        frames: z.number().int().nonnegative(),
        p50FrameDeltaMs: z.number().nullable(),
        p95FrameDeltaMs: z.number().nullable(),
        maxFrameDeltaMs: z.number().nullable(),
        longTasks: z.number().int().nonnegative(),
        longestTaskMs: z.number().nullable(),
        inpMs: z.number().nullable(),
        inpMeasurement: z.string(),
        reducedMotion: z.enum(["respected", "ignored", "not_measured"]),
        reducedMotionAnimatedElements: z.number().int().nonnegative().default(0),
      })
      .strict(),
    thresholds: z
      .object({
        p95FrameDeltaMsMax: z.number().positive(),
        longTaskMs: z.number().positive(),
        inpMsMax: z.number().positive(),
      })
      .strict(),
    gates: z.record(GateStatus),
    gaps: z.array(z.object({ area: z.string(), reason: z.string() })),
    artifacts: z.array(z.object({ id: z.string(), path: z.string(), sha256: z.string() })).default([]),
  })
  .strict();
export type MotionQaReport = z.infer<typeof MotionQaReport>;

// ---------------------------------------------------------------------------
// Accessibility Evidence Vault
// ---------------------------------------------------------------------------

export const AccessibilityEvidenceGate = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    wcag: z.string().min(1),
    status: GateStatus,
    severity: Severity.optional(),
    details: z.array(z.record(z.unknown())).default([]),
    reason: z.string().optional(),
  })
  .strict();
export type AccessibilityEvidenceGate = z.infer<typeof AccessibilityEvidenceGate>;

export const AccessibilityManualChecklistItem = z
  .object({
    id: z.string().min(1),
    wcag: z.string().min(1),
    criterion: z.string().min(1),
    whyManual: z.string().min(1),
    status: z.enum(["manual_review_required", "reviewed_pass", "reviewed_fail", "not_applicable"]),
    reviewer: z.string().nullable(),
    reviewedAt: z.string().nullable(),
    notes: z.string(),
  })
  .strict();
export type AccessibilityManualChecklistItem = z.infer<typeof AccessibilityManualChecklistItem>;

export const VpatDraftRow = z
  .object({
    criterion: z.string().min(1),
    level: z.enum(["A", "AA", "AAA"]),
    wcag22: z.string().min(1),
    en301549: z.string().min(1),
    eaa: z.string().min(1),
    adaTitleII: z.string().min(1),
    conformance: z.enum(["supports", "partially_supports", "does_not_support", "not_evaluated"]),
    remarks: z.string().min(1),
  })
  .strict();
export type VpatDraftRow = z.infer<typeof VpatDraftRow>;

export const AccessibilityEvidencePack = z
  .object({
    schemaVersion: z.literal(1),
    status: z.enum(["PASS", "FAIL", "PROVISIONAL"]),
    generatedAt: z.string(),
    baseUrl: z.string(),
    routes: z.array(z.string()),
    verifier: z.object({ name: z.string(), version: z.string() }).strict(),
    disclaimer: z.string().min(1),
    gates: z.array(AccessibilityEvidenceGate),
    axe: z
      .object({
        status: z.enum(["run", "not_run"]),
        tool: z.literal("axe-core"),
        version: z.string().nullable(),
        violations: z.number().int().nonnegative().nullable(),
        reason: z.string().min(1),
        replacesRenderedChecks: z.literal(false),
      })
      .strict(),
    manualChecklist: z.array(AccessibilityManualChecklistItem),
    vpatDraft: z.array(VpatDraftRow),
    standards: z.object({
      eaa: z.string(),
      adaTitleII: z.string(),
      en301549: z.string(),
    }),
    artifacts: z.array(
      z.object({
        id: z.string(),
        kind: z.enum(["evidence-json", "evidence-html", "evidence-pdf", "screenshot"]),
        path: z.string(),
        sha256: z.string(),
        bytes: z.number().int().nonnegative(),
      }),
    ),
    packHash: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export type AccessibilityEvidencePack = z.infer<typeof AccessibilityEvidencePack>;

// ---------------------------------------------------------------------------
// Mockup / Figma parity beta
// ---------------------------------------------------------------------------

export const ParityAction = z
  .object({
    property: z.enum(["color", "spacing", "geometry", "typography"]),
    region: z.string(),
    goal: z.union([z.string(), z.number()]),
    actual: z.union([z.string(), z.number()]),
    delta: z.string(),
    action: z.string(),
  })
  .strict();
export type ParityAction = z.infer<typeof ParityAction>;

export const ParityReport = z
  .object({
    schemaVersion: z.literal(1),
    generatedAt: z.string(),
    caseId: z.string(),
    status: z.enum(["PASS", "FAIL", "PROVISIONAL"]),
    inputs: z.object({
      goalPng: z.boolean(),
      livePng: z.boolean(),
      computedCss: z.boolean(),
      regionGeometry: z.boolean(),
    }),
    rules: z.array(Phase2RuleResult),
    actions: z.array(ParityAction),
    findings: z.array(Phase2Finding),
    accuracyLimits: z.array(z.string()),
    gaps: z.array(z.object({ area: z.string(), reason: z.string() })),
  })
  .strict();
export type ParityReport = z.infer<typeof ParityReport>;
