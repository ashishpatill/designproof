import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DECIDE_FOR_ME,
  applyRequirementAnswers,
  askRequirementQuestions,
  auditRequirementGraph,
  buildRequirementGraph,
  rankAmbiguities,
  selectQuestions,
  streamRepoContext,
  validateNoInventedFacts,
} from "./requirements";
import { RequirementGraph } from "@designproof/schema";

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const UNKNOWNS = [
  { id: "pricing", question: "Is there a pricing section on launch?", options: ["Yes, three tiers", "No pricing yet"], impact: 0.9, uncertainty: 0.8, dimension: "scope" },
  { id: "auth", question: "Do visitors need an account?", options: ["Passwordless email", "No accounts"], impact: 0.7, uncertainty: 0.9, dimension: "flow" },
  { id: "metrics", question: "Which proof metrics are approved?", options: ["Only finance-audited figures", "No metrics section"], impact: 0.8, uncertainty: 0.6, dimension: "content" },
  { id: "locale", question: "Which launch locale?", options: ["English (India)", "English (US)"], impact: 0.3, uncertainty: 0.4, dimension: "locale" },
  { id: "imagery", question: "Do we have official product photography?", options: ["Yes, licensed set", "Type-led only"], impact: 0.6, uncertainty: 0.7, dimension: "assets" },
];

function buildFixture() {
  return buildRequirementGraph({
    id: "rg_test",
    brief: "Field notes site for carbon removal procurement teams",
    generatedAt: "2026-12-27T00:00:00.000Z",
    userGoals: [
      { id: "goal_procurement", title: "Procurement teams compare suppliers", statement: "Help buyers compare removal suppliers.", priority: "must", acceptanceCriterion: "Comparison table visible above the fold." },
    ],
    repoFacts: [
      { id: "fact_route", kind: "page", title: "Supplier directory route", statement: "Existing /suppliers route lists 12 suppliers.", acceptanceCriterion: "Route keeps its URL." },
      { id: "fact_quote", kind: "content_fact", title: "Quote from verified buyer", statement: "Quote provided by Northwind's head of sustainability.", acceptanceCriterion: "Quote attributed with name and role." },
    ],
    constraints: [{ id: "con_lang", title: "English only", statement: "Launch is English only." }],
    nonGoals: ["No checkout flow in this release", "No supplier onboarding portal"],
    unknowns: UNKNOWNS,
  });
}

