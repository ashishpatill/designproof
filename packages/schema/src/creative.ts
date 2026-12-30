import { z } from "zod";
import { RuleId, Sha256Hex } from "./epistemic";

/**
 * DesignProof 2.0 creative-loop skeleton types (Phase 0).
 *
 * These are contract shapes only — Phase 0 does not implement the requirement
 * loop, hidden tournament, Project Design Kit generator, taste elicitation,
 * grammar packs or the contract compiler. They exist so Phase 1+ and the
 * Adaptive Creative Loop (Phase 3) share one schema from the start.
 */

// ── RequirementGraph (RLM-R, addendum §2) ────────────────────────────────────

export const RequirementNodeKind = z.enum([
  "goal",
  "flow",
  "page",
  "component",
  "content_fact",
  "constraint",
  "unknown",
]);
export type RequirementNodeKind = z.infer<typeof RequirementNodeKind>;

export const RequirementNode = z
  .object({
    id: z.string().min(1),
    kind: RequirementNodeKind,
    title: z.string().min(1),
    statement: z.string().min(1),
    status: z.enum(["open", "answered", "assumed", "decided"]).default("open"),
    priority: z.enum(["must", "should", "could"]).default("should"),
    parentId: z.string().min(1).optional(),
    /** Phase 3 ACL: `repo_fact` and `assumption` are explicit source tags (RLM-R). */
    source: z.enum(["user", "repo_fact", "assumption", "inferred", "default"]).default("inferred"),
    /** Testable acceptance criterion for this requirement (RLM-R). */
    acceptanceCriterion: z.string().min(1).optional(),
    /** Ranked ambiguity contribution in 0..1 (impact × uncertainty), Phase 3. */
    ambiguity: z.number().min(0).max(1).optional(),
  })
  .strict();
export type RequirementNode = z.infer<typeof RequirementNode>;

export const RequirementEdge = z
  .object({
    from: z.string().min(1),
    to: z.string().min(1),
    kind: z.enum(["contains", "depends_on", "traces_to", "blocks"]),
  })
  .strict();
export type RequirementEdge = z.infer<typeof RequirementEdge>;

export const RequirementQuestion = z
  .object({
    id: z.string().min(1),
    question: z.string().min(1),
    /** Concrete options offered to the user (addendum §2: option questions). */
    options: z.array(z.string().min(1)).min(2),
    status: z.enum(["open", "answered", "skipped"]).default("open"),
    answer: z.string().min(1).optional(),
    /** Phase 3 ACL: ranked ambiguity question; options must end with "Decide for me". */
    rank: z.number().int().positive().optional(),
    ambiguity: z.number().min(0).max(1).optional(),
    dimension: z.string().min(1).optional(),
  })
  .strict();
export type RequirementQuestion = z.infer<typeof RequirementQuestion>;

export const RequirementGraph = z
  .object({
    schemaVersion: z.literal(1),
    id: z.string().min(1),
    createdAt: z.string().min(1),
    brief: z.string().min(1),
    nodes: z.array(RequirementNode).min(1),
    edges: z.array(RequirementEdge).default([]),
    questions: z.array(RequirementQuestion).default([]),
    /** ACL budget: at most 3 option questions per turn (never configurable higher). */
    questionBudget: z
      .object({
        maxPerTurn: z.number().int().min(1).max(3).default(3),
      })
      .strict()
      .default({ maxPerTurn: 3 }),
  })
  .strict()
  .superRefine((graph, ctx) => {
    const ids = new Set<string>();
    graph.nodes.forEach((node, index) => {
      if (ids.has(node.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["nodes", index, "id"],
          message: `duplicate node id ${node.id}`,
        });
      }
      ids.add(node.id);
    });
    graph.edges.forEach((edge, index) => {
      for (const end of ["from", "to"] as const) {
        if (!ids.has(edge[end])) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["edges", index, end],
            message: `edge ${end} references unknown node ${edge[end]}`,
          });
        }
      }
    });
  });
export type RequirementGraph = z.infer<typeof RequirementGraph>;

// ── TastePreference (advisory only) ─────────────────────────────────────────

export const TastePreference = z
  .object({
    id: z.string().min(1),
    at: z.string().min(1),
    scope: z.enum(["project", "direction", "component"]).default("project"),
    subject: z.string().min(1),
    attribute: z.string().min(1),
    preference: z.string().min(1),
    strength: z.number().min(0).max(1),
    source: z.enum(["user", "inferred", "default"]).default("user"),
    evidence: z.string().min(1).optional(),
    /**
     * Taste is always advisory. It updates the taste posterior, never a P0
     * gate, except through an explicit human-reviewed contract exception.
     */
    advisoryOnly: z.literal(true).default(true),
    canOverrideP0: z.literal(false).default(false),
  })
  .strict();
export type TastePreference = z.infer<typeof TastePreference>;

// ── DesignEpisode (local recording; Data Foundry input) ─────────────────────

