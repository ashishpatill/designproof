# DesignProof — Agent Orchestration Guide (tracked)

Updated 2026-12-30 for the agent-first documentation system (see [`AGENT-DOCS-STANDARD.md`](./AGENT-DOCS-STANDARD.md)). Root `AGENTS.md`, `CLAUDE.md`, `INSTRUCTIONS.md`, `RULES.md` and `DESIGN.md` on maintainer machines are gitignored local mirrors; this file and [`GOVERNANCE.md`](./GOVERNANCE.md) are the tracked references for any agent working from a fresh clone.

See also [`../llms.txt`](../llms.txt) (concise agent entry index), [`./manifest.json`](./manifest.json) (canonical doc inventory), [`VISION.md`](./VISION.md) (product vision, users, thesis, goals), [`GOVERNANCE.md`](./GOVERNANCE.md) (standing rules and DoD) and [`plans/README.md`](./plans/README.md) (2.0 Plan of Record).

---

## 1. Product identity and what ships today

**DesignProof** (`designproof.site`; internal scope `@designproof/*`) is the coding-agent plugin (MCP + CLI + skills) for intentional site and app design. Agents write code; DesignProof observes rendered UI, names genericness tells and consistency drift, takes art direction, drafts patches and proves them. Humans approve — `designproof_apply` never writes files.

- **Shipped MCP tools (11):** `designproof_capture`, `designproof_diagnose`, `designproof_redesign`, `designproof_apply`, `designproof_capture_matrix`, `designproof_proof_verify`, `designproof_proof_revert`, `designproof_design_from_features`, `designproof_voice`, `designproof_install_info`, `designproof_resolve_intent`. Authority: `MCP_TOOL_NAMES` in `packages/schema/src/install-info.ts` and `REGISTERED_MCP_TOOLS` in `packages/mcp/src/registered-tools.ts`.
- **Shipped detectors (21 types):** 13 genericness tells (`packages/core/src/detectors/tells-registry.ts`, including proof-gate bans `TitleOnFoldTell` and `MobileFirstScreenTell`) + 8 consistency-drift detectors (`DriftDetector` in `packages/schema/src/index.ts`). Committed generic fixture report has **14 findings** (a subset).
- **DesignProof 2.0 — locally validated and committed on `master` (2026-12-30 baseline):** Phases 0–5 landed with fixture-scale eval gates (`pnpm eval:gate`, `eval:gate:phase2`, `eval:gate:phase3`, `eval:gate:phase4`, `eval:gate:phase5`).
  - **Phase 0:** additive `@designproof/schema` v2 types, `@designproof/receipt`/`@designproof/eval` skeletons, BIM-203 decision (single `designproof_stage` dispatcher with per-stage receipts; catalog stays 11).
  - **Phase 1 proof core:** `@designproof/contract`, `@designproof/scan` (12 rules), `@designproof/probe` (3-viewport gates), `@designproof/budget`, hardened `@designproof/receipt` (23 pinned rules, self-attested local receipts, trusted-replay hook only), `designproof` CLI + hooks/CI templates, `@designproof/eval` v1; `designproof_proof_verify` accepts optional `receipt: true`.
  - **Phase 2 stateful assurance:** state/environment matrix, 8 Agent-UI rules, headed-only motion QA, Accessibility Evidence Vault, mockup parity beta, separate 15-rule registry.
  - **Phase 3 ACL, memory, kit:** `@designproof/memory`, `@designproof/acl` (RLM-R, hidden tournament, taste posterior, bounded RLM-D, traceability, episodes), `@designproof/kit` (Project Design Kit), 5 grammar packs, contract-locked native theme bindings, `designproof_stage` CLI, component certification.
  - **Phase 4 Foundry:** `@designproof/foundry` (consent/redaction/B2 adapter/datasets, Skill Intelligence, reward/planner/repair/RLVR builders, deterministic ablation), external GPU scripts in `training/`.
  - **Phase 5 DesignBench + trust + ecosystem:** `@designproof/trust`, `@designproof/bench`, `@designproof/team`, `@designproof/sdk`, local `/verify` routes, CI templates in `ci/`, example rule pack.
  - **Honest limits:** no hosted domain/leaderboard/verify/team services, no live CI or Sigstore network verification, no live B2 upload, no GPU training or human studies, no native simulator runs, MCP catalog stays 11 (`designproof_stage` is CLI-only). Full records and open items: [`plans/README.md`](./plans/README.md).
## 2. Monorepo package map