describe("RLM-R requirement graph", () => {
  it("builds a sourced graph with goals, facts, constraints, non-goals and unknowns", () => {
    const { graph, audit, ambiguities } = buildFixture();
    expect(() => RequirementGraph.parse(graph)).not.toThrow();
    expect(graph.id).toBe("rg_test");
    expect(graph.questionBudget.maxPerTurn).toBe(3);
    const sources = Object.fromEntries(graph.nodes.map((n) => [n.id, n.source]));
    expect(sources.goal_brief).toBe("user");
    expect(sources.goal_procurement).toBe("user");
    expect(sources.fact_route).toBe("repo_fact");
    expect(sources.fact_quote).toBe("repo_fact");
    expect(sources.con_lang).toBe("user");
    expect(sources.unknown_pricing).toBe("assumption");
    expect(sources.nongoal_1).toBe("user");
    expect(graph.nodes.find((n) => n.id === "nongoal_1")!.title).toMatch(/^Non-goal:/);
    expect(graph.nodes.find((n) => n.id === "unknown_pricing")!.kind).toBe("unknown");
    expect(graph.nodes.find((n) => n.id === "unknown_pricing")!.ambiguity).toBeCloseTo(0.72);
    expect(graph.edges.some((e) => e.kind === "depends_on" && e.to === "unknown_pricing")).toBe(true);
    expect(audit.totalNodes).toBe(graph.nodes.length);
    expect(audit.unknownCount).toBe(5);
    expect(audit.bySource.user).toBeGreaterThanOrEqual(4);
    expect(audit.bySource.repo_fact).toBe(2);
    expect(audit.bySource.assumption).toBe(5);
    expect(audit.inventedFacts).toEqual([]);
    expect(ambiguities).toHaveLength(5);
    expect(ambiguities[0]!.id).toBe("pricing");
    expect(ambiguities[1]!.id).toBe("auth");
  });

  it("ranks ambiguities by impact x uncertainty and rejects options without concrete choices", () => {
    const ranked = rankAmbiguities(UNKNOWNS);
    expect(ranked.map((r) => r.id)).toEqual(["pricing", "auth", "metrics", "imagery", "locale"]);
    expect(ranked[0]!.score).toBe(0.72);
    expect(() => rankAmbiguities([{ id: "bad", question: "?", options: [DECIDE_FOR_ME], impact: 1, uncertainty: 1 }])).toThrow(/concrete option/);
  });

  it("asks at most 3 option questions per turn, each ending with Decide for me", () => {
    const { graph, ambiguities } = buildFixture();
    const first = askRequirementQuestions(graph, ambiguities);
    expect(first.asked).toHaveLength(3);
    expect(first.asked.map((q) => q.id)).toEqual(["q_pricing", "q_auth", "q_metrics"]);
    for (const q of first.asked) {
      expect(q.options.length).toBeGreaterThanOrEqual(2);
      expect(q.options[q.options.length - 1]).toBe("Decide for me");
      expect(q.status).toBe("open");
    }
    expect(first.asked[0]!.rank).toBe(1);
    // Second call in the same turn cannot add past the cap of 3 open questions.
    const second = askRequirementQuestions(first.graph, ambiguities);
    expect(second.asked).toHaveLength(0);
    // Asking for 99 per turn is clamped to 3.
    expect(selectQuestions(ambiguities, [], 99)).toHaveLength(3);
  });

  it("applies answers, resolves unknown nodes, and frees budget for the next turn", () => {
    const { graph, ambiguities } = buildFixture();
    const ask1 = askRequirementQuestions(graph, ambiguities);
    const forTurn = selectQuestions(ambiguities, ask1.asked, 3);
    expect(forTurn).toHaveLength(0);
    const answered = applyRequirementAnswers(ask1.graph, {
      q_pricing: "Yes, three tiers",
      q_metrics: DECIDE_FOR_ME,
      q_auth: "Passwordless email",
    });
    const q = (id: string) => answered.questions.find((x) => x.id === id)!;
    expect(q("q_pricing").status).toBe("answered");
    expect(q("q_pricing").answer).toBe("Yes, three tiers");
    expect(q("q_metrics").status).toBe("skipped");
    expect(q("q_metrics").answer).toBe("Decide for me");
    const node = (id: string) => answered.nodes.find((n) => n.id === id)!;
    expect(node("unknown_pricing").status).toBe("answered");
    expect(node("unknown_metrics").status).toBe("decided");
    const ask2 = askRequirementQuestions(answered, ambiguities);
    expect(ask2.asked.map((x) => x.id)).toEqual(["q_imagery", "q_locale"]);
    // open questions now <= 3
    expect(ask2.graph.questions.filter((x) => x.status === "open").length).toBeLessThanOrEqual(3);
  });

  it("flags content facts that are inferred/defaulted rather than sourced", () => {
    const { graph } = buildFixture();
    const invented = RequirementGraph.parse({
      ...graph,
      nodes: [
        ...graph.nodes,
        { id: "fact_invented", kind: "content_fact", title: "Made-up stat", statement: "40% faster", status: "open", priority: "should", source: "inferred" },
        { id: "fact_defaulted", kind: "content_fact", title: "Default claim", statement: "Best in class", status: "open", priority: "should", source: "default" },
      ],
    });
    expect(validateNoInventedFacts(invented)).toEqual(["fact_invented", "fact_defaulted"]);
    expect(auditRequirementGraph(invented).inventedFacts).toEqual(["fact_invented", "fact_defaulted"]);
    // assumptions are allowed but flagged by source tag
    expect(validateNoInventedFacts(graph)).toEqual([]);
    expect(auditRequirementGraph(graph, 99).askedThisTurn).toBe(3);
  });

  it("rejects duplicate node ids, empty briefs and unknown-edge graphs", () => {
    expect(() => buildRequirementGraph({ brief: "   " })).toThrow(/brief/);
    expect(() => buildRequirementGraph({ brief: "x", repoFacts: [{ id: "same", kind: "page", title: "A", statement: "a" }, { id: "same", kind: "page", title: "B", statement: "b" }] })).toThrow(/duplicate/);
    expect(() =>
      RequirementGraph.parse({
        schemaVersion: 1,
        id: "x",
        createdAt: "2026-01-01",
        brief: "x",
        nodes: [{ id: "a", kind: "goal", title: "A", statement: "a" }],
        edges: [{ from: "a", to: "missing", kind: "contains" }],
      }),
    ).toThrow();
  });

  it("streams bounded repo context as summaries, never a dump", () => {
    const root = mkdtempSync(join(tmpdir(), "dp-repo-"));
    temps.push(root);
    mkdirSync(join(root, "app", "suppliers"), { recursive: true });
    mkdirSync(join(root, "components"), { recursive: true });
    mkdirSync(join(root, "docs"), { recursive: true });
    mkdirSync(join(root, "node_modules", "junk"), { recursive: true });
    writeFileSync(join(root, "app", "suppliers", "page.tsx"), "export default function SuppliersPage() { return <main>" + "x".repeat(4000) + "</main>; }\n");
    writeFileSync(join(root, "components", "SupplierCard.tsx"), "export function SupplierCard() { return <article />; }\n");
    writeFileSync(join(root, "docs", "notes.md"), "# Procurement notes\n" + "Long body ".repeat(2000));
    writeFileSync(join(root, "design-tokens.json"), JSON.stringify({ color: { accent: "#9c3d24", ink: "#1d1c1a" } }));
    writeFileSync(join(root, "package.json"), '{"name":"fixture"}');
    writeFileSync(join(root, "node_modules", "junk", "index.js"), "ignored");
    const census = streamRepoContext(root, { budgetBytes: 900 });
    expect(census.root).toBe(root);
    expect(census.bytesStreamed).toBeLessThanOrEqual(900);
    expect(census.entries.length).toBeGreaterThan(0);
    const kinds = census.entries.map((e) => e.kind);
    expect(kinds).toContain("route");
    expect(kinds).toContain("component");
    expect(kinds).toContain("doc");
    expect(census.entries.every((e) => e.summary.length < 220)).toBe(true);
    expect(census.entries.some((e) => e.path.includes("node_modules"))).toBe(false);
    expect(census.entries.reduce((acc, e) => acc + e.bytes, 0)).toBeLessThan(census.totalBytes + 1);
    // A tiny budget truncates rather than dumping.
    const tiny = streamRepoContext(root, { budgetBytes: 40 });
    expect(tiny.bytesStreamed).toBeLessThanOrEqual(40);
    expect(tiny.truncated).toBe(true);
  });
});
