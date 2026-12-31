import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { validateRulePack, MAX_PACK_BYTES } from "./validate";
import type { RulePackManifest } from "@designproof/schema";

/**
 * Secure rule-pack file loading boundary. Packs are untrusted JSON: enforce a
 * byte cap, strict UTF-8 JSON parse with a reviver that rejects
 * prototype-polluting keys, forbidden code fields, and (after validation)
 * return pure data. No JS module is ever imported or executed.
 */

export interface LoadedRulePack {
  ok: boolean;
  pack: RulePackManifest | null;
  errors: string[];
  bytes: number;
  sha256?: string;
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function parseRulePackText(text: string, limitBytes = MAX_PACK_BYTES): LoadedRulePack {
  const bytes = Buffer.byteLength(text, "utf8");
  if (bytes > limitBytes) {
    return { ok: false, pack: null, errors: [`rule pack exceeds ${limitBytes} byte limit`], bytes };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text, (key, value) => {
      if (FORBIDDEN_KEYS.has(key)) throw new Error(`forbidden key rejected: ${key}`);
      if (typeof value === "string" && value.length > 100_000) throw new Error("string value exceeds 100k character limit");
      return value;
    });
  } catch (error) {
    return { ok: false, pack: null, errors: [`invalid JSON: ${error instanceof Error ? error.message : "parse error"}`], bytes };
  }
  const validation = validateRulePack(parsed);
  return { ok: validation.ok, pack: validation.pack, errors: validation.errors, bytes };
}

export function loadRulePackFile(file: string, options: { maxBytes?: number; rootDir?: string } = {}): LoadedRulePack {
  const resolved = path.resolve(file);
  if (options.rootDir) {
    const root = path.resolve(options.rootDir);
    if (!resolved.startsWith(`${root}${path.sep}`) && resolved !== root) {
      return { ok: false, pack: null, errors: ["rule pack path escapes the configured root directory"], bytes: 0 };
    }
  }
  if (!existsSync(resolved)) return { ok: false, pack: null, errors: [`rule pack not found: ${file}`], bytes: 0 };
  const stat = statSync(resolved);
  if (!stat.isFile()) return { ok: false, pack: null, errors: ["rule pack path is not a regular file"], bytes: 0 };
  if (stat.size > (options.maxBytes ?? MAX_PACK_BYTES)) {
    return { ok: false, pack: null, errors: [`rule pack exceeds ${options.maxBytes ?? MAX_PACK_BYTES} byte limit`], bytes: stat.size };
  }
  const text = readFileSync(resolved, "utf8");
  return parseRulePackText(text, options.maxBytes ?? MAX_PACK_BYTES);
}
