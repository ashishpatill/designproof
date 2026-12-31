import {
  RulePackInput,
  RulePackManifest,
  type RulePackFinding,
  type RulePackInput as PackInput,
  type RulePackManifest as Manifest,
} from "@designproof/schema";
import { canonicalSha256 } from "@designproof/receipt";
import { evaluatePredicate, PredicateLimitError } from "./predicate";
import { rulePackDigest, verifyRulePackSignature, type PublicKeyMap } from "./validate";

/**
 * Third-party rule evaluation + org rule-pack registry (in-memory/store JSON).
 * The host supplies facts per sample; the pack never touches files, network or
 * process state. Rules are namespaced `XP-*` and cannot shadow `DP-*` rules.
 */

export interface RulePackRow {
  fixtureId: string;
  kind: "broken" | "clean" | "decoy";
  sampleId: string;
  facts: Record<string, string | number | boolean | null>;
}

export interface RulePackEvaluation {
  packId: string;
  findings: RulePackFinding[];
  ruleOutcomes: Array<{ ruleId: string; matchedSamples: number; decoyMatches: number; positivesMatched: boolean }>;
  inputSha256: string;
  packDigest: string;
}

export function evaluateRulePack(packInput: unknown, inputInput: unknown): RulePackEvaluation {
  const validated = RulePackInput.safeParse(inputInput);
  if (!validated.success) {
    throw new Error(`invalid rule pack input: ${validated.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`);
  }
  const packParsed = RulePackManifest.safeParse(packInput);
  if (!packParsed.success) {
    throw new Error(`invalid rule pack: ${packParsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`);
  }
  const pack = packParsed.data;
  const input: PackInput = validated.data;
  if (input.packId !== pack.packId) throw new Error(`input packId ${input.packId} does not match pack ${pack.packId}`);

  const findings: RulePackFinding[] = [];
  const outcomes: RulePackEvaluation["ruleOutcomes"] = [];
  for (const rule of pack.rules) {
    const matchedSamples = new Set<string>();
    const decoyMatches = new Set<string>();
    let positivesMatched = false;
    for (const sample of input.samples) {
      let matched = false;
      try {
        matched = evaluatePredicate(rule.predicate, sample.facts).matched;
      } catch (error) {
        if (error instanceof PredicateLimitError) throw error;
        throw error;
      }
      if (!matched) continue;
      matchedSamples.add(`${sample.fixtureId}:${sample.sampleId}`);
      if (sample.kind !== "broken") decoyMatches.add(sample.fixtureId);
      if (rule.admission.positives.includes(sample.fixtureId)) positivesMatched = true;
      const locatorValue = sample.facts[rule.locatorFact];
      findings.push({
        ruleId: rule.ruleId,
        fixtureId: sample.fixtureId,
        sampleId: sample.sampleId,
        locator: locatorValue === undefined || locatorValue === null ? sample.sampleId : String(locatorValue),
        severity: rule.severity,
        tier: rule.tier,
      });
    }
    outcomes.push({
      ruleId: rule.ruleId,
      matchedSamples: matchedSamples.size,
      decoyMatches: decoyMatches.size,
      positivesMatched,
    });
  }
  findings.sort((a, b) =>
    a.ruleId !== b.ruleId
      ? a.ruleId < b.ruleId ? -1 : 1
      : a.fixtureId !== b.fixtureId
        ? a.fixtureId < b.fixtureId ? -1 : 1
        : a.sampleId !== b.sampleId
          ? a.sampleId < b.sampleId ? -1 : 1
          : a.locator < b.locator ? -1 : a.locator > b.locator ? 1 : 0,
  );
  return {
    packId: pack.packId,
    findings,
    ruleOutcomes: outcomes.sort((a, b) => (a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : 0)),
    inputSha256: canonicalSha256(input),
    packDigest: rulePackDigest(pack),
  };
}

/**
 * Admission gate for a rule: needs >=2 declared positive fixture ids that
 * actually matched, and at least one decoy fixture where it did not fire.
 * Decoy overfiring rejects the rule (anti-hack).
 */
export function admissionVerdict(pack: Manifest, evaluation: RulePackEvaluation): { admitted: string[]; rejected: Array<{ ruleId: string; reason: string }> } {
  const admitted: string[] = [];
  const rejected: Array<{ ruleId: string; reason: string }> = [];
  for (const rule of pack.rules) {
    const outcome = evaluation.ruleOutcomes.find((entry) => entry.ruleId === rule.ruleId);
    if (!outcome) {
      rejected.push({ ruleId: rule.ruleId, reason: "not-evaluated" });
      continue;
    }
    if (!outcome.positivesMatched) rejected.push({ ruleId: rule.ruleId, reason: "no-positive-fixture-matched" });
    else if (outcome.decoyMatches > 0) rejected.push({ ruleId: rule.ruleId, reason: "decoy-fixture-fired" });
    else if (outcome.matchedSamples === 0) rejected.push({ ruleId: rule.ruleId, reason: "never-fired" });
    else admitted.push(rule.ruleId);
  }
  return { admitted: admitted.sort(), rejected: rejected.sort((a, b) => (a.ruleId < b.ruleId ? -1 : 1)) };
}

// ── Registry ────────────────────────────────────────────────────────────────

export interface RegisteredPack {
  packId: string;
  version: string;
  sha256: string;
  keyId: string | null;
  ruleIds: string[];
  addedAt: string;
  manifest: Manifest;
}

export interface RulePackStore {
  schemaVersion: 1;
  packs: RegisteredPack[];
}

