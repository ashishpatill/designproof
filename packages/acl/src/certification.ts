import { ComponentCertification } from "@designproof/schema";

/**
 * Born-verified component catalogue certification.
 *
 * Scores a component card against the contract: required states, declared
 * tokens, proof receipts and exception validity. Only PASS receipts + complete
 * P0 coverage yield `certified`; missing evidence is `provisional`; contract
 * violations are `rejected`. Local, self-attested scorecard (not a trusted receipt).
 */

export const DEFAULT_REQUIRED_STATES = ["default", "hover", "focus-visible", "disabled", "error"] as const;

export interface ComponentCardInput {
  componentId: string;
  name: string;
  /** Overrides the default P0 state list for this component kind. */
  states?: string[];
  statesCovered: string[];
  tokensUsed: string[];
  /** Tokens the contract declares for this component (from the compiled bundle). */
  declaredTokens: string[];
  receipts: { id: string; status: "PASS" | "FAIL" | "PROVISIONAL" }[];
  exceptionIds?: string[];
}

export interface CertificationContext {
  contractHash: string;
  /** Exception ids that are active (unexpired) at certification time. */
  activeExceptionIds?: string[];
  generatedAt?: string;
}

export function certifyComponent(card: ComponentCardInput, ctx: CertificationContext): ComponentCertification {
  const requiredStates = card.states ?? [...DEFAULT_REQUIRED_STATES];
  const coveredStates = [...new Set(card.statesCovered)];
  const missingStates = requiredStates.filter((s) => !coveredStates.includes(s));
  const undeclaredTokens = [...new Set(card.tokensUsed.filter((t) => !card.declaredTokens.includes(t)))];
  const active = new Set(ctx.activeExceptionIds ?? []);
  const exceptionIds = card.exceptionIds ?? [];
  const expiredExceptions = exceptionIds.filter((id) => !active.has(id));
  const reasons: string[] = [];

  let score = 100;
  if (missingStates.length > 0) {
    score -= missingStates.length * 8;
    reasons.push(`missing required states: ${missingStates.join(", ")}`);
  }
  if (undeclaredTokens.length > 0) {
    score -= undeclaredTokens.length * 10;
    reasons.push(`uses undeclared tokens: ${undeclaredTokens.join(", ")}`);
  }
  const failing = card.receipts.filter((r) => r.status === "FAIL");
  const passing = card.receipts.filter((r) => r.status === "PASS");
  if (card.receipts.length === 0) {
    score -= 35;
    reasons.push("no proof receipt attached");
  } else if (failing.length > 0) {
    score -= 35;
    reasons.push(`failing receipt(s): ${failing.map((r) => r.id).join(", ")}`);
  } else if (passing.length === 0) {
    score -= 35;
    reasons.push("only provisional receipts; no PASS receipt");
  }
  if (expiredExceptions.length > 0) {
    score -= 15;
    reasons.push(`exception(s) not active/expired: ${expiredExceptions.join(", ")}`);
  }
  score = Math.max(0, Math.min(100, score));

  let status: ComponentCertification["status"];
  if (undeclaredTokens.length > 0 || missingStates.length > 0 || failing.length > 0) {
    status = "rejected";
  } else if (passing.length === 0 || expiredExceptions.length > 0 || score < 90 || exceptionIds.length > 0) {
    // An active exception keeps a component provisional (human-overrulable debt).
    status = "provisional";
    if (exceptionIds.length > 0 && expiredExceptions.length === 0) {
      reasons.push(`active exception debt: ${exceptionIds.join(", ")}`);
    }
  } else {
    status = "certified";
    reasons.push("all required states covered, tokens declared, PASS receipt present");
  }
  return ComponentCertification.parse({
    schemaVersion: 1,
    componentId: card.componentId,
    name: card.name,
    contractHash: ctx.contractHash,
    requiredStates,
    coveredStates,
    tokensUsed: [...new Set(card.tokensUsed)],
    undeclaredTokens,
    receipts: card.receipts.map((r) => r.id),
    exceptionIds,
    score,
    status,
    reasons,
    generatedAt: ctx.generatedAt ?? new Date(0).toISOString(),
  });
}

export interface CatalogueSummary {
  total: number;
  certified: number;
  provisional: number;
  rejected: number;
}

export function certifyCatalogue(cards: ComponentCardInput[], ctx: CertificationContext): {
  results: ComponentCertification[];
  summary: CatalogueSummary;
} {
  const results = cards.map((card) => certifyComponent(card, ctx));
  const summary: CatalogueSummary = {
    total: results.length,
    certified: results.filter((r) => r.status === "certified").length,
    provisional: results.filter((r) => r.status === "provisional").length,
    rejected: results.filter((r) => r.status === "rejected").length,
  };
  return { results, summary };
}
