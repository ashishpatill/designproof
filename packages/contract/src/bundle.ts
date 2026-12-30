/**
 * Contract compiler: DESIGN.md + DTCG tokens -> normalized DesignContract,
 * grammar-scoped bundles and a hash lock (`contract.lock.json`).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import {
  colorToHex,
  validateDtcg,
  type DtcgIssue,
  type DtcgResolvedToken,
} from "./dtcg";
import {
  parseDesignMd,
  sha256Hex,
  type ComponentDeclaration,
  type DesignMdProvenance,
  type ParsedDesignMd,
} from "./design-md";

export const SUPPORTED_GRAMMARS = ["dashboard", "marketing", "editorial", "agent-ui"] as const;
export type SupportedGrammar = (typeof SUPPORTED_GRAMMARS)[number];
export const STUB_GRAMMARS = ["mobile-native"] as const;

export interface GrammarProfile {
  id: string;
  label: string;
  status: "supported" | "stub";
  density: "compact" | "comfortable" | "spacious";
  motionBudgetMs: number;
  notes: string;
}

export const GRAMMAR_PROFILES: Record<SupportedGrammar, GrammarProfile> = {
  dashboard: {
    id: "dashboard",
    label: "Operations dashboard",
    status: "supported",
    density: "compact",
    motionBudgetMs: 150,
    notes: "High information density, tabular numerals, restrained motion, no decorative gradients.",
  },
  marketing: {
    id: "marketing",
    label: "Marketing site",
    status: "supported",
    density: "spacious",
    motionBudgetMs: 300,
    notes: "Narrative sections, expressive type scale, motion must respect reduced-motion.",
  },
  editorial: {
    id: "editorial",
    label: "Editorial / long-form",
    status: "supported",
    density: "comfortable",
    motionBudgetMs: 200,
    notes: "Measured prose column, deliberate rhythm, calm surfaces, no card soup.",
  },
  "agent-ui": {
    id: "agent-ui",
    label: "Agent / conversational UI",
    status: "supported",
    density: "comfortable",
    motionBudgetMs: 180,
    notes: "Transcript-first, visible tool state, no fake progress, accessible live regions.",
  },
};

export const STUB_GRAMMAR_PROFILES: Record<string, GrammarProfile> = {
  "mobile-native": {
    id: "mobile-native",
    label: "Mobile native (stub)",
    status: "stub",
    density: "comfortable",
    motionBudgetMs: 200,
    notes: "Reserved for a later phase; compilation emits a stub bundle.",
  },
};

export interface ContractExceptionInput {
  ruleId: string;
  path?: string;
  reason: string;
  expires?: string;
}

export interface CompiledDesignContract {
  schemaVersion: 1;
  name: string;
  description?: string;
  grammar: string;
  grammars: string[];
  tokens: Record<string, unknown>;
  ruleIds: string[];
  exceptions: { ruleId: string; path?: string; reason: string; expires?: string }[];
  provenance: DesignMdProvenance[];
  components: Record<string, ComponentDeclaration>;
  scales: { spacing: number[]; radius: number[] };
}

export interface GrammarBundle {
  schemaVersion: 1;
  grammar: string;
  grammarProfile: GrammarProfile;
  contractName: string;
  contractHash: string;
  generatedAt: string;
  tokens: Record<string, { type: string; value: unknown; alias: boolean; aliasChain: string[]; description?: string }>;
  cssVariables: Record<string, string>;
  scales: { spacing: number[]; radius: number[] };
  components: Record<string, ComponentDeclaration>;
  ruleIds: string[];
  exceptions: { ruleId: string; path?: string; reason: string; expires?: string }[];
}

export interface ContractLock {
  schemaVersion: 1;
  lockVersion: 1;
  generatedAt: string;
  contractHash: string;
  grammars: string[];
  sources: {
    designMd: { digest: string; name?: string; path?: string };
    tokens?: { digest: string; path?: string };
  };
  bundles: Record<string, { file: string; sha256: string }>;
}

export interface CompileIssue {
  code:
    | "CONTRACT_DESIGN_MD_INVALID"
    | "CONTRACT_TOKENS_INVALID"
    | "CONTRACT_GRAMMAR_UNSUPPORTED"
    | "CONTRACT_SCHEMA_INVALID"
    | "DT_DTCG_INVALID";
  path: string;
  message: string;
  dtcg?: DtcgIssue[];
}

export interface CompileResult {
  ok: boolean;
  issues: CompileIssue[];
  parsed: ParsedDesignMd;
  contract: CompiledDesignContract;
  tokens: DtcgResolvedToken[];
  bundles: Record<string, GrammarBundle>;
  lock: ContractLock;
  bundleFiles: Record<string, { file: string; content: string; sha256: string }>;
}

/** Deterministic canonical JSON (sorted keys, no whitespace). */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export function canonicalSha256(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}

