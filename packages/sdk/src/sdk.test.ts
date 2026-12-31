import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { generateEd25519KeyPair } from "@designproof/trust";
import {
  MAX_PREDICATE_DEPTH,
  PredicateLimitError,
  admissionVerdict,
  canonicalRulePackPayload,
  createRulePackStore,
  evaluatePredicate,
  evaluateRulePack,
  inspectPredicate,
  loadRulePackFile,
  lockRulePack,
  lookupRegisteredRule,
  parseRulePackText,
  registerRulePack,
  rulePackDigest,
  signRulePack,
  validateRulePack,
  verifyPackAgainstLock,
  verifyRulePackSignature,
  verifyRulePackStore,
} from "./index";
import type { DeclarativePredicate } from "@designproof/schema";

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "dp-sdk-"));
  tempDirs.push(dir);
  return dir;
}

function samplePack() {
  return {
    schemaVersion: 1 as const,
    apiVersion: "1" as const,
    packId: "accent-pack",
    name: "Accent pack",
    version: "1.0.0",
    license: "MIT",
    description: "Oversaturated high-contrast accent fixture.",
    permissions: { fsScope: "none" as const, network: false as const, exec: false as const, maxRules: 10 },
    rules: [
      {
        ruleId: "XP-ACCENTPACK-001" as const,
        title: "Oversaturated high-contrast accent",
        summary: "Accent saturation above ceiling while contrast stays high.",
        severity: "P2" as const,
        tier: "VERIFIED_PROOF" as const,
        predicate: {
          op: "all" as const,
          children: [
            { op: "fact-gte" as const, fact: "accent.saturation", value: 0.8 },
            { op: "fact-gte" as const, fact: "contrast.ratio", value: 4.5 },
          ],
        } as DeclarativePredicate,
        locatorFact: "selector",
        remediation: "Use a calmer accent drawn from the project token palette.",
        admission: { positives: ["broken-a", "broken-b"], decoys: ["clean-a"] },
      },
    ],
    signature: null,
  };
}

function sampleInput() {
  return {
    schemaVersion: 1 as const,
    packId: "accent-pack",
    samples: [
      { fixtureId: "broken-a", kind: "broken" as const, sampleId: "s1", facts: { selector: ".cta-a", "accent.saturation": 0.95, "contrast.ratio": 5.1 } },
      { fixtureId: "broken-b", kind: "broken" as const, sampleId: "s2", facts: { selector: ".cta-b", "accent.saturation": 0.88, "contrast.ratio": 4.9 } },
      { fixtureId: "clean-a", kind: "clean" as const, sampleId: "s3", facts: { selector: ".cta-clean", "accent.saturation": 0.3, "contrast.ratio": 6.0 } },
    ],
  };
}

describe("declarative predicate evaluator", () => {
  it("evaluates all allow-listed operators and treats missing facts conservatively", () => {
    const facts = { ratio: 4.5, label: "accent-clay", flag: true, empty: null, count: 2 };
    const cases: Array<[DeclarativePredicate, boolean]> = [
      [{ op: "always" }, true],
      [{ op: "not", child: { op: "always" } }, false],
      [{ op: "all", children: [{ op: "fact-exists", fact: "ratio" }, { op: "fact-exists", fact: "empty" }] }, false],
      [{ op: "any", children: [{ op: "fact-eq", fact: "flag", value: true }, { op: "fact-eq", fact: "ratio", value: 1 }] }, true],
      [{ op: "fact-eq", fact: "ratio", value: 4.5 }, true],
      [{ op: "fact-neq", fact: "ratio", value: 3 }, true],
      [{ op: "fact-neq", fact: "missing", value: 3 }, false],
      [{ op: "fact-in", fact: "count", values: [1, 2, 3] }, true],
      [{ op: "fact-gte", fact: "count", value: 2 }, true],
      [{ op: "fact-lte", fact: "ratio", value: 4.5 }, true],
      [{ op: "fact-contains", fact: "label", value: "clay" }, true],
      [{ op: "fact-gte", fact: "label", value: 1 }, false],
      [{ op: "fact-eq", fact: "constructor", value: "Object" }, false],
    ];
    for (const [predicate, expected] of cases) expect(evaluatePredicate(predicate, facts).matched).toBe(expected);
  });

  it("bounds predicate depth and node count", () => {
    let deep: DeclarativePredicate = { op: "always" };
    for (let i = 0; i < MAX_PREDICATE_DEPTH + 1; i += 1) deep = { op: "not", child: deep };
    expect(() => evaluatePredicate(deep, {})).toThrow(PredicateLimitError);
    expect(inspectPredicate(deep).issues.some((issue) => issue.includes("depth"))).toBe(true);
    const wide: DeclarativePredicate = { op: "all", children: Array.from({ length: 32 }, () => ({ op: "always" as const })) };
    expect(inspectPredicate(wide).nodes).toBe(33);
  });
});

