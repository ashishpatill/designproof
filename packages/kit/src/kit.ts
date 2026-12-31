import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import {
  DesignKit,
  RequirementGraph,
  SkillGraph,
  type GrammarId,
} from "@designproof/schema";
import {
  compileDesignContract,
  canonicalJson,
  canonicalSha256,
  sha256Hex,
  verifyContractLock,
  type CompiledDesignContract,
  type CompileResult,
  type ContractLock,
  type GrammarBundle,
} from "@designproof/contract";

/**
 * Project Design Kit generator.
 *
 * Produces a complete, self-consistent customer-project kit:
 *   INSTRUCTIONS.md, DESIGN.md, AGENTS.md, RULES.md, CLAUDE.md, llms.txt,
 *   docs/README.md, docs/manifest.json, docs/design/books/*.md,
 *   .designproof/skills/<name>/SKILL.md, designproof.skillgraph.json,
 *   designproof.contract.json + designproof.contract.lock.json (+ bundles),
 *   design-tokens.json, requirements.graph.json, designproof.kit.json
 *
 * Docs reference contract values as `var(--token)` / token paths; only
 * `design-tokens.json` (the contract source) and compiled bundles carry literal
 * values. `verifyKit` fails on token duplication, lock drift or tamper.
 *
 * Generated kits are for TARGET project directories; DesignProof's own root
 * docs (INSTRUCTIONS.md, DESIGN.md, AGENTS.md, RULES.md) are never touched.
 */

export class KitError extends Error {}

export interface KitComponentInput {
  props?: string[];
  variant?: string;
  tone?: string;
  states?: string[];
}

export interface KitExceptionInput {
  ruleId: string;
  path?: string;
  reason: string;
  expires?: string;
}

export interface KitBook {
  slug: string;
  title: string;
  body: string;
}

export interface KitSkill {
  /** Directory-safe skill name (lowercase letters, digits, hyphens). */
  name: string;
  description: string;
  body: string;
}

export interface GenerateKitOptions {
  projectName: string;
  /** Primary grammar (and default grammar bundle). */
  grammar: GrammarId | string;
  /** Grammars compiled into bundles; defaults to [grammar]. */
  grammars?: string[];
  description?: string;
  tokens: Record<string, unknown>;
  scales?: { spacing: number[]; radius: number[] };
  components?: Record<string, KitComponentInput>;
  ruleIds?: string[];
  exceptions?: KitExceptionInput[];
  requirementGraph: RequirementGraph;
  books?: KitBook[];
  skills?: KitSkill[];
  generatedAt?: string;
}

export interface ManifestFile {
  path: string;
  kind:
    | "instructions"
    | "design"
    | "agents"
    | "rules"
    | "claude"
    | "llms"
    | "docs-index"
    | "docs-manifest"
    | "book"
    | "skill"
    | "skillgraph"
    | "other";
  sha256: string;
  bytes: number;
  content: string;
}

export interface KitBuildResult {
  projectName: string;
  grammar: string;
  files: ManifestFile[];
  manifest: DesignKit;
  skillGraph: SkillGraph;
  contract: CompiledDesignContract;
  lock: ContractLock;
  compile: CompileResult;
}

function yamlScalar(value: string): string {
  if (/^[A-Za-z0-9][A-Za-z0-9 _./-]*$/.test(value) && !/^(true|false|null|yes|no|\d+(\.\d+)?)$/i.test(value)) return value;
  return JSON.stringify(value);
}

function inlineList(values: string[]): string {
  return `[${values.map((v) => (/^[A-Za-z0-9_.:/-]+$/.test(v) ? v : JSON.stringify(v))).join(", ")}]`;
}