function tokenToCssValue(token: DtcgResolvedToken): string | null {
  const value = token.value;
  if (token.type === "color") {
    const hex = colorToHex(value);
    if (hex) return hex;
    if (typeof value === "object" && value !== null && "colorSpace" in value) {
      const c = value as { colorSpace: string; components: (number | string)[] };
      return `${c.colorSpace}(${c.components.join(" ")})`;
    }
    return null;
  }
  if (token.type === "dimension") {
    const d = value as { value?: number; unit?: string };
    if (typeof d?.value === "number" && typeof d?.unit === "string") return `${d.value}${d.unit}`;
    return null;
  }
  if (token.type === "duration") {
    const d = value as { value?: number; unit?: string };
    if (typeof d?.value === "number" && typeof d?.unit === "string") return `${d.value}${d.unit}`;
    return null;
  }
  if (typeof value === "number" || typeof value === "string") return String(value);
  if (Array.isArray(value)) return value.map((v) => String(v)).join(", ");
  return null;
}

function extractExceptions(parsed: ParsedDesignMd): ContractExceptionInput[] {
  const raw = parsed.data.exceptions;
  if (!Array.isArray(raw)) return [];
  const out: ContractExceptionInput[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const e = entry as Record<string, unknown>;
    if (typeof e.ruleId !== "string" || typeof e.reason !== "string") continue;
    out.push({
      ruleId: e.ruleId,
      ...(typeof e.path === "string" ? { path: e.path } : {}),
      reason: e.reason,
      ...(typeof e.expires === "string" ? { expires: e.expires } : {}),
    });
  }
  return out;
}

function extractRuleIds(parsed: ParsedDesignMd, exceptions: ContractExceptionInput[]): string[] {
  const raw = parsed.data.ruleIds ?? parsed.data.rule_ids ?? parsed.data.rules;
  const ids =
    Array.isArray(raw)
      ? raw.filter((v): v is string => typeof v === "string")
      : [];
  for (const ex of exceptions) if (!ids.includes(ex.ruleId)) ids.push(ex.ruleId);
  return ids;
}

export interface CompileOptions {
  designMd: string;
  /** Raw DTCG token tree (parsed JSON). */
  tokensInput?: unknown;
  tokensPath?: string;
  designMdPath?: string;
  /** Fixed timestamp for deterministic builds/tests. */
  generatedAt?: string;
  mustAliasGroups?: string[];
}

