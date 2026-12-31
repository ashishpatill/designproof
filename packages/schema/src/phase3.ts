import { z } from "zod";
import { GateStatus, Sha256Hex, Severity } from "./epistemic";
import { RequirementGraph } from "./creative";

/**
 * DesignProof 2.0 Phase 3 — Adaptive Creative Loop, Design Memory & Genome,
 * Project Design Kit, grammar packs and native lanes.
 *
 * Additive contracts only. Phase 1 (23-rule receipt registry) and Phase 2
 * (15-rule assurance registry) are untouched, and the MCP catalog stays 11.
 *
 * HONESTY: taste/posterior types are advisory (`TASTE_JUDGMENT`) and can never
 * promote a P0 gate. Screenshot observations verify extracted brand DNA; they
 * never extract it. Memory-pilot numbers are deterministic fixture pilots, not
 * human studies.
 */

// ── Shared grammar / distinctiveness ────────────────────────────────────────

export const GrammarId = z.enum([
  "dashboard",
  "marketing",
  "editorial",
  "agent-ui",
  "mobile-native",
]);
export type GrammarId = z.infer<typeof GrammarId>;

export const DistinctivenessLevel = z.enum(["high", "medium", "low"]);
export type DistinctivenessLevel = z.infer<typeof DistinctivenessLevel>;

export const DistinctivenessBudget = z
  .object({
    level: DistinctivenessLevel,
    /** 0..1 novelty target used by the tournament and per-node budgets. */
    noveltyFloor: z.number().min(0).max(1),
    /** 0..1 required craft coverage (states, tokens, a11y). */
    craftFloor: z.number().min(0).max(1),
    notes: z.string().min(1),
  })
  .strict();
export type DistinctivenessBudget = z.infer<typeof DistinctivenessBudget>;

// ── Requirement loop (RLM-R) ────────────────────────────────────────────────

export const RequirementSourceTag = z.enum(["user", "repo_fact", "assumption"]);
export type RequirementSourceTag = z.infer<typeof RequirementSourceTag>;

export const RequirementGraphAudit = z
  .object({
    id: z.string().min(1),
    generatedAt: z.string().min(1),
    totalNodes: z.number().int().nonnegative(),
    bySource: z.record(z.number().int().nonnegative()),
    unknownCount: z.number().int().nonnegative(),
    inventedFacts: z.array(z.string()),
    /** Questions asked this turn (always <= 3). */
    askedThisTurn: z.number().int().min(0).max(3),
    hash: Sha256Hex,
  })
  .strict();
export type RequirementGraphAudit = z.infer<typeof RequirementGraphAudit>;

export const RepoContextCensus = z
  .object({
    root: z.string().min(1),
    filesScanned: z.number().int().nonnegative(),
    filesSkipped: z.number().int().nonnegative(),
    totalBytes: z.number().int().nonnegative(),
    /** Bytes actually returned to the loop (streamed, never a dump). */
    bytesStreamed: z.number().int().nonnegative(),
    streamBudgetBytes: z.number().int().nonnegative(),
    truncated: z.boolean(),
    entries: z.array(
      z
        .object({
          path: z.string().min(1),
          kind: z.enum(["route", "component", "doc", "token", "config", "other"]),
          bytes: z.number().int().nonnegative(),
          summary: z.string().min(1),
        })
        .strict(),
    ),
  })
  .strict();
export type RepoContextCensus = z.infer<typeof RepoContextCensus>;

// ── Hidden design tournament ────────────────────────────────────────────────

export const DirectionThesis = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    metaphor: z.string().min(1),
    material: z.string().min(1),
    rejects: z.array(z.string().min(1)).min(1),
    visibleTests: z.array(z.string().min(1)).min(3),
    /** Composition/layout skeleton identifier (anti-rut, novelty-scored). */
    silhouette: z.string().min(1),
    palette: z
      .object({
        background: z.string().min(1),
        surface: z.string().min(1),
        ink: z.string().min(1),
        accent: z.string().min(1),
        accentInk: z.string().min(1),
      })
      .strict(),
    typePair: z.object({ display: z.string().min(1), body: z.string().min(1) }).strict(),
    motion: z
      .object({
        durationMs: z.number().int().positive(),
        easing: z.string().min(1),
        keyInteraction: z.string().min(1),
      })
      .strict(),
    density: z.enum(["compact", "comfortable", "spacious"]),
  })
  .strict();
