import type { DeclarativePredicate, RulePackFactValue } from "@designproof/schema";

/**
 * Pure evaluator for the declarative rule-pack predicate DSL.
 *
 * Security boundary: facts are plain data supplied by the host; the predicate
 * tree is interpreted, never compiled or executed. Comparison ops treat a
 * missing fact as false (conservative: a rule only fires on observed facts).
 * Evaluation depth and node count are bounded so a malicious pack cannot cause
 * deep recursion or quadratic work.
 */

export const MAX_PREDICATE_DEPTH = 12;
export const MAX_PREDICATE_NODES = 200;

export class PredicateLimitError extends Error {}

function lookupFact(facts: Record<string, RulePackFactValue>, fact: string): RulePackFactValue | undefined {
  if (!Object.prototype.hasOwnProperty.call(facts, fact)) return undefined;
  const value = facts[fact];
  return value === undefined ? undefined : value;
}

function evalValue(predicate: DeclarativePredicate, facts: Record<string, RulePackFactValue>): boolean {
  switch (predicate.op) {
    case "always":
      return true;
    case "not":
      return !evalValue(predicate.child, facts);
    case "all":
      return predicate.children.every((child) => evalValue(child, facts));
    case "any":
      return predicate.children.some((child) => evalValue(child, facts));
    case "fact-exists": {
      const value = lookupFact(facts, predicate.fact);
      return value !== undefined && value !== null;
    }
    case "fact-eq":
      return lookupFact(facts, predicate.fact) === predicate.value;
    case "fact-neq": {
      const value = lookupFact(facts, predicate.fact);
      return value !== undefined && value !== predicate.value;
    }
    case "fact-in": {
      const value = lookupFact(facts, predicate.fact);
      return value !== undefined && predicate.values.includes(value);
    }
    case "fact-gte": {
      const value = lookupFact(facts, predicate.fact);
      return typeof value === "number" && value >= predicate.value;
    }
    case "fact-lte": {
      const value = lookupFact(facts, predicate.fact);
      return typeof value === "number" && value <= predicate.value;
    }
    case "fact-contains": {
      const value = lookupFact(facts, predicate.fact);
      return typeof value === "string" && value.includes(predicate.value);
    }
    default:
      return false;
  }
}

export interface PredicateEvaluation {
  matched: boolean;
  nodesEvaluated: number;
  depth: number;
}

export function evaluatePredicate(
  predicate: DeclarativePredicate,
  facts: Record<string, RulePackFactValue>,
): PredicateEvaluation {
  let nodes = 0;
  const visit = (node: DeclarativePredicate, depth: number): boolean => {
    nodes += 1;
    if (nodes > MAX_PREDICATE_NODES) throw new PredicateLimitError("predicate node limit exceeded");
    if (depth > MAX_PREDICATE_DEPTH) throw new PredicateLimitError("predicate depth limit exceeded");
    switch (node.op) {
      case "always":
        return true;
      case "not":
        return !visit(node.child, depth + 1);
      case "all": {
        let result = true;
        for (const child of node.children) {
          // Evaluate all children (no short-circuit divergence in node accounting).
          const childResult = visit(child, depth + 1);
          if (!childResult) result = false;
        }
        return result;
      }
      case "any": {
        let result = false;
        for (const child of node.children) {
          const childResult = visit(child, depth + 1);
          if (childResult) result = true;
        }
        return result;
      }
      default:
        return evalValue(node, facts);
    }
  };
  const matched = visit(predicate, 0);
  return { matched, nodesEvaluated: nodes, depth: 0 };
}

export interface InspectedPredicate {
  nodes: number;
  maxDepth: number;
  ops: string[];
  facts: string[];
  issues: string[];
}

/** Static inspection used by validation + the loader security boundary. */
export function inspectPredicate(predicate: DeclarativePredicate): InspectedPredicate {
  let nodes = 0;
  let maxDepth = 0;
  const ops = new Set<string>();
  const facts = new Set<string>();
  const issues: string[] = [];
  const visit = (node: DeclarativePredicate, depth: number): void => {
    nodes += 1;
    if (depth > maxDepth) maxDepth = depth;
    if (nodes > MAX_PREDICATE_NODES) issues.push(`predicate exceeds ${MAX_PREDICATE_NODES} nodes`);
    if (depth > MAX_PREDICATE_DEPTH) issues.push(`predicate exceeds depth ${MAX_PREDICATE_DEPTH}`);
    ops.add(node.op);
    if ("fact" in node && typeof node.fact === "string") facts.add(node.fact);
    if (node.op === "not") visit(node.child, depth + 1);
    else if (node.op === "all" || node.op === "any") {
      for (const child of node.children) visit(child, depth + 1);
    }
  };
  visit(predicate, 0);
  return { nodes, maxDepth, ops: [...ops].sort(), facts: [...facts].sort(), issues };
}

/** Replace every non-JSON / function value; used before parsing untrusted text. */
export function hasUnsafeKeys(value: unknown): string[] {
  const found: string[] = [];
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (node && typeof node === "object") {
      for (const key of Object.keys(node as Record<string, unknown>)) {
        if (key === "__proto__" || key === "constructor" || key === "prototype") found.push(key);
        visit((node as Record<string, unknown>)[key]);
      }
    }
  };
  visit(value);
  return found;
}