export const EpisodeCandidate = z
  .object({
    id: z.string().min(1),
    thesis: z.string().min(1),
    chosen: z.boolean().default(false),
    rejectedReason: z.string().min(1).optional(),
  })
  .strict();
export type EpisodeCandidate = z.infer<typeof EpisodeCandidate>;

export const EpisodeQuestion = z
  .object({
    id: z.string().min(1),
    question: z.string().min(1),
    options: z.array(z.string().min(1)).min(2),
    chosen: z.string().min(1),
    why: z.string().min(1).optional(),
  })
  .strict();
export type EpisodeQuestion = z.infer<typeof EpisodeQuestion>;

export const EpisodePatch = z
  .object({
    node: z.string().min(1).optional(),
    summary: z.string().min(1),
    sha256: Sha256Hex.optional(),
  })
  .strict();
export type EpisodePatch = z.infer<typeof EpisodePatch>;

export const EpisodeArtifact = z
  .object({
    kind: z.enum(["screenshot", "tile-sheet", "silhouette", "trajectory", "other"]),
    uri: z.string().min(1),
    sha256: Sha256Hex.optional(),
  })
  .strict();
export type EpisodeArtifact = z.infer<typeof EpisodeArtifact>;

export const EpisodeTraceability = z
  .object({
    coverage: z.number().min(0).max(1),
    verifiedCoverage: z.number().min(0).max(1),
    unverifiedAssumptions: z.array(z.string()).default([]),
  })
  .strict();
export type EpisodeTraceability = z.infer<typeof EpisodeTraceability>;

export const DesignEpisode = z
  .object({
    schemaVersion: z.literal(1),
    id: z.string().min(1),
    createdAt: z.string().min(1),
    projectId: z.string().min(1).optional(),
    brief: z.string().min(1),
    requirementGraphId: z.string().min(1).optional(),
    /** Phase 3: requirement questions asked + answers (never invented facts). */
    questions: z.array(EpisodeQuestion).default([]),
    candidates: z.array(EpisodeCandidate).default([]),
    /** Hidden tournament shows 2–3 finalists only when finalists are recorded. */
    finalistIds: z.array(z.string().min(1)).max(3).default([]),
    chosenCandidateId: z.string().min(1).optional(),
    receiptIds: z.array(z.string().min(1)).default([]),
    /** Phase 3: build patches / node edits with hashes. */
    patches: z.array(EpisodePatch).default([]),
    /** Phase 3: rendered artifacts (local paths in v1; Data Foundry URIs later). */
    artifacts: z.array(EpisodeArtifact).default([]),
    contract: z
      .object({ contractHash: Sha256Hex.optional(), designMdSha256: Sha256Hex.optional() })
      .strict()
      .optional(),
    traceability: EpisodeTraceability.optional(),
    tastePreferences: z.array(TastePreference).default([]),
    outcome: z
      .object({
        accepted: z.boolean().optional(),
        notes: z.string().optional(),
      })
      .strict()
      .default({}),
    /** Raw episodes are Bronze by default; curation tiers are Data Foundry only. */
    curationTier: z.enum(["bronze", "silver", "gold", "holdout"]).default("bronze"),
    trainingConsent: z.boolean().default(false),
    redaction: z
      .object({
        applied: z.boolean().default(false),
        notes: z.string().optional(),
      })
      .strict()
      .default({ applied: false }),
    provenance: z
      .object({
        source: z.enum(["local", "cli", "mcp", "studio"]).default("local"),
        commit: z.string().optional(),
        models: z.array(z.string()).default([]),
        promptVersions: z.array(z.string()).default([]),
        registryVersion: z.string().optional(),
        seeds: z.array(z.string()).default([]),
        licenses: z.array(z.string()).default([]),
      })
      .strict()
      .default({ source: "local", models: [], promptVersions: [], seeds: [], licenses: [] }),
  })
  .strict()
  .superRefine((episode, ctx) => {
    const candidateIds = new Set(episode.candidates.map((c) => c.id));
    episode.finalistIds.forEach((id, index) => {
      if (!candidateIds.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["finalistIds", index],
          message: `finalist ${id} is not a candidate`,
        });
      }
    });
    if (episode.finalistIds.length === 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["finalistIds"],
        message: "the hidden tournament exposes 2–3 finalists, never exactly 1",
      });
    }
    if (episode.chosenCandidateId && !episode.finalistIds.includes(episode.chosenCandidateId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["chosenCandidateId"],
        message: "chosen candidate must be one of the finalists",
      });
    }
    if (episode.trainingConsent && !episode.redaction.applied) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["trainingConsent"],
        message: "training upload consent requires redaction.applied = true",
      });
    }
  });
export type DesignEpisode = z.infer<typeof DesignEpisode>;

// ── Grammar & DesignContract (Contract compiler targets) ────────────────────

export const Grammar = z
  .object({
    schemaVersion: z.literal(1),
    id: z.string().min(1),
    title: z.string().min(1),
    version: z.string().min(1),
    scope: z.enum(["web", "agent-ui", "mobile-native", "editorial", "custom"]).default("web"),
    ruleIds: z.array(RuleId).default([]),
    bundleHash: Sha256Hex.optional(),
    notes: z.array(z.string()).default([]),
  })
  .strict();
