import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import {
  RequirementGraph,
  RequirementGraphAudit,
  RepoContextCensus,
  type RequirementNode,
  type RequirementQuestion,
} from "@designproof/schema";
import { canonicalSha256 } from "@designproof/memory";

/**
 * Requirement loop (RLM-R).
 *
 * Reads repo/docs/routes as tooled streams (bounded, never a giant dump),
 * builds `requirements.graph.json` with explicit source tags, ranks ambiguities
 * by impact x uncertainty, and asks at most 3 option questions per turn — each
 * with concrete options and "Decide for me". Product facts are never invented:
 * a `content_fact` that is only inferred or defaulted is flagged.
 */

export const DECIDE_FOR_ME = "Decide for me";
export const MAX_QUESTIONS_PER_TURN = 3;

export type UserGoalInput = {
  id?: string;
  title: string;
  statement: string;
  priority?: "must" | "should" | "could";
  parentId?: string;
  acceptanceCriterion?: string;
};

export type RepoFactInput = {
  id?: string;
  kind: "goal" | "flow" | "page" | "component" | "content_fact" | "constraint";
  title: string;
  statement: string;
  /** Repo facts default to `repo_fact`; `assumption` is allowed and stays flagged. */
  source?: "repo_fact" | "assumption";
  parentId?: string;
  acceptanceCriterion?: string;
};

export interface AmbiguityInput {
  /** Stable id for the unknown (question id becomes `q_<id>`). */
  id: string;
  question: string;
  /** Concrete options only; "Decide for me" is appended automatically. */
  options: string[];
  dimension?: string;
  /** 0..1 impact if answered wrong. */
  impact: number;
  /** 0..1 uncertainty today. */
  uncertainty: number;
}

export interface BuildRequirementsOptions {
  id?: string;
  brief: string;
  generatedAt?: string;
  userGoals?: UserGoalInput[];
  repoFacts?: RepoFactInput[];
  nonGoals?: string[];
  constraints?: { id?: string; title: string; statement: string; source?: "user" | "repo_fact" }[];
  unknowns?: AmbiguityInput[];
}

export interface RankedAmbiguity extends AmbiguityInput {
  questionId: string;
  nodeId: string;
  score: number;
  concreteOptions: string[];
}