/** Compile a DESIGN.md source + optional DTCG tokens into grammar bundles. */
export function compileDesignContract(options: CompileOptions): CompileResult {
  const issues: CompileIssue[] = [];
  let parsed: ParsedDesignMd;
  try {
    parsed = parseDesignMd(options.designMd);
  } catch (error) {
    parsed = parseDesignMd("---\nname: broken\n---\n");
    issues.push({
      code: "CONTRACT_DESIGN_MD_INVALID",
      path: "DESIGN.md",
      message: error instanceof Error ? error.message : String(error),
    });
  }
  const tokenTree = options.tokensInput ?? {};
  const dtcg = validateDtcg(tokenTree, { mustAliasGroups: options.mustAliasGroups });
  if (!dtcg.valid) {
    issues.push({
      code: "DT_DTCG_INVALID",
      path: "tokens",
      message: `${dtcg.issues.length} DTCG validation issue(s)`,
      dtcg: dtcg.issues,
    });
  }

  const knownGrammars = new Set<string>([...SUPPORTED_GRAMMARS, ...STUB_GRAMMARS]);
  for (const grammar of parsed.grammars) {
    if (!knownGrammars.has(grammar)) {
      issues.push({
        code: "CONTRACT_GRAMMAR_UNSUPPORTED",
        path: "DESIGN.md#grammars",
        message: `unknown grammar "${grammar}" (supported: ${[...knownGrammars].join(", ")})`,
      });
    }
  }
  if (!knownGrammars.has(parsed.grammar)) {
    issues.push({
      code: "CONTRACT_GRAMMAR_UNSUPPORTED",
      path: "DESIGN.md#grammar",
      message: `unknown default grammar "${parsed.grammar}"`,
    });
  }

  // Token scales complement DESIGN.md-declared scales.
  const tokenPx = (group: string): number[] => {
    const out: number[] = [];
    for (const token of dtcg.tokens) {
      if (!token.path.startsWith(`${group}.`)) continue;
      const v = token.value as { value?: number; unit?: string } | number;
      if (typeof v === "number") out.push(v);
      else if (v && typeof v === "object" && typeof v.value === "number" && (v.unit === "px" || v.unit === undefined)) {
        out.push(v.value);
      }
    }
    return [...new Set(out)].sort((a, b) => a - b);
  };
  const spacingScale = [...new Set([...parsed.scales.spacing, ...tokenPx("spacing"), ...tokenPx("space")])].sort(
    (a, b) => a - b,
  );
  const radiusScale = [...new Set([...parsed.scales.radius, ...tokenPx("radius"), ...tokenPx("radii")])].sort(
    (a, b) => a - b,
  );

  const exceptions = extractExceptions(parsed);
  const ruleIds = extractRuleIds(parsed, exceptions);
  const contract: CompiledDesignContract = {
    schemaVersion: 1,
    name: parsed.name,
    ...(parsed.description ? { description: parsed.description } : {}),
    grammar: parsed.grammar,
    grammars: parsed.grammars,
    tokens: tokenTree as Record<string, unknown>,
    ruleIds,
    exceptions,
    provenance: [
      ...parsed.provenance,
      ...(options.tokensInput !== undefined
        ? [
            {
              kind: "dtcg-tokens" as const,
              digest: sha256Hex(canonicalJson(options.tokensInput)),
              note: options.tokensPath ?? "tokens",
            },
          ]
        : []),
    ],
    components: parsed.components,
    scales: { spacing: spacingScale, radius: radiusScale },
  };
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
  const generatedAt = options.generatedAt ?? new Date(0).toISOString();

  const bundles: Record<string, GrammarBundle> = {};
  const bundleFiles: Record<string, { file: string; content: string; sha256: string }> = {};
  for (const grammar of parsed.grammars) {
    if (!knownGrammars.has(grammar)) continue;
    const profile =
      GRAMMAR_PROFILES[grammar as SupportedGrammar] ?? STUB_GRAMMAR_PROFILES[grammar]!;
    const tokenMap: GrammarBundle["tokens"] = {};
    const cssVariables: Record<string, string> = {};
    for (const token of dtcg.tokens) {
      tokenMap[token.path] = {
        type: token.type,
        value: token.value,
        alias: token.alias,
        aliasChain: token.aliasChain,
        ...(token.description ? { description: token.description } : {}),
      };
      const css = tokenToCssValue(token);
      if (css !== null) cssVariables[`--${token.path.replace(/\./g, "-")}`] = css;
    }
    const bundle: GrammarBundle = {
      schemaVersion: 1,
      grammar,
      grammarProfile: profile,
      contractName: contract.name,
      contractHash,
      generatedAt,
      tokens: tokenMap,
      cssVariables,
      scales: contract.scales,
      components: contract.components,
      ruleIds: contract.ruleIds,
      exceptions: contract.exceptions,
    };
    bundles[grammar] = bundle;
    const content = canonicalJson(bundle) + "\n";
    const file = `bundle.${grammar}.json`;
    bundleFiles[grammar] = { file, content, sha256: sha256Hex(content) };
  }

  const lock: ContractLock = {
    schemaVersion: 1,
    lockVersion: 1,
    generatedAt,
    contractHash,
    grammars: Object.keys(bundles),
    sources: {
      designMd: {
        digest: parsed.sha256,
        name: contract.name,
        ...(options.designMdPath ? { path: options.designMdPath } : {}),
      },
      ...(options.tokensInput !== undefined
        ? {
            tokens: {
              digest: sha256Hex(canonicalJson(options.tokensInput)),
              ...(options.tokensPath ? { path: options.tokensPath } : {}),
            },
          }
        : {}),
    },
    bundles: Object.fromEntries(
      Object.entries(bundleFiles).map(([grammar, file]) => [
        grammar,
        { file: file.file, sha256: file.sha256 },
      ]),
    ),
  };

  const ok = issues.length === 0;
  return { ok, issues, parsed, contract, tokens: dtcg.tokens, bundles, lock, bundleFiles };
}

export interface ContractVerificationIssue {
  code:
    | "CONTRACT_LOCK_MISSING"
    | "CONTRACT_LOCK_INVALID"
    | "CONTRACT_BUNDLE_MISSING"
    | "CONTRACT_BUNDLE_TAMPERED"
    | "CONTRACT_BUNDLE_CONTRACT_MISMATCH"
    | "CONTRACT_SOURCE_TAMPERED";
  message: string;
  grammar?: string;
}

export interface ContractVerificationResult {
  ok: boolean;
  tamperCount: number;
  lock?: ContractLock;
  issues: ContractVerificationIssue[];
}