export type DirectionThesis = z.infer<typeof DirectionThesis>;

export const PrecheckDimension = z.enum([
  "feasibility",
  "contrast",
  "performance",
  "accessibility",
  "requirement_coverage",
  "novelty",
]);
export type PrecheckDimension = z.infer<typeof PrecheckDimension>;

export const CandidatePrecheck = z
  .object({
    dimension: PrecheckDimension,
    passed: z.boolean(),
    score: z.number().min(0).max(1),
    detail: z.string().min(1),
  })
  .strict();
export type CandidatePrecheck = z.infer<typeof CandidatePrecheck>;

export const CandidateCritique = z
  .object({
    source: z.enum(["deterministic", "model"]),
    summary: z.string().min(1),
    strengths: z.array(z.string()).default([]),
    risks: z.array(z.string()).default([]),
    /** 0..1 total used only for ranking survivors; never a proof gate. */
    score: z.number().min(0).max(1),
  })
  .strict();
export type CandidateCritique = z.infer<typeof CandidateCritique>;

export const TournamentCandidate = z
  .object({
    id: z.string().min(1),
    thesis: DirectionThesis,
    prechecks: z.array(CandidatePrecheck).min(1),
    critique: CandidateCritique,
    status: z.enum(["eliminated", "finalist"]),
    eliminatedAt: z.enum(["precheck", "critique", "finalist_cut"]).optional(),
    eliminatedReason: z.string().min(1).optional(),
    /** Distinctness vector used to pick a genuinely different finalist set. */
    noveltyScore: z.number().min(0).max(1),
    requirementCoverage: z.number().min(0).max(1),
  })
  .strict();
export type TournamentCandidate = z.infer<typeof TournamentCandidate>;

export const DirectionShard = z
  .object({
    candidateId: z.string().min(1),
    headline: z.string().min(1),
    says: z.string().min(1),
    rejects: z.array(z.string().min(1)).min(1),
    visibleTests: z.array(z.string().min(1)).min(3),
    type: z.object({ display: z.string(), body: z.string(), scale: z.number() }).strict(),
    color: z
      .object({
        background: z.string(),
        surface: z.string(),
        ink: z.string(),
        accent: z.string(),
        accentInk: z.string(),
      })
      .strict(),
    composition: z.array(z.string().min(1)).min(1),
    motion: z
      .object({ durationMs: z.number().int().positive(), easing: z.string().min(1), keyInteraction: z.string().min(1) })
      .strict(),
    /** Structured spec only in v1 — no rendered image is fabricated. */
    kind: z.literal("structured-spec"),
  })
  .strict();
export type DirectionShard = z.infer<typeof DirectionShard>;

export const TournamentResult = z
  .object({
    schemaVersion: z.literal(1),
    id: z.string().min(1),
    brief: z.string().min(1),
    grammar: GrammarId,
    generatedAt: z.string().min(1),
    seed: z.string().min(1),
    candidateCount: z.number().int().min(5).max(7),
    candidates: z.array(TournamentCandidate).min(5),
    finalistIds: z.array(z.string().min(1)).min(2).max(3),
    shards: z.array(DirectionShard).min(2).max(3),
    /** Hidden: only finalist shards are ever shown to the user. */
    visibleToUser: z.array(z.string().min(1)).max(3),
    /** Pairwise distance between finalists (0..1); distinctness evidence. */
    finalistDistances: z.array(z.object({ a: z.string(), b: z.string(), distance: z.number().min(0).max(1) }).strict()),
    antiRut: z
      .object({
        avoidedSilhouettes: z.array(z.string()),
        avoidedFonts: z.array(z.string()),
        avoidedHues: z.array(z.string()),
        topTwoHabits: z.array(z.string()).max(2),
      })
      .strict(),
  })
  .strict();
