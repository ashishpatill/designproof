import {
  StageGateResult,
  StageReceipt,
  type GateStatus,
} from "@designproof/schema";
import { canonicalSha256 } from "@designproof/memory";
import {
  approveStage,
  assertStageCanRun,
  checkPreviewBudgets,
  motionReviewFor,
  swapTest,
  STAGED_STAGES,
  type ConceptSpec,
  type MotionReview,
  type StagedRun,
  type StagedStageId,
  type SwapTestInput,
  type SwapTestResult,
} from "@designproof/design-skills";
import type { TasteControls } from "@designproof/design-skills";
import { recordSwap, type MemoryStore } from "@designproof/memory";
import type { TraceabilityReport } from "@designproof/schema";
import { traceabilityReceiptGate } from "./traceability";

/**
 * Staged authoring with receipts — the accepted Phase 0 catalog decision:
 * a single `designproof_stage` dispatcher with per-stage receipts. MCP catalog stays 11.
 *
 * Wraps the existing 8-stage primitives in `packages/design-skills/src/staged.ts`
 * without forking them, and enforces stage gates including the swap test and
 * motion review. A stage with an unrun required gate is PROVISIONAL and is not
 * auto-approved; a failed gate is FAIL.
 */

export type StageGateKind = "swap_test" | "motion_review" | "budget" | "requirement_coverage" | "accessibility";

const REQUIRED_GATES: Record<StagedStageId, StageGateKind[]> = {
  brief: [],
  concepts: ["swap_test"],
  moodboard: [],
  "art-direction": ["swap_test", "motion_review"],
  imagery: [],
  "key-screen": ["swap_test", "budget"],
  sections: ["budget"],
  refinement: ["swap_test", "motion_review", "budget"],
};

export interface StageSwapInput {
  original: SwapTestInput;
  swapped: SwapTestInput;
  originalId?: string;
  swappedId?: string;
}

export interface StageDispatchInput {
  swap?: StageSwapInput;
  concept?: ConceptSpec;
  taste?: TasteControls;
  motionReview?: MotionReview;
  previewHtml?: string;
  traceability?: TraceabilityReport;
  a11y?: { checked: boolean; passed: boolean; manualPending?: boolean };
  /** When provided, the swap-test outcome is appended to the local memory ledger. */
  swapLedger?: { store: MemoryStore; originalId: string; swappedId: string };
}

export interface StageDispatchOptions {
  stage: StagedStageId;
  input?: StageDispatchInput;
  at?: string;
  /** Approve and advance automatically only when the receipt status is PASS. */
  approveOnPass?: boolean;
  note?: string;
  receiptSeed?: string;
}

export interface StageDispatchResult {
  run: StagedRun;
  receipt: StageReceipt;
  advanced: boolean;
  swapResult?: SwapTestResult;
  motionReview?: MotionReview;
}

export class StageDispatchError extends Error {}

const REQUIRED_MOTION_CHECKS = ["transform/opacity only", "reduced-motion replacement", "INP<=200ms"];

function gate(id: string, kind: StageGateKind, status: GateStatus, detail: string): StageGateResult {
  return StageGateResult.parse({ id, kind, status, detail });
}

