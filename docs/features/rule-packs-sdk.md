# Third-party rule packs & detector SDK (`@designproof/sdk`)

**Status (2026-12-27):** protocol, validator, signer, registry, evaluator and secure
loader are implemented and locally tested in `@designproof/sdk` (`packages/sdk`) with CLI
`designproof pack ...`. Packs are **data only** — there is no JavaScript/plugin
execution surface. A public pack registry/store is not hosted; the store is a local
JSON file.

## 1. Security boundary (read first)

- A rule pack is a JSON document validated by Zod (`RulePackManifest`) **before**
  anything reads it. Unknown fields fail (`.strict()`).
- **No code execution, no filesystem, no network, no child process.** Permissions
  must declare `fsScope: "none"`, `network: false`, `exec: false`, and a `maxRules`
  cap (≤50). The host supplies facts; packs only carry predicates.
- Predicate DSL (`DeclarativePredicate`) is an allow-listed tree:
  `always`, `not`, `all`, `any`, `fact-exists`, `fact-eq`, `fact-neq`, `fact-in`,
  `fact-gte`, `fact-lte`, `fact-contains`. Unknown operators fail schema validation.
  Facts are plain scalar JSON values; missing facts are `false` for every comparison
  (`fact-exists` false; `fact-neq` false when missing).
- Limits: `MAX_PREDICATE_DEPTH = 12`, `MAX_PREDICATE_NODES = 200` (validator +
  runtime both enforce), `MAX_PACK_BYTES = 512 KiB`, strings ≤100k chars.
- Loader (`parseRulePackText` / `loadRulePackFile`): JSON reviver rejects
  `__proto__`, `constructor`, `prototype` keys; rejects code-bearing top-level fields
  (`main`, `module`, `scripts`, `code`, `eval`, `preinstall`, `postinstall`,
  `dependencies`); rejects code-like predicate text (`require(`, `import(`,
  `process.`, `child_process`, `eval(`, `new Function`, `fetch(`); optional
  `rootDir` containment check blocks path escapes before touching the filesystem;
  only regular files are read.
- Rule ids are namespaced: third-party `XP-<PACK>-NNN`; built-in `DP-*` is rejected
  by validation. The `<PACK>` prefix must match `packId` (uppercased alphanumeric,
  first 10 chars), so `accent-pack` → `XP-ACCENTPACK-001`. The namespace guard is
  also what prevents two unrelated packs from shadowing each other's ids in a store.

## 2. Manifest shape

```jsonc
{
  "schemaVersion": 1, "apiVersion": "1",
  "packId": "accent-pack",            // ^[a-z][a-z0-9-]{1,31}$
  "name": "Accent pack", "version": "1.0.0", "license": "MIT",
  "description": "…",
  "permissions": { "fsScope": "none", "network": false, "exec": false, "maxRules": 10 },
  "rules": [{
    "ruleId": "XP-ACCENTPACK-001",
    "title": "…", "summary": "…", "severity": "P2", "tier": "VERIFIED_PROOF",
    "predicate": { "op": "all", "children": [
      { "op": "fact-gte", "fact": "accent.saturation", "value": 0.8 },
      { "op": "fact-gte", "fact": "contrast.ratio", "value": 4.5 }
    ]},
    "locatorFact": "selector",
    "remediation": "…",
    "admission": { "positives": ["broken-a", "broken-b"], "decoys": ["clean-a"] }
  }],
  "signature": null                    // {algorithm:"EdDSA", keyId, value(base64url)}
}
```

Admission contract: ≥2 declared positive fixtures + ≥1 decoy fixture per rule;
positive and decoy ids may not overlap. A runnable example lives in
[`examples/rule-packs/accent-pack/`](../../examples/rule-packs/accent-pack/README.md).

## 3. Evaluation + admission

`evaluateRulePack(pack, RulePackInput)` takes host-supplied samples
(`{fixtureId, kind: broken|clean|decoy, sampleId, facts}`), evaluates every rule,
returns sorted `RulePackFinding[]` (`ruleId, fixtureId, sampleId, locator, severity,
tier`), per-rule outcomes (`matchedSamples`, `decoyMatches`, `positivesMatched`),
`inputSha256`, `packDigest`. `admissionVerdict(pack, evaluation)` admits a rule only
when at least one declared positive fixture matched, at least one matched sample
exists, and **no control sample** (`kind !== "broken"`) matched; otherwise rejects
with a reason (`no-positive-fixture-matched`, `decoy-fixture-fired`, `never-fired`).
This prevents trivially over-firing rules.

## 4. Signing, locks & registration

- `canonicalRulePackPayload(pack)` = canonical JCS SHA-256 of the pack without
  `signature`; `signRulePack(pack, keyPair)` signs that payload with Ed25519
  (`@designproof/trust`); `verifyRulePackSignature(pack, publicKeys)` returns
  `{ok, signed, keyId, reason}` (`unsigned`, `unknown-key-id`, `signature-invalid`,
  `verified`). `rulePackDigest(pack)` hashes the full signed pack.
- `lockRulePack(pack)` → `{packId, version, sha256, keyId}`; `verifyPackAgainstLock`
  checks id/version/digest.
- `registerRulePack(store, pack, {at, publicKeys?, signaturePolicy?:
  "require"|"optional"|"off", maxRulesPerStore?})` — local JSON store
  `{schemaVersion:1, packs:[...]}`. Enforces signature policy, key allow-list for
  signed packs (when keys supplied), `DP-*` rejection, rule-id collisions across
  packs (500 rules default cap), replacement of the same `packId` (any prior version
  replaced, `replacedVersion` reported). `verifyRulePackStore(store, publicKeys?)`
  re-validates manifests, stored digests, id/version drift, signatures and duplicate
  rule ids; `lookupRegisteredRule(store, ruleId)` resolves ownership.

## 5. CLI

```bash
designproof pack validate --file examples/rule-packs/accent-pack/pack.json
designproof pack sign   --file pack.json --key key.json --out pack.signed.json
designproof pack verify --file pack.signed.json --public-key public.pem
designproof pack evaluate --file pack.signed.json --input examples/rule-packs/accent-pack/input.json --admission
designproof pack lock   --file pack.signed.json --out pack.lock.json
designproof pack verify-lock --file pack.signed.json --lock pack.lock.json
designproof pack register --store store.json --file pack.signed.json --require-signature --public-key public.pem --at <iso>
```

Exit codes: `validate`/`sign`/`verify`/`evaluate`/`lock`/`verify-lock` 0 ok, 2
rejected; `register` 0 stored, 2 rejected. `pack sign` derives the key id from the
private key file (JSON from `designproof trust keygen` or a PEM).

## 6. Integration & remaining work

- Third-party packs contribute findings in the `XP-*` namespace. They are **not**
  merged into the pinned 23-rule built-in registry (that registry stays frozen for
  Receipt v1); a host that wants pack findings in receipts must map them explicitly
  and keep built-in `DP-*` verdicts separate from extension findings.
- A hosted/marketplace pack store, revocation feed and org-wide policy distribution
  are not built — they require user-provided infrastructure.
- Pack evaluation is deterministic, offline and covered by `sdk.test.ts` (validation,
  signing/tamper, locks, admission + decoy overfire, collisions, loader security).