export type TournamentResult = z.infer<typeof TournamentResult>;

// ── Taste checkpoint + posterior ────────────────────────────────────────────

export const TasteDimension = z.enum([
  "type_expressiveness",
  "density",
  "colour_temperature",
  "contrast",
  "materiality",
  "motion_energy",
  "editorial_vs_product",
  "risk_appetite",
  "imagery_treatment",
  "copy_voice",
  "interaction_novelty",
]);
export type TasteDimension = z.infer<typeof TasteDimension>;

export const TasteFactor = z
  .object({
    dimension: TasteDimension,
    /** Chosen pole or scalar in 0..1 (0 = first pole, 1 = second pole). */
    value: z.number().min(0).max(1),
    confidence: z.number().min(0).max(1),
    evidenceCount: z.number().int().nonnegative(),
    updatedAt: z.string().min(1),
    /** Human-readable pole labels, editable by the user. */
    lowLabel: z.string().min(1),
    highLabel: z.string().min(1),
    source: z.enum(["choice", "edit", "profile", "default"]).default("choice"),
  })
  .strict();
export type TasteFactor = z.infer<typeof TasteFactor>;

export const TastePosterior = z
  .object({
    schemaVersion: z.literal(1),
    scope: z.enum(["project", "profile"]).default("project"),
    updatedAt: z.string().min(1),
    factors: z.array(TasteFactor).min(1),
    /** Advisory only; preference never overrides a P0 gate. */
    advisoryOnly: z.literal(true).default(true),
    canOverrideP0: z.literal(false).default(false),
  })
  .strict();
export type TastePosterior = z.infer<typeof TastePosterior>;

export const TasteCard = z
  .object({
    id: z.string().min(1),
    dimension: TasteDimension,
    question: z.string().min(1),
    optionA: z.object({ candidateId: z.string(), label: z.string().min(1) }).strict(),
    optionB: z.object({ candidateId: z.string(), label: z.string().min(1) }).strict(),
    informationGain: z.number().min(0).max(1),
  })
  .strict();
export type TasteCard = z.infer<typeof TasteCard>;

export const TasteChoice = z
  .object({
    cardId: z.string().min(1),
    dimension: TasteDimension,
    chosen: z.enum(["a", "b", "decide_for_me"]),
    why: z.string().optional(),
    at: z.string().min(1),
    /** Consent gate for updating the global profile (default local only). */
    consentGlobal: z.boolean().default(false),
  })
  .strict();
export type TasteChoice = z.infer<typeof TasteChoice>;

// ── Bounded recursive design/build (RLM-D) ──────────────────────────────────

export const RlmNodeKind = z.enum(["root", "route", "page", "section", "component", "state"]);
export type RlmNodeKind = z.infer<typeof RlmNodeKind>;

export const RlmBudgets = z
  .object({
    maxDepth: z.number().int().min(0).max(2).default(1),
    maxNodes: z.number().int().min(1).default(24),
    tokenBudget: z.number().int().min(1),
    timeBudgetMs: z.number().int().min(1),
    costBudgetUsd: z.number().min(0),
  })
  .strict();
export type RlmBudgets = z.infer<typeof RlmBudgets>;

export const MicroProofCheck = z
  .object({
    id: z.enum(["tokens", "contrast", "states", "a11y", "motion", "budget"]),
    passed: z.boolean(),
    detail: z.string().min(1),
  })
  .strict();
export type MicroProofCheck = z.infer<typeof MicroProofCheck>;

