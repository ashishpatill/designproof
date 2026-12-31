# Tools and skills (this repo)

Honest registry of what **DesignProof** ships. Do not invent MCP servers, plugins, or skills that are not listed here.

Back: [`GOVERNANCE.md`](./GOVERNANCE.md) · [`AGENT-GUIDE.md`](./AGENT-GUIDE.md) · Map: [`FEATURE-MAP.md`](./FEATURE-MAP.md)

---

## Cursor skills

Load: read `.cursor/skills/<name>/SKILL.md` (many have a twin under `agent-skills/web-design/` — same workflow, engine-facing copy).

### Engine loop

| Skill | When |
|---|---|
| `designproof-schema-contracts` | Zod first at package/API/MCP boundaries |
| `designproof-capture-fingerprint` | Playwright capture + fingerprint |
| `designproof-detector-authoring` | Genericness / drift detectors in `packages/core` |
| `designproof-taste-verdicts` | Taste + voice direction |
| `designproof-redesign-diff` | Reconciliation + diffs |
| `designproof-report-ui` | DesignProof report + API routes |
| `designproof-proof-verify` | Disposable checkout prove |
| `designproof-mcp-tools` | `packages/mcp`, catalog, install-info |
| `designproof-github-setup` | Clone / install / run localhost (local only) |
| `designproof-demo-fixture` | Generic-app fixture + offline report |
| `designproof-demo-script` | Demo + compliance |
| `designproof-deploy` | Vercel / Docker / capture host |
| `designproof-dogfood-audit` | Zero tells on `apps/web`; `pnpm eye:shell` |
| `designproof-taste` | Subject-first art direction (inventory → idea → small DesignProof-owned shortlist) before designFromFeatures/redesign |
| `designproof-taste-loop` | Subject-first direction + imagery loop; hands off to measurement |
| `designproof-anti-slop` | Registry, frame tells, bounded screenshot critique (≤3 rounds, ≤3 fixes) driving `designproof_proof_verify` |
| `designproof-diagram` | Hand-drawn inline SVG+HTML figures (flow / before-after / layer stack / timeline) for concept cards, dossiers, DesignProof report — craft skill, not MCP |

### Site craft (auto-graph)

| Skill | When |
|---|---|
| `premium-content-custom-web` | Any new site / redesign — routes the craft graph |
| `website-domain-research` | **Auto** before pixels: LoadPrior → gap → walkthrough → IA → variant-lens → emit-training |
| `load-prior-domain`, `requirement-gap-diff`, `multipage-walkthrough`, `ia-shell-synthesis`, `category-gap-audit`, `variant-lens`, `emit-training-episode` | Research graph nodes — execute, do not skip |
| `sport-matchday-web`, `sport-site-research`, `sport-vernacular-craft` | Cricket / football / hockey / tennis / live scores |
| `responsive-performance` | **Always-on** after photography under `apps/web/public/**` (`pnpm media:site`, `SiteImg`) |
| `agency-quality-site`, `agency-run-learn` | Phased `agency:run` (learn is developer-only) |
| `designproof-recursive-improve`, `designproof-template-craft` | Champion/challenger uniqueness; measured corridors |
| `product-proof-stage`, `conversion-landing-craft`, `pricing-decision-craft` | SaaS proof / landing / pricing |
| `scroll-reveal-once`, `motion-stack-craft`, `paper-technical-frame`, `gates-until-verified`, `ambient-atmosphere-craft`, `glass-shell-craft`, `signal-beam-craft`, `scroll-narrative-craft`, `editorial-chapter-craft`, `operational-governance-craft`, `surface-recipe-map`, `design-research-loop` | Craft nodes `routeSkills` may return — execute listed nodes |

### Session / ship

| Skill | When |
|---|---|
| `designproof-user-session-learn` | End-user localStorage profile |
| `ship-loop` | Open PR → local green → semantic commits → push. **Local gates only** (no Actions). |

---