**Today (code in this checkout):**
```text
packages/schema         # @designproof/schema — Zod contracts (edit & build FIRST); v2 additive types landed in Phase 0
packages/core           # @designproof/core — Playwright capture, fingerprint, detectors, proof-verify (ZERO LLM)
packages/taste          # @designproof/taste — Gemini (optional) + deterministic taste verdicts, voice parser, critique loop
packages/redesign       # @designproof/redesign — deterministic reconciliation, contrast solver, patches (ZERO LLM)
packages/design-skills  # @designproof/design-skills — craft engine, templates, staged.ts, training sink
packages/receipt        # @designproof/receipt — hardened Phase 1: JCS, 23-rule pinned registry, receipt seal/verify, trusted-replay hook (local receipts self-attested only)
packages/eval           # @designproof/eval — Phase 1 eval v1 + Phase 2 state/agent/parity eval harness, baselines, gate scripts
packages/contract       # @designproof/contract — Phase 1: DESIGN.md + DTCG 2025.10 validator, undeclared usage, hash-locked grammar bundles
packages/scan           # @designproof/scan — Phase 1: 12-rule static scanner (TS compiler API + PostCSS)
packages/probe          # @designproof/probe — Phase 1 runtime probe + Phase 2 state matrix, agent-ui, motion-qa, a11y-evidence, parity
packages/budget         # @designproof/budget — Phase 1: route discovery, state-stripped variant clustering, tile sheet/silhouette
packages/memory         # @designproof/memory — Phase 3: append-only memory ledger, brand-DNA extraction, anti-rut, house-tell self-check, profile bridge, sync hooks
packages/acl            # @designproof/acl — Phase 3: ACL v1 (RLM-R, hidden tournament, taste posterior, RLM-D, traceability, episodes), grammar packs, native lanes, designproof_stage dispatcher, component certification
packages/kit            # @designproof/kit — Phase 3: Project Design Kit generator + verifyKit
packages/foundry        # @designproof/foundry — Phase 4: Design Data Foundry (redaction/sync/B2/datasets), reward/RLVR builders, Skill Intelligence, deterministic ablation
packages/mcp            # @designproof/mcp — 11 stdio MCP tools (designproof_proof_verify accepts optional receipt:true; Phase 2/3/4 not in MCP)
packages/trust          # @designproof/trust — Phase 5: Ed25519 replay signing/verification, DSSE/keyless hook, staleness, human review, badges/PR comment/verify page
packages/bench          # @designproof/bench — Phase 5: DesignBench suite/scoring/receipts/leaderboard, State of AI-Built UI, sealed holdout
packages/team           # @designproof/team — Phase 5: team memory sync, RBAC/SSO, metering, audit manifests, flags, local API stub
packages/sdk            # @designproof/sdk — Phase 5: third-party rule-pack protocol, signing, registry, secure loader
packages/cli            # @designproof/cli — designproof: Phase 1–4 verbs + bench|trust|team|pack
apps/web                # @designproof/web — Next.js App Router UI (Report, /studio, /showcase, /verify local verifier)
fixtures/               # generic-app (:3001) + committed reports (offline fallback) + fixtures/v2 Phase 1–5 eval fixtures + bench/ + verify/ + briefs/ + project-kit-sample/ + foundry/
ci/                     # Phase 5 CI templates (GitHub Actions / GitLab) — templates only, not executed here
examples/rule-packs/    # third-party rule-pack example (data only)
training/               # Phase 4 external GPU training/eval/ablation scripts + LoRA JSON configs (no GPU run; stdlib --validate-data passes)
```

**Planned / remaining (requires user-provided infrastructure; do not claim as done):** live Backblaze B2 bucket/key setup + first real upload, Postgres/Neon + DuckDB/Parquet catalog, external GPU/LLM adapter training + LLM ablation with a real human preference audit; public domain + hosted leaderboard/submission intake, hosted verify record store, public CI execution (templates only), Sigstore/OIDC network verification, hosted team/cloud service + IdP + billing + database, hosted rule-pack registry, MCP Apps host integration. Phase 3 primitives are in `packages/memory`, `packages/acl`, `packages/kit`; Phase 4 primitives in `packages/foundry` + `training/`; Phase 5 primitives in `packages/trust`, `packages/bench`, `packages/team`, `packages/sdk` + local `/verify` routes.

## 3. Subagent roles and recommended model pins

When `.cursor/agents/` is present locally, these 11 role definitions are available (they are gitignored on fresh clones; use the owned-path responsibilities below either way):