export function createRulePackStore(): RulePackStore {
  return { schemaVersion: 1, packs: [] };
}

export interface RegisterRulePackOptions {
  at: string;
  publicKeys?: PublicKeyMap;
  /** "require": reject unsigned packs; "optional" (default): verify if signed; "off": skip. */
  signaturePolicy?: "require" | "optional" | "off";
  maxRulesPerStore?: number;
}

export interface RegisterRulePackResult {
  ok: boolean;
  errors: string[];
  store: RulePackStore;
  registered: RegisteredPack | null;
  replacedVersion: string | null;
}

export function registerRulePack(
  storeInput: RulePackStore,
  packInput: unknown,
  options: RegisterRulePackOptions,
): RegisterRulePackResult {
  const store: RulePackStore = {
    schemaVersion: 1,
    packs: storeInput.packs.map((pack) => ({ ...pack })),
  };
  const parsed = RulePackManifest.safeParse(packInput);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => `${issue.path.join(".") || "pack"}: ${issue.message}`),
      store,
      registered: null,
      replacedVersion: null,
    };
  }
  const pack = parsed.data;
  const errors: string[] = [];
  const policy = options.signaturePolicy ?? "optional";
  let keyId: string | null = null;
  if (policy === "require" && !pack.signature) errors.push("pack signature required by policy");
  if (pack.signature && policy !== "off") {
    if (!options.publicKeys) {
      errors.push("signed pack supplied but no trusted public keys configured");
    } else {
      const check = verifyRulePackSignature(pack, options.publicKeys);
      if (!check.ok) errors.push(`signature rejected: ${check.reason}`);
      else keyId = check.keyId;
    }
  } else if (pack.signature) {
    keyId = pack.signature.keyId;
  }

  const ruleIds = pack.rules.map((rule) => rule.ruleId);
  if (ruleIds.some((ruleId) => ruleId.startsWith("DP-"))) errors.push("third-party packs may not declare DP-* rules");

  const activePacks = store.packs.filter((entry) => entry.packId !== pack.packId);
  const existingRules = new Map<string, string>();
  for (const entry of activePacks) for (const ruleId of entry.ruleIds) existingRules.set(ruleId, `${entry.packId}@${entry.version}`);
  for (const ruleId of ruleIds) {
    const owner = existingRules.get(ruleId);
    if (owner) errors.push(`rule id collision: ${ruleId} already registered by ${owner}`);
  }
  const replaced = store.packs.find((entry) => entry.packId === pack.packId && entry.version !== pack.version) ?? null;
  const maxRules = options.maxRulesPerStore ?? 500;
  const totalRules = activePacks.reduce((sum, entry) => sum + entry.ruleIds.length, 0) + ruleIds.length;
  if (totalRules > maxRules) errors.push(`store rule limit exceeded (${totalRules} > ${maxRules})`);

  if (errors.length > 0) {
    return { ok: false, errors, store, registered: null, replacedVersion: null };
  }
  const registered: RegisteredPack = {
    packId: pack.packId,
    version: pack.version,
    sha256: rulePackDigest(pack),
    keyId,
    ruleIds: [...ruleIds].sort(),
    addedAt: options.at,
    manifest: pack,
  };
  // Replace same packId@version or any prior version of the same pack.
  const nextPacks = store.packs.filter((entry) => entry.packId !== pack.packId);
  nextPacks.push(registered);
  nextPacks.sort((a, b) => (a.packId < b.packId ? -1 : a.packId > b.packId ? 1 : a.version < b.version ? -1 : 1));
  return {
    ok: true,
    errors: [],
    store: { schemaVersion: 1, packs: nextPacks },
    registered,
    replacedVersion: replaced && !nextPacks.some((entry) => entry.packId === replaced.packId && entry.version === replaced.version) ? replaced.version : null,
  };
}

export interface RegisteredRuleLookup {
  found: boolean;
  ruleId: string;
  packId: string | null;
  version: string | null;
}

export function lookupRegisteredRule(store: RulePackStore, ruleId: string): RegisteredRuleLookup {
  for (const pack of store.packs) {
    if (pack.ruleIds.includes(ruleId)) {
      return { found: true, ruleId, packId: pack.packId, version: pack.version };
    }
  }
  return { found: false, ruleId, packId: null, version: null };
}

export function verifyRulePackStore(storeInput: RulePackStore, publicKeys?: PublicKeyMap): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const seen = new Map<string, string>();
  for (const entry of storeInput.packs) {
    const parsed = RulePackManifest.safeParse(entry.manifest);
    if (!parsed.success) {
      errors.push(`${entry.packId}@${entry.version}: manifest invalid`);
      continue;
    }
    if (rulePackDigest(parsed.data) !== entry.sha256) errors.push(`${entry.packId}@${entry.version}: stored digest mismatch`);
    if (parsed.data.packId !== entry.packId || parsed.data.version !== entry.version) errors.push(`${entry.packId}@${entry.version}: id/version drift`);
    if (publicKeys && parsed.data.signature) {
      const check = verifyRulePackSignature(parsed.data, publicKeys);
      if (!check.ok) errors.push(`${entry.packId}@${entry.version}: ${check.reason}`);
    }
    for (const ruleId of entry.ruleIds) {
      const owner = seen.get(ruleId);
      if (owner) errors.push(`rule ${ruleId} duplicated across ${owner} and ${entry.packId}@${entry.version}`);
      seen.set(ruleId, `${entry.packId}@${entry.version}`);
    }
  }
  return { ok: errors.length === 0, errors };
}