export type Grammar = z.infer<typeof Grammar>;

export const ContractException = z
  .object({
    id: z.string().min(1),
    ruleId: RuleId,
    /** Route, component or selector the exception applies to. */
    scope: z.string().min(1),
    rationale: z.string().min(1),
    expiresAt: z.string().min(1).optional(),
    approvedBy: z.string().min(1).optional(),
  })
  .strict();
export type ContractException = z.infer<typeof ContractException>;

export const ContractProvenanceEntry = z
  .object({
    kind: z.enum(["design-md", "dtcg-tokens", "manual", "import"]),
    digest: Sha256Hex.optional(),
    note: z.string().optional(),
  })
  .strict();
export type ContractProvenanceEntry = z.infer<typeof ContractProvenanceEntry>;

export const DesignContract = z
  .object({
    schemaVersion: z.literal(1),
    name: z.string().min(1),
    grammar: z.string().min(1).default("web"),
    /**
     * Opaque DTCG 2025.10 token tree for now; the contract compiler (Phase 1)
     * validates the token format. Kept open in Phase 0 so no shape is invented.
     */
    tokens: z.record(z.unknown()).default({}),
    ruleIds: z.array(RuleId).default([]),
    exceptions: z.array(ContractException).default([]),
    provenance: z.array(ContractProvenanceEntry).default([]),
  })
  .strict()
  .superRefine((contract, ctx) => {
    const rules = new Set<string>();
    contract.ruleIds.forEach((ruleId, index) => {
      if (rules.has(ruleId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["ruleIds", index],
          message: `duplicate rule id ${ruleId}`,
        });
      }
      rules.add(ruleId);
    });
    const exceptionIds = new Set<string>();
    contract.exceptions.forEach((exception, index) => {
      if (exceptionIds.has(exception.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["exceptions", index, "id"],
          message: `duplicate exception id ${exception.id}`,
        });
      }
      exceptionIds.add(exception.id);
      if (!rules.has(exception.ruleId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["exceptions", index, "ruleId"],
          message: `exception references rule ${exception.ruleId} not enabled by this contract`,
        });
      }
    });
  });
export type DesignContract = z.infer<typeof DesignContract>;

// ── SkillGraph & DesignKit (Project Design Kit targets) ─────────────────────

export const SkillGraphNode = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    kind: z.enum(["skill", "craft", "gate"]),
    path: z.string().min(1).optional(),
    sha256: Sha256Hex.optional(),
  })
  .strict();
export type SkillGraphNode = z.infer<typeof SkillGraphNode>;

export const SkillGraphEdge = z
  .object({
    from: z.string().min(1),
    to: z.string().min(1),
    kind: z.enum(["requires", "routes_to", "gated_by"]).default("requires"),
  })
  .strict();
export type SkillGraphEdge = z.infer<typeof SkillGraphEdge>;

export const SkillGraph = z
  .object({
    schemaVersion: z.literal(1),
    id: z.string().min(1),
    version: z.string().min(1),
    generatedAt: z.string().min(1),
    nodes: z.array(SkillGraphNode).min(1),
    edges: z.array(SkillGraphEdge).default([]),
  })
  .strict()
  .superRefine((graph, ctx) => {
    const ids = new Set(graph.nodes.map((node) => node.id));
    graph.edges.forEach((edge, index) => {
      for (const end of ["from", "to"] as const) {
        if (!ids.has(edge[end])) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["edges", index, end],
            message: `edge ${end} references unknown node ${edge[end]}`,
          });
        }
      }
    });
  });
export type SkillGraph = z.infer<typeof SkillGraph>;

export const DesignKitFile = z
  .object({
    path: z.string().min(1),
    kind: z.enum([
      "instructions",
      "design",
      "agents",
      "rules",
      "claude",
      "llms",
      "docs-index",
      "docs-manifest",
      "book",
      "skill",
      "skillgraph",
      "other",
    ]),
    sha256: Sha256Hex.optional(),
    bytes: z.number().int().nonnegative().optional(),
  })
  .strict();
export type DesignKitFile = z.infer<typeof DesignKitFile>;

export const DesignKit = z
  .object({
    schemaVersion: z.literal(1),
    projectName: z.string().min(1),
    generatedAt: z.string().min(1),
    files: z.array(DesignKitFile).default([]),
    skillGraphId: z.string().min(1).optional(),
    contractHash: Sha256Hex.optional(),
    grammarIds: z.array(z.string().min(1)).default([]),
  })
  .strict()
  .superRefine((kit, ctx) => {
    const paths = new Set<string>();
    kit.files.forEach((file, index) => {
      if (paths.has(file.path)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["files", index, "path"],
          message: `duplicate file path ${file.path}`,
        });
      }
      paths.add(file.path);
    });
  });
export type DesignKit = z.infer<typeof DesignKit>;
