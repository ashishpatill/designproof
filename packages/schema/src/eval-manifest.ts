import { z } from "zod";

/**
 * Eval manifest contract for the DesignBench evals (plan §7, §5.5).
 *
 * Phase 0 ships the manifest schema and a scaffold suite of controls only. It
 * does not run fixtures, detect defects or claim precision/recall numbers.
 */

export const EvalControlKind = z.enum([
  "broken",
  "clean",
  "unconventional",
  "decoy",
  "tamper",
]);
export type EvalControlKind = z.infer<typeof EvalControlKind>;

export const EvalControlStatus = z.enum(["scaffold", "active"]);
export type EvalControlStatus = z.infer<typeof EvalControlStatus>;

export const EvalControl = z
  .object({
    id: z.string().min(1),
    kind: EvalControlKind,
    title: z.string().min(1),
    status: EvalControlStatus.default("scaffold"),
    target: z.string().min(1),
    /** Rule ids or defect names this control plants (empty while scaffolded). */
    plantedDefects: z.array(z.string().min(1)).default([]),
    /** Decoys / exemptions that must not be flagged. */
    decoys: z.array(z.string().min(1)).default([]),
    notes: z.string().default(""),
  })
  .strict()
  .superRefine((control, ctx) => {
    if (control.status === "active" && control.kind === "broken" && control.plantedDefects.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["plantedDefects"],
        message: "an active broken control must declare at least one planted defect",
      });
    }
  });
export type EvalControl = z.infer<typeof EvalControl>;

export const EvalSuiteManifest = z
  .object({
    schemaVersion: z.literal(1),
    suiteId: z.string().min(1),
    status: EvalControlStatus.default("scaffold"),
    updatedAt: z.string().min(1),
    controls: z.array(EvalControl).min(1),
  })
  .strict()
  .superRefine((suite, ctx) => {
    const seen = new Set<string>();
    suite.controls.forEach((control, index) => {
      if (seen.has(control.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["controls", index, "id"],
          message: `duplicate control id ${control.id}`,
        });
      }
      seen.add(control.id);
    });
  });
export type EvalSuiteManifest = z.infer<typeof EvalSuiteManifest>;