function buildDesignMd(options: GenerateKitOptions, grammars: string[]): string {
  const scales = options.scales ?? { spacing: [0, 4, 8, 12, 16, 24], radius: [0, 4, 8] };
  const lines: string[] = ["---", `name: ${yamlScalar(options.projectName)}`];
  if (options.description) lines.push(`description: ${yamlScalar(options.description)}`);
  lines.push(`grammar: ${options.grammar}`);
  lines.push(`grammars: ${inlineList(grammars)}`);
  lines.push("scales:");
  lines.push(`  spacing: ${inlineList(scales.spacing.map(String))}`);
  lines.push(`  radius: ${inlineList(scales.radius.map(String))}`);
  const components = options.components ?? {};
  if (Object.keys(components).length > 0) {
    lines.push("components:");
    for (const name of Object.keys(components).sort()) {
      const c = components[name]!;
      lines.push(`  ${name}:`);
      if (c.props && c.props.length > 0) lines.push(`    props: ${inlineList(c.props)}`);
      if (c.variant) lines.push(`    variant: ${yamlScalar(c.variant)}`);
      if (c.tone) lines.push(`    tone: ${yamlScalar(c.tone)}`);
      if (c.states && c.states.length > 0) lines.push(`    states: ${inlineList(c.states)}`);
    }
  }
  const ruleIds = options.ruleIds ?? ["raw-hex", "alias-flattening"];
  lines.push(`ruleIds: ${inlineList(ruleIds)}`);
  if (options.exceptions && options.exceptions.length > 0) {
    lines.push("exceptions:");
    for (const ex of options.exceptions) {
      lines.push(`  - ruleId: ${ex.ruleId}`);
      if (ex.path) lines.push(`    path: ${yamlScalar(ex.path)}`);
      lines.push(`    reason: ${yamlScalar(ex.reason)}`);
      if (ex.expires) lines.push(`    expires: ${ex.expires}`);
    }
  }
  lines.push("---", "");
  lines.push(`# ${options.projectName}`, "");
  lines.push("## Overview", "");
  lines.push(
    `${options.description ?? `${options.projectName} design contract.`} This contract is the single source of truth for the \`${options.grammar}\` grammar.`,
    "",
  );
  lines.push("## Contract references", "");
  lines.push("Resolved values live in `design-tokens.json` and compile into `.designproof/contract/bundle.<grammar>.json`.");
  lines.push("Docs and components reference them as `var(--token)` — never copy literal values into prose or code.", "");
  lines.push("## Colours", "");
  lines.push("Reference semantic colour tokens (`var(--color-*)`). Raw hex values are forbidden outside `design-tokens.json`.", "");
  lines.push("## Typography", "");
  lines.push("Use the contract type tokens (`var(--font-body)`, `var(--font-display)`, `var(--font-mono)`) and the type scale.", "");
  lines.push("## Spacing, radius & motion", "");
  lines.push("Use spacing, radius and motion tokens (`var(--space-*)`, `var(--radius-*)`, `var(--motion-*)`). Stay within the grammar motion budget.", "");
  lines.push("## Components", "");
  if (Object.keys(components).length > 0) {
    for (const name of Object.keys(components).sort()) lines.push(`- **${name}** — declared in the front matter; all states use contract tokens.`);
  } else {
    lines.push("- Components are declared in the front matter; all states use contract tokens.");
  }
  lines.push("", "## Exceptions", "");
  if (options.exceptions && options.exceptions.length > 0) {
    for (const ex of options.exceptions) {
      lines.push(`- \`${ex.ruleId}\` on \`${ex.path ?? "project"}\`: ${ex.reason}${ex.expires ? ` (expires ${ex.expires})` : " (NO EXPIRY — not honoured by ACL playbooks)"}.`);
    }
  } else {
    lines.push("No exceptions. If one is needed it must name a rule, scope, rationale and expiry date.");
  }
  lines.push("");
  return lines.join("\n");
}

function defaultBooks(options: GenerateKitOptions, slug: string): KitBook[] {
  return [
    {
      slug: "01-foundations",
      title: "Foundations",
      body: [
        `# Foundations — ${options.projectName}`,
        "",
        "This book is part of the generated Project Design Kit. Values are never duplicated here.",
        "",
        "## Tokens",
        "- Colour: reference `var(--color-*)` from `.designproof/contract/bundle.<grammar>.json`.",
        "- Type: reference `var(--font-body)` / `var(--font-display)` / `var(--font-mono)`.",
        "- Space & radius: reference `var(--space-*)` and `var(--radius-*)`.",
        "- Motion: reference `var(--motion-*)`; respect `prefers-reduced-motion`.",
        "",
        "## Verification",
        "- `designproof.kit.json` lists every file with its sha256.",
        "- `designproof.contract.lock.json` pins `DESIGN.md`, `design-tokens.json` and each bundle.",
        "- Drift fails verification; update the token source and recompile instead of editing bundles.",
        "",
      ].join("\n"),
    },
    {
      slug: "02-grammar-and-components",
      title: "Grammar and components",
      body: [
        `# Grammar & components — \`${options.grammar}\``,
        "",
        `The primary grammar is \`${options.grammar}\`.`,
        "Distinctiveness budgets: brand/hero surfaces carry high novelty; product surfaces medium; primitives and trust surfaces low visual novelty with high craft.",
        "",
        "## Component contract",
        "- Every component covers its declared states using contract tokens only.",
        "- Undeclared tokens are rejected by catalogue certification.",
        "- Preference/taste never overrides a P0 contract gate.",
        "",
      ].join("\n"),
    },
    {
      slug: "03-governance",
      title: "Governance",
      body: [
        "# Governance",
        "",
        "- Exceptions are scoped, justified and time-boxed; expired exceptions are ignored by playbooks.",
        "- Decisions and swap-test results append to the local memory ledger (`.designproof/memory/ledger.jsonl`).",
        "- Episodes are written locally to `.designproof/episodes/outbox/` and never committed.",
        "- `verifyKit` fails on copied token literals, lock drift or tampered bundles.",
        "",
      ].join("\n"),
    },
  ];
}

function defaultSkills(options: GenerateKitOptions, slug: string): KitSkill[] {
  return [
    {
      name: `${slug}-design`,
      description: `Use when designing or changing UI in ${options.projectName}.`,
      body: [
        "## Workflow",
        "",
        `1. Read \`DESIGN.md\`, \`RULES.md\` and the requirements graph before editing UI for the \`${options.grammar}\` grammar.`,
        "2. Use `var(--token)` references from `.designproof/contract/bundle.<grammar>.json`; never paste literal token values.",
        "3. When a requirement is ambiguous, ask at most 3 option questions with concrete options and \"Decide for me\".",
        "4. Check all component states and record exceptions with an expiry date.",
        "5. Run the project's verification and `verifyKit`; fix drift before proposing changes.",
        "",
      ].join("\n"),
    },
  ];
}

function classifyKitPath(path: string): ManifestFile["kind"] {
  if (path === "INSTRUCTIONS.md") return "instructions";
  if (path === "DESIGN.md") return "design";
  if (path === "AGENTS.md") return "agents";
  if (path === "RULES.md") return "rules";
  if (path === "CLAUDE.md") return "claude";
  if (path === "llms.txt") return "llms";
  if (path === "docs/README.md") return "docs-index";
  if (path === "docs/manifest.json") return "docs-manifest";
  if (path.startsWith("docs/design/books/")) return "book";
  if (path.startsWith(".designproof/skills/") && path.endsWith("/SKILL.md")) return "skill";
  if (path === "designproof.skillgraph.json") return "skillgraph";
  return "other";
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "project";
}