export const RlmNodeResult = z
  .object({
    id: z.string().min(1),
    kind: RlmNodeKind,
    parentId: z.string().min(1).optional(),
    /** Tree depth (0..5); the run only *builds* up to budgets.maxDepth (<= 2). */
    depth: z.number().int().min(0).max(5),
    brief: z.string().min(1),
    distinctiveness: DistinctivenessLevel,
    variants: z.number().int().min(2).max(3),
    selectedVariant: z.string().min(1),
    microProof: z.array(MicroProofCheck).min(1),
    status: z.enum(["built", "repaired", "stopped", "skipped_budget"]),
    tokensSpent: z.number().int().nonnegative(),
    costUsd: z.number().nonnegative(),
    elapsedMs: z.number().int().nonnegative(),
  })
  .strict();
export type RlmNodeResult = z.infer<typeof RlmNodeResult>;

export const RlmRun = z
  .object({
    schemaVersion: z.literal(1),
    id: z.string().min(1),
    budgets: RlmBudgets,
    nodes: z.array(RlmNodeResult),
    stopCondition: z.enum(["complete", "max_nodes", "token_budget", "time_budget", "cost_budget", "max_depth"]),
    depthUsed: z.number().int().min(0).max(2),
    spent: z.object({ tokens: z.number().int().nonnegative(), costUsd: z.number().nonnegative(), elapsedMs: z.number().int().nonnegative() }).strict(),
    driftResolved: z.array(z.object({ between: z.array(z.string()), issue: z.string(), resolution: z.string() }).strict()),
    passed: z.boolean(),
  })
  .strict();
export type RlmRun = z.infer<typeof RlmRun>;

// ── Requirement-to-Pixel Traceability ───────────────────────────────────────

export const TraceabilityRow = z
  .object({
    requirementId: z.string().min(1),
    requirementTitle: z.string().min(1),
    source: RequirementSourceTag,
    component: z.string().min(1).optional(),
    state: z.string().min(1).optional(),
    evidence: z.array(z.string().min(1)),
    verified: z.boolean(),
    gap: z.string().min(1).optional(),
  })
  .strict();
export type TraceabilityRow = z.infer<typeof TraceabilityRow>;

export const TraceabilityReport = z
  .object({
    schemaVersion: z.literal(1),
    graphId: z.string().min(1),
    generatedAt: z.string().min(1),
    rows: z.array(TraceabilityRow),
    coverage: z.number().min(0).max(1),
    verifiedCoverage: z.number().min(0).max(1),
    orphanRequirements: z.array(z.string()),
    orphanUi: z.array(z.string()),
    unverifiedAssumptions: z.array(z.string()),
    totalRequirements: z.number().int().nonnegative(),
    coveredRequirements: z.number().int().nonnegative(),
  })
  .strict();
export type TraceabilityReport = z.infer<typeof TraceabilityReport>;

// ── Design Memory: brand DNA, ledger, swap ──────────────────────────────────

export const BrandDnaProvenance = z.enum(["computed_css", "dom", "tokens", "assets"]);
export type BrandDnaProvenance = z.infer<typeof BrandDnaProvenance>;

export const BrandDnaField = z
  .object({
    value: z.unknown(),
    /** Where the value came from — never "screenshot". */
    provenance: BrandDnaProvenance,
    sourceRef: z.string().min(1),
  })
  .strict();
export type BrandDnaField = z.infer<typeof BrandDnaField>;

export const BrandDnaV2 = z
  .object({
    schemaVersion: z.literal(2),
    generatedAt: z.string().min(1),
    displayFont: z.string().min(1),
    bodyFont: z.string().min(1),
    monoFont: z.string(),
    palette: z.array(z.object({ hex: z.string(), count: z.number().int().positive(), role: z.string().optional() }).strict()),
    accent: z.string().min(1),
    radiusScale: z.array(z.string()),
    spacingBase: z.number().positive(),
    typeScaleRatio: z.number().positive(),
    shadowLevels: z.number().int().nonnegative(),
    motionDurationsMs: z.array(z.number().int().nonnegative()),
    assets: z.array(
      z.object({ name: z.string().min(1), kind: z.enum(["logo", "font", "image", "icon"]), sha256: Sha256Hex.optional(), verified: z.boolean() }).strict(),
    ),
    fields: z.record(BrandDnaField).default({}),
  })
  .strict();