## External design & motion skills (shortlist)

Not shipped as DesignProof MCP tools and **not vendored** from external skill repos. Ashish rule (2026-10-24): learn patterns from external shortlists, then create or enhance DesignProof-owned skills/gates. Updated roadmap authority: [`plans/README.md`](./plans/README.md) (see also planned **Skill Intelligence + Skill Trials** in the [2.0 addendum §2.6](./plans/2026-12-27-designproof-2.0-addendum-adaptive-creative-loop-and-data-foundry.md)). Do not invent catalog entries here until a DesignProof-native skill is actually built in-repo.

---

## DesignProof 2.0 — commands, packages and tools (Phases 0–5 landed locally; hosted/external pieces user-provided)

Source: [`plans/`](./plans/README.md). The live 11-tool catalog above is unchanged.

All phases landed locally on 2026-12-27 with fixture-scale gates; **MCP catalog stays 11** (see [`VISION.md`](./VISION.md#8-current-state--what-is-shipped-vs-validated-vs-planned-vs-external) and [`plans/README.md`](./plans/README.md) for records, measured evidence and external steps). The live 11-tool catalog above is unchanged.

| Area | Interface (2.0) | Status |
|---|---|---|
| Phase 0 foundations | `@designproof/schema` v2 types (epistemic tiers, Receipt v1, RequirementGraph, DesignEpisode, DesignKit, TastePreference, Grammar/DesignContract, EvalSuiteManifest); `@designproof/receipt` JCS + registry pin; `@designproof/eval` manifest + metric formulas | **Landed (Phase 0)** — later extended by Phase 1 |
| Contract compiler | `@designproof/contract`: `DESIGN.md` parser + provenance, DTCG 2025.10 validator, Google `design.md` import/export, `CONTRACT_*` undeclared-usage checks, hash-locked `contract.lock.json` + `bundle.<grammar>.json` for dashboard/marketing/editorial/agent-ui (`mobile-native` stub) | **Landed (Phase 1)** |
| Static scanner | `@designproof/scan`: 12 rules (`DP-COLOR-001`, `DP-TOKEN-001..003`, `DP-SCALE-001..002`, `DP-MOTION-001..002`, `DP-LAYOUT-001`, `DP-STATE-001`, `DP-COPY-001`, `DP-SLOP-001`) with rule id/severity/evidence/remediation; TS compiler API + PostCSS; measured max 30 ms/file | **Landed (Phase 1)** |
| Runtime probe | `@designproof/probe`: Playwright + CDP at 360×800 / 768×1024 / 1280×800; dev-server rejection, network isolation, composited-pixel contrast (zlib PNG codec), overflow, overlap, clipping, 44px targets, AX names, painted focus delta, concentric radii, popover origin, OKLCH ceiling; unrun ⇒ `SKIPPED_UNVERIFIED`/PROVISIONAL | **Landed (Phase 1)** |
| Variant budgeter | `@designproof/budget`: route discovery, state-stripped control clustering, per-role budgets, nearest-canonical prop diffs, Variant Tile Sheet PNG + B&W silhouette | **Landed (Phase 1)** |
| Receipts | `@designproof/receipt`: 23 admitted rules pinned in `registry/rules.v1.json`; RFC 8785 JCS; hardened meta-validator; local receipts **self-attested local**; trusted CI/OIDC replay hook requires an external signature verifier — no signing infrastructure ships | **Landed (Phase 1)**; trusted signing/CI replay infrastructure **planned** |
| CLI | Binary `designproof`. Shipped verbs: `init`, `compile`, `scan`, `probe`, `budget`, `verify`, `verify-receipt`, `hook post-tool-use`, `hook stop` (Phase 1); `state`, `agent-ui`, `motion`, `a11y`, `parity` (Phase 2); `stage`, `kit`, `memory`, `episode` (Phase 3); `data record\|consent\|revoke\|status\|delete\|sync\|build\|train\|ablate\|verify-b2` and `skill ingest\|status\|trial\|approve\|promote\|rollback` (Phase 4); `bench verify-suite\|run\|score\|leaderboard\|state-report\|holdout-seal\|holdout-unseal`, `trust keygen\|sign-receipt\|verify-trusted\|badge\|comment\|verify-page\|staleness\|review\|oidc-claims`, `team sync\|op\|rbac\|meter\|audit\|audit-verify\|flags\|serve`, `pack validate\|sign\|verify\|evaluate\|register\|lock\|verify-lock` (Phase 5). Exit codes: 0 PASS/PROVISIONAL, 1 tool/integrity error, 2 FAIL, 3 motion `SKIPPED_UNVERIFIED`. | **Proof-core + Phase 2–5 verbs landed**; `data sync` refuses to fake uploads when B2 env vars are absent (`--local-store <dir>` exercises the fixture bucket); holdout passphrase is env-var only; MCP stays 11 |
| MCP | `designproof_proof_verify` accepts optional `receipt: true` and attaches a self-attested v1 receipt without changing legacy fields. Separate `designproof_contract`, `designproof_verify`, `designproof_memory` tools not added; staged flow via single `designproof_stage` dispatcher (BIM-203) not registered; Phase 2 reports are CLI artifacts, no new MCP tool | **Optional receipt flag landed (Phase 1)**; catalog stays **11**; Phase 2 MCP exposure and stage dispatcher **planned** |
| Hooks & CI | `designproof init` writes `.designproof/hooks/post-tool-use.mjs` (PostToolUse fast P0 scan, stderr line hints, exit 2), `.designproof/hooks/stop.mjs` (fail-closed Stop, max 3 retries, state in `~/.designproof/hook-state` or `DESIGNPROOF_HOOK_STATE_DIR` — outside the repo), `.designproof/hooks/pre-commit`, GitHub Actions and GitLab CI templates (fast headless PR lane + nightly `xvfb-run` headed motion lane) | **Landed (Phase 1 + Phase 2 template update)** |
| Eval v1 | `@designproof/eval`: broken / clean / unconventional / state-decoy / tamper-pack controls, 23-rule admission, tamper pack, determinism rerun, baseline `fixtures/v2/eval-baseline.v1.json`, `pnpm eval:gate`. Measured: precision 1.00, recall 1.00, control FPR 0, TDR 12/12, Jaccard 1.00, verify 5.11 s | **Landed (Phase 1)** — metrics are fixture × rule presence with instance-count admission |
| State/environment matrix | `@designproof/probe` `runStateMatrix` + CLI `designproof state`: routes × roles × 9 states × 11 environments, 800 ms mocked API latency + empty/error responses, honest coverage map; rules `DP-STATE-002..006` (P1) | **Landed (Phase 2)** |
| Agent-UI grammar pack | `@designproof/probe` `runAgentUiHarness` + CLI `designproof agent-ui`: 8 rules `DP-AGENT-001..008` (streaming stability, scroll escape, Stop ≤300 ms, approval gate, tool traces, citations, inline diff a11y, composer ergonomics); clean + broken fixtures | **Landed (Phase 2)** |
| Honest motion QA | `@designproof/probe` `runMotionQa` + CLI `designproof motion`: headed Chromium DPR-2 production-only; rAF p50/p95/max, CDP `Tracing` `RunTask` long tasks >50 ms, click-to-next-paint lab INP proxy, reduced-motion; headless/dev/display-less ⇒ `SKIPPED_UNVERIFIED` (exit 3), never PASS; nightly xvfb CI lane | **Landed (Phase 2)** — lab INP proxy is not field CrUX INP; missing CDP trace ⇒ long-task gate `SKIPPED_UNVERIFIED` |
| Accessibility Evidence Vault | `@designproof/probe` `runAccessibilityEvidencePack` + CLI `designproof a11y`: composited contrast, focus visibility, accessible names, target size, 320px reflow + 200% zoom, keyboard trap, reduced motion, lang/title; `axe-core` 4.14.1 supplementary only (`replacesRenderedChecks: false`); 24-item manual checklist; dated hashed JSON/HTML/PDF evidence pack; VPAT/ACR draft mapped to EAA 2019/882, ADA Title II 28 CFR Part 35, EN 301 549 V3.2.1; explicit not-legal-certification disclaimer | **Landed (Phase 2)** — engineering evidence only; manual review remains pending (pack stays PROVISIONAL) |
| Mockup / Figma parity beta | `@designproof/probe` `evaluateParity` + CLI `designproof parity`: 4-input gate (goal PNG, live PNG, computed CSS, supplied region geometry); rules `DP-PARITY-001` (colour >24 RGB), `DP-PARITY-002` (spacing/geometry >1 px); property-level actions; fixtures exact/colour/spacing; optional local Figma token map (no network) | **Landed (Phase 2 beta)** — deterministic CV/DOM heuristics; no OmniParser/OCR/typography/auto-segmentation; accuracy limits documented |
| Phase 2 eval | `@designproof/eval` `runPhase2Eval`: separate registry `rules.phase2.v1.json` (15 admitted rules: 5 state + 8 agent + 2 parity), baseline `fixtures/v2/eval-baseline.phase2.v1.json`, `pnpm eval:gate:phase2`. Measured admission 15/15; state-clean/agent-clean/parity-exact 0 findings | **Landed (Phase 2)** — separate from pinned Phase 1 23-rule registry |
| Design Memory & Genome | `@designproof/memory`: append-only hash-chained ledger (`decision`/`exception`/`swap`/`build`/`taste`/`house_tell`), brand-DNA extraction from computed CSS/DOM/DTCG/assets (screenshots verify only), anti-rut dealer (top-two habits + recent silhouettes/fonts/hues, seeded), house-tell self-check, `UserDesignProfile` localStorage bridge, consent-gated sync hooks with redaction | **Landed (Phase 3)** — local-first; no remote sync transport ships |
| ACL v1 (RLM-R + hidden tournament + taste + RLM-D + traceability + episodes) | `@designproof/acl`: `requirements.graph.json` (source tags, ≤3 option questions/turn ending in "Decide for me", invented-fact detection, bounded repo-context streaming); 5–7 anti-rut theses → deterministic prechecks → 2–3 finalists as structured shards (all candidates/critiques logged); taste checkpoint/posterior (advisory only, decay, `canOverrideP0: false`); bounded RLM-D (depth 1 default / max 2, node/token/time/cost stops, scoped briefs, repair, root drift resolution); requirement-to-pixel traceability + gate; immutable local episode outbox (11-section completeness) | **Landed (Phase 3)** — CLI `episode` records/verifies; full loop is library + eval-driven (no `plan`/`build-loop` verb yet) |
| Grammar packs, native lanes & content integrity | `@designproof/acl`: data-driven `dashboard`/`marketing`/`editorial`/`agent-ui`/`mobile-native` packs + `custom:` extension points; task-scoped hash-locked playbooks (hard context budget, exception expiry); React Native first, then Flutter/SwiftUI/Compose theme bindings from the same contract bundle (`enforceSameContract`, honest capability detection — SwiftUI macOS-only, no Linux simulator claim); content rules (placeholders, fake KPIs, unverifiable claims) + asset license ledger | **Landed (Phase 3)** — theme bindings + platform packs snapshot-tested; no native component codegen or device runs on this host |
| Staged authoring receipts | `@designproof/acl` `dispatchStage` / CLI `designproof stage`: single `designproof_stage` dispatcher over the 8 existing staged primitives with per-stage self-attested receipts; swap-test, motion-review, budget, traceability and accessibility gates (unrun required gate ⇒ `PROVISIONAL`, FAIL ⇒ no advance) | **Landed (Phase 3 CLI-only)** — `designproof_stage` not registered in MCP (catalog stays 11) |
| Component certification | `@designproof/acl` `certifyComponent`/`certifyCatalogue`: required states, declared tokens, PASS receipts and exception validity ⇒ `certified`/`provisional`/`rejected` scorecard | **Landed (Phase 3)** — local self-attested; catalogue UI/commit hook planned |
| Phase 3 eval | `@designproof/eval` `runPhase3Eval`: held-out briefs `fixtures/v2/briefs/*.json`, baseline `fixtures/v2/eval-baseline.phase3.v1.json`, `pnpm eval:gate:phase3`. Measured: 3/3 briefs, min finalist distance 0.639, coverage 1.00, ACL turns 9 vs control 13, episode completeness 1.00, 3/3 kits verified, native bindings identical, simulated pilot acceptance 1.00 vs 0.333 with 0 gate regressions | **Landed (Phase 3)** — deterministic synthetic fixtures; pilot is simulated, not a human study |
| Epistemic UI separation | Studio UI shows taste advisory and never blends it into proof gates | **Planned** (schema tiers + receipt caps landed Phase 0/1) |
| Project Design Kit | `@designproof/kit` + CLI `designproof kit`: generates `INSTRUCTIONS.md`, `DESIGN.md`, `AGENTS.md`, `RULES.md`, `CLAUDE.md`, `llms.txt`, `docs/README.md`, `docs/manifest.json`, `docs/design/books/*.md`, `.designproof/skills/<name>/SKILL.md`, `designproof.skillgraph.json`, `designproof.contract.json` + lock + bundles, `design-tokens.json`, `requirements.graph.json`, `designproof.kit.json`; `verifyKit` requires the agent-doc set, validates `docs/manifest.json` and fails on copied token literals, lock drift, tamper or unlisted files; sample fixture `fixtures/v2/project-kit-sample/`; refuses DesignProof root | **Landed (Phase 3)** — target-project kits only; distinct from this repo's own root docs |
| Skill Intelligence | `@designproof/foundry` skills + CLI `designproof skill`: permissive-license gate (MIT/Apache-2.0/BSD/ISC/CC), prompt-injection/shell/secret scan with declared no-network/no-exec/no-filesystem sandbox, `rawBodyStored: false`, node mapping + DesignProof-native re-expression (copy-overlap gate), Skill Trials against DesignBench brief fixtures with regression detection, human approval + versioned rollback metadata | **Landed (Phase 4)** — synthetic fixture sources only; no third-party repos fetched or vendored; live OSS index still external |
| Data Foundry | `@designproof/foundry` + CLI `designproof data`: `DesignEpisodeV1` outbox (refuses git worktree), consent ledger, `REDACT-*` redaction, consent+redaction-gated sync (`--local-store` or B2 env), tombstones + deletion propagation, resumable retries; B2 S3-compatible adapter (SigV4/Object Lock/SSE); Bronze/Silver/Gold/Holdout dataset builder (dedupe, project leakage split, license ledger, diversity, data card, SHA-256 manifest, curated publish); reward model + planner/repair SFT + RLVR datasets | **Landed (Phase 4)** — local fixture dataset `trainbench-v1@1.0.0`; **no live B2 upload** (credentials absent; `verify-b2`/sync env setup documented in [`features/design-data-foundry.md`](./features/design-data-foundry.md)); Postgres/Neon + DuckDB/Parquet catalog still planned |
| Training recipes (external GPU) | `training/scripts/{train_critic,train_sft,train_rlvr,eval_holdout,run_ablation}.py`, `training/scripts/verify_rlvr_reward.mjs`, `training/configs/*_lora.json`, `training/requirements.txt` | **Scripts + configs landed (Phase 4)** — syntax checked; stdlib `--validate-data` passes locally; **no GPU/LLM training executed** (no CUDA/torch/transformers/peft on host); external GPU execution + human preference audit remain |
| Phase 4 eval + deterministic ablation | `@designproof/eval` `runPhase4Eval` (`fixtures/v2/eval-baseline.phase4.v1.json`, `pnpm eval:gate:phase4`, 41/41 checks) + `packages/foundry/src/ablation.ts` (`linear-softmax-policy-head-v1`: proof-pass base 0.00 / generic 0.00 / DesignProof 1.00 on 10 holdout cases, matched rows 11/11, planted leakage rejected) | **Landed (Phase 4)** — deterministic linear policy head over synthetic fixtures, not an LLM result and not a human study (simulated preference rubric); holdout projects never trained on |


### Phase 5 packages (landed locally)

| Area | Interface (2.0) | Status |
|---|---|---|
| DesignBench (open suite, scoring, leaderboard) | `@designproof/bench` + CLI `designproof bench`: open suite manifest with per-fixture tree hashes, scoring v1 (precision/recall/controlFpr/tamperTdr/determinism/integrity gates), receipts + reports, deterministic leaderboard, State of AI-Built UI generator, AES-256-GCM sealed private holdout | **Landed locally (Phase 5)** — fixtures `fixtures/v2/bench/`; reference report trusted via offline Ed25519/OIDC; public leaderboard/report site + submission intake require user infrastructure |
| Trusted proof network | `@designproof/trust` + CLI `designproof trust`: Ed25519 replay signing, OIDC claim builder, policy verification (clean checkout/commit/issuer/key/age), DSSE + external keyless hook contract, staleness, human review validation, badge SVG, PR comment renderer, verify-page data | **Landed locally (Phase 5)** — local `/verify/[id]` page + JSON + badge route; CI templates only; Sigstore/network verification and public domain are user infrastructure |
| Team / cloud scaffolding | `@designproof/team` + CLI `designproof team`: memory sync protocol, default-deny RBAC/SSO config, idempotent metering + plan quotas, audit archive chain manifests, default-off feature flags, loopback-only bearer API stub | **Landed locally (Phase 5)** — no hosted service, DB, IdP or billing |
| Rule-pack SDK | `@designproof/sdk` + CLI `designproof pack`: data-only `XP-*` rule packs, declarative predicate DSL with depth/node caps, Ed25519 pack sign/verify, locks, evaluation + admission, local registry, secure loader | **Landed locally (Phase 5)** — example in `examples/rule-packs/accent-pack/`; hosted pack registry not built |

---

## MCP servers / connectors

**In this repo** (`.cursor/mcp.json`):

| Server | How | Tools |
|---|---|---|
| `designproof` | `pnpm -F @designproof/mcp start` or `designproof mcp install cursor --project` | Eleven: `designproof_capture`, `designproof_diagnose`, `designproof_redesign`, `designproof_apply`, `designproof_capture_matrix`, `designproof_proof_verify`, `designproof_proof_revert`, `designproof_design_from_features`, `designproof_voice`, `designproof_install_info`, `designproof_resolve_intent` |

> **Planned, not built: staged design tools.** Today `designproof_design_from_features` builds a whole site design in one call. The [DesignProof redesign plan](https://linear.app/bimlabz/document/designproof-redesign-plan-concept-first-step-by-step-design-7f1f65ec2bc3) originally proposed replacing it with one MCP (Model Context Protocol) tool for each of the eight reviewed design stages (brief, concepts, mood board, art direction, imagery, one key screen, section by section, and refinement), plus a review tool. **BIM-203 decided in Phase 0 (2026-12-27, recorded in [`plans/README.md`](./plans/README.md#phase-0-record-2026-12-27)):** keep one `designproof_stage` dispatcher tool with a per-stage receipt instead of the 19-tool split; the 8-stage order in `packages/design-skills/src/staged.ts` is unchanged, a stage can't run until the one before it is approved, and rejecting a stage reruns only that stage. None of this exists in the MCP catalog yet: `designproof_stage` is **not registered**, colour tokens are unchanged, and the **eleven tools listed here are the real catalog** until schema + `registered-tools.ts` + drift tests + docs land together.

`designproof_apply` returns patch text only. Catalog must match `@designproof/schema` `MCP_TOOL_NAMES`.

There is **no public MCP host**. `/api/setup/*` and share links are web-only (not MCP).

Cloud Agent sessions may show other namespaces (GitHub, Figma, …). Those are **environment** connectors, not DesignProof product. Do not document them as DesignProof features.

---

## Plugins

Plugin packages ship in this repo (Ashish asked, 2026-11-09). Both hosts read one MCP declaration, `.mcp.json` at the repo root, which launches the same server as `.cursor/mcp.json` (`pnpm -F @designproof/mcp start`, eleven `designproof_*` tools). Skills come from `.cursor/skills/`; nothing is vendored twice.

| Package | Files | How it installs |
|---|---|---|
| Cursor plugin | `.cursor-plugin/plugin.json` + `.mcp.json` | Add this repo as a Cursor marketplace (Dashboard → Plugins & MCPs → Add Marketplace → Import from Repo), or copy the checkout to `~/.cursor/plugins/local/designproof` and reload Cursor |
| Codex plugin (the package format ChatGPT and Codex share) | `.codex-plugin/plugin.json` + `.mcp.json`, repo marketplace at `.agents/plugins/marketplace.json` | `codex plugin marketplace add ashishpatill/designproof`, then `codex plugin add designproof@designproof`. Verified with the Codex CLI: installs enabled, and the `designproof` server shows in `codex mcp list` |
| Grokbot (grok-kit harness in Cursor) | Wiring lives in **grok-kit**, not here: its `docs/mcp-snippets/designproof.json` carries the same server entry | `grok-kit apply --write-mcp` merges the snippet into a project's `.cursor/mcp.json` when DesignProof is recommended. The Cursor plugin above also works |
| ChatGPT (chat surfaces) | Same package as Codex, different runtime rule | **Not yet.** ChatGPT cannot run a local stdio server; it needs the designproof server hosted at a public HTTPS MCP endpoint. That hosted endpoint is a later step — today the package targets Codex (desktop + CLI) and Cursor |


---

## Rules (always-on)

`.cursor/rules/*.mdc` — glob-attached or `alwaysApply`. Standing ones:

| Rule | Point |
|---|---|
| `designproof-mission` | Ashish loop; deterministic core; never auto-apply |
| `designproof-docs-authority` | `INSTRUCTIONS.md` / `RULES.md` / `AGENTS.md` / `docs/plans/` (2.0 Plan of Record) / code schemas win |
| `designproof-local-ci-only` | Never gate on GitHub Actions |
| `designproof-local-dev-server` | Stop existing `:3000` / `:3001` before `pnpm dev` |
| `designproof-domain-research`, `designproof-site-build-autoload` | Execute research + craft + `pnpm media:site` |
| `designproof-plumbing-reference` | Anonymised peer patterns only; never name the peer |

Others (`designproof-ui-design`, `designproof-core-engine`, `designproof-mcp-api`, …) attach by file glob.

---

## Subagents and hooks

- **Subagents:** `.cursor/agents/` — `orchestrator`, `core-engineer`, `taste-engineer`, `redesign-engineer`, `mcp-engineer`, `ui-builder`, `ux-copywriter`, `fixture-smith`, `deploy-engineer`, `demo-director`, `dogfood-auditor`. Roster and pins: [`AGENTS.md`](./AGENT-GUIDE.md#3-subagent-roles-and-recommended-model-pins).
- **Hooks:** `.cursor/hooks.json` — session context + after-edit token lint on web files.

---

## Model pins (when you choose)

Composer 2.5 — orchestrate / UI / MCP. Opus 4.8 — schema / detectors / taste. GPT 5.5 — user copy / demo. Full table: [`AGENTS.md`](./AGENT-GUIDE.md#3-subagent-roles-and-recommended-model-pins).