| Role | Owned paths & responsibility | Model pin suggestion |
|---|---|---|
| `orchestrator` | Milestone splitting, schema freeze gate, parallel coordination, local verification gate | Composer 2.5 fast |
| `core-engineer` | `packages/schema`, `packages/core` (+ 2.0 `contract`, `scan`, `probe`, `receipt`, `budget`) — capture, pure detectors, proof-verify | Claude Opus (thinking) |
| `taste-engineer` | `packages/taste`, `packages/memory` (2.0) — advisory verdicts with contradiction checks, direction parser, taste posterior | Claude Opus (thinking) |
| `redesign-engineer` | `packages/redesign`, `apps/web/src/lib/cursor-redesign.ts` — contrast solver, reconciliation, source patches | Claude Opus (thinking) |
| `mcp-engineer` | `packages/mcp`, `packages/cli`, `.cursor/mcp.json`, `/api/install-info` — catalog drift, CLI, hooks/CI adapters (2.0) | Composer 2.5 fast |
| `ui-builder` | `apps/web` — Print-Atelier components, `BeforeAfterSeam`, Studio/report views | Composer 2.5 fast |
| `ux-copywriter` | Senior critic voice (≤3 sentences, zero emoji, zero hedging), empty/loading/error copy | GPT (medium) |
| `fixture-smith` | `fixtures/generic-app`, `fixtures/reports/*` (+ 2.0 planted-defect/decoy fixtures) | Composer 2.5 fast |
| `dogfood-auditor` | `pnpm dogfood:web`, `pnpm eye:shell` — zero uncontracted generic tells on DesignProof's own UI | Claude Opus (thinking) |
| `deploy-engineer` | `vercel.json`, `Dockerfile`, `render.yaml`, `railway.toml`, Vultr worker, `DESIGNPROOF_DISABLE_REPO_SETUP=1` | Composer 2.5 fast |
| `demo-director` | Demo script rehearsal, fixture fallback verification, attribution hygiene | GPT (medium) |

## 4. Skills routing (`.cursor/skills/` when present locally)

Skill directories are runtime inputs; many are local/gitignored (see `docs/skills/README.md` for which stubs have shipped runtime twins). Do not hardcode non-existent skills in manifests. Common runtime names that exist in this project:

- Engine loop: `designproof-schema-contracts`, `designproof-capture-fingerprint`, `designproof-detector-authoring`, `designproof-taste-verdicts`, `designproof-redesign-diff`, `designproof-report-ui`, `designproof-proof-verify`, `designproof-mcp-tools`, `designproof-dogfood-audit`, `designproof-github-setup`, `designproof-demo-fixture`, `designproof-demo-script`, `designproof-deploy`, `ship-loop`.
- DesignProof craft & quality: `designproof-taste`, `designproof-taste-loop`, `designproof-anti-slop`, `designproof-diagram`.
- Site build graph: `premium-content-custom-web`, `website-domain-research` (auto on new sites: `load-prior-domain` → `requirement-gap-diff` → `ia-shell-synthesis` → `category-gap-audit` → `variant-lens` → `emit-training-episode`), `responsive-performance`, plus `routeSkills` craft nodes and `sport-matchday-web` family when relevant.

## 5. Feature → docs & code map