export type BrandDnaV2 = z.infer<typeof BrandDnaV2>;

export const BrandDnaVerification = z
  .object({
    dnaSchemaVersion: z.literal(2),
    verifiedAt: z.string().min(1),
    checks: z.array(
      z.object({ field: z.string().min(1), observed: z.string(), expected: z.string(), ok: z.boolean(), note: z.string() }).strict(),
    ),
    screenshotsUsedFor: z.literal("verification_only"),
    passed: z.boolean(),
    confidence: z.number().min(0).max(1),
  })
  .strict();
export type BrandDnaVerification = z.infer<typeof BrandDnaVerification>;

export const LedgerEntryKind = z.enum(["decision", "exception", "swap", "build", "taste", "house_tell"]);
export type LedgerEntryKind = z.infer<typeof LedgerEntryKind>;

export const LedgerEntry = z
  .object({
    seq: z.number().int().nonnegative(),
    kind: LedgerEntryKind,
    id: z.string().min(1),
    at: z.string().min(1),
    /** Entry-specific payload; validated by kind at the writer. */
    body: z.record(z.unknown()),
    prevHash: z.string(),
    hash: Sha256Hex,
  })
  .strict();
export type LedgerEntry = z.infer<typeof LedgerEntry>;

export const SwapLedgerRecord = z
  .object({
    id: z.string().min(1),
    at: z.string().min(1),
    originalId: z.string().min(1),
    swappedId: z.string().min(1),
    passed: z.boolean(),
    gate: z.enum(["string", "string+structure"]),
    changedRatio: z.number().min(0).max(1),
    structuralChanged: z.boolean().optional(),
    reasons: z.array(z.string()),
  })
  .strict();
export type SwapLedgerRecord = z.infer<typeof SwapLedgerRecord>;

// ── Grammar packs & task-scoped playbooks ───────────────────────────────────

export const GrammarPack = z
  .object({
    schemaVersion: z.literal(1),
    /** Built-in GrammarId or an extension pack id (validated at registration). */
    id: z.string().min(1),
    title: z.string().min(1),
    version: z.string().min(1),
    status: z.enum(["supported", "stub"]),
    density: z.enum(["compact", "comfortable", "spacious"]),
    motionBudgetMs: z.number().int().nonnegative(),
    /** Distinctiveness defaults per node role. */
    budgets: z.record(DistinctivenessLevel),
    rules: z.array(
      z.object({ id: z.string().min(1), title: z.string().min(1), severity: Severity, check: z.string().min(1) }).strict(),
    ).min(1),
    voice: z.object({ tone: z.string().min(1), banned: z.array(z.string()), examples: z.array(z.string()) }).strict(),
    platforms: z.array(z.enum(["web", "react-native", "flutter", "swiftui", "jetpack-compose"])),
    extensionPoints: z.array(z.string()),
  })
  .strict();
export type GrammarPack = z.infer<typeof GrammarPack>;

export const PlaybookBundle = z
  .object({
    schemaVersion: z.literal(1),
    grammar: z.string().min(1),
    task: z.string().min(1),
    generatedAt: z.string().min(1),
    packVersion: z.string().min(1),
    sections: z.array(z.object({ id: z.string(), title: z.string(), text: z.string() }).strict()),
    activeExceptions: z.array(z.object({ id: z.string(), ruleId: z.string(), expiresAt: z.string().optional(), rationale: z.string() }).strict()),
    expiredExceptions: z.array(z.string()),
    /** Hard cap so a playbook is never a repo/context dump. */
    contextBudgetBytes: z.number().int().positive(),
    bytes: z.number().int().nonnegative(),
    sha256: Sha256Hex,
  })
  .strict();
export type PlaybookBundle = z.infer<typeof PlaybookBundle>;

// ── Content & brand-asset integrity ─────────────────────────────────────────