export function evaluateStageGates(
  stage: StagedStageId,
  input: StageDispatchInput,
): { gates: StageGateResult[]; swapResult?: SwapTestResult; motionReview?: MotionReview; status: StageReceipt["status"] } {
  const gates: StageGateResult[] = [];
  let swapResult: SwapTestResult | undefined;
  let motionReview: MotionReview | undefined;

  if (input.swap) {
    swapResult = swapTest(input.swap.original, input.swap.swapped);
    gates.push(
      gate(
        "stage:swap",
        "swap_test",
        swapResult.passed ? "PASS" : "FAIL",
        `${swapResult.gate} gate: ${Math.round(swapResult.changedRatio * 100)}% changed${swapResult.structural ? `; structural changed=${swapResult.structural.sectionOrder?.changed ?? swapResult.structural.firstScreenDevice?.changed ?? "n/a"}` : ""}`,
      ),
    );
  }
  if (stage === "art-direction" || stage === "refinement") {
    motionReview = input.motionReview ?? (input.concept && input.taste ? motionReviewFor(input.concept, input.taste) : undefined);
    if (motionReview) {
      const missing = REQUIRED_MOTION_CHECKS.filter((c) => !motionReview!.checks.some((x) => x.toLowerCase().includes(c.toLowerCase())));
      gates.push(
        gate(
          "stage:motion",
          "motion_review",
          missing.length === 0 ? "PASS" : "FAIL",
          missing.length === 0
            ? `motion review "${motionReview.idea}" with ${motionReview.checks.length} checks`
            : `motion review missing required checks: ${missing.join(", ")}`,
        ),
      );
    }
  }
  if (input.previewHtml !== undefined) {
    const report = checkPreviewBudgets(input.previewHtml);
    const failed = report.findings.filter((f) => !f.ok).map((f) => `${f.id}: ${f.detail}`);
    gates.push(
      gate("stage:budget", "budget", report.passed ? "PASS" : "FAIL", report.passed ? "all preview budgets pass" : failed.join("; ")),
    );
  }
  if (input.traceability) {
    const tg = traceabilityReceiptGate(input.traceability);
    gates.push(gate("stage:traceability", "requirement_coverage", tg.status, tg.detail));
  }
  if (input.a11y) {
    if (!input.a11y.checked) {
      gates.push(gate("stage:a11y", "accessibility", "SKIPPED_UNVERIFIED", "accessibility not checked"));
    } else if (!input.a11y.passed) {
      gates.push(gate("stage:a11y", "accessibility", "FAIL", "accessibility check failed"));
    } else if (input.a11y.manualPending) {
      gates.push(gate("stage:a11y", "accessibility", "SKIPPED_UNVERIFIED", "runtime gates pass; manual checklist pending"));
    } else {
      gates.push(gate("stage:a11y", "accessibility", "PASS", "runtime and manual accessibility checks pass"));
    }
  }
  // Required gates that were not run are explicit SKIPPED_UNVERIFIED entries.
  const presentKinds = new Set(gates.map((g) => g.kind));
  for (const required of REQUIRED_GATES[stage]) {
    if (!presentKinds.has(required)) {
      const id = required === "swap_test" ? "stage:swap" : required === "motion_review" ? "stage:motion" : "stage:budget";
      gates.push(gate(id, required, "SKIPPED_UNVERIFIED", `required ${required} gate was not run for stage "${stage}"`));
      presentKinds.add(required);
    }
  }
  const anyFail = gates.some((g) => g.status === "FAIL");
  const anySkipped = gates.some((g) => g.status === "SKIPPED_UNVERIFIED");
  const status: StageReceipt["status"] = anyFail ? "FAIL" : anySkipped ? "PROVISIONAL" : "PASS";
  return { gates, ...(swapResult ? { swapResult } : {}), ...(motionReview ? { motionReview } : {}), status };
}

/**
 * Dispatch one stage: require it to be the current in-review stage, evaluate
 * gates, issue a self-attested per-stage receipt, and advance only on PASS.
 */
export function dispatchStage(run: StagedRun, options: StageDispatchOptions): StageDispatchResult {
  const { stage } = options;
  if (!(STAGED_STAGES as readonly string[]).includes(stage)) {
    throw new StageDispatchError(`unknown stage "${String(stage)}"; valid: ${STAGED_STAGES.join(", ")}`);
  }
  const current = run.stages.find((s) => s.status === "in-review");
  if (!current || current.id !== stage) {
    throw new StageDispatchError(
      `cannot dispatch stage "${stage}": current in-review stage is "${current?.id ?? "none"}"`,
    );
  }
  assertStageCanRun(run, stage);
  const input = options.input ?? {};
  const at = options.at ?? new Date(0).toISOString();
  const evaluated = evaluateStageGates(stage, input);
  if (evaluated.swapResult && input.swapLedger) {
    recordSwap(input.swapLedger.store, {
      originalId: input.swapLedger.originalId,
      swappedId: input.swapLedger.swappedId,
      passed: evaluated.swapResult.passed,
      gate: evaluated.swapResult.gate,
      changedRatio: evaluated.swapResult.changedRatio,
      ...(evaluated.swapResult.structural.sectionOrder
        ? { structuralChanged: evaluated.swapResult.structural.sectionOrder.changed }
        : {}),
      reasons: evaluated.swapResult.reasons,
      at,
    });
  }
  const iteration = run.stages.filter((s) => s.status === "approved").length;
  const payload = {
    stage,
    iteration,
    status: evaluated.status,
    gates: evaluated.gates,
    issuedAt: at,
    receiptSeed: options.receiptSeed ?? "local",
  };
  const payloadHash = canonicalSha256(payload);
  const receipt = StageReceipt.parse({
    schemaVersion: 1,
    receiptId: `sr_${payloadHash.slice(0, 16)}`,
    stage,
    iteration,
    issuedAt: at,
    status: evaluated.status,
    gates: evaluated.gates,
    payloadHash,
    attestation: "self-attested-local",
    dispatcher: "designproof_stage",
  });
  let nextRun = run;
  let advanced = false;
  if (receipt.status === "PASS" && options.approveOnPass !== false) {
    nextRun = approveStage(run, stage, options.note ?? `stage receipt ${receipt.receiptId}`);
    advanced = true;
  }
  return {
    run: nextRun,
    receipt,
    advanced,
    ...(evaluated.swapResult ? { swapResult: evaluated.swapResult } : {}),
    ...(evaluated.motionReview ? { motionReview: evaluated.motionReview } : {}),
  };
}

/** Current stage id for a run (in-review stage or null when complete). */
export function currentStage(run: StagedRun): StagedStageId | null {
  return run.stages.find((s) => s.status === "in-review")?.id ?? null;
}