describe("rule pack validation + signing + lock", () => {
  it("validates the sample pack and rejects schema/security violations", () => {
    const ok = validateRulePack(samplePack());
    expect(ok.ok).toBe(true);
    expect(ok.pack?.rules).toHaveLength(1);
    expect(validateRulePack({ ...samplePack(), rules: [{ ...samplePack().rules[0]!, ruleId: "DP-COLOR-001" }] }).ok).toBe(false);
    expect(validateRulePack({ ...samplePack(), rules: [{ ...samplePack().rules[0]!, ruleId: "XP-WRONG-001" }] }).errors.join(" ")).toContain("namespace");
    expect(validateRulePack(samplePack(), ).ok).toBe(true);
    const code = validateRulePack({ ...samplePack(), main: "index.js" });
    expect(code.ok).toBe(false);
    expect(code.errors.join(" ")).toContain("code-bearing");
    const proto = JSON.parse('{"schemaVersion":1,"__proto__":{"x":1},"apiVersion":"1","packId":"accent-pack","name":"x","version":"1.0.0","license":"MIT","permissions":{"fsScope":"none","network":false,"exec":false,"maxRules":1},"rules":[]}');
    expect(validateRulePack(proto).errors.join(" ")).toContain("prototype-polluting");
    expect(validateRulePack({ ...samplePack(), rules: [{ ...samplePack().rules[0]!, admission: { positives: ["same", "b"], decoys: ["same"] } }] }).ok).toBe(false);
    const deepPack = samplePack();
    let deep: DeclarativePredicate = { op: "always" };
    for (let i = 0; i < MAX_PREDICATE_DEPTH + 2; i += 1) deep = { op: "not", child: deep };
    deepPack.rules[0]!.predicate = deep;
    expect(validateRulePack(deepPack).ok).toBe(false);
  });

  it("signs, verifies, detects tampering and locks digests", () => {
    const pack = validateRulePack(samplePack()).pack!;
    const key = generateEd25519KeyPair();
    const signed = signRulePack(pack, key);
    expect(signed.signature?.algorithm).toBe("EdDSA");
    expect(signed.signature?.keyId).toBe(key.keyId);
    expect(canonicalRulePackPayload(signed)).toBe(canonicalRulePackPayload(pack));
    expect(verifyRulePackSignature(signed, { [key.keyId]: key.publicKeyPem })).toMatchObject({ ok: true, signed: true, reason: "verified" });
    expect(verifyRulePackSignature(signed, key.publicKeyPem)).toMatchObject({ ok: true });
    expect(verifyRulePackSignature(signed, [key.publicKeyPem])).toMatchObject({ ok: true });
    expect(verifyRulePackSignature(pack, { [key.keyId]: key.publicKeyPem })).toMatchObject({ ok: false, reason: "unsigned" });
    expect(verifyRulePackSignature(signed, { "ed25519:unknown": key.publicKeyPem })).toMatchObject({ ok: false, reason: "unknown-key-id" });
    const tampered = { ...signed, rules: signed.rules.map((rule) => ({ ...rule, title: "tampered title" })) };
    expect(verifyRulePackSignature(tampered, { [key.keyId]: key.publicKeyPem })).toMatchObject({ ok: false, reason: "signature-invalid" });
    const other = generateEd25519KeyPair();
    expect(verifyRulePackSignature(signed, { [other.keyId]: other.publicKeyPem })).toMatchObject({ ok: false, reason: "unknown-key-id" });

    const lock = lockRulePack(signed);
    expect(lock).toMatchObject({ packId: "accent-pack", version: "1.0.0", keyId: key.keyId, sha256: rulePackDigest(signed) });
    expect(verifyPackAgainstLock(signed, lock)).toEqual({ ok: true, reason: "locked" });
    expect(verifyPackAgainstLock(signed, { ...lock, sha256: "0".repeat(64) })).toEqual({ ok: false, reason: "digest-mismatch" });
    expect(verifyPackAgainstLock(signed, { ...lock, version: "9.9.9" })).toEqual({ ok: false, reason: "version-mismatch" });
  });
});

describe("rule evaluation + admission", () => {
  it("evaluates samples deterministically and enforces admission (decoys must stay clean)", () => {
    const pack = validateRulePack(samplePack()).pack!;
    const evaluation = evaluateRulePack(pack, sampleInput());
    expect(evaluation.findings).toHaveLength(2);
    expect(evaluation.findings.map((finding) => finding.locator)).toEqual([".cta-a", ".cta-b"]);
    expect(evaluation.ruleOutcomes[0]).toMatchObject({ ruleId: "XP-ACCENTPACK-001", matchedSamples: 2, decoyMatches: 0, positivesMatched: true });
    const admission = admissionVerdict(pack, evaluation);
    expect(admission.admitted).toEqual(["XP-ACCENTPACK-001"]);
    expect(admission.rejected).toEqual([]);

    const overfire = evaluateRulePack(pack, {
      ...sampleInput(),
      samples: [...sampleInput().samples, { fixtureId: "clean-a", kind: "clean" as const, sampleId: "s-over", facts: { selector: ".cta-over", "accent.saturation": 0.9, "contrast.ratio": 5 } }],
    });
    const rejected = admissionVerdict(pack, overfire);
    expect(rejected.admitted).toEqual([]);
    expect(rejected.rejected[0]?.reason).toBe("decoy-fixture-fired");

    const noPositive = admissionVerdict(pack, evaluateRulePack(pack, {
      ...sampleInput(),
      samples: [{ fixtureId: "clean-a", kind: "clean" as const, sampleId: "s3", facts: { selector: ".x", "accent.saturation": 0.1, "contrast.ratio": 1 } }],
    }));
    expect(noPositive.rejected[0]?.reason).toBe("no-positive-fixture-matched");

    expect(() => evaluateRulePack(pack, { ...sampleInput(), packId: "other" })).toThrow(/does not match/);
    expect(() => evaluateRulePack({ ...pack, packId: "bad" }, sampleInput())).toThrow();
  });
});