export const ContentFinding = z
  .object({
    id: z.string().min(1),
    rule: z.enum(["placeholder", "fake_kpi", "unverifiable_claim", "unlicensed_asset", "fabricated_asset", "missing_alt"]),
    severity: Severity,
    locator: z.string().min(1),
    excerpt: z.string().min(1),
    message: z.string().min(1),
  })
  .strict();
export type ContentFinding = z.infer<typeof ContentFinding>;

// ── Native lanes ────────────────────────────────────────────────────────────

export const NativePlatform = z.enum(["react-native", "flutter", "swiftui", "jetpack-compose"]);
export type NativePlatform = z.infer<typeof NativePlatform>;

export const NativeLaneReport = z
  .object({
    schemaVersion: z.literal(1),
    platform: NativePlatform,
    grammar: GrammarId,
    contractHash: Sha256Hex,
    /** Tokens resolved from the same compiled contract as the web bundle. */
    tokenCount: z.number().int().nonnegative(),
    /** CSS custom property -> resolved value, identical to the web bundle. */
    tokenBindings: z.record(z.string()).default({}),
    files: z.array(z.object({ path: z.string(), content: z.string(), sha256: Sha256Hex }).strict()),
    executable: z.boolean(),
    capability: z.object({ available: z.boolean(), reason: z.string().min(1), hostPlatform: z.string() }).strict(),
    limitations: z.array(z.string()),
  })
  .strict();
export type NativeLaneReport = z.infer<typeof NativeLaneReport>;

// ── Staged authoring (designproof_stage dispatcher + per-stage receipt) ────────────

export const StageGateResult = z
  .object({
    id: z.string().min(1),
    kind: z.enum(["swap_test", "motion_review", "budget", "requirement_coverage", "accessibility"]),
    status: GateStatus,
    detail: z.string().min(1),
  })
  .strict();
export type StageGateResult = z.infer<typeof StageGateResult>;

export const StageReceipt = z
  .object({
    schemaVersion: z.literal(1),
    receiptId: z.string().min(1),
    stage: z.string().min(1),
    iteration: z.number().int().nonnegative(),
    issuedAt: z.string().min(1),
    /** PROVISIONAL when a required stage gate was not run (never silently PASS). */
    status: z.enum(["PASS", "FAIL", "SKIPPED_UNVERIFIED", "PROVISIONAL"]),
    gates: z.array(StageGateResult),
    payloadHash: Sha256Hex,
    attestation: z.literal("self-attested-local"),
    dispatcher: z.literal("designproof_stage"),
  })
  .strict();
export type StageReceipt = z.infer<typeof StageReceipt>;

// ── Born-verified component certification ───────────────────────────────────

export const ComponentCertification = z
  .object({
    schemaVersion: z.literal(1),
    componentId: z.string().min(1),
    name: z.string().min(1),
    contractHash: Sha256Hex,
    requiredStates: z.array(z.string()),
    coveredStates: z.array(z.string()),
    tokensUsed: z.array(z.string()),
    undeclaredTokens: z.array(z.string()),
    receipts: z.array(z.string()),
    exceptionIds: z.array(z.string()),
    score: z.number().min(0).max(100),
    status: z.enum(["certified", "provisional", "rejected"]),
    reasons: z.array(z.string()),
    generatedAt: z.string().min(1),
  })
  .strict();
export type ComponentCertification = z.infer<typeof ComponentCertification>;

// ── Episode completeness (local recorder contract) ──────────────────────────

export const EpisodeCompleteness = z
  .object({
    episodeId: z.string().min(1),
    present: z.array(z.string()),
    missing: z.array(z.string()),
    ratio: z.number().min(0).max(1),
    complete: z.boolean(),
  })
  .strict();
export type EpisodeCompleteness = z.infer<typeof EpisodeCompleteness>;

export const RequirementGraphBundle = z
  .object({ graph: RequirementGraph, audit: RequirementGraphAudit })
  .strict();
export type RequirementGraphBundle = z.infer<typeof RequirementGraphBundle>;