/**
 * Verify a compiled contract directory against its lock. Any byte drift in a
 * bundle, a grammar listed in the lock but missing on disk, or source digest
 * drift is a tamper finding.
 */
export function verifyContractLock(
  contractDir: string,
  options: { designMdPath?: string; tokensPath?: string; lockFile?: string } = {},
): ContractVerificationResult {
  const lockFile = options.lockFile ?? "contract.lock.json";
  const lockPath = join(contractDir, lockFile);
  const issues: ContractVerificationIssue[] = [];
  if (!existsSync(lockPath)) {
    return {
      ok: false,
      tamperCount: 1,
      issues: [{ code: "CONTRACT_LOCK_MISSING", message: `missing ${lockFile} in ${contractDir}` }],
    };
  }
  let lock: ContractLock;
  try {
    lock = JSON.parse(readFileSync(lockPath, "utf8")) as ContractLock;
    if (lock.schemaVersion !== 1 || typeof lock.contractHash !== "string" || !lock.bundles) {
      throw new Error("unexpected lock shape");
    }
  } catch (error) {
    return {
      ok: false,
      tamperCount: 1,
      issues: [
        {
          code: "CONTRACT_LOCK_INVALID",
          message: error instanceof Error ? error.message : String(error),
        },
      ],
    };
  }
  for (const grammar of lock.grammars ?? []) {
    const entry = lock.bundles[grammar];
    if (!entry) {
      issues.push({
        code: "CONTRACT_BUNDLE_MISSING",
        message: `lock lists grammar ${grammar} without a bundle entry`,
        grammar,
      });
      continue;
    }
    const filePath = join(contractDir, entry.file);
    if (!existsSync(filePath)) {
      issues.push({
        code: "CONTRACT_BUNDLE_MISSING",
        message: `bundle file ${entry.file} is missing`,
        grammar,
      });
      continue;
    }
    const content = readFileSync(filePath);
    const digest = createHash("sha256").update(content).digest("hex");
    if (digest !== entry.sha256) {
      issues.push({
        code: "CONTRACT_BUNDLE_TAMPERED",
        message: `bundle ${entry.file} digest ${digest} != lock ${entry.sha256}`,
        grammar,
      });
      continue;
    }
    try {
      const parsed = JSON.parse(content.toString("utf8")) as GrammarBundle;
      if (parsed.contractHash !== lock.contractHash) {
        issues.push({
          code: "CONTRACT_BUNDLE_CONTRACT_MISMATCH",
          message: `bundle ${entry.file} contractHash does not match lock`,
          grammar,
        });
      }
    } catch {
      issues.push({
        code: "CONTRACT_BUNDLE_TAMPERED",
        message: `bundle ${entry.file} is not valid JSON`,
        grammar,
      });
    }
  }
  const checkSource = (
    declaredPath: string | undefined,
    expectedDigest: string | undefined,
    fallback: string | undefined,
    label: string,
    canonicalJsonSource = false,
  ) => {
    const target = declaredPath ?? fallback;
    if (!target || !expectedDigest) return;
    const resolved = target.startsWith("/") ? target : join(contractDir, target);
    if (!existsSync(resolved)) return;
    let actual: string;
    if (canonicalJsonSource) {
      try {
        actual = sha256Hex(canonicalJson(JSON.parse(readFileSync(resolved, "utf8")) as unknown));
      } catch {
        actual = createHash("sha256").update(readFileSync(resolved)).digest("hex");
      }
    } else {
      actual = createHash("sha256").update(readFileSync(resolved)).digest("hex");
    }
    if (actual !== expectedDigest) {
      issues.push({
        code: "CONTRACT_SOURCE_TAMPERED",
        message: `${label} digest changed since compile (${actual} != ${expectedDigest})`,
      });
    }
  };
  checkSource(lock.sources?.designMd?.path, lock.sources?.designMd?.digest, "DESIGN.md", "DESIGN.md");
  if (lock.sources?.tokens) {
    checkSource(lock.sources.tokens.path, lock.sources.tokens.digest, undefined, "tokens", true);
  }
  return { ok: issues.length === 0, tamperCount: issues.length, lock, issues };
}

/** Read a compiled bundle from a contract directory, verifying the lock. */
export function readBundle(
  contractDir: string,
  grammar: string,
): { ok: boolean; bundle?: GrammarBundle; result: ContractVerificationResult } {
  const result = verifyContractLock(contractDir);
  if (!result.ok || !result.lock) return { ok: false, result };
  const entry = result.lock.bundles[grammar];
  if (!entry) return { ok: false, result };
  const bundle = JSON.parse(readFileSync(join(contractDir, entry.file), "utf8")) as GrammarBundle;
  return { ok: true, bundle, result };
}
