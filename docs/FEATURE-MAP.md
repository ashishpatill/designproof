# Feature map

Updated 2026-12-30. Status legend: **Shipped** (code in this checkout, tested) ·
**Local validation** (Phase 0–5 committed on `master` with fixture-scale eval gates) · **WIP** · **Planned** (in the 2.0 Plan of Record, not built) ·
**External** (requires user-provided infrastructure, not executed or claimed).

Back: [`README.md`](./README.md) (index) · [`VISION.md`](./VISION.md) · [`GOVERNANCE.md`](./GOVERNANCE.md) · [`AGENT-GUIDE.md`](./AGENT-GUIDE.md) · Tools: [`TOOLS-AND-SKILLS.md`](./TOOLS-AND-SKILLS.md) · Plans: [`plans/README.md`](./plans/README.md).

## 1. Shipped product today

| Feature | Status | Canonical docs | Code areas | Notes |
|---|---|---|---|---|
| Capture → diagnose → prove | Shipped | [`features/capture-diagnose-prove.md`](./features/capture-diagnose-prove.md) | `packages/{schema,core,taste,redesign}`, `apps/web`, `fixtures/` | 21 detector types (13 genericness tells + 8 drift); committed fixture report has 14 findings; live capture needs Playwright, offline fixture always works. |
| MCP plugin + CLI + skills | Shipped | [`features/mcp-plugin.md`](./features/mcp-plugin.md), [`TOOLS-AND-SKILLS.md`](./TOOLS-AND-SKILLS.md) | `packages/mcp`, `packages/cli`, `.cursor/mcp.json`, `.mcp.json` | 11 `designproof_*` tools; `designproof_apply` is patch text only; 19-host compatibility catalog. The plugin is the product surface, not `/studio`. |
| Cursor / Codex plugins | Shipped | [`TOOLS-AND-SKILLS.md`](./TOOLS-AND-SKILLS.md#plugins) | `.cursor-plugin/plugin.json`, `.codex-plugin/plugin.json`, `.agents/plugins/marketplace.json` | Same local stdio MCP server and 11 tools; ChatGPT web would need a hosted HTTPS MCP endpoint (not built). |
| Design dogfood loop | WIP | [`QUALITY-BAR.md`](./QUALITY-BAR.md), [`01_DESIGN_SYSTEM.md`](./01_DESIGN_SYSTEM.md) | `apps/web`, `packages/design-skills`, `/studio` | Bar: stacked images, motion, artistic, unique; continuous dogfood still open. |
| Training-data MCP sink (legacy) | WIP | [`features/training-data-mcp-sink.md`](./features/training-data-mcp-sink.md) | `packages/design-skills/src/training-data-sink.ts`, `packages/mcp/src/tool-handlers.ts` | Developer-only raw-episode writer to a local sibling repo; Phase 4 Foundry supersedes it with consent-first episodes (local). |
| Showcase / specimens | WIP | `apps/web/src/app/showcase/`, `packages/design-skills/src/templates.ts` | `apps/web`, `packages/design-skills` | In-repo `/showcase/*` specimens (Crease, Baseline, Northstar, etc.); keep labels honest. |
| Design engine & template library | Shipped | [`features/design-engine.md`](./features/design-engine.md) | `packages/design-skills/src/{templates,orchestrate,staged,render,css,css-ship,figures,sections}.ts` | 18 site kinds ↔ 18 templates, each with an authored concept; per-document CSS shipping (236–243 KB → 36–51 KB); FAQ disclosures as native `<details>`; stack decision keeps the deterministic TS→HTML pipeline. |
| Site craft / domain research / matchday | Shipped (polish parked) | `packages/design-skills`, `.cursor/rules/designproof-domain-research.mdc` | `packages/design-skills`, `apps/web/src/app/*` | Crease and Baseline shipped; domain research and craft nodes auto-execute. |
| Deploy | Shipped | [`DEPLOY.md`](./DEPLOY.md), [`DEPLOY-VULTR.md`](./DEPLOY-VULTR.md) | `apps/web/vercel.json`, `Dockerfile`, `render.yaml`, `railway.toml`, `scripts/vultr` | UI on Vercel; Playwright capture on a separate host; GitHub setup runner local-only (`DESIGNPROOF_DISABLE_REPO_SETUP=1`). |
| Auth & account (Neon Managed Auth) | Local verification (live E2E pending env) | [`features/auth-and-account.md`](./features/auth-and-account.md) | `apps/web/src/lib/{neon-auth,auth-*,account-service}.ts`, `apps/web/src/app/api/{auth,account}`, `apps/web/src/components/account`, `apps/web/middleware.ts` | Full sign-up/sign-in/verify/recover/reset/sign-out, account read/name update/password change/deletion, origin checks, no-store and mocked tests; live Neon Auth + email + DB E2E needs configured env. |
| Billing, subscriptions & paywall (Dodo Payments) | Local verification (live Dodo E2E pending env) | [`features/billing-and-paywall.md`](./features/billing-and-paywall.md) | `apps/web/src/lib/{dodo,entitlements,hosted-access}.ts`, `apps/web/src/lib/billing/**`, `apps/web/src/app/api/{billing,webhooks}/**`, `apps/web/src/components/billing/**`, `apps/web/src/app/pricing/**` | Provider-neutral adapter boundary, validated/idempotent checkout, customer portal, timing-safe deduped webhooks with grace/cancel/revoke state machine, server-enforced free/paid caps with machine codes, wired cap modal/banner/success strip/plan-aware pricing+settings; 126 mocked billing/paywall checks; live Dodo + Neon checkout/webhook/portal verification pending env. |

## 2. DesignProof 2.0 — Phase 0–5 (local validation, committed)

All phases landed locally on 2026-12-27 with fixture-scale exit gates and are committed on `master` (Git baseline 2026-12-30). **MCP catalog stays 11** throughout. Measured numbers, honest limits and
external steps live once in the [phase records](./plans/README.md) — not repeated
here.

| Phase | Scope | Key artifacts (code) | Gate | Canonical detail |
|---|---|---|---|---|
| 0 | Schema v2 + receipt/eval skeletons; BIM-203 decision (single `designproof_stage` dispatcher, catalog 11) | `@designproof/schema` v2 types, `@designproof/receipt`, `@designproof/eval` scaffolds | library-only | [record](./plans/README.md#phase-0-record-2026-12-27) |
| 1 | Proof core: contract compiler, 12-rule scanner, 3-viewport probe, variant budgeter, 23-rule receipts, CLI/hooks/CI, eval v1 | `@designproof/contract`, `@designproof/scan`, `@designproof/probe`, `@designproof/budget`, `@designproof/receipt`, `designproof` CLI, `@designproof/eval` | `pnpm eval:gate` | [record](./plans/README.md#phase-1-record-2026-12-27--proof-core) |
| 2 | Stateful assurance: state/environment matrix, 8 Agent-UI rules, headed-only motion QA, Accessibility Evidence Vault, parity beta, separate 15-rule registry | `@designproof/probe` modules, `@designproof/eval` Phase 2 | `pnpm eval:gate:phase2` | [record](./plans/README.md#phase-2-record-2026-12-27--stateful-assurance) |
| 3 | ACL v1 (RLM-R, hidden tournament, taste posterior, bounded RLM-D, traceability, episodes), Design Memory/Genome, Project Design Kit, 5 grammar packs, native theme bindings, `designproof_stage` CLI, component certification | `@designproof/memory`, `@designproof/acl`, `@designproof/kit`, `@designproof/eval` Phase 3 | `pnpm eval:gate:phase3` | [record](./plans/README.md#phase-3-record-2026-12-27--adaptive-creative-loop-v1-design-memory--genome-project-design-kit-grammar-packs--native-lanes) |
| 4 | Design Data Foundry (consent/redaction/sync/B2 adapter, dataset tiers, data card), Skill Intelligence, reward/planner/repair/RLVR builders, deterministic ablation, external GPU scripts | `@designproof/foundry`, `@designproof/eval` Phase 4, `training/` | `pnpm eval:gate:phase4` (41/41) | [`features/design-data-foundry.md`](./features/design-data-foundry.md), [record](./plans/README.md#phase-4-record-2026-12-27--design-data-foundry-skill-intelligence-first-trained-components--held-out-ablation) |
| 5 | DesignBench open suite/scoring/leaderboard/sealed holdout, Ed25519/OIDC/DSSE trusted replay, staleness/human review, badges/PR comment/local `/verify`, team/SDK scaffolding, CI templates | `@designproof/trust`, `@designproof/bench`, `@designproof/team`, `@designproof/sdk`, `@designproof/eval` Phase 5, `ci/`, `examples/rule-packs/` | `pnpm eval:gate:phase5` (65/65) | [`features/designbench.md`](./features/designbench.md), [record](./plans/README.md#phase-5-record-2026-12-27--public-designbench-signed-attestations--verification-network-ecosystemsdk) |

**External / not executed here (not claimed):** public domain + hosted leaderboard/
submission intake, hosted verify record store, hosted team/catalogue services with
IdP/DB/billing, live CI pipelines (templates only), Sigstore/OIDC network
verification, live Backblaze B2 upload + Postgres/DuckDB catalog, GPU/LLM adapter
training + human preference audit, human design studies, native simulator runs, MCP
Apps host, `designproof_stage` MCP registration.

## 3. 2.0 capability index (all rows are Phase 1–5 landed locally unless marked)

| Capability | Phase | Canonical docs / code | Status notes |
|---|---|---|---|
| Contract compiler (DESIGN.md + DTCG 2025.10 + provenance) | 1 | `@designproof/contract` | Hash-locked bundles; `mobile-native` grammar stub. |
| Static scanner (12 rules) | 1 | `@designproof/scan` | TS compiler API + PostCSS; max 30 ms/file measured. |
| Runtime probe (3 viewports) | 1 | `@designproof/probe` | Unrun gates ⇒ `SKIPPED_UNVERIFIED` → `PROVISIONAL`; dev-server rejection. |
| Cross-route variant budgeter | 1 | `@designproof/budget` | Tile sheet + silhouette + nearest-canonical diffs. |
| Rule registry + Design Proof Receipts v1 | 1 | `@designproof/receipt`, `packages/receipt/registry/rules.v1.json` | 23 pinned rules; local receipts self-attested; trusted replay hook only. |
| CLI + hooks + CI templates | 1 | `packages/cli`, `.designproof/hooks/*` templates | Exit codes 0/1/2 (+3 motion skipped); hook state outside repo; fail-closed Stop. |
| Eval v1 harness | 1 | `@designproof/eval` | Controls + tamper pack; fixture-scale metrics. |
| State/environment matrix | 2 | `@designproof/probe` `state-matrix.ts`, `DP-STATE-002..006` | 9 states × 11 environments × routes/roles; gaps ⇒ PROVISIONAL. |
| Agent-UI grammar pack | 2 | `@designproof/probe` `agent-ui.ts`, `DP-AGENT-001..008` | Clean/broken workbench fixtures. |
| Honest motion QA | 2 | `@designproof/probe` `motion-qa.ts` | Headed DPR-2 production only; headless/dev exit 3; lab INP proxy only. |
| Accessibility Evidence Vault | 2 | `@designproof/probe` `a11y-evidence.ts` | Runtime gates + supplementary axe-core; hashed JSON/HTML/PDF; manual checklist; not legal certification. |
| Mockup/Figma parity beta | 2 | `@designproof/probe` `parity.ts`, `DP-PARITY-001..002` | Deterministic 4-input CV/DOM heuristic; documented limits. |
| Design Genome + Design Memory | 3 | `@designproof/memory` | Append-only hash-chained ledger, brand DNA, anti-rut, house-tell check, consent-gated profile bridge. |
| Adaptive Creative Loop v1 + Project Design Kit | 3 | `@designproof/acl`, `@designproof/kit` | RLM-R, hidden tournament, taste posterior (advisory), bounded RLM-D, traceability, immutable episodes, `verifyKit`; generated kits emit `CLAUDE.md`, `llms.txt`, `docs/README.md`, `docs/manifest.json` and verify the required agent-doc set; repo docs gate `pnpm docs:check`; full loop is library + CLI/eval (no `plan`/`build-loop` verb). |
| Grammar packs, native lanes, content/license integrity | 3 | `@designproof/acl` | 5 packs + `custom:`; React Native/Flutter/SwiftUI/Compose theme bindings; no native codegen or simulator runs on Linux. |
| Staged authoring receipts | 3 | `@designproof/acl` `dispatchStage`, CLI `designproof stage` | Single `designproof_stage` dispatcher; CLI-only, not registered in MCP. |
| Component certification | 3 | `@designproof/acl` `certifyComponent`/`certifyCatalogue` | Local self-attested scorecards; catalogue UI/hook planned. |
| Skill Intelligence + L0–L4 self-improvement | 3–4 | `@designproof/foundry/skills`, CLI `designproof skill` | License/security/copy gates, Skill Trials, human approval + rollback; L3 model training external GPU; L4 meta-loop planned. |
| Design Data Foundry (B2) | 4 | `@designproof/foundry`, `training/` | Consent/redaction-gated sync, B2 S3 adapter (unit-tested, **no live upload**), tiers/splits/data card, reward/planner/repair/RLVR datasets, deterministic ablation; Postgres/DuckDB catalog planned. |
| Public DesignBench + attestation network | 5 | `@designproof/bench`, `@designproof/trust`, local `/verify` routes | Open suite/scoring/leaderboard/State-of-UI, Ed25519/OIDC/DSSE protocol, staleness, badges/PR comment/verify page; public hosting **external**. |
| Team/cloud scaffolding + rule-pack SDK | 5 | `@designproof/team`, `@designproof/sdk` | Sync protocol, RBAC/SSO config, metering, audit, flags, loopback API stub; data-only signed rule packs + loader; hosted service/registry **external**. |
| Epistemic UI separation (Studio) | Planned | `apps/web`, `packages/taste` | Receipt tiers land in schema/protocol; Studio UI separation not built. |
| MCP exposure of 2.0 capabilities | Planned | `packages/mcp` | Only `designproof_proof_verify` optional `receipt: true` landed; catalog stays 11; `designproof_stage` unregistered (BIM-203). |

## Parked / sequencing notes

- Never publish benchmark numbers, scores or dataset claims that have not been
  measured; fixture-scale evidence is labelled as such.
- Gate enforcement follows calibration (warn before block) so low-precision rules
  never push users to disable the gate.
- MCP catalog changes require schema + `registered-tools.ts` + drift tests + docs in
  one pass.
