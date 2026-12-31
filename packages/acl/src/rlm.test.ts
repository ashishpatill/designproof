import { describe, expect, it } from "vitest";
import { RlmBudgets, type MicroProofCheck } from "@designproof/schema";
import { planRlmTree, runRlmBuild, type NodeBuildOutput, type PlannedNode, type RlmNodeInput } from "./rlm";
import { distinctivenessBudgetFor, getGrammarPack } from "./grammars";

const marketing = getGrammarPack("marketing");
const dashboard = getGrammarPack("dashboard");

const TREE: RlmNodeInput[] = [
  { id: "root_home", kind: "root", title: "Field Notes home", requirements: ["req_brief"] },
  { id: "route_suppliers", kind: "route", title: "/suppliers", parentId: "root_home", requirements: ["req_directory"] },
  { id: "page_directory", kind: "page", title: "Supplier directory", parentId: "route_suppliers", requirements: ["req_compare"] },
  { id: "section_table", kind: "section", title: "Comparison table", parentId: "page_directory", requirements: ["req_compare"] },
  { id: "component_row", kind: "component", title: "Supplier row", parentId: "section_table", states: ["default", "hover", "focus-visible"], requirements: ["req_row"] },
  { id: "state_row_hover", kind: "state", title: "Row hover", parentId: "component_row", states: ["hover"] },
  { id: "page_about", kind: "page", title: "Method page", parentId: "root_home", requirements: ["req_method"] },
];

describe("RLM-D tree planning", () => {
  it("computes depth, distinctiveness budgets and scoped per-node briefs", () => {
    const planned = planRlmTree(TREE, marketing);
    const byId = Object.fromEntries(planned.map((n) => [n.id, n]));
    expect(byId.root_home!.depth).toBe(0);
    expect(byId.route_suppliers!.depth).toBe(1);
    expect(byId.page_directory!.depth).toBe(2);
    expect(byId.component_row!.depth).toBe(4);
    expect(byId.state_row_hover!.depth).toBe(5);
    expect(byId.root_home!.distinctiveness).toBe("high");
    expect(byId.component_row!.distinctiveness).toBe("low");
    expect(byId.page_directory!.distinctiveness).toBe("high"); // marketing gives root/route/page high novelty
    expect(byId.section_table!.distinctiveness).toBe("medium");
    expect(byId.component_row!.budget.craftFloor).toBeGreaterThan(byId.root_home!.budget.craftFloor);
    expect(byId.root_home!.budget.noveltyFloor).toBeGreaterThan(byId.component_row!.budget.noveltyFloor);
    expect(byId.root_home!.children).toEqual(["route_suppliers", "page_about"]);
    // Briefs are scoped: own requirements only, no sibling requirement leak.
    expect(byId.page_directory!.brief).toContain("req_compare");
    expect(byId.page_directory!.brief).not.toContain("req_method");
    expect(byId.component_row!.brief).toContain("States: default, hover, focus-visible");
    expect(byId.page_directory!.brief).toContain("Scope: this page only");
    expect(byId.page_directory!.brief.length).toBeLessThan(600);
  });

  it("rejects malformed trees and depth above the hard cap", () => {
    expect(() => planRlmTree([], marketing)).toThrow(/at least a root/);
    expect(() =>
      planRlmTree(
        [
          { id: "r", kind: "root", title: "R" },
          { id: "r2", kind: "root", title: "R2" },
        ],
        marketing,
      ),
    ).toThrow(/exactly one root/);
    expect(() => planRlmTree([{ id: "p", kind: "page", title: "no root" }], marketing)).toThrow(/must have kind "root"/);
    expect(() =>
      planRlmTree(
        [
          { id: "r", kind: "root", title: "R" },
          { id: "x", kind: "page", title: "X", parentId: "missing" },
        ],
        marketing,
      ),
    ).toThrow(/unknown parent/);
    expect(() =>
      planRlmTree(
        [
          { id: "r", kind: "root", title: "R" },
          { id: "c", kind: "component", title: "C", parentId: "r" },
          { id: "p", kind: "page", title: "P", parentId: "c" },
        ],
        marketing,
      ),
    ).toThrow(/cannot be a child/);
    expect(() =>
      planRlmTree(
        [
          { id: "r", kind: "root", title: "R" },
          { id: "r", kind: "route", title: "dup", parentId: "r" },
        ],
        marketing,
      ),
    ).toThrow(/duplicate/);
    expect(() => RlmBudgets.parse({ maxDepth: 3, tokenBudget: 1, timeBudgetMs: 1, costBudgetUsd: 1 })).toThrow();
  });
});

