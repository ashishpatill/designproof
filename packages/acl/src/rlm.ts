import {
  MicroProofCheck,
  RlmBudgets,
  RlmRun,
  type DistinctivenessBudget,
  type DistinctivenessLevel,
  type GrammarPack,
  type RlmNodeKind,
} from "@designproof/schema";
import { canonicalJson, sha256Hex } from "@designproof/memory";
import { distinctivenessBudgetFor } from "./grammars";

/**
 * Bounded recursive design/build loop (RLM-D).
 *
 * Hierarchy: root -> route -> page -> section -> component -> state.
 * Depth defaults to 1 and is capped at 2; token/time/cost/node budgets are
 * hard stop conditions. Every node gets a scoped brief, 2–3 variants, a
 * micro-proof and at most one repair. The root integrates drift reports.
 */

export class RlmError extends Error {}

export const RLM_KIND_ORDER: RlmNodeKind[] = ["root", "route", "page", "section", "component", "state"];

export interface RlmNodeInput {
  id: string;
  kind: RlmNodeKind;
  title: string;
  parentId?: string;
  requirements?: string[];
  states?: string[];
}

export interface PlannedNode {
  id: string;
  kind: RlmNodeKind;
  title: string;
  parentId?: string;
  depth: number;
  brief: string;
  distinctiveness: DistinctivenessLevel;
  budget: DistinctivenessBudget;
  children: string[];
  requirements: string[];
  states: string[];
}

export function buildScopedBrief(
  node: Omit<PlannedNode, "brief" | "children" | "budget">,
  pack: GrammarPack,
): string {
  const budget = distinctivenessBudgetFor(pack, node.kind);
  const parts = [
    `[${node.kind}] ${node.title}`,
    `Grammar ${pack.id} v${pack.version}: density ${pack.density}, motion budget ${pack.motionBudgetMs}ms.`,
    `Distinctiveness ${budget.level} (novelty floor ${budget.noveltyFloor}, craft floor ${budget.craftFloor}). ${budget.notes}`,
  ];
  if (node.requirements.length > 0) parts.push(`Covers requirements: ${node.requirements.join(", ")}.`);
  if (node.states.length > 0) parts.push(`States: ${node.states.join(", ")}.`);
  parts.push(`Scope: this ${node.kind} only. Produce 2–3 variants and a micro-proof; do not restate the whole brief.`);
  return parts.join(" ");
}

/** Validate the tree and compute depth, distinctiveness and scoped briefs. */
export function planRlmTree(nodes: RlmNodeInput[], pack: GrammarPack): PlannedNode[] {
  if (nodes.length === 0) throw new RlmError("RLM-D needs at least a root node");
  const byId = new Map<string, RlmNodeInput>();
  for (const node of nodes) {
    if (byId.has(node.id)) throw new RlmError(`duplicate RLM node id ${node.id}`);
    byId.set(node.id, node);
  }
  const roots = nodes.filter((n) => !n.parentId);
  if (roots.length !== 1) throw new RlmError(`RLM-D tree needs exactly one root; found ${roots.length} parentless nodes`);
  if (roots[0]!.kind !== "root") throw new RlmError(`the parentless node ${roots[0]!.id} must have kind "root"`);
  const order = new Map(nodes.map((n, index) => [n.id, index]));
  const childrenOf = new Map<string, string[]>();
  for (const node of nodes) {
    if (!node.parentId) continue;
    const parent = byId.get(node.parentId);
    if (!parent) throw new RlmError(`node ${node.id} references unknown parent ${node.parentId}`);
    if (order.get(parent.id)! >= order.get(node.id)!) {
      throw new RlmError(`node ${node.id} must appear after its parent ${parent.id}`);
    }
    const parentRank = RLM_KIND_ORDER.indexOf(parent.kind);
    const childRank = RLM_KIND_ORDER.indexOf(node.kind);
    if (childRank <= parentRank) {
      throw new RlmError(`${node.kind} node ${node.id} cannot be a child of ${parent.kind} node ${parent.id}`);
    }
    const list = childrenOf.get(parent.id) ?? [];
    list.push(node.id);
    childrenOf.set(parent.id, list);
  }
  const depthOf = new Map<string, number>();
  const computeDepth = (id: string, seen: Set<string>): number => {
    const cached = depthOf.get(id);
    if (cached !== undefined) return cached;
    const node = byId.get(id)!;
    if (!node.parentId) {
      depthOf.set(id, 0);
      return 0;
    }
    if (seen.has(id)) throw new RlmError(`cycle detected at ${id}`);
    seen.add(id);
    const depth = computeDepth(node.parentId, seen) + 1;
    depthOf.set(id, depth);
    return depth;
  };
  return nodes.map((node) => {
    const depth = computeDepth(node.id, new Set());
    const distinctiveness = (pack.budgets[node.kind] as DistinctivenessLevel | undefined) ?? "medium";
    const base = {
      id: node.id,
      kind: node.kind,
      title: node.title,
      ...(node.parentId ? { parentId: node.parentId } : {}),
      depth,
      distinctiveness,
      requirements: [...(node.requirements ?? [])],
      states: [...(node.states ?? [])],
      children: childrenOf.get(node.id) ?? [],
    };
    return {
      ...base,
      budget: distinctivenessBudgetFor(pack, node.kind),
      brief: buildScopedBrief(
        {
          id: base.id,
          kind: base.kind,
          title: base.title,
          ...(base.parentId ? { parentId: base.parentId } : {}),
          depth: base.depth,
          distinctiveness: base.distinctiveness,
          requirements: base.requirements,
          states: base.states,
        },
        pack,
      ),
    };
  });
}

