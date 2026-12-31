import { FeatureFlagMap, type FeatureFlagMap as Flags } from "@designproof/schema";

/**
 * Server-side feature flags for team/cloud scaffolding. Every flag defaults to
 * false: nothing here implies a hosted service exists. Enable locally for the
 * stub or future deployment; env parsing accepts `name=true,name=false`.
 */

export const FEATURE_FLAG_NAMES = [
  "team_memory_sync",
  "audit_archive",
  "sso_rbac",
  "usage_metering",
  "public_verify_page",
  "bench_signed_reports",
] as const;
export type FeatureFlagName = (typeof FEATURE_FLAG_NAMES)[number];

export const DEFAULT_FEATURE_FLAGS: Record<FeatureFlagName, boolean> = {
  team_memory_sync: false,
  audit_archive: false,
  sso_rbac: false,
  usage_metering: false,
  public_verify_page: false,
  bench_signed_reports: false,
};

export function resolveFeatureFlags(overrides: Partial<Record<string, boolean>> = {}): Flags {
  const flags: Record<string, boolean> = { ...DEFAULT_FEATURE_FLAGS };
  for (const [name, value] of Object.entries(overrides)) {
    if (!(FEATURE_FLAG_NAMES as readonly string[]).includes(name)) {
      throw new Error(`unknown feature flag: ${name}`);
    }
    if (typeof value !== "boolean") throw new Error(`feature flag ${name} must be boolean`);
    flags[name] = value;
  }
  return FeatureFlagMap.parse({ schemaVersion: 1, flags });
}

export function parseFeatureFlagsEnv(spec: string | undefined): Partial<Record<FeatureFlagName, boolean>> {
  const out: Partial<Record<FeatureFlagName, boolean>> = {};
  if (!spec) return out;
  for (const chunk of spec.split(",")) {
    const part = chunk.trim();
    if (!part) continue;
    const [name, rawValue, ...rest] = part.split("=");
    if (!name || !rawValue || rest.length > 0) throw new Error(`invalid feature flag spec: ${part}`);
    if (!(FEATURE_FLAG_NAMES as readonly string[]).includes(name)) throw new Error(`unknown feature flag: ${name}`);
    if (rawValue !== "true" && rawValue !== "false") throw new Error(`feature flag ${name} must be true or false`);
    out[name as FeatureFlagName] = rawValue === "true";
  }
  return out;
}

export function isFeatureEnabled(flagsInput: unknown, name: FeatureFlagName): boolean {
  const parsed = FeatureFlagMap.parse(flagsInput);
  return parsed.flags[name] === true;
}