| Feature | Docs | Code |
|---|---|---|
| Capture / diagnose / proof | [`features/capture-diagnose-prove.md`](./features/capture-diagnose-prove.md) | `packages/core/src/capture`, `detectors`, `diagnose.ts`, `proof-verify.ts` |
| Redesign & patches | `packages/redesign` | `packages/redesign/src/reconcile.ts`, `source-patch.ts`, `restyle.ts` |
| MCP & CLI | [`features/mcp-plugin.md`](./features/mcp-plugin.md) · [`TOOLS-AND-SKILLS.md`](./TOOLS-AND-SKILLS.md) | `packages/mcp`, `packages/cli` |
| Design system | [`01_DESIGN_SYSTEM.md`](./01_DESIGN_SYSTEM.md) | `apps/web/src/app/globals.css`, `design-tokens.json` |
| Training sink & foundry | [`features/design-data-foundry.md`](./features/design-data-foundry.md), [`features/training-data-mcp-sink.md`](./features/training-data-mcp-sink.md) | `packages/design-skills/src/training-data-sink.ts` (legacy dev sink); Phase 4 `@designproof/foundry` + `designproof data` + `training/` (external B2 keys + GPU runs remaining) |
| One System (DSS/WSS + catalogue) | [`one-system-dss-wss-design-proof-plan.md`](./one-system-dss-wss-design-proof-plan.md) | MCP seam; born-verified scorecards extended by 2.0 receipts |
| 2.0 Phase 0 foundation (skeletons) | [`plans/README.md`](./plans/README.md#phase-0-record-2026-12-27) | `packages/schema` v2 modules, `packages/receipt`, `packages/eval` (library only) |
| 2.0 Phase 2 stateful assurance | [`plans/README.md`](./plans/README.md#phase-2-record-2026-12-27--stateful-assurance), [`QUALITY-BAR.md`](./QUALITY-BAR.md) | `packages/probe/src/{state-matrix,agent-ui,motion-qa,a11y-evidence,parity}.ts`, `packages/schema/src/phase2.ts`, `packages/eval/src/phase2.ts`, `packages/receipt/registry/rules.phase2.v1.json`, `packages/cli/src/dp.ts`, `fixtures/v2/` |
| 2.0 Phase 3 ACL v1 + Design Memory + Project Kit + grammar packs/native | [`plans/README.md`](./plans/README.md#phase-3-record-2026-12-27--adaptive-creative-loop-v1-design-memory--genome-project-design-kit-grammar-packs--native-lanes), [`QUALITY-BAR.md`](./QUALITY-BAR.md) | `packages/memory`, `packages/acl`, `packages/kit`, `packages/schema/src/phase3.ts`, `packages/eval/src/phase3.ts`, `packages/cli/src/dp.phase3.ts`, `fixtures/v2/briefs/`, `fixtures/v2/project-kit-sample/`, `fixtures/v2/eval-baseline.phase3.v1.json` |
| 2.0 Phase 4 Design Data Foundry + Skill Intelligence + training recipes + ablation | [`features/design-data-foundry.md`](./features/design-data-foundry.md), [`plans/README.md`](./plans/README.md#phase-4-record-2026-12-27--design-data-foundry-skill-intelligence-first-trained-components--held-out-ablation), [`QUALITY-BAR.md`](./QUALITY-BAR.md) | `packages/foundry`, `packages/schema/src/phase4.ts`, `packages/eval/src/phase4.ts`, `packages/cli/src/dp.phase4.ts`, `fixtures/v2/foundry/`, `fixtures/v2/eval-baseline.phase4.v1.json`, `training/` |
| 2.0 Phase 5 DesignBench + trusted replay + team/SDK | [`features/designbench.md`](./features/designbench.md), [`features/trusted-proof-network.md`](./features/trusted-proof-network.md), [`features/team-cloud-scaffolding.md`](./features/team-cloud-scaffolding.md), [`features/rule-packs-sdk.md`](./features/rule-packs-sdk.md), [`plans/README.md`](./plans/README.md#phase-5-record-2026-12-27--public-designbench-signed-attestations--verification-network-ecosystemsdk) | `packages/trust`, `packages/bench`, `packages/team`, `packages/sdk`, `packages/schema/src/phase5.ts`, `packages/eval/src/phase5.ts`, `packages/cli/src/dp.phase5.ts`, `fixtures/v2/bench/`, `fixtures/v2/verify/`, `apps/web/src/app/verify/[id]`, `ci/`, `examples/rule-packs/` |

## 6. Agent working loop

1. Read [`../llms.txt`](../llms.txt), [`GOVERNANCE.md`](./GOVERNANCE.md) and (for roadmap work) [`plans/README.md`](./plans/README.md). Local root `INSTRUCTIONS.md` / `RULES.md` / `AGENTS.md` / `CLAUDE.md` mirror this if present; they are gitignored, so copy the edits into the local mirrors manually and never link to them from tracked docs.
2. Confirm whether you are touching shipped behavior (code schemas are truth) or building 2.0 planned scope (follow phase order).
3. Edit `packages/schema` first; keep changes scoped and preserve unrelated uncommitted work.
4. Run local gates (never GitHub Actions):
   ```bash
   pnpm docs:check
   pnpm test && pnpm -F @designproof/schema build && pnpm -F @designproof/web typecheck
   ```
   UI work also runs `pnpm dogfood:web`, `pnpm eye:shell` and `designproof_proof_verify` / `pnpm proof:compare`. Stop only this repo's own dev servers on `3000`/`3001` before starting new ones.
5. Prepend `CHANGELOG.md`; update `docs/manifest.json` for doc moves/additions and `FEATURE-MAP.md` / `TOOLS-AND-SKILLS.md` (shipped vs planned) when behavior changes. Run `pnpm docs:check` after doc edits.
6. Follow the [Autonomous Git workflow](./GOVERNANCE.md#8-autonomous-git-workflow): commit small semantic commits frequently, push to `origin` frequently, use short-lived `feat/…`/`fix/…`/`docs/…`/`test/…`/`chore/…` branches and optional worktrees, rebase before merge, delete merged branches, never force-push shared branches, and preserve unrelated WIP.
