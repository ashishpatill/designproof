# Capture → diagnose → prove

Back: [`../FEATURE-MAP.md`](../FEATURE-MAP.md) · Entry: [`../AGENT-GUIDE.md`](../AGENT-GUIDE.md)

## Goal

Ashish pastes a live URL (or GitHub repo, or the offline fixture). DesignProof captures **rendered** UI, names tells + drift with evidence, takes art-direction, drafts a patch, and proves it in a disposable checkout. The report serves that loop — it is not a dashboard product.

## Done

- M1–M10 sprint MVP and Phases 1–6 (scenario matrix, auth `storageState` harness).
- 21 detector types in the registry (13 genericness tells + 8 consistency-drift); committed generic fixture report currently has 14 findings; taste with Gemini (optional) + deterministic fallback.
- DesignProof report + before/after seam with contrast floor; voice/text direction.
- Offline fixture: `fixtures/generic-app` + `fixtures/reports/designproof-report.json`.
- Proof verify / revert (MCP + `/api/proof/*`). Live capture needs Playwright Chromium (`GET /api/health/capture`).

## Remaining

None on this loop’s DoD. Do not reopen Phases 1–6 unless a detector or proof path regresses. Leftover PLAN.md items (motion runtimes, Phase 9 polish) are **not** this feature — see PROJECT-STATUS.

## How to verify

```bash
pnpm test
pnpm -F @designproof/schema build
pnpm -F @designproof/web typecheck
# live smoke (web :3000, fixture :3001): POST /api/diagnose {"url":"http://localhost:3001"}
# expect meta.live=true and detector findings; else fixture fallback with meta.live=false (committed fixture has 14 findings)
```

## Skills to load first

`designproof-schema-contracts` · `designproof-capture-fingerprint` · `designproof-detector-authoring` · `designproof-taste-verdicts` · `designproof-redesign-diff` · `designproof-report-ui` · `designproof-proof-verify` · `designproof-demo-fixture`

MCP: `designproof_diagnose`, `designproof_redesign`, `designproof_apply`, `designproof_proof_verify`.

## Related

[`GOVERNANCE.md`](../GOVERNANCE.md) · [`QUALITY-BAR.md`](../QUALITY-BAR.md) · [`01_DESIGN_SYSTEM.md`](../01_DESIGN_SYSTEM.md)

## DesignProof 2.0 extension (Phases 1–2 landed locally)

This loop remains the shipped core. Under the [DesignProof 2.0 Plan of Record](../plans/README.md), it becomes a full-pipeline verifier exposed via `designproof verify` and hooks/CI (fixture-scale eval gates passed; [phase records](../plans/README.md)):
- Contract compiler + static scan before runtime capture (`packages/contract`, `packages/scan`).
- Probe, variant budgets and epistemically separated receipts (`packages/probe`, `packages/budget`, `packages/receipt`).
- Verifiable results replace "improvement by score alone": taste critiques are advisory while proof gates decide `PASS` / `FAIL` / `PROVISIONAL`.