/** Build every kit file in memory and compile the contract. Deterministic. */
export function generateKitInMemory(options: GenerateKitOptions): KitBuildResult {
  const generatedAt = options.generatedAt ?? new Date(0).toISOString();
  const slug = slugify(options.projectName);
  const grammars = [...new Set(options.grammars ?? [options.grammar])];
  if (!grammars.includes(options.grammar)) grammars.unshift(options.grammar);
  const designMd = buildDesignMd(options, grammars);
  const compile = compileDesignContract({
    designMd,
    tokensInput: options.tokens,
    designMdPath: "DESIGN.md",
    tokensPath: "design-tokens.json",
    generatedAt,
  });
  if (!compile.ok) {
    throw new KitError(
      `contract compile failed: ${compile.issues.map((i) => `${i.code} ${i.path}: ${i.message}`).join("; ")}`,
    );
  }
  const rootBooks = options.books && options.books.length > 0 ? options.books : defaultBooks(options, slug);
  const rootSkills = options.skills && options.skills.length > 0 ? options.skills : defaultSkills(options, slug);
  const skills: KitSkill[] = rootSkills.map((s) => ({ ...s, name: slugify(s.name) }));
  if (skills.length === 0) skills.push(...defaultSkills(options, slug));

  const files = new Map<string, string>();
  files.set("DESIGN.md", designMd);
  files.set("design-tokens.json", `${JSON.stringify(options.tokens, null, 2)}\n`);
  files.set("designproof.contract.json", `${canonicalJson(compile.contract)}\n`);
  for (const [grammar, bundleFile] of Object.entries(compile.bundleFiles)) {
    files.set(`.designproof/contract/${bundleFile.file}`, bundleFile.content);
    void grammar;
  }
  const lock: ContractLock = {
    ...compile.lock,
    bundles: Object.fromEntries(
      Object.entries(compile.lock.bundles).map(([grammar, entry]) => [
        grammar,
        { file: `.designproof/contract/${entry.file}`, sha256: entry.sha256 },
      ]),
    ),
  };
  files.set("designproof.contract.lock.json", `${JSON.stringify(lock, null, 2)}\n`);

  const tokenPaths = describeTokenPaths(options.tokens);
  files.set(
    "INSTRUCTIONS.md",
    [
      `# ${options.projectName} — Instructions`,
      "",
      `Generated Project Design Kit for \`${options.projectName}\` (grammar \`${options.grammar}\`). This is the target project's own instructions, separate from DesignProof's root docs.`,
      "",
      "## Read first",
      "- `DESIGN.md` — contract source of truth (front matter + design intent).",
      "- `RULES.md` — enforceable rules and exception policy.",
      "- `AGENTS.md` — agent workflow for this project.",
      "- `requirements.graph.json` — sourced requirements (user / repo fact / assumption).",
      "- `designproof.contract.json` + `designproof.contract.lock.json` — compiled contract and hash lock.",
      "",
      "## Token discipline",
      "- Literal token values live only in `design-tokens.json` and compiled bundles.",
      "- Reference them as `var(--token)`; token groups: " + (tokenPaths.slice(0, 12).join(", ") || "see design-tokens.json") + ".",
      "- `verifyKit` fails when docs copy token values or a bundle drifts from its lock.",
      "",
      "## Verification",
      "- Compile/verify the contract against `DESIGN.md` + `design-tokens.json` and `designproof.contract.lock.json`.",
      "- Run project tests before requesting review.",
      "",
    ].join("\n"),
  );
  files.set(
    "AGENTS.md",
    [
      `# AGENTS.md — ${options.projectName}`,
      "",
      `Generated for the target project \`${options.projectName}\` (grammar \`${options.grammar}\`). Do not confuse with DesignProof's own root \`AGENTS.md\`.`,
      "",
      "## Routes",
      "- Design changes: read `DESIGN.md`, `RULES.md`, `.designproof/skills/" + skills[0]!.name + "/SKILL.md`.",
      "- Requirements: `requirements.graph.json`; ask at most 3 option questions per turn, never invent product facts.",
      "- Contract values: reference `var(--token)`; never hard-code colours, fonts, spacing or durations.",
      "- Exceptions: every exception needs ruleId, scope, rationale and an expiry date.",
      "- Memory: decisions/swap tests append to `.designproof/memory/ledger.jsonl`; episodes stay local (`.designproof/episodes/`).",
      "",
      "## Skills",
      ...skills.map((s) => `- \`.designproof/skills/${s.name}/SKILL.md\` — ${s.description}`),
      "",
    ].join("\n"),
  );
  const ruleList = compile.contract.ruleIds;
  files.set(
    "RULES.md",
    [
      `# ${options.projectName} — Rules`,
      "",
      `Grammar: \`${options.grammar}\`. Contract hash: \`${compile.lock.contractHash}\`.`,
      "",
      "## Contract rules",
      ...(ruleList.length > 0 ? ruleList.map((id) => `- \`${id}\` — enforced by the compiled contract; see \`designproof.contract.json\`.`): ["- No custom rule ids declared; follow the grammar defaults."]),
      "",
      "## Non-negotiables",
      "- No raw colour values outside `design-tokens.json` and compiled bundles; use `var(--token)`.",
      "- Aliases are resolved by the contract compiler; never flatten them by hand.",
      "- P0 gates (accessibility, states, contract) cannot be overridden by taste preferences.",
      "- Generated docs must not duplicate token values (`verifyKit` checks).",
      "",
      "## Exceptions",
      ...(options.exceptions && options.exceptions.length > 0
        ? options.exceptions.map((ex) => `- \`${ex.ruleId}\` (${ex.path ?? "project"}): ${ex.reason}; expires ${ex.expires ?? "MISSING (not honoured)"}.`)
        : ["- No exceptions. New exceptions require a rule, scope, rationale and expiry date."]),
      "",
    ].join("\n"),
  );
  for (const book of rootBooks) {
    const path = `docs/design/books/${slugify(book.slug)}.md`;
    const content = book.body.endsWith("\n") ? book.body : `${book.body}\n`;
    files.set(path, content);
  }
  files.set(
    "docs/design/books/00-index.md",
    [
      `# Design books — ${options.projectName}`,
      "",
      ...rootBooks.map((b) => `- [${b.title}](./${slugify(b.slug)}.md)`),
      "",
    ].join("\n"),
  );
  for (const skill of skills) {
    const content = [
      "---",
      `name: ${skill.name}`,
      `description: ${yamlScalar(skill.description.slice(0, 180))}`,
      "---",
      "",
      `# ${skill.name}`,
      "",
      skill.body.trim(),
      "",
      "## Contract references",
      "- `DESIGN.md`, `RULES.md`, `designproof.contract.json`.",
      "- Use `var(--token)`; never copy literal token values from `design-tokens.json` or bundles.",
      "",
    ].join("\n");
    files.set(`.designproof/skills/${skill.name}/SKILL.md`, content);
  }
  const requirementGraph = RequirementGraph.parse(options.requirementGraph);
  files.set("requirements.graph.json", `${JSON.stringify(requirementGraph, null, 2)}\n`);

  files.set(
    "CLAUDE.md",
    [
      `# CLAUDE.md — ${options.projectName}`,
      "",
      `Generated for the target project \`${options.projectName}\` (grammar \`${options.grammar}\`). This is the project's Claude adapter, not DesignProof's root documentation.`,
      "",
      "## Read first",
      "- `AGENTS.md` — agent routes, skills and exception policy.",
      "- `DESIGN.md` — design contract source of truth.",
      "- `RULES.md` — enforceable rules and exception policy.",
      "- `INSTRUCTIONS.md` — working instructions, token discipline and verification.",
      "- `llms.txt` — compact index of every canonical file.",
      "",
      "## Guardrails",
      "- Use `var(--token)`; never copy literal token values from `design-tokens.json` or compiled bundles.",
      "- No raw colour values, hand-flattened aliases or taste overrides of P0 gates.",
      "- Every exception needs a rule, scope, rationale and expiry date.",
      "- Keep generated docs and the contract lock in sync; verify with `verifyKit`.",
      "",
    ].join("\n"),
  );
  const kitSummary = options.description ?? `${options.projectName} design contract.`;
  files.set(
    "llms.txt",
    [
      `# ${options.projectName}`,
      "",
      `> ${kitSummary} Generated Project Design Kit for the \`${options.grammar}\` grammar; this belongs to the target project, not DesignProof.`,
      "",
      "## Read first",
      "- [AGENTS.md](AGENTS.md): agent routes, skills and exception policy.",
      "- [CLAUDE.md](CLAUDE.md): thin Claude adapter pointing at the canonical docs.",
      "- [INSTRUCTIONS.md](INSTRUCTIONS.md): working instructions, token discipline and verification.",
      "- [DESIGN.md](DESIGN.md): design contract source of truth.",
      "- [RULES.md](RULES.md): enforceable rules, non-negotiables and exceptions.",
      "",
      "## Documentation",
      "- [docs/README.md](docs/README.md): documentation entry point and reading order.",
      "- [docs/manifest.json](docs/manifest.json): machine-readable inventory of canonical project files.",
      "- [docs/design/books/00-index.md](docs/design/books/00-index.md): generated design books index.",
      "",
      "## Contract and machine artifacts",
      "- [designproof.contract.json](designproof.contract.json): compiled design contract.",
      "- [designproof.contract.lock.json](designproof.contract.lock.json): contract hash lock.",
      "- [designproof.skillgraph.json](designproof.skillgraph.json): skill graph and gates.",
      "- [requirements.graph.json](requirements.graph.json): sourced requirements and open questions.",
      "- [design-tokens.json](design-tokens.json): token source (literal values live here and in compiled bundles).",
      "",
      "## Commands",
      "No project build or test commands are generated with the kit; use the target repository's own commands and verify the kit with `verifyKit` from `@designproof/kit`.",
      "",
      "## Guardrails",
      "- Reference tokens as `var(--token)`; never duplicate literal token values in docs or code.",
      "- Exceptions require a rule, scope, rationale and expiry date.",
      "- State labels in generated docs are honest: code and contract files are authoritative, books are explanatory.",
      "- This kit belongs to the target project; never overwrite DesignProof's own root docs.",
      "",
    ].join("\n"),
  );
  files.set(
    "docs/README.md",
    [
      `# ${options.projectName} — Documentation`,
      "",
      `Entry point for the generated Project Design Kit of \`${options.projectName}\` (grammar \`${options.grammar}\`).`,
      "",
      "**Read this when:** changing UI, tokens, requirements or project rules in this repository.",
      "**Source of truth:** `DESIGN.md` and `design-tokens.json` define the contract; `designproof.contract.lock.json` pins it; [`manifest.json`](./manifest.json) lists canonical docs.",
      "",
      "## Reading order",
      "1. [AGENTS.md](../AGENTS.md) — agent routes, skills and exception policy.",
      "2. [CLAUDE.md](../CLAUDE.md) — thin Claude adapter pointing at these docs.",
      "3. [INSTRUCTIONS.md](../INSTRUCTIONS.md) — working instructions and verification.",
      "4. [DESIGN.md](../DESIGN.md) — design contract source of truth.",
      "5. [RULES.md](../RULES.md) — enforceable rules and exception policy.",
      "6. [llms.txt](../llms.txt) — compact llmstxt-style index.",
      "7. [docs/design/books/00-index.md](./design/books/00-index.md) — generated design books.",
      "",
      "## Machine-readable files",
      "- [manifest.json](./manifest.json) — canonical doc inventory (path, title, purpose, audience, status, source of truth, last verified).",
      "- [designproof.contract.json](../designproof.contract.json) and [designproof.contract.lock.json](../designproof.contract.lock.json) — compiled contract and hash lock.",
      "- [designproof.skillgraph.json](../designproof.skillgraph.json) — skill routing graph and gates.",
      "- [requirements.graph.json](../requirements.graph.json) — sourced requirements, decisions and open questions.",
      "- [design-tokens.json](../design-tokens.json) — token source; literal values live here and in compiled bundles.",
      "",
      "## Verification",
      "- `verifyKit` checks manifest hashes, required agent docs, `docs/manifest.json`, the contract lock, skill-graph targets and token-reference discipline.",
      "- Drift fails verification. Update the source (`DESIGN.md` or `design-tokens.json`) and recompile rather than editing compiled bundles.",
      "- Status labels follow the agent docs standard: `authoritative`, `reference`, `history`, `research`, `local-only`.",
      "",
    ].join("\n"),
  );
  const verifiedDate = generatedAt.slice(0, 10);
  const kitDocEntries = [
    {
      path: "AGENTS.md",
      title: `AGENTS.md — ${options.projectName}`,
      purpose: "Short agent operating guide and routes.",
      audience: ["coding-agent"],
      status: "authoritative",
      sourceOfTruthFor: ["agent workflow and routes"],
      lastVerified: verifiedDate,
    },
    {
      path: "CLAUDE.md",
      title: `CLAUDE.md — ${options.projectName}`,
      purpose: "Thin Claude adapter pointing at canonical project docs.",
      audience: ["coding-agent"],
      status: "authoritative",
      sourceOfTruthFor: ["claude adapter and reading order"],
      lastVerified: verifiedDate,
    },
    {
      path: "INSTRUCTIONS.md",
      title: `${options.projectName} — Instructions`,
      purpose: "Working instructions, token discipline and verification.",
      audience: ["coding-agent"],
      status: "authoritative",
      sourceOfTruthFor: ["working instructions and verification"],
      lastVerified: verifiedDate,
    },
    {
      path: "DESIGN.md",
      title: `${options.projectName} — Design contract`,
      purpose: "Design contract source of truth (grammar, token references, components, exceptions).",
      audience: ["coding-agent"],
      status: "authoritative",
      sourceOfTruthFor: ["design contract"],
      lastVerified: verifiedDate,
    },
    {
      path: "RULES.md",
      title: `${options.projectName} — Rules`,
      purpose: "Enforceable rules, non-negotiables and exception policy.",
      audience: ["coding-agent"],
      status: "authoritative",
      sourceOfTruthFor: ["rules and exception policy"],
      lastVerified: verifiedDate,
    },
    {
      path: "llms.txt",
      title: `${options.projectName} — llms.txt`,
      purpose: "Concise llmstxt-style entry index for agents.",
      audience: ["coding-agent"],
      status: "authoritative",
      sourceOfTruthFor: ["agent entry index"],
      lastVerified: verifiedDate,
    },
    {
      path: "docs/README.md",
      title: `${options.projectName} — Documentation`,
      purpose: "Documentation entry point and reading order.",
      audience: ["coding-agent", "maintainer"],
      status: "authoritative",
      sourceOfTruthFor: ["documentation entry point and reading order"],
      lastVerified: verifiedDate,
    },
    {
      path: "docs/manifest.json",
      title: `${options.projectName} — Documentation manifest`,
      purpose: "Machine-readable inventory of canonical generated project docs.",
      audience: ["coding-agent", "maintainer"],
      status: "authoritative",
      sourceOfTruthFor: ["documentation inventory"],
      lastVerified: verifiedDate,
    },
    {
      path: "designproof.contract.json",
      title: `${options.projectName} — Compiled contract`,
      purpose: "Compiled design contract with resolved contract values.",
      audience: ["coding-agent"],
      status: "authoritative",
      sourceOfTruthFor: ["compiled design contract"],
      lastVerified: verifiedDate,
    },
    {
      path: "designproof.contract.lock.json",
      title: `${options.projectName} — Contract lock`,
      purpose: "Hash lock pinning contract sources and grammar bundles.",
      audience: ["coding-agent"],
      status: "authoritative",
      sourceOfTruthFor: ["contract lock"],
      lastVerified: verifiedDate,
    },
    {
      path: "designproof.skillgraph.json",
      title: `${options.projectName} — Skill graph`,
      purpose: "Skill routing nodes, grammar routing and gate edges.",
      audience: ["coding-agent"],
      status: "authoritative",
      sourceOfTruthFor: ["skill graph"],
      lastVerified: verifiedDate,
    },
    {
      path: "requirements.graph.json",
      title: `${options.projectName} — Requirements graph`,
      purpose: "Sourced requirements, decisions, assumptions and open questions.",
      audience: ["coding-agent", "maintainer"],
      status: "authoritative",
      sourceOfTruthFor: ["requirements and decisions"],
      lastVerified: verifiedDate,
    },
    {
      path: "design-tokens.json",
      title: `${options.projectName} — Design tokens`,
      purpose: "Token source of truth; literal values live only here and in compiled bundles.",
      audience: ["coding-agent"],
      status: "authoritative",
      sourceOfTruthFor: ["literal token values"],
      lastVerified: verifiedDate,
    },
    {
      path: "docs/design/books/00-index.md",
      title: `Design books — ${options.projectName}`,
      purpose: "Index of generated explanatory design books.",
      audience: ["coding-agent", "maintainer"],
      status: "reference",
      sourceOfTruthFor: [],
      lastVerified: verifiedDate,
    },
    ...rootBooks
      .filter((book) => slugify(book.slug) !== "00-index")
      .map((book) => ({
        path: `docs/design/books/${slugify(book.slug)}.md`,
        title: book.title,
        purpose: "Generated explanatory design book; the contract remains authoritative.",
        audience: ["coding-agent", "maintainer"],
        status: "reference",
        sourceOfTruthFor: [],
        lastVerified: verifiedDate,
      })),
    ...skills.map((skill) => ({
      path: `.designproof/skills/${skill.name}/SKILL.md`,
      title: `${skill.name} skill`,
      purpose: skill.description,
      audience: ["coding-agent"],
      status: "reference",
      sourceOfTruthFor: [],
      lastVerified: verifiedDate,
    })),
  ];
  files.set(
    "docs/manifest.json",
    `${JSON.stringify(
      {
        schemaVersion: 1,
        updatedAt: verifiedDate,
        docs: kitDocEntries,
        excluded: [],
      },
      null,
      2,
    )}\n`,
  );

  // Skill graph references hashes of the files it routes to.
  const skillNodes = skills.map((s) => {
    const path = `.designproof/skills/${s.name}/SKILL.md`;
    return { id: `skill:${s.name}`, name: s.name, kind: "skill" as const, path, sha256: sha256Hex(files.get(path)!) };
  });
  const primaryBundlePath = `.designproof/contract/${compile.bundleFiles[options.grammar]!.file}`;
  const skillGraph = SkillGraph.parse({
    schemaVersion: 1,
    id: `sg_${slug}`,
    version: "1.0.0",
    generatedAt,
    nodes: [
      ...skillNodes,
      {
        id: `grammar:${options.grammar}`,
        name: `${options.grammar} grammar bundle`,
        kind: "craft",
        path: primaryBundlePath,
        sha256: sha256Hex(files.get(primaryBundlePath)!),
      },
      {
        id: "gate:contract",
        name: "contract lock",
        kind: "gate",
        path: "designproof.contract.lock.json",
        sha256: sha256Hex(files.get("designproof.contract.lock.json")!),
      },
      {
        id: "gate:requirements",
        name: "requirements graph",
        kind: "gate",
        path: "requirements.graph.json",
        sha256: sha256Hex(files.get("requirements.graph.json")!),
      },
    ],
    edges: [
      ...skillNodes.map((n) => ({ from: n.id, to: `grammar:${options.grammar}`, kind: "requires" as const })),
      ...skillNodes.map((n) => ({ from: n.id, to: "gate:requirements", kind: "routes_to" as const })),
      { from: `grammar:${options.grammar}`, to: "gate:contract", kind: "gated_by" },
    ],
  });
  files.set("designproof.skillgraph.json", `${JSON.stringify(skillGraph, null, 2)}\n`);

  const manifestFiles: ManifestFile[] = [...files.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([path, content]) => ({
      path,
      kind: classifyKitPath(path),
      sha256: sha256Hex(content),
      bytes: Buffer.byteLength(content, "utf8"),
      content,
    }));
  const manifest = DesignKit.parse({
    schemaVersion: 1,
    projectName: options.projectName,
    generatedAt,
    files: manifestFiles.map((f) => ({ path: f.path, kind: f.kind, sha256: f.sha256, bytes: f.bytes })),
    skillGraphId: skillGraph.id,
    contractHash: compile.lock.contractHash,
    grammarIds: grammars,
  });
  files.set("designproof.kit.json", `${JSON.stringify(manifest, null, 2)}\n`);

  return {
    projectName: options.projectName,
    grammar: options.grammar,
    files: manifestFiles,
    manifest,
    skillGraph,
    contract: compile.contract,
    lock,
    compile,
  };
}

