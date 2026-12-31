# @designproof/eval — Eval v1 harness (Phase 1)

Fixture-backed evaluation for the DesignProof 2.0 proof core. Measured baseline
lives in `fixtures/v2/eval-baseline.v1.json`; run the gate with
`pnpm -r build && pnpm eval:gate`.

## Controls (`packages/eval/fixtures/suite.v2.json`)

| Control | Kind | Target | Expectation |
|---|---|---|---|
| broken | broken | `fixtures/v2/broken` | all 23 admitted rules detected (≥2 planted instances each) |
| clean | clean | `fixtures/v2/clean` | zero scan/probe/budget findings |
| clean-editorial | clean | `fixtures/v2/clean-editorial` | warm editorial palette control, zero findings |
| clean-agent-ui | clean | `fixtures/v2/clean-agent-ui` | approval-copy agent-UI control, zero findings |
| unconventional | unconventional | `fixtures/v2/unconventional` | brutalist/editorial, zero findings |
| state-decoy | decoy | `fixtures/v2/state-decoy` | state classes/attrs + transitions collapse to one button variant; url(#id)/href hash decoys produce zero findings |
| tamper-pack | tamper | `fixtures/v2/tamper-pack` | valid base + 12 single-fault receipts; all rejected by `verifyReceipt` |

`fixtures/v2/tamper-pack/index.json` lists the twelve cases and their expected
error codes. `base-receipt.json` is a valid receipt with a genuine P0 failure
(verdict `FAIL`).

## Metrics (v1 definitions)

- **Rule admission:** each of the 23 pinned rules must be detected in `broken`
  with ≥2 instances (scan findings; probe gate rows/details/undersized counts;
  budget violations) and produce zero findings in every decoy control it names.
- **Precision / recall / control FPR:** presence-level confusion over
  `fixture × registry rule` pairs (23 rules × 6 engine controls = 138 cases).
  A rule absent from a control's planted set is a negative; any finding there
  is a false positive. `controlFindings` additionally reports the raw finding
  count on clean/unconventional/decoy controls.
- **TDR:** rejected expected-code tamper cases ÷ 12.
- **Determinism:** `jaccard(findingKeys(run A), findingKeys(run B))` for two
  full scan+probe+budget runs of `broken`; must be 1.0.
- **Scan speed:** max per-file scan milliseconds across controls (<150 ms).
- **Verify timing:** `eval-gate.mjs` measures `designproof verify` on a fresh
  clean git copy of `fixtures/v2/clean`; must be ≤20 s.

## Measured baseline (2026-12-27)

precision 1.00 · recall 1.00 · control FPR 0 · control findings 0 · TDR 12/12 ·
determinism Jaccard 1.00 · admission 23/23 · scan max 30 ms/file · verify 5.11 s.

These are fixture-level numbers for the committed controls, not a public
benchmark claim. Phase 0's `fixtures/suite.v1.json` scaffold and
`getEvalScaffoldStatus()` remain exported for backward compatibility.

## Phase 2 eval (`runPhase2Eval`, `pnpm eval:gate:phase2`)

Separate from Phase 1 eval and from the pinned 23-rule v1 receipt registry:

- Registry: `packages/receipt/registry/rules.phase2.v1.json` — **15 admitted rules**: `DP-STATE-002..006` (5), `DP-AGENT-001..008` (8), `DP-PARITY-001..002` (2). Each has ≥2 positive locators, ≥1 decoy, a tie-breaker and a dated admitted entry.
- Controls: `state-broken`/`state-clean` (state matrix), `agent-broken`/`agent-clean` (Agent-UI harness), `parity-exact`/`parity-color`/`parity-spacing` (pure parity gate), plus `motion-clean`/`motion-broken` exercised by the headed lane test, not the headless Phase 2 eval gate.
- Gate: `packages/eval/scripts/eval-phase2-gate.mjs`; baseline `fixtures/v2/eval-baseline.phase2.v1.json`. Measured 2026-12-27: admission **15/15**; state-broken instances 64/20/8/12/10 and state-clean 0 findings; agent-broken instances 2/2/2/5/4/3/4/4 and agent-clean 0 findings; parity-exact PASS 0 findings, parity-color 2 colour actions, parity-spacing 2 spacing actions.
- Honest limits: the Phase 2 registry is not merged into receipt v1; metrics are fixture-level admissions, not a public benchmark; motion certification is in the separate headed lane (`packages/probe/src/motion-headed.test.ts` under `xvfb-run -a`), not this headless gate.