export interface BuildRequirementResult {
  graph: RequirementGraph;
  audit: RequirementGraphAudit;
  ambiguities: RankedAmbiguity[];
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function rankAmbiguities(unknowns: AmbiguityInput[]): RankedAmbiguity[] {
  const ranked = unknowns.map((u) => {
    const concreteOptions = [...new Set(u.options.map((o) => o.trim()).filter((o) => o && o !== DECIDE_FOR_ME))];
    if (concreteOptions.length < 1) {
      throw new Error(`ambiguity ${u.id} needs at least one concrete option (plus "${DECIDE_FOR_ME}")`);
    }
    const impact = Math.max(0, Math.min(1, u.impact));
    const uncertainty = Math.max(0, Math.min(1, u.uncertainty));
    return {
      ...u,
      impact,
      uncertainty,
      concreteOptions,
      questionId: `q_${u.id}`,
      nodeId: `unknown_${u.id}`,
      score: round3(impact * uncertainty),
    };
  });
  return ranked.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function buildRequirementGraph(options: BuildRequirementsOptions): BuildRequirementResult {
  const brief = options.brief.trim();
  if (!brief) throw new Error("requirement graph requires a non-empty brief");
  const createdAt = options.generatedAt ?? new Date(0).toISOString();
  const id = options.id ?? `rg_${canonicalSha256({ brief }).slice(0, 12)}`;
  const nodes: RequirementNode[] = [];
  const seen = new Set<string>();
  const add = (node: RequirementNode) => {
    if (seen.has(node.id)) throw new Error(`duplicate requirement node id ${node.id}`);
    seen.add(node.id);
    nodes.push(node);
  };
  add({
    id: "goal_brief",
    kind: "goal",
    title: "Brief",
    statement: brief,
    status: "decided",
    priority: "must",
    source: "user",
    acceptanceCriterion: "Every section answers the brief's subject without invented product facts.",
  });
  (options.userGoals ?? []).forEach((goal, index) => {
    add({
      id: goal.id ?? `goal_${index + 1}`,
      kind: "goal",
      title: goal.title,
      statement: goal.statement,
      status: "answered",
      priority: goal.priority ?? "should",
      ...(goal.parentId ? { parentId: goal.parentId } : {}),
      source: "user",
      ...(goal.acceptanceCriterion ? { acceptanceCriterion: goal.acceptanceCriterion } : {}),
    });
  });
  (options.repoFacts ?? []).forEach((fact, index) => {
    add({
      id: fact.id ?? `fact_${index + 1}`,
      kind: fact.kind,
      title: fact.title,
      statement: fact.statement,
      status: fact.source === "assumption" ? "assumed" : "decided",
      priority: "should",
      ...(fact.parentId ? { parentId: fact.parentId } : {}),
      source: fact.source ?? "repo_fact",
      ...(fact.acceptanceCriterion ? { acceptanceCriterion: fact.acceptanceCriterion } : {}),
    });
  });
  (options.constraints ?? []).forEach((constraint, index) => {
    add({
      id: constraint.id ?? `constraint_${index + 1}`,
      kind: "constraint",
      title: constraint.title,
      statement: constraint.statement,
      status: "decided",
      priority: "must",
      source: constraint.source ?? "user",
    });
  });
  (options.nonGoals ?? []).forEach((nonGoal, index) => {
    add({
      id: `nongoal_${index + 1}`,
      kind: "constraint",
      title: `Non-goal: ${nonGoal}`,
      statement: `Out of scope: ${nonGoal}`,
      status: "decided",
      priority: "could",
      source: "user",
    });
  });
  const ranked = rankAmbiguities(options.unknowns ?? []);
  for (const ambiguity of ranked) {
    add({
      id: ambiguity.nodeId,
      kind: "unknown",
      title: ambiguity.question.length > 80 ? `${ambiguity.question.slice(0, 77)}…` : ambiguity.question,
      statement: ambiguity.question,
      status: "open",
      priority: "should",
      source: "assumption",
      ambiguity: ambiguity.score,
    });
  }
  const edges: RequirementGraph["edges"] = [];
  const edgeSeen = new Set<string>();
  const addEdge = (from: string, to: string, kind: RequirementGraph["edges"][number]["kind"]) => {
    if (!seen.has(from) || !seen.has(to)) return;
    const key = `${from}>${kind}>${to}`;
    if (edgeSeen.has(key)) return;
    edgeSeen.add(key);
    edges.push({ from, to, kind });
  };
  for (const node of nodes) {
    if (node.parentId) addEdge(node.parentId, node.id, "contains");
    else if (node.id !== "goal_brief") addEdge("goal_brief", node.id, "contains");
  }
  for (const ambiguity of ranked) {
    if (ambiguity.nodeId) {
      // Unknowns are linked back to the brief goal; nothing else is invented.
      addEdge("goal_brief", ambiguity.nodeId, "depends_on");
    }
  }
  const graph = RequirementGraph.parse({
    schemaVersion: 1,
    id,
    createdAt,
    brief,
    nodes,
    edges,
    questions: [],
    questionBudget: { maxPerTurn: MAX_QUESTIONS_PER_TURN },
  });
  return { graph, audit: auditRequirementGraph(graph, 0), ambiguities: ranked };
}

/**
 * Select at most 3 option questions for this turn (never more; existing open
 * questions count against the budget). Options always end with "Decide for me".
 */
export function selectQuestions(
  ranked: RankedAmbiguity[],
  existing: RequirementQuestion[],
  maxPerTurn: number = MAX_QUESTIONS_PER_TURN,
): RequirementQuestion[] {
  const cap = Math.min(Math.max(1, Math.floor(maxPerTurn)), MAX_QUESTIONS_PER_TURN);
  const openCount = existing.filter((q) => q.status === "open").length;
  const available = Math.max(0, cap - openCount);
  if (available === 0) return [];
  const asked = new Set(existing.map((q) => q.id));
  const selected: RequirementQuestion[] = [];
  for (const ambiguity of ranked) {
    if (selected.length >= available) break;
    if (asked.has(ambiguity.questionId)) continue;
    selected.push({
      id: ambiguity.questionId,
      question: ambiguity.question,
      options: [...ambiguity.concreteOptions, DECIDE_FOR_ME],
      status: "open",
      rank: selected.length + 1,
      ambiguity: ambiguity.score,
      ...(ambiguity.dimension ? { dimension: ambiguity.dimension } : {}),
    });
  }
  return selected;
}

/** Append this turn's questions to the graph (at most 3 open at any time). */
export function askRequirementQuestions(
  graph: RequirementGraph,
  ranked: RankedAmbiguity[],
  maxPerTurn: number = MAX_QUESTIONS_PER_TURN,
): { graph: RequirementGraph; asked: RequirementQuestion[] } {
  const asked = selectQuestions(ranked, graph.questions, maxPerTurn);
  const next = RequirementGraph.parse({ ...graph, questions: [...graph.questions, ...asked] });
  return { graph: next, asked };
}

/** Apply user answers (or "Decide for me") and resolve the matching unknowns. */
export function applyRequirementAnswers(
  graph: RequirementGraph,
  answers: Record<string, string>,
): RequirementGraph {
  const questions = graph.questions.map((q) => {
    const answer = answers[q.id];
    if (!answer) return q;
    const decided = answer === DECIDE_FOR_ME;
    return { ...q, status: decided ? ("skipped" as const) : ("answered" as const), answer: decided ? DECIDE_FOR_ME : answer };
  });
  const resolved = new Map<string, "answered" | "decided">();
  for (const q of questions) {
    if (q.status === "open") continue;
    const unknownId = q.id.startsWith("q_") ? `unknown_${q.id.slice(2)}` : null;
    if (unknownId) resolved.set(unknownId, q.status === "skipped" ? "decided" : "answered");
  }
  const nodes = graph.nodes.map((node) => {
    const status = resolved.get(node.id);
    if (!status) return node;
    return { ...node, status };
  });
  return RequirementGraph.parse({ ...graph, nodes, questions });
}

/** Content facts must be user-supplied, repo facts or flagged assumptions. */
export function validateNoInventedFacts(graph: RequirementGraph): string[] {
  return graph.nodes
    .filter((node) => node.kind === "content_fact" && !["user", "repo_fact", "assumption"].includes(node.source))
    .map((node) => node.id);
}

export function auditRequirementGraph(graph: RequirementGraph, askedThisTurn = 0): RequirementGraphAudit {
  const bySource: Record<string, number> = { user: 0, repo_fact: 0, assumption: 0, inferred: 0, default: 0 };
  for (const node of graph.nodes) bySource[node.source] = (bySource[node.source] ?? 0) + 1;
  return RequirementGraphAudit.parse({
    id: graph.id,
    generatedAt: graph.createdAt,
    totalNodes: graph.nodes.length,
    bySource,
    unknownCount: graph.nodes.filter((n) => n.kind === "unknown").length,
    inventedFacts: validateNoInventedFacts(graph),
    askedThisTurn: Math.min(askedThisTurn, MAX_QUESTIONS_PER_TURN),
    hash: canonicalSha256(graph),
  });
}

// ── Streaming repo context (tools, not dumps) ───────────────────────────────

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  ".next",
  "coverage",
  ".turbo",
  ".designproof",
  "build",
  "out",
]);
const TEXT_EXT = new Set([".ts", ".tsx", ".js", ".jsx", ".md", ".json", ".css", ".scss", ".vue", ".svelte", ".html"]);