describe("registry + loader security", () => {
  it("registers signed packs, enforces signature policy, collisions and store verification", () => {
    const pack = validateRulePack(samplePack()).pack!;
    const key = generateEd25519KeyPair();
    const signed = signRulePack(pack, key);
    const keys = { [key.keyId]: key.publicKeyPem };
    const empty = createRulePackStore();

    const unsignedRejected = registerRulePack(empty, pack, { at: "2026-12-28T00:00:00.000Z", signaturePolicy: "require", publicKeys: keys });
    expect(unsignedRejected.ok).toBe(false);
    expect(unsignedRejected.errors.join(" ")).toContain("signature required");

    const noKeys = registerRulePack(empty, signed, { at: "2026-12-28T00:00:00.000Z", signaturePolicy: "require" });
    expect(noKeys.ok).toBe(false);
    expect(noKeys.errors.join(" ")).toContain("no trusted public keys");

    const registered = registerRulePack(empty, signed, { at: "2026-12-28T00:00:00.000Z", signaturePolicy: "require", publicKeys: keys });
    expect(registered.ok).toBe(true);
    expect(registered.registered).toMatchObject({ packId: "accent-pack", version: "1.0.0", keyId: key.keyId, ruleIds: ["XP-ACCENTPACK-001"] });
    expect(lookupRegisteredRule(registered.store, "XP-ACCENTPACK-001")).toMatchObject({ found: true, packId: "accent-pack" });
    expect(lookupRegisteredRule(registered.store, "XP-NOPE-001").found).toBe(false);
    expect(verifyRulePackStore(registered.store, keys)).toEqual({ ok: true, errors: [] });

    // Collision: another pack id whose namespace prefix maps to ACCENTPACK.
    const collidingPack = { ...pack, packId: "accentpack", version: "1.0.0", signature: null };
    const collision = registerRulePack(registered.store, signRulePack(collidingPack, key), { at: "2026-12-28T00:00:00.000Z", signaturePolicy: "optional", publicKeys: keys });
    expect(collision.ok).toBe(false);
    expect(collision.errors.join(" ")).toContain("rule id collision");

    // Replacement version of same pack replaces the previous version.
    const v2 = signRulePack({ ...pack, version: "1.1.0" }, key);
    const replaced = registerRulePack(registered.store, v2, { at: "2026-12-28T00:00:00.000Z", signaturePolicy: "require", publicKeys: keys });
    expect(replaced.ok).toBe(true);
    expect(replaced.replacedVersion).toBe("1.0.0");
    expect(replaced.store.packs).toHaveLength(1);
    expect(replaced.store.packs[0]?.version).toBe("1.1.0");

    const tamperedStore = JSON.parse(JSON.stringify(registered.store));
    tamperedStore.packs[0].sha256 = "0".repeat(64);
    expect(verifyRulePackStore(tamperedStore, keys).ok).toBe(false);
    expect(verifyRulePackStore(tamperedStore).errors.join(" ")).toContain("digest mismatch");
  });

  it("rejects prototype pollution, code fields, oversize and path-escape inputs in the loader", () => {
    const dir = tempDir();
    const goodPath = path.join(dir, "pack.json");
    writeFileSync(goodPath, JSON.stringify(samplePack()));
    const loaded = loadRulePackFile(goodPath, { rootDir: dir });
    expect(loaded.ok).toBe(true);
    expect(loaded.pack?.packId).toBe("accent-pack");

    const protoText = JSON.stringify(samplePack()).replace('"schemaVersion":1', '"schemaVersion":1,"__proto__":{"polluted":true}');
    const proto = parseRulePackText(protoText);
    expect(proto.ok).toBe(false);
    expect(proto.errors.join(" ")).toContain("forbidden key");
    const codeText = JSON.stringify({ ...samplePack(), scripts: { postinstall: "node evil.js" } });
    expect(parseRulePackText(codeText).ok).toBe(false);
    expect(parseRulePackText(JSON.stringify(samplePack()), 50).errors.join(" ")).toContain("byte limit");
    expect(parseRulePackText("{not-json").ok).toBe(false);
    expect(parseRulePackText(JSON.stringify({ ...samplePack(), description: "x".repeat(100_001) })).ok).toBe(false);
    expect(loadRulePackFile(path.join(dir, "missing.json")).ok).toBe(false);
    expect(loadRulePackFile(path.join(dir, "..", "escape.json"), { rootDir: path.join(dir, "sub") }).errors.join(" ")).toContain("escapes");
  });
});