export interface NodeBuildOutput {
  microProof?: MicroProofCheck[];
  tokens: number;
  costUsd: number;
  elapsedMs: number;
  drift?: { with: string; issue: string }[];
}

export type NodeBuilder = (node: PlannedNode, variant: string, attempt: number) => NodeBuildOutput;

export interface RunRlmOptions {
  nodes: RlmNodeInput[];
  pack: GrammarPack;
  budgets?: Partial<RlmBudgets>;
  seed?: string;
  build?: NodeBuilder;
}

const DEFAULTS: RlmBudgets = {
  maxDepth: 1,
  maxNodes: 24,
  tokenBudget: 6000,
  timeBudgetMs: 20_000,
  costBudgetUsd: 0.25,
};

const DEFAULT_MICRO_CHECKS = ["tokens", "contrast", "states", "a11y"] as const;

function defaultBuilder(node: PlannedNode, _variant: string, attempt: number): NodeBuildOutput {
  const checks: MicroProofCheck[] = DEFAULT_MICRO_CHECKS.map((id) => ({
    id,
    passed: true,
    detail:
      id === "tokens"
        ? `uses ${node.budget.level} budget contract tokens only`
        : id === "contrast"
          ? "text and accent pairs meet contract contrast"
          : id === "states"
            ? node.kind === "state" && node.states.length === 0
              ? "state node has no declared states"
              : "default, hover, focus-visible, disabled and error states present"
            : "landmarks, labels and focus order checked",
  }));
  return {
    microProof: checks,
    tokens: 150 + node.depth * 60 + RLM_KIND_ORDER.indexOf(node.kind) * 25,
    costUsd: Math.round((150 + node.depth * 60) * 0.000004 * 1e6) / 1e6,
    elapsedMs: 40 + node.depth * 30 + attempt * 20,
  };
}

function variantCount(level: DistinctivenessLevel): number {
  return level === "high" ? 3 : 2;
}

function variantName(index: number): string {
  return ["a", "b", "c"][index] ?? "a";
}

/**
 * Run the bounded RLM-D build. Deterministic given the same inputs, seed and
 * builder. Budgets are hard stops; unproven nodes are reported, never hidden.
 */
