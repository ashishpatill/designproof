import {
  GrammarPack,
  PlaybookBundle,
  type DistinctivenessBudget,
  type DistinctivenessLevel,
  type GrammarId,
} from "@designproof/schema";
import { canonicalJson, sha256Hex } from "@designproof/memory";
import dashboard from "./grammars/dashboard.json";
import marketing from "./grammars/marketing.json";
import editorial from "./grammars/editorial.json";
import agentUi from "./grammars/agent-ui.json";
import mobileNative from "./grammars/mobile-native.json";

/**
 * Data-driven grammar packs and task-scoped, hash-locked playbook bundles.
 *
 * Packs are plain JSON data (`src/grammars/*.json`). A playbook is a single
 * task-scoped slice capped at `contextBudgetBytes` — it never includes repo
 * contents, so it cannot become a context dump.
 */

export const BUILTIN_GRAMMAR_IDS = ["dashboard", "marketing", "editorial", "agent-ui", "mobile-native"] as const;

export const GRAMMAR_PACKS: Record<GrammarId, GrammarPack> = {
  dashboard: GrammarPack.parse(dashboard),
  marketing: GrammarPack.parse(marketing),
  editorial: GrammarPack.parse(editorial),
  "agent-ui": GrammarPack.parse(agentUi),
  "mobile-native": GrammarPack.parse(mobileNative),
};

export function getGrammarPack(id: string): GrammarPack {
  if (id in GRAMMAR_PACKS) return GRAMMAR_PACKS[id as GrammarId];
  throw new Error(`unknown grammar pack "${id}" (built-in: ${BUILTIN_GRAMMAR_IDS.join(", ")})`);
}

export function validateGrammarPack(raw: unknown): GrammarPack {
  return GrammarPack.parse(raw);
}

export interface GrammarPackRegistry {
  packs: Map<string, GrammarPack>;
}

export function createPackRegistry(extra: GrammarPack[] = []): GrammarPackRegistry {
  const packs = new Map<string, GrammarPack>(Object.entries(GRAMMAR_PACKS));
  for (const pack of extra) registerPack(packs, pack);
  return { packs };
}

function registerPack(packs: Map<string, GrammarPack>, raw: unknown): GrammarPack {
  const pack = GrammarPack.parse(raw);
  const isBuiltin = (BUILTIN_GRAMMAR_IDS as readonly string[]).includes(pack.id);
  if (isBuiltin && packs.has(pack.id)) {
    throw new Error(`cannot register extension pack over built-in grammar "${pack.id}"`);
  }
  if (!isBuiltin && !/^custom:[a-z0-9][a-z0-9-]*$/.test(pack.id)) {
    throw new Error(`extension grammar ids must be namespaced as "custom:<slug>" (got "${pack.id}")`);
  }
  if (!isBuiltin && packs.has(pack.id)) {
    throw new Error(`extension grammar "${pack.id}" is already registered`);
  }
  packs.set(pack.id, pack);
  return pack;
}

/** Extension point: register a custom pack into a registry. */
export function registerExtensionPack(registry: GrammarPackRegistry, raw: unknown): GrammarPack {
  return registerPack(registry.packs, raw);
}

type Floor = { noveltyFloor: number; craftFloor: number; notes: string };

function floorFor(level: DistinctivenessLevel): Floor {
  if (level === "high") {
    return {
      noveltyFloor: 0.65,
      craftFloor: 0.55,
      notes: "Concept-led surface: cross-domain metaphor, custom composition and motion; novelty is expected.",
    };
  }
  if (level === "low") {
    return {
      noveltyFloor: 0.1,
      craftFloor: 0.9,
      notes: "Trust/primitive surface: low visual novelty, high craft — states, labels, contrast, focus order.",
    };
  }
  return {
    noveltyFloor: 0.35,
    craftFloor: 0.75,
    notes: "Product surface: distinctive interaction/detail, familiar structure; craft still required.",
  };
}

export function distinctivenessBudgetFor(pack: GrammarPack, role: string): DistinctivenessBudget {
  const raw = pack.budgets[role];
  const level: DistinctivenessLevel = raw === "high" || raw === "low" || raw === "medium" ? raw : "medium";
  const floor = floorFor(level);
  return {
    level,
    noveltyFloor: floor.noveltyFloor,
    craftFloor: floor.craftFloor,
    notes: `${pack.id}/${role}: ${floor.notes}`,
  };
}

export function distinctivenessFloors(level: DistinctivenessLevel): { noveltyFloor: number; craftFloor: number } {
  const floor = floorFor(level);
  return { noveltyFloor: floor.noveltyFloor, craftFloor: floor.craftFloor };
}

export interface PlaybookExceptionInput {
  id: string;
  ruleId: string;
  rationale: string;
  expiresAt?: string;
}

export interface BuildPlaybookOptions {
  pack: GrammarPack;
  task: string;
  exceptions?: PlaybookExceptionInput[];
  generatedAt?: string;
  at?: string;
  /** Hard context cap; playbooks larger than this are trimmed, never dumped. */
  contextBudgetBytes?: number;
}

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
}

