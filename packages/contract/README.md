# @designproof/contract — Design contract compiler (Phase 1)

Compiles `DESIGN.md` + DTCG 2025.10 tokens into hash-locked, grammar-scoped
bundles.

- `parseDesignMd` — Google `design.md` 10-section parser + DesignProof front
  matter (`grammar`, `grammars`, `scales`, `components`, `ruleIds`,
  `exceptions`) with a provenance ledger and SHA-256 digest.
- `validateDtcg` — hand-written 2025.10 validator: structured colours
  (`colorSpace` + `components` + optional `alpha`/`hex`), structured dimensions
  and durations, `$type` inheritance/`$root`, alias resolution with cycle
  detection, refusal of flattened aliases for `mustAliasGroups` (default
  `semantic`).
- `compileDesignContract` — writes `contract.lock.json` + `bundle.<grammar>.json`
  for `dashboard`, `marketing`, `editorial`, `agent-ui`; `mobile-native` is a
  stub for later.
- `verifyContractLock` — tamper detection over bundle bytes, lock/contract hash
  mismatch, DESIGN.md bytes and tokens (canonical JSON digest).
- `detectUndeclaredUsage` — `CONTRACT_UNDECLARED_TOKEN`,
  `CONTRACT_UNDECLARED_COMPONENT`, `CONTRACT_UNDECLARED_COMPONENT_PROP`.
  These are contract diagnostics (`CONTRACT_*`), not receipt registry rules.
- `importGoogleDesignMd` / `exportGoogleDesignMd` / `validateGoogleDesignMd`.

CLI: `designproof compile --root . [--design DESIGN.md] [--tokens design.tokens.json] [--out .designproof/contract]`.