export interface StreamRepoContextOptions {
  budgetBytes?: number;
  maxFiles?: number;
}

type ContextKind = "route" | "component" | "doc" | "token" | "config" | "other";

function classify(rel: string): ContextKind {
  const posix = rel.split(sep).join("/");
  if (/(^|\/)(design-tokens|tokens?|theme)\.(json|ts|css)$/.test(posix) || posix.includes("tokens")) return "token";
  if (/(^|\/)(app|pages|routes)\/.*(page|route|screen)\.(tsx|ts|jsx|js)$/.test(posix)) return "route";
  if (/\.(tsx|jsx|vue|svelte)$/.test(posix)) return "component";
  if (/\.md$/.test(posix)) return "doc";
  if (/(package|tsconfig|next\.config|vite\.config|tailwind\.config)\.(json|js|ts)$/.test(posix)) return "config";
  return "other";
}

function summarize(root: string, rel: string, kind: ContextKind, size: number): string {
  try {
    const text = readFileSync(join(root, rel), "utf8").slice(0, 4000);
    if (kind === "doc") {
      const heading = text.split(/\r?\n/).find((line) => line.trim().length > 0);
      return `${(heading ?? "document").trim().slice(0, 120)} (${size}B)`;
    }
    if (kind === "route") {
      const fn = /export\s+default\s+(?:async\s+)?function\s+(\w+)/.exec(text) ?? /export\s+(?:async\s+)?function\s+(\w+)/.exec(text);
      return `route ${fn ? fn[1] : "(anonymous)"} (${size}B)`;
    }
    if (kind === "component") {
      const fn = /export\s+(?:default\s+)?(?:function|const|class)\s+(\w+)/.exec(text);
      return `component ${fn ? fn[1] : "(anonymous)"} (${size}B)`;
    }
    if (kind === "token") {
      const hexes = text.match(/#[0-9a-fA-F]{3,6}\b/g) ?? [];
      return `token file: ${hexes.length} colour literals (${size}B)`;
    }
    if (kind === "config") return `config ${rel.split(sep).pop() ?? rel} (${size}B)`;
    const line = text.split(/\r?\n/).find((l) => l.trim().length > 0) ?? "";
    return `${line.trim().slice(0, 100)} (${size}B)`;
  } catch {
    return `${kind} (${size}B)`;
  }
}

/**
 * Stream a bounded census of repo context. Only summaries are returned, capped
 * at `budgetBytes` (default 4096); the full repo is never dumped into a prompt.
 */
export function streamRepoContext(root: string, options: StreamRepoContextOptions = {}): RepoContextCensus {
  const budgetBytes = options.budgetBytes ?? 4096;
  const maxFiles = options.maxFiles ?? 400;
  let filesScanned = 0;
  let filesSkipped = 0;
  let totalBytes = 0;
  let bytesStreamed = 0;
  let truncated = false;
  const entries: RepoContextCensus["entries"] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 8) return;
    let names: string[];
    try {
      names = readdirSync(dir).sort();
    } catch {
      return;
    }
    for (const name of names) {
      if (SKIP_DIRS.has(name)) continue;
      const abs = join(dir, name);
      let st;
      try {
        st = statSync(abs);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        walk(abs, depth + 1);
        continue;
      }
      if (!st.isFile()) continue;
      const ext = extname(name).toLowerCase();
      const rel = relative(root, abs);
      if (!TEXT_EXT.has(ext)) {
        filesSkipped += 1;
        continue;
      }
      if (filesScanned >= maxFiles) {
        truncated = true;
        filesSkipped += 1;
        continue;
      }
      filesScanned += 1;
      totalBytes += st.size;
      const kind = classify(rel);
      if (kind === "other" && rel.includes(".") && !/\.md$/.test(rel) && !/\.json$/.test(rel)) {
        filesSkipped += 1;
        continue;
      }
      if (entries.length >= 60) {
        truncated = true;
        continue;
      }
      const summary = summarize(root, rel, kind, st.size);
      const cost = Buffer.byteLength(summary, "utf8") + Buffer.byteLength(rel, "utf8");
      if (bytesStreamed + cost > budgetBytes) {
        truncated = true;
        filesSkipped += 1;
        continue;
      }
      bytesStreamed += cost;
      entries.push({ path: rel.split(sep).join("/"), kind, bytes: st.size, summary });
    }
  };
  walk(root, 0);
  return RepoContextCensus.parse({
    root,
    filesScanned,
    filesSkipped,
    totalBytes,
    bytesStreamed,
    streamBudgetBytes: budgetBytes,
    truncated,
    entries,
  });
}