describe("bounded recursive design/build (RLM-D)", () => {
  it("defaults to depth 1, gives 2–3 variants per node and defers deeper nodes", () => {
    const run = runRlmBuild({ nodes: TREE, pack: marketing, seed: "s1" });
    expect(run.budgets.maxDepth).toBe(1);
    expect(run.depthUsed).toBe(1);
    expect(run.stopCondition).toBe("max_depth");
    expect(run.passed).toBe(true);
    expect(run.nodes.map((n) => n.id)).toEqual(TREE.map((n) => n.id));
    const byId = Object.fromEntries(run.nodes.map((n) => [n.id, n]));
    expect(byId.root_home!.status).toBe("built");
    expect(byId.route_suppliers!.status).toBe("built");
    expect(byId.page_about!.status).toBe("built");
    expect(byId.page_directory!.status).toBe("skipped_budget");
    expect(byId.component_row!.status).toBe("skipped_budget");
    expect(byId.state_row_hover!.status).toBe("skipped_budget");
    expect(byId.root_home!.variants).toBe(3); // high distinctiveness
    expect(byId.route_suppliers!.variants).toBe(3); // marketing routes are high distinctiveness
    expect(byId.root_home!.microProof.every((c) => c.passed)).toBe(true);
    expect(run.spent.tokens).toBeGreaterThan(0);
    expect(run.spent.costUsd).toBeGreaterThan(0);
    expect(run.spent.elapsedMs).toBeGreaterThan(0);
    // Deterministic for the same seed.
    const again = runRlmBuild({ nodes: TREE, pack: marketing, seed: "s1" });
    expect(JSON.stringify(again)).toBe(JSON.stringify(run));
  });

  it("supports maxDepth 2 and stops hard at node/token/time/cost budgets", () => {
    const depthTwo = runRlmBuild({ nodes: TREE, pack: marketing, seed: "s2", budgets: { maxDepth: 2 } });
    expect(depthTwo.depthUsed).toBe(2);
    expect(depthTwo.nodes.find((n) => n.id === "page_directory")!.status).toBe("built");
    expect(depthTwo.nodes.find((n) => n.id === "section_table")!.status).toBe("skipped_budget");
    expect(depthTwo.stopCondition).toBe("max_depth");
    expect(depthTwo.passed).toBe(true);

    const maxNodes = runRlmBuild({ nodes: TREE, pack: marketing, seed: "s3", budgets: { maxNodes: 2 } });
    expect(maxNodes.stopCondition).toBe("max_nodes");
    expect(maxNodes.passed).toBe(false);
    expect(maxNodes.nodes.filter((n) => n.status === "built")).toHaveLength(2);
    expect(maxNodes.nodes.filter((n) => n.status === "skipped_budget").length).toBe(5);

    const tokenStop = runRlmBuild({ nodes: TREE, pack: marketing, seed: "s4", budgets: { tokenBudget: 100 } });
    expect(tokenStop.stopCondition).toBe("token_budget");
    expect(tokenStop.passed).toBe(false);
    expect(tokenStop.nodes[0]!.status).toBe("built");
    expect(tokenStop.nodes.filter((n) => n.status === "skipped_budget").length).toBe(6);

    const timeStop = runRlmBuild({ nodes: TREE, pack: marketing, seed: "s5", budgets: { timeBudgetMs: 50 } });
    expect(timeStop.stopCondition).toBe("time_budget");
    expect(timeStop.passed).toBe(false);

    const costStop = runRlmBuild({ nodes: TREE, pack: marketing, seed: "s6", budgets: { costBudgetUsd: 0.0005 } });
    expect(costStop.stopCondition).toBe("cost_budget");
    expect(costStop.passed).toBe(false);

    expect(() => runRlmBuild({ nodes: TREE, pack: marketing, budgets: { maxDepth: 3 as 2 } })).toThrow();
  });

  it("repairs a failed micro-proof once, reports unrepaired failures, and integrates drift at the root", () => {
    const calls: { id: string; variant: string; attempt: number }[] = [];
    const repairBuilder = (node: PlannedNode, variant: string, attempt: number): NodeBuildOutput => {
      calls.push({ id: node.id, variant, attempt });
      const checks: MicroProofCheck[] =
        attempt === 0
          ? [
              { id: "tokens", passed: true, detail: "tokens ok" },
              { id: "contrast", passed: false, detail: "accent contrast 3.1 < 4.5" },
            ]
          : [
              { id: "tokens", passed: true, detail: "tokens ok" },
              { id: "contrast", passed: true, detail: "fixed accent ink" },
            ];
      return {
        microProof: checks,
        tokens: 40,
        costUsd: 0.0001,
        elapsedMs: 10,
        ...(node.id === "route_suppliers"
          ? { drift: [{ with: "page_about", issue: "radius scale diverged between route and page" }] }
          : {}),
      };
    };
    const repaired = runRlmBuild({ nodes: TREE, pack: marketing, seed: "r1", budgets: { maxDepth: 1 }, build: repairBuilder });
    const rootNode = repaired.nodes.find((n) => n.id === "root_home")!;
    expect(rootNode.status).toBe("repaired");
    expect(rootNode.microProof.every((c) => c.passed)).toBe(true);
    expect(repaired.passed).toBe(true);
    // 2–3 variants at attempt 0 + one repair attempt for the selected variant.
    expect(calls.filter((c) => c.id === "root_home" && c.attempt === 0)).toHaveLength(3);
    expect(calls.filter((c) => c.id === "root_home" && c.attempt === 1)).toHaveLength(1);
    expect(repaired.driftResolved).toEqual([
      expect.objectContaining({
        between: ["route_suppliers", "page_about"],
        issue: "radius scale diverged between route and page",
      }),
    ]);
    expect(repaired.driftResolved[0]!.resolution).toContain("root_home reconciled drift");

    const alwaysFail = (node: PlannedNode, _variant: string, attempt: number): NodeBuildOutput => ({
      microProof: [{ id: "a11y", passed: false, detail: `missing focus order (attempt ${attempt})` }],
      tokens: 20,
      costUsd: 0.00001,
      elapsedMs: 5,
    });
    const failed = runRlmBuild({ nodes: TREE.slice(0, 2), pack: dashboard, seed: "r2", budgets: { maxDepth: 1 }, build: alwaysFail });
    expect(failed.nodes.every((n) => n.status === "stopped")).toBe(true);
    expect(failed.passed).toBe(false);
    expect(failed.stopCondition).toBe("complete");
  });

  it("assigns dashboards tighter craft budgets than marketing roots", () => {
    const dash = distinctivenessBudgetFor(dashboard, "component");
    const market = distinctivenessBudgetFor(marketing, "section");
    expect(dash.level).toBe("low");
    expect(dash.craftFloor).toBeGreaterThanOrEqual(0.9);
    expect(market.level).toBe("medium");
    expect(market.noveltyFloor).toBeGreaterThan(dash.noveltyFloor);
  });
});
