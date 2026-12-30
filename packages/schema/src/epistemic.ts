import { z } from "zod";

/**
 * DesignProof 2.0 epistemic foundations.
 *
 * These types are additive to the shipped v1 schema. They encode the rule from
 * `RULES.md` §4 / §10: proof, provisional estimates and taste are never blended
 * into a single pass/fail gate. `not_run` required gates yield PROVISIONAL/HOLD.
 */

/** The only three tiers a gate, finding or claim may carry in 2.0. */
export const EpistemicTier = z.enum([
  "VERIFIED_PROOF",
  "PROVISIONAL_ESTIMATE",
  "TASTE_JUDGMENT",
]);
export type EpistemicTier = z.infer<typeof EpistemicTier>;

/** Severity scale for 2.0 rules. `ADVISORY` never blocks a gate. */
export const Severity = z.enum(["P0", "P1", "P2", "ADVISORY"]);
export type Severity = z.infer<typeof Severity>;

/** Gate outcome. `SKIPPED_UNVERIFIED` is the explicit `not_run` state. */
export const GateStatus = z.enum(["PASS", "FAIL", "SKIPPED_UNVERIFIED"]);
export type GateStatus = z.infer<typeof GateStatus>;

/** SHA-256 digest, lowercase 64-char hex (the only hash form receipts carry). */
export const Sha256Hex = z.string().regex(/^[a-f0-9]{64}$/, "expected 64 lowercase hex characters");
export type Sha256Hex = z.infer<typeof Sha256Hex>;

/** Stable rule identifier, e.g. `DP-CONTRAST-001`. */
export const RuleId = z.string().regex(/^DP-[A-Z][A-Z0-9]*-\d{3}$/, "rule id must look like DP-AREA-001");
export type RuleId = z.infer<typeof RuleId>;

/**
 * Admission evidence a rule must carry before it can be registered:
 * at least 2 planted positives and at least 1 decoy (see RULES.md §10).
 */
export const RuleAdmission = z
  .object({
    positives: z.array(z.string().min(1)).min(2),
    decoys: z.array(z.string().min(1)).min(1),
  })
  .strict();
export type RuleAdmission = z.infer<typeof RuleAdmission>;

export const RuleRegistryEntry = z
  .object({
    ruleId: RuleId,
    title: z.string().min(1),
    summary: z.string().min(1),
    tier: EpistemicTier,
    severity: Severity,
    /** Declared tie-breaker for ambiguous cases; never optional. */
    tieBreaker: z.string().min(1),
    /** ISO date (YYYY-MM-DD) the entry was added to the registry. */
    since: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD"),
    status: z.enum(["admitted", "deprecated"]).default("admitted"),
    grammar: z.string().min(1).default("web"),
    admission: RuleAdmission,
  })
  .strict()
  .superRefine((rule, ctx) => {
    if (rule.tier === "TASTE_JUDGMENT" && rule.severity !== "ADVISORY") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["severity"],
        message: "TASTE_JUDGMENT rules must be ADVISORY: taste never gates proof",
      });
    }
  });
export type RuleRegistryEntry = z.infer<typeof RuleRegistryEntry>;

/**
 * Pinned, machine-readable rule registry skeleton. The registry is data: the
 * receipt pins its version and JCS+SHA-256 hash, so editing a rule changes the
 * pin. Phase 0 ships the shape with zero admitted rules.
 */
export const RuleRegistry = z
  .object({
    schemaVersion: z.literal(1),
    registryId: z.string().min(1),
    registryVersion: z.string().min(1),
    updatedAt: z.string().min(1),
    rules: z.array(RuleRegistryEntry),
  })
  .strict()
  .superRefine((registry, ctx) => {
    const seen = new Set<string>();
    registry.rules.forEach((rule, index) => {
      if (seen.has(rule.ruleId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["rules", index, "ruleId"],
          message: `duplicate rule id ${rule.ruleId}`,
        });
      }
      seen.add(rule.ruleId);
    });
  });
export type RuleRegistry = z.infer<typeof RuleRegistry>;
