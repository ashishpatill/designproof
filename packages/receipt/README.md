# @designproof/receipt — Receipt v1 verifier (Phase 1)

Receipt sealing + verification for DesignProof 2.0 Phase 1. Local receipts are
**self-attested local** (`trusted: false`, `SELF_ATTESTED_LOCAL_ONLY` cap): the
payload hash proves bytes-at-rest integrity, not who ran the verifier.

## What ships

- `registry/rules.v1.json` — pinned product registry, **23 admitted rules**
  (12 static scan + 10 runtime probe + 1 variant budget), each with ≥2 positive
  fixtures and ≥1 decoy fixture. `hashRuleRegistry` is what receipts pin.
- `src/jcs.ts` — RFC 8785 JCS + SHA-256.
- `src/receipt.ts` — deterministic `computeReceiptVerdict` + `sealReceipt`.
  Verdict caps: `VERIFIED_FAILURE`, `REQUIRED_GATE_NOT_RUN`,
  `OPTIONAL_GATE_NOT_RUN`, `DIRTY_WORKTREE`, `PROVISIONAL_EVIDENCE`,
  `NO_VERIFIED_EVIDENCE`, always `SELF_ATTESTED_LOCAL_ONLY`.
  Any `SKIPPED_UNVERIFIED` gate (required or optional) holds the verdict at
  `PROVISIONAL`; taste is advisory and never gates proof.
- `src/verify-receipt.ts` — meta-validator: schema, registry id/version/hash,
  payload hash, phantom rules, severity/tier drift, verdict/cap contradictions,
  counts, missing unverified gaps, duplicate gates/artifacts, artifact hash
  mismatches, taste gates (`TASTE_GATE_REQUIRED`/`TASTE_GATE_FAIL`).
- `src/signing.ts` — explicit trust labels plus the **trusted CI/OIDC replay
  hook**: `buildTrustedReplayStatement` + `verifyTrustedReplay`. The hook
  requires an external JWS/OIDC signature verifier, a CI environment, a clean
  checkout, matching commit and exact statement binding. Without a verifier it
  fails closed. **No signing key or CI credential ships.** The Phase 5 `@designproof/trust`
  package adds the Ed25519/OIDC/DSSE protocol and local verification; live CI
  execution and Sigstore/OIDC network verification remain user-provided.
- Registry loaders: `loadBundledRuleRegistry()`, `loadRuleRegistryFile()`,
  `parseRuleRegistry()`.

## Verify without a browser

```bash
pnpm -F @designproof/receipt build
pnpm -F @designproof/receipt verify-receipt <receipt.json> [--registry rules.json] [--artifact-root dir]
# or the CLI:
designproof verify-receipt <receipt.json> --artifact-root . --check-artifacts
```

The verifier rejects tampered payloads, phantom rules, severity downgrades,
registry drift, forged PASS over unverified/P0 evidence, missing gaps and
artifact hash mismatches. The fixture registry/sample receipt are illustrative
only and stay separate from the pinned product registry.

## Phase 2 registry (separate)

`registry/rules.phase2.v1.json` is a separate 15-rule registry (5 state + 8 Agent-UI + 2 parity) used by `@designproof/eval` Phase 2 admission. It does **not** modify the pinned 23-rule `rules.v1.json` or any receipt-v1 hashes; Phase 2 reports are standalone CLI artifacts today, not receipt-v1 findings.

## Honesty boundary

Local receipts are self-attested. Trusted proof needs clean-checkout CI replay
and OIDC signing with keys the agent cannot access — this package ships the
fail-closed hook only; `@designproof/trust` (local protocol) and your CI/keys provide the rest.