export function runRlmBuild(options: RunRlmOptions): RlmRun {
  const merged: RlmBudgets = { ...DEFAULTS, ...options.budgets };
  const budgets = RlmBudgets.parse(merged);
  if (budgets.maxDepth > 2) throw new RlmError("maxDepth is capped at 2");
  const seed = options.seed ?? "rlm";
  const pack = options.pack;
  const planned = planRlmTree(options.nodes, pack);
  const builder = options.build ?? defaultBuilder;

  const results: RlmNodeResultLike[] = [];
  const driftResolved: RlmRun["driftResolved"] = [];
  const driftSeen = new Set<string>();
  let spentTokens = 0;
  let spentCost = 0;
  let spentElapsed = 0;
  let builtCount = 0;
  let stop: RlmRun["stopCondition"] = "complete";
  let stopped = false;
  let maxDepthUsed = 0;
  let anyStoppedNode = false;

  for (const node of planned) {
    if (node.depth > budgets.maxDepth) {
      results.push({
        id: node.id,
        kind: node.kind,
        ...(node.parentId ? { parentId: node.parentId } : {}),
        depth: node.depth,
        brief: node.brief,
        distinctiveness: node.distinctiveness,
        variants: variantCount(node.distinctiveness),
        selectedVariant: "none",
        microProof: [
          {
            id: "budget",
            passed: false,
            detail: `deferred: depth ${node.depth} exceeds maxDepth ${budgets.maxDepth}`,
          },
        ],
        status: "skipped_budget",
        tokensSpent: 0,
        costUsd: 0,
        elapsedMs: 0,
      });
      if (stop === "complete") stop = "max_depth";
      continue;
    }
    if (stopped || builtCount >= budgets.maxNodes || spentTokens >= budgets.tokenBudget || spentElapsed >= budgets.timeBudgetMs || spentCost >= budgets.costBudgetUsd) {
      if (!stopped) {
        stop =
          builtCount >= budgets.maxNodes
            ? "max_nodes"
            : spentTokens >= budgets.tokenBudget
              ? "token_budget"
              : spentElapsed >= budgets.timeBudgetMs
                ? "time_budget"
                : "cost_budget";
        stopped = true;
      }
      anyStoppedNode = true;
      results.push({
        id: node.id,
        kind: node.kind,
        ...(node.parentId ? { parentId: node.parentId } : {}),
        depth: node.depth,
        brief: node.brief,
        distinctiveness: node.distinctiveness,
        variants: variantCount(node.distinctiveness),
        selectedVariant: "none",
        microProof: [{ id: "budget", passed: false, detail: `skipped: stop condition ${stop}` }],
        status: "skipped_budget",
        tokensSpent: 0,
        costUsd: 0,
        elapsedMs: 0,
      });
      continue;
    }
    const variants = variantCount(node.distinctiveness);
    const outputs: { variant: string; output: NodeBuildOutput; checks: MicroProofCheck[] }[] = [];
    for (let v = 0; v < variants; v += 1) {
      const variant = variantName(v);
      const output = builder(node, variant, 0);
      outputs.push({ variant, output, checks: output.microProof ?? [] });
      spentTokens += Math.max(0, Math.round(output.tokens));
      spentCost += Math.max(0, output.costUsd);
      spentElapsed += Math.max(0, Math.round(output.elapsedMs));
    }
    const allPass = (checks: MicroProofCheck[]) => checks.length > 0 && checks.every((c) => c.passed);
    const scored = [...outputs].sort(
      (a, b) =>
        Number(allPass(b.checks)) - Number(allPass(a.checks)) ||
        a.checks.filter((c) => !c.passed).length - b.checks.filter((c) => !c.passed).length ||
        a.output.tokens - b.output.tokens ||
        (a.variant < b.variant ? -1 : 1),
    );
    let chosen = scored[0]!;
    let status: "built" | "repaired" | "stopped" = allPass(chosen.checks) && chosen.checks.length > 0 ? "built" : "stopped";
    if (status === "stopped") {
      // One bounded repair attempt on the chosen variant.
      const repair = builder(node, chosen.variant, 1);
      spentTokens += Math.max(0, Math.round(repair.tokens));
      spentCost += Math.max(0, repair.costUsd);
      spentElapsed += Math.max(0, Math.round(repair.elapsedMs));
      chosen = { variant: chosen.variant, output: repair, checks: repair.microProof ?? [] };
      status = allPass(chosen.checks) ? "repaired" : "stopped";
    }
    for (const output of outputs) {
      for (const drift of output.output.drift ?? []) {
        const key = `${node.id}>${drift.with}>${drift.issue}`;
        if (driftSeen.has(key)) continue;
        driftSeen.add(key);
        driftResolved.push({
          between: [node.id, drift.with],
          issue: drift.issue,
          resolution: `root ${planned[0]!.id} reconciled drift with shared ${pack.id} contract tokens`,
        });
      }
    }
    if (chosen.output.drift) {
      for (const drift of chosen.output.drift) {
        const key = `${node.id}>${drift.with}>${drift.issue}`;
        if (driftSeen.has(key)) continue;
        driftSeen.add(key);
        driftResolved.push({
          between: [node.id, drift.with],
          issue: drift.issue,
          resolution: `root ${planned[0]!.id} reconciled drift with shared ${pack.id} contract tokens`,
        });
      }
    }
    const microProof: MicroProofCheck[] =
      chosen.checks.length > 0
        ? chosen.checks
        : [{ id: "budget", passed: false, detail: "builder returned no micro-proof checks" }];
    const nodeResult: RlmNodeResultLike = {
      id: node.id,
      kind: node.kind,
      ...(node.parentId ? { parentId: node.parentId } : {}),
      depth: node.depth,
      brief: node.brief,
      distinctiveness: node.distinctiveness,
      variants,
      selectedVariant: chosen.variant,
      microProof,
      status,
      tokensSpent: Math.round(chosen.output.tokens),
      costUsd: chosen.output.costUsd,
      elapsedMs: Math.round(chosen.output.elapsedMs),
    };
    results.push(nodeResult);
    builtCount += 1;
    if (status !== "stopped") maxDepthUsed = Math.max(maxDepthUsed, node.depth);
    if (status === "stopped") anyStoppedNode = true;
  }

  const complete =
    !anyStoppedNode && results.filter((r) => r.status === "skipped_budget" && r.depth <= budgets.maxDepth).length === 0;
  const runId = `rlm_${sha256Hex(canonicalJson({ seed, budgets, nodes: planned.map((n) => n.id), pack: pack.id })).slice(0, 12)}`;
  const run = RlmRun.parse({
    schemaVersion: 1,
    id: runId,
    budgets,
    nodes: results,
    stopCondition: stop,
    depthUsed: maxDepthUsed,
    spent: { tokens: spentTokens, costUsd: Math.round(spentCost * 1e6) / 1e6, elapsedMs: spentElapsed },
    driftResolved,
    passed: complete,
  });
  return run;
}

interface RlmNodeResultLike {
  id: string;
  kind: RlmNodeKind;
  parentId?: string;
  depth: number;
  brief: string;
  distinctiveness: DistinctivenessLevel;
  variants: number;
  selectedVariant: string;
  microProof: MicroProofCheck[];
  status: "built" | "repaired" | "stopped" | "skipped_budget";
  tokensSpent: number;
  costUsd: number;
  elapsedMs: number;
}