/**
 * Build one hash-locked playbook for one task. Only rules relevant to the task
 * (or P0 rules) plus voice and active exceptions are included; the result is
 * capped at `contextBudgetBytes`.
 */
export function buildPlaybookBundle(options: BuildPlaybookOptions): PlaybookBundle {
  const at = options.at ?? options.generatedAt ?? new Date(0).toISOString();
  const budget = options.contextBudgetBytes ?? 4096;
  const pack = options.pack;
  const taskTokens = new Set(tokens(options.task));
  const scoredRules = pack.rules
    .map((rule) => {
      const ruleTokens = new Set(tokens(`${rule.title} ${rule.check}`));
      let overlap = 0;
      for (const t of taskTokens) if (ruleTokens.has(t)) overlap += 1;
      const score = overlap + (rule.severity === "P0" ? 100 : rule.severity === "P1" ? 2 : 0);
      return { rule, score };
    })
    .sort((a, b) => b.score - a.score || (a.rule.id < b.rule.id ? -1 : 1));
  const relevant = scoredRules.filter((r) => r.score > 0).map((r) => r.rule);
  const rulesLine = (rule: (typeof pack.rules)[number]) => `- [${rule.severity}] ${rule.id} ${rule.title}: ${rule.check}`;

  const activeExceptions: PlaybookBundle["activeExceptions"] = [];
  const expiredExceptions: string[] = [];
  for (const ex of options.exceptions ?? []) {
    const validDate = typeof ex.expiresAt === "string" && ex.expiresAt.length > 0 && !Number.isNaN(Date.parse(ex.expiresAt));
    if (validDate && Date.parse(ex.expiresAt!) >= Date.parse(at)) {
      activeExceptions.push({ id: ex.id, ruleId: ex.ruleId, expiresAt: ex.expiresAt, rationale: ex.rationale });
    } else {
      expiredExceptions.push(ex.id);
    }
  }

  const identity = `# ${pack.title} (${pack.id} v${pack.version})\nDensity: ${pack.density}. Motion budget: ${pack.motionBudgetMs}ms. Task: ${options.task}`;
  let ruleLines = relevant.map(rulesLine);
  const voiceText = `Tone: ${pack.voice.tone}\nBanned: ${pack.voice.banned.join(", ") || "none"}\nExamples:\n${pack.voice.examples.map((e) => `- ${e}`).join("\n")}`;
  const budgetsText = ["root", "route", "page", "section", "component", "state"]
    .map((role) => `- ${role}: ${distinctivenessBudgetFor(pack, role).level}`)
    .join("\n");
  const exceptionsText =
    activeExceptions.length === 0
      ? "No active exceptions."
      : activeExceptions.map((e) => `- ${e.id} (${e.ruleId}) expires ${e.expiresAt}: ${e.rationale}`).join("\n");

  const buildSections = () => [
    { id: "identity", title: "Grammar identity", text: identity },
    { id: "rules", title: `Task-scoped rules (${ruleLines.length})`, text: ruleLines.join("\n") },
    { id: "voice", title: "Voice", text: voiceText },
    { id: "budgets", title: "Distinctiveness budgets", text: budgetsText },
    { id: "exceptions", title: "Active exceptions", text: exceptionsText },
  ];

  let sections = buildSections();
  const totalBytes = (s: { text: string }[]) => Buffer.byteLength(s.map((x) => x.text).join("\n"), "utf8");
  while (totalBytes(sections) > budget && ruleLines.length > 0) {
    ruleLines = ruleLines.slice(0, -1);
    sections = buildSections();
  }
  if (totalBytes(sections) > budget) {
    // Last resort: truncate the voice section.
    const voice = sections.find((s) => s.id === "voice");
    if (voice) {
      const over = totalBytes(sections) - budget;
      voice.text = `${voice.text.slice(0, Math.max(0, voice.text.length - over - 16))}\n[truncated]`;
    }
  }
  const bytes = totalBytes(sections);
  const payload = {
    schemaVersion: 1 as const,
    grammar: pack.id,
    task: options.task,
    generatedAt: at,
    packVersion: pack.version,
    sections,
    activeExceptions,
    expiredExceptions,
    contextBudgetBytes: budget,
    bytes,
  };
  const sha256 = sha256Hex(canonicalJson(payload));
  const bundle = PlaybookBundle.parse({ ...payload, sha256 });
  if (bytes > budget) {
    throw new Error(`playbook exceeded context budget (${bytes} > ${budget}) even after trimming`);
  }
  return bundle;
}

export function verifyPlaybookBundle(bundle: PlaybookBundle): { ok: boolean; issues: string[] } {
  const issues: string[] = [];
  const { sha256, ...rest } = bundle;
  if (sha256 !== sha256Hex(canonicalJson(rest))) issues.push("playbook sha256 does not match its content");
  const bytes = Buffer.byteLength(bundle.sections.map((s) => s.text).join("\n"), "utf8");
  if (bytes > bundle.contextBudgetBytes) issues.push(`playbook ${bytes} bytes exceeds context budget ${bundle.contextBudgetBytes}`);
  return { ok: issues.length === 0, issues };
}
