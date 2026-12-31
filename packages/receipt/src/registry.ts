import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { RuleRegistry, type RuleRegistryEntry } from "@designproof/schema";
import { canonicalSha256 } from "./jcs";

/** Parse and validate a machine-readable rule registry. */
export function parseRuleRegistry(input: unknown): RuleRegistry {
  return RuleRegistry.parse(input);
}

/** Absolute path to the bundled product registry shipped with `@designproof/receipt`. */
export function bundledRegistryPath(): string {
  return fileURLToPath(new URL("../registry/rules.v1.json", import.meta.url));
}

/** Read + parse a registry JSON file from disk. */
export function loadRuleRegistryFile(path: string): RuleRegistry {
  return parseRuleRegistry(JSON.parse(readFileSync(path, "utf8")) as unknown);
}

/** Load the bundled product registry (`registry/rules.v1.json`). */
export function loadBundledRuleRegistry(): RuleRegistry {
  return loadRuleRegistryFile(bundledRegistryPath());
}

/** JCS + SHA-256 hash which receipts pin in `registry.sha256`. */
export function hashRuleRegistry(registry: RuleRegistry): string {
  return canonicalSha256(parseRuleRegistry(registry));
}

/** Look up a rule in a pinned registry. */
export function findRegistryRule(
  registry: RuleRegistry,
  ruleId: string,
): RuleRegistryEntry | undefined {
  return registry.rules.find((rule) => rule.ruleId === ruleId);
}