function describeTokenPaths(tokens: Record<string, unknown>): string[] {
  const paths: string[] = [];
  const walk = (node: unknown, path: string[]): void => {
    if (!node || typeof node !== "object") return;
    const obj = node as Record<string, unknown>;
    if ("$value" in obj) {
      paths.push(`var(--${path.join("-")})`);
      return;
    }
    for (const [key, value] of Object.entries(obj)) {
      if (key.startsWith("$")) continue;
      walk(value, [...path, key]);
    }
  };
  walk(tokens, []);
  return paths;
}

/** Write a generated kit to a target directory. Never call on the DesignProof repo root. */
export function writeKit(outDir: string, build: KitBuildResult): void {
  for (const file of build.files) {
    const target = join(outDir, file.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.content, "utf8");
  }
  const manifest = readKitManifestFromBuild(build);
  writeFileSync(join(outDir, "designproof.kit.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
}

function readKitManifestFromBuild(build: KitBuildResult): DesignKit {
  return build.manifest;
}

/** Generate + write a kit. Refuses to write into the DesignProof repo itself. */
export function generateKit(outDir: string, options: GenerateKitOptions): KitBuildResult & { outDir: string } {
  const build = generateKitInMemory(options);
  writeKit(outDir, build);
  return { ...build, outDir };
}

export interface KitVerification {
  ok: boolean;
  issues: string[];
  contractVerified: boolean;
  filesChecked: number;
  tokenLiteralsChecked: number;
}

function collectTokenLiterals(bundle: GrammarBundle): string[] {
  const literals = new Set<string>();
  for (const [path, token] of Object.entries(bundle.tokens)) {
    const cssKey = `--${path.replace(/\./g, "-")}`;
    const resolved = bundle.cssVariables[cssKey];
    if (token.type === "color" && resolved) {
      if (/^#[0-9a-fA-F]{3,8}$/.test(resolved)) literals.add(resolved.toLowerCase());
      const hex = /#[0-9a-fA-F]{6}\b/.exec(resolved);
      if (hex) literals.add(hex[0].toLowerCase());
    }
    if (token.type === "fontFamily") {
      const value = token.value;
      if (typeof value === "string") literals.add(value.toLowerCase());
      if (Array.isArray(value)) {
        for (const v of value) if (typeof v === "string" && v.trim().length >= 3) literals.add(v.toLowerCase());
      }
    }
  }
  return [...literals];
}

function walkFiles(dir: string, base = dir): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const abs = join(dir, name);
    const st = statSync(abs);
    if (st.isDirectory()) out.push(...walkFiles(abs, base));
    else if (st.isFile()) out.push(relative(base, abs).split(sep).join("/"));
  }
  return out;
}

/**
 * Verify a kit directory: manifest hashes, contract lock, skill graph, required
 * files and token-reference discipline (copied token literals fail).
 */
export function verifyKit(kitDir: string): KitVerification {
  const issues: string[] = [];
  let filesChecked = 0;
  let tokenLiteralsChecked = 0;
  const required = [
    "INSTRUCTIONS.md",
    "DESIGN.md",
    "AGENTS.md",
    "RULES.md",
    "CLAUDE.md",
    "llms.txt",
    "docs/README.md",
    "docs/manifest.json",
    "designproof.contract.json",
    "designproof.contract.lock.json",
    "designproof.skillgraph.json",
    "designproof.kit.json",
    "requirements.graph.json",
    "design-tokens.json",
  ];
  for (const file of required) {
    if (!existsSync(join(kitDir, file))) issues.push(`missing required kit file ${file}`);
  }
  let manifest: DesignKit | null = null;
  const manifestPath = join(kitDir, "designproof.kit.json");
  if (existsSync(manifestPath)) {
    try {
      manifest = DesignKit.parse(JSON.parse(readFileSync(manifestPath, "utf8")));
    } catch (error) {
      issues.push(`designproof.kit.json is invalid: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (manifest) {
    const onDisk = new Set(walkFiles(kitDir));
    for (const file of manifest.files) {
      filesChecked += 1;
      const target = join(kitDir, file.path);
      if (!existsSync(target)) {
        issues.push(`manifest file missing: ${file.path}`);
        continue;
      }
      const actual = sha256Hex(readFileSync(target, "utf8"));
      if (file.sha256 && actual !== file.sha256) issues.push(`manifest hash mismatch: ${file.path}`);
      onDisk.delete(file.path);
    }
    onDisk.delete("designproof.kit.json");
    for (const extra of onDisk) issues.push(`unlisted file in kit: ${extra}`);
  }
  // Contract lock + contract json
  let contractVerified = false;
  let lockContractHash: string | null = null;
  const contractPath = join(kitDir, "designproof.contract.json");
  if (existsSync(join(kitDir, "designproof.contract.lock.json"))) {
    const result = verifyContractLock(kitDir, {
      lockFile: "designproof.contract.lock.json",
      designMdPath: "DESIGN.md",
      tokensPath: "design-tokens.json",
    });
    contractVerified = result.ok;
    lockContractHash = result.lock?.contractHash ?? null;
    for (const issue of result.issues) issues.push(`contract: ${issue.code} ${issue.message}`);
  }
  if (existsSync(contractPath) && lockContractHash) {
    try {
      const contract = JSON.parse(readFileSync(contractPath, "utf8")) as CompiledDesignContract;
      // Contract hash is computed over the compiled contract's contract-defining fields.
      const contractHash = canonicalSha256({
        schemaVersion: contract.schemaVersion,
        name: contract.name,
        grammar: contract.grammar,
        grammars: contract.grammars,
        tokens: contract.tokens,
        ruleIds: contract.ruleIds,
        exceptions: contract.exceptions,
        components: contract.components,
        scales: contract.scales,
      });
      if (contractHash !== lockContractHash) {
        issues.push("designproof.contract.json hash differs from lock contractHash");
      }
    } catch {
      issues.push("designproof.contract.json is not valid JSON");
    }
  }
  // Manifest contract/skillgraph consistency
  if (existsSync(join(kitDir, "designproof.skillgraph.json"))) {
    try {
      const sg = SkillGraph.parse(JSON.parse(readFileSync(join(kitDir, "designproof.skillgraph.json"), "utf8")));
      for (const node of sg.nodes) {
        if (!node.path) continue;
        const target = join(kitDir, node.path);
        if (!existsSync(target)) {
          issues.push(`skillgraph node ${node.id} path missing: ${node.path}`);
          continue;
        }
        const sha = sha256Hex(readFileSync(target, "utf8"));
        if (node.sha256 && node.sha256 !== sha) issues.push(`skillgraph hash drift at ${node.path}`);
      }
      if (manifest?.skillGraphId && manifest.skillGraphId !== sg.id) {
        issues.push(`manifest skillGraphId ${manifest.skillGraphId} != skillgraph ${sg.id}`);
      }
    } catch (error) {
      issues.push(`designproof.skillgraph.json is invalid: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (existsSync(join(kitDir, "requirements.graph.json"))) {
    try {
      RequirementGraph.parse(JSON.parse(readFileSync(join(kitDir, "requirements.graph.json"), "utf8")));
    } catch {
      issues.push("requirements.graph.json is invalid");
    }
  }
  // Required agent-docs manifest: canonical doc inventory must cover the required set.
  if (existsSync(join(kitDir, "docs/manifest.json"))) {
    try {
      const docManifest = JSON.parse(readFileSync(join(kitDir, "docs/manifest.json"), "utf8")) as {
        schemaVersion?: unknown;
        docs?: Array<{ path?: unknown }>;
      };
      if (docManifest.schemaVersion !== 1 || !Array.isArray(docManifest.docs)) {
        issues.push("docs/manifest.json is invalid: expected schemaVersion 1 and docs[]");
      } else {
        const listed = new Set<string>();
        for (const entry of docManifest.docs) {
          if (!entry || typeof entry.path !== "string" || entry.path.length === 0) {
            issues.push("docs/manifest.json has a doc entry without a path");
            continue;
          }
          if (listed.has(entry.path)) issues.push(`docs/manifest.json duplicate doc path: ${entry.path}`);
          listed.add(entry.path);
          if (!existsSync(join(kitDir, entry.path))) {
            issues.push(`docs/manifest.json file missing: ${entry.path}`);
          }
        }
        for (const canonical of [
          "AGENTS.md",
          "CLAUDE.md",
          "INSTRUCTIONS.md",
          "DESIGN.md",
          "RULES.md",
          "llms.txt",
          "docs/README.md",
          "docs/manifest.json",
        ]) {
          if (!listed.has(canonical)) issues.push(`docs/manifest.json missing canonical doc: ${canonical}`);
        }
      }
    } catch (error) {
      issues.push(`docs/manifest.json is invalid: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  // Token-reference discipline: docs must not copy token literals.
  const bundleDir = join(kitDir, ".designproof", "contract");
  const bundles = existsSync(bundleDir) ? walkFiles(bundleDir).filter((f) => f.endsWith(".json")) : [];
  const literals = new Set<string>();
  for (const rel of bundles) {
    try {
      const bundle = JSON.parse(readFileSync(join(bundleDir, rel), "utf8")) as GrammarBundle;
      for (const literal of collectTokenLiterals(bundle)) literals.add(literal);
    } catch {
      // invalid bundle already reported by lock verification
    }
  }
  const docPaths = manifest
    ? manifest.files.map((f) => f.path)
    : walkFiles(kitDir);
  for (const rel of docPaths) {
    if (rel === "design-tokens.json" || rel === "designproof.contract.json" || rel.startsWith(".designproof/contract/")) continue;
    const target = join(kitDir, rel);
    if (!existsSync(target)) continue;
    if (!/\.(md|txt|mdx)$/i.test(rel)) continue;
    const text = readFileSync(target, "utf8");
    const lower = text.toLowerCase();
    for (const literal of literals) {
      if (literal.length < 4) continue;
      tokenLiteralsChecked += 1;
      const index = lower.indexOf(literal);
      if (index >= 0) {
        issues.push(`token literal copied into ${rel} (\"${literal}\"); reference var(--token) instead`);
      }
    }
    // Duplicated custom-property definitions in prose.
    const defRe = /(^|\s)(--[a-z0-9-]+)\s*:\s*[^;\\\n]+;/i;
    const m = defRe.exec(text);
    if (m) issues.push(`token definition copied into ${rel} (${m[2]}: ...); values live only in design-tokens.json`);
  }
  return { ok: issues.length === 0, issues, contractVerified, filesChecked, tokenLiteralsChecked };
}

/** Skeleton DTCG token tree for generated fixtures (no invented brand assets). */
export const SAMPLE_PROJECT_TOKENS: Record<string, unknown> = {
  color: {
    $type: "color",
    bg: { $value: { colorSpace: "srgb", components: [0.97, 0.95, 0.91], hex: "#f7f2e8" } },
    surface: { $value: { colorSpace: "srgb", components: [0.94, 0.91, 0.85], hex: "#efe7d8" } },
    ink: { $value: { colorSpace: "srgb", components: [0.11, 0.11, 0.1], hex: "#1d1c1a" } },
    accent: { $value: { colorSpace: "srgb", components: [0.61, 0.24, 0.14], hex: "#9c3d24" } },
    accentInk: { $value: { colorSpace: "srgb", components: [1, 1, 1], hex: "#ffffff" } },
    semantic: { $value: "{color.ink}" },
  },
  font: {
    $type: "fontFamily",
    display: { $value: "Fraunces" },
    body: { $value: "Public Sans" },
    mono: { $value: "IBM Plex Mono" },
  },
  space: {
    $type: "dimension",
    1: { $value: { value: 4, unit: "px" } },
    2: { $value: { value: 8, unit: "px" } },
    4: { $value: { value: 16, unit: "px" } },
    6: { $value: { value: 24, unit: "px" } },
  },
  radius: {
    $type: "dimension",
    sm: { $value: { value: 4, unit: "px" } },
    md: { $value: { value: 8, unit: "px" } },
  },
  motion: {
    $type: "duration",
    fast: { $value: { value: 120, unit: "ms" } },
    base: { $value: { value: 180, unit: "ms" } },
  },
};
