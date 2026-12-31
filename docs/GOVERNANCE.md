# DesignProof — Governance, Standing Rules & Work Instructions

Status: active tracked contract (2026-12-30, aligned with DesignProof 2.0 Plan of Record; Git baseline and autonomous workflow recorded).

Maintainer machines also have local (gitignored) agent-instruction files at the repo root — `INSTRUCTIONS.md`, `RULES.md`, `DESIGN.md`, `AGENTS.md`, `CLAUDE.md`. This file is the tracked source for the same rules and process; keep root local files in sync when you change it.

---

## 1. Authority order (when documents disagree)

1. **Standing rules and workflow:** this file, plus `.cursor/rules/*.mdc` when present locally.
2. **Orchestration, subagents and skills:** [`AGENT-GUIDE.md`](./AGENT-GUIDE.md) (tracked); local `AGENTS.md` mirrors it.
3. **DesignProof 2.0 direction (Plan of Record):**
   - [`plans/2026-12-27-designproof-2.0-strategy-and-delivery-plan.md`](./plans/2026-12-27-designproof-2.0-strategy-and-delivery-plan.md)
   - [`plans/2026-12-27-designproof-2.0-addendum-adaptive-creative-loop-and-data-foundry.md`](./plans/2026-12-27-designproof-2.0-addendum-adaptive-creative-loop-and-data-foundry.md)
4. **DesignProof's own UI design contract:** [`01_DESIGN_SYSTEM.md`](./01_DESIGN_SYSTEM.md) and [`../design-tokens.json`](../design-tokens.json).
5. **Shipped feature truth (code is authority for what exists today):** `packages/schema/src/install-info.ts` (`MCP_TOOL_NAMES`), `packages/mcp/src/registered-tools.ts`, `packages/core/src/detectors/tells-registry.ts`, [`FEATURE-MAP.md`](./FEATURE-MAP.md), [`TOOLS-AND-SKILLS.md`](./TOOLS-AND-SKILLS.md).

**Hard honesty rule:** DesignProof 2.0 capabilities count as shipped only where code landed and the phase exit gate passed. As of 2026-12-27, **Phases 0–5 are locally validated with fixture-scale evidence and committed on `master` (Git baseline 2026-12-30)** (see [VISION.md](./VISION.md#8-current-state--what-is-shipped-vs-validated-vs-planned-vs-external) and the [phase records](./plans/README.md)). **Hosted/external infrastructure is user-provided and not executed here:** public domain, hosted leaderboard/submission intake, verify record store, catalogue/team service, IdP/DB/billing, live GitHub/GitLab CI, Sigstore/OIDC network verification, live Backblaze B2 upload + catalog, GPU/LLM adapter training + human preference audits, human design studies, native simulator runs, MCP Apps host. Never describe a planned package, CLI verb, MCP tool, detector rule, model adapter or data store as implemented until its code lands and its phase exit gate passes. Local receipts and stage receipts stay self-attested unless a trusted replay signature is verified externally (Phase 5 ships the protocol, not live CI); the MCP catalog stays **11 tools** (Phases 2–5 are CLI-only; `designproof_stage` is not registered).

---

## 2. Mission and product identity

DesignProof (internal package scope `@designproof/*`) is the **independent design layer for coding agents** — the plugin (MCP + CLI + skills) that observes rendered UI, names genericness/drift, takes art direction, drafts reviewable patches, proves them and authors designs. **Canonical vision, target users, jobs-to-be-done, thesis, six flagship bets, guardrails, what it is not, and goals: [`VISION.md`](./VISION.md).**

- The product is the **loop** (`Observe → Name → Direct → Repair → Prove → Author`), not a KPI dashboard; `apps/web` (`/studio`, `/showcase`, Report) is dogfood and specimens.
- **Current catalog (shipped):** 11 `designproof_*` MCP tools; `designproof_apply` returns patch text only; 21 detector types (13 genericness tells + 8 consistency-drift); committed generic fixture report has 14 findings (a subset).
- **2.0 direction (Phases 0–5 locally validated):** **Contract → Prove → Remember** plus six flagship bets — Design Proof Receipt + Open Verifier; Design Genome + Design Memory; Stateful Runtime + Agent-UI Assurance; Accessibility Evidence Vault; Open DesignBench + Verified Program; Adaptive Creative Loop + Design Data Foundry.

---

## 3. Standing engineering and safety rules

- **Schema first (`@designproof/schema`):** Zod at every cross-package, API, MCP, file and model-JSON boundary; export inferred types; additive changes preferred; breaking changes in one pass.
- **Deterministic core:** `packages/core` has zero LLM/API/model calls (Playwright for capture only). Baseline `packages/redesign` is zero-LLM/network/browser. Detectors are pure (`(fingerprint, capture) => Finding[]`) emitting deterministic `facts` and `evidence` (`computed`, `dom`, `probe`, `screenshot-region`).
- **Redesign rules:** presets are `editorial`, `precision`, `warm-minimal`, `bold-contrast`, `luxury`, `brutalist`, `explainer`. `buildOverridesPatch` emits `designproof-overrides.css` diffs and never writes files. Cursor-SDK patch drafting lives in `apps/web/src/lib/cursor-redesign.ts` and falls back to deterministic output.
- **Never auto-apply or auto-merge:** proof runs in a disposable checkout on the same baseline URL and reverts failures; `passed` still requires human review.
- **Epistemic separation (2.0):** `VERIFIED_PROOF`, `PROVISIONAL_ESTIMATE` and `TASTE_JUDGMENT` never merge into one gate verdict. Taste is advisory and contestable. `not_run` required gates yield `PROVISIONAL`/HOLD. Headless or dev-server runs never certify motion FPS.
- **Receipt integrity (2.0):** local receipts are self-attested. Trusted proof requires clean-checkout re-execution from lockfile, CI/OIDC signing with keys unavailable to the agent, staleness on commit/contract change, hook loop state outside the working tree, network-isolated deterministic probes, and human-reviewed contract/exception diffs. Reject undeclared inline `dp-ignore`.
- **Stateful assurance (2.0 Phase 2, shipped locally):** coverage reports tested vs missing cells honestly (gaps ⇒ `PROVISIONAL`, never `PASS`); motion QA certifies only headed Chromium DPR-2 production builds (otherwise `SKIPPED_UNVERIFIED`, exit 3); accessibility packs carry hashed artifacts, a manual checklist and a "not legal certification" disclaimer (axe-core supplementary only); Phase 2 rules stay in a separate registry. Binding gates: [`QUALITY-BAR.md`](./QUALITY-BAR.md#designproof-20-quality-gates-binding); details: [Phase 2 record](./plans/README.md#phase-2-record-2026-12-27--stateful-assurance).
- **ACL, memory, kits, grammar packs and native lanes (2.0 Phase 3, shipped locally):** no invented product facts; ≤3 option questions per turn ending in "Decide for me"; deterministic prechecks before critique and only 2–3 structured finalists shown with all candidates logged; taste is advisory (`canOverrideP0: false`) and profile writes require consent; RLM-D depth 1 default / max 2 with hard budgets; exceptions require an unexpired expiry date; episodes are immutable local artifacts; native lanes bind the same contract (`enforceSameContract`) with honest limitations and no Linux simulator claim; generated kits use token references and never overwrite root docs; `designproof_stage` stays CLI-only. Details: [Phase 3 record](./plans/README.md#phase-3-record-2026-12-27--adaptive-creative-loop-v1-design-memory--genome-project-design-kit-grammar-packs--native-lanes).
- **Design Data Foundry & Skill Intelligence (2.0 Phase 4, shipped locally):** episodes live in a local store that refuses paths inside a git worktree; sync requires explicit training consent + clean redaction (residual scan 0) and refuses to fake uploads without B2 credentials; B2 uses SigV4 + Object Lock + SSE and never prints keys; deletion tombstones propagate and exclude episodes everywhere; dataset publish requires all 9 gates and holdout projects are never trained on; RLVR rewards are externally recomputed and reject forged claims; reward models are advisory only; Skill Intelligence takes permissive licenses only, blocks injection/secret payloads, stores no raw body, requires trials + human approval and supports rollback; no live B2 upload, GPU training or human study has run here. Details: [`features/design-data-foundry.md`](./features/design-data-foundry.md).
- **DesignBench, trusted network & ecosystem scaffolding (2.0 Phase 5, shipped locally):** suite manifests pin per-tree hashes and submissions bind suite id + digest; reports are `trusted-ci-oidc` only after detached Ed25519/OIDC replay verification (clean checkout, CI env, commit match, allowed issuer, freshness) — otherwise `self-attested-local`; sealed holdouts never enter public leaderboards; leaderboards rank all-gate-pass reports deterministically and disqualify duplicates/wrong-suite; State of AI-Built UI must carry limitations and claim no adoption; team sync is deterministic LWW with tamper/secret rejection, RBAC default-deny, metering quota-only, flags default off and the local API stub loopback+bearer only; third-party rule packs are data-only, signed, admission-gated and loader-hardened. Never fake public adoption, CI, hosted verification, live B2 or human studies. Details: [`features/designbench.md`](./features/designbench.md), [`features/trusted-proof-network.md`](./features/trusted-proof-network.md), [`features/rule-packs-sdk.md`](./features/rule-packs-sdk.md).
- **Taste engine:** verdicts `generic`, `drift`, `intentional`, `uncertain` only. Detector facts are authoritative; rationales ≤3 sentences, senior critic voice, no apology, no emoji chrome. Gemini is optional with deterministic fallback; tests mock model calls.
- **MCP & API:** catalog = 11 `designproof_*` tools matching `MCP_TOOL_NAMES` and `registered-tools.ts` unless schema + drift tests + docs land in one pass. `.cursor/mcp.json` runs `pnpm -F @designproof/mcp start`. When `DESIGNPROOF_CAPTURE_API_TOKEN` is set, requests require `Bearer` or `x-designproof-capture-token`.
- **Security:** `/api/setup/*` and `repo-runner.ts` execute cloned repo scripts — local-only. Public hosts must set `DESIGNPROOF_DISABLE_REPO_SETUP=1`. Capture hosts on containers bind `0.0.0.0:$PORT`. Never commit `.env`, `.env.local`, secrets, training JSONL or personal absolute paths.
- **Doc authority & hygiene:** update docs with code changes; do not link to ignored local files from tracked docs; never name the anonymised plumbing peer in commits (`research/plumbing-reference.local.json` stays local).
- **Stateful assurance (2.0 Phase 2, shipped locally):** coverage reports tested vs missing cells honestly (gaps ⇒ `PROVISIONAL`, never `PASS`); motion QA certifies only headed Chromium DPR-2 production builds (otherwise `SKIPPED_UNVERIFIED`, exit 3); accessibility packs carry hashed artifacts, a manual checklist and a "not legal certification" disclaimer (axe-core supplementary only); Phase 2 rules stay in a separate registry. Binding gates: [`QUALITY-BAR.md`](./QUALITY-BAR.md#designproof-20-quality-gates-binding); details: [Phase 2 record](./plans/README.md#phase-2-record-2026-12-27--stateful-assurance).
- **ACL, memory, kits, grammar packs and native lanes (2.0 Phase 3, shipped locally):** no invented product facts; ≤3 option questions per turn ending in "Decide for me"; deterministic prechecks before critique and only 2–3 structured finalists shown with all candidates logged; taste is advisory (`canOverrideP0: false`) and profile writes require consent; RLM-D depth 1 default / max 2 with hard budgets; exceptions require an unexpired expiry date; episodes are immutable local artifacts; native lanes bind the same contract (`enforceSameContract`) with honest limitations and no Linux simulator claim; generated kits use token references and never overwrite root docs; `designproof_stage` stays CLI-only. Details: [Phase 3 record](./plans/README.md#phase-3-record-2026-12-27--adaptive-creative-loop-v1-design-memory--genome-project-design-kit-grammar-packs--native-lanes).
- **Design Data Foundry & Skill Intelligence (2.0 Phase 4, shipped locally):** episodes live in a local store that refuses paths inside a git worktree; sync requires explicit training consent + clean redaction (residual scan 0) and refuses to fake uploads without B2 credentials; B2 uses SigV4 + Object Lock + SSE and never prints keys; deletion tombstones propagate and exclude episodes everywhere; dataset publish requires all 9 gates and holdout projects are never trained on; RLVR rewards are externally recomputed and reject forged claims; reward models are advisory only; Skill Intelligence takes permissive licenses only, blocks injection/secret payloads, stores no raw body, requires trials + human approval and supports rollback; no live B2 upload, GPU training or human study has run here. Details: [`features/design-data-foundry.md`](./features/design-data-foundry.md).
- **DesignBench, trusted network & ecosystem scaffolding (2.0 Phase 5, shipped locally):** suite manifests pin per-tree hashes and submissions bind suite id + digest; reports are `trusted-ci-oidc` only after detached Ed25519/OIDC replay verification (clean checkout, CI env, commit match, allowed issuer, freshness) — otherwise `self-attested-local`; sealed holdouts never enter public leaderboards; leaderboards rank all-gate-pass reports deterministically and disqualify duplicates/wrong-suite; State of AI-Built UI must carry limitations and claim no adoption; team sync is deterministic LWW with tamper/secret rejection, RBAC default-deny, metering quota-only, flags default off and the local API stub loopback+bearer only; third-party rule packs are data-only, signed, admission-gated and loader-hardened. Never fake public adoption, CI, hosted verification, live B2 or human studies. Details: [`features/designbench.md`](./features/designbench.md), [`features/trusted-proof-network.md`](./features/trusted-proof-network.md), [`features/rule-packs-sdk.md`](./features/rule-packs-sdk.md).
- **Fixtures & offline fallback:** `fixtures/generic-app` stays intentionally bland (plus an intentional/brutalist route); update `fixtures/reports/capture.json` and `designproof-report.json` together when fixture or detectors change; committed report always loads when live capture/API keys fail.
- **Domain research auto-trigger (website builds):** execute `website-domain-research` end-to-end (LoadPrior → gap → walkthrough → IA → variant-lens → emit-training-episode); sport briefs also run `sport-matchday-web` / `sport-site-research` / `sport-vernacular-craft`; execute all `routeSkills` craft nodes; after photography run `pnpm media:site` and render with `SiteImg`.
- **Learn, don't copy:** create DesignProof-native skills/detectors from learned patterns; do not vendor third-party skill bodies.

## 5. DesignProof 2.0 creative-loop and data rules (binding contract; Phases 0–5 landed locally, hosted/external pieces remain user-provided)

The binding rules below govern 2.0 work and future ACL extensions; implemented Phase 2–5 invariants are enforced in §3 and detailed in [`QUALITY-BAR.md`](./QUALITY-BAR.md) / the [phase records](./plans/README.md). Phase 1 (`rules.v1.json`, 23 rules) and Phase 2 (`rules.phase2.v1.json`, 15 rules) registries stay pinned and separate.

1. **Contract & packages:** integrate in this monorepo under `@designproof/*` (no parallel `@designproof/*` package namespace); expose the `designproof` CLI and `designproof_*` MCP tools. Landed packages: `schema`, `core`, `taste`, `redesign`, `design-skills`, `mcp`, `cli`, `contract`, `scan`, `probe`, `budget`, `receipt`, `eval`, `memory`, `acl`, `kit`, `foundry`, `trust`, `bench`, `team`, `sdk` (see [`AGENT-GUIDE.md`](./AGENT-GUIDE.md#2-monorepo-package-map)).
2. **Rule admission:** every 2.0 verification rule ships with ≥2 planted positive defects and ≥1 decoy, a declared tie-breaker, a dated registry entry and precision ≥98% with 0 false positives on clean and unconventional controls. Never weaken rules to get green.
3. **Hooks & CI:** fast static scan on PostToolUse (`stderr` remediation, exit 2 on P0); fail-closed Stop gate (max 3 loops). Fast local CLI verify (<20s on fixture); trusted signing/replay in CI.
4. **Requirement loop (RLM-R):** produce `requirements.graph.json` (source-tagged, acceptance criteria). Ask **at most 3 option questions per turn** ("decide for me" allowed). Never invent product facts.
5. **Hidden design tournament:** deal 5–7 concept theses with anti-rut memory; deterministic pre-checks before model critique; show **only 2–3 finalists** framed as "what it says / what it rejects / 3 visible tests". Log eliminated candidates for the episode.
6. **Bounded RLM:** default recursion depth **1**, max **2**, with per-node token/time/cost caps and stop conditions. No infinite sub-agent recursion.
7. **Distinctiveness budget by node:** high on brand/hero, medium on product/agent-UI, low visual novelty + high craft detail on forms/settings/primitives. Keep accessible library primitives where users rely on them; never promise "impossible to replicate". Preserve DesignProof's own explicitly declared Print Atelier palette.
8. **Project Design Kit (customer workspaces):** generate `INSTRUCTIONS.md`, `DESIGN.md`, `AGENTS.md`, `RULES.md`, books, `.designproof/skills/` and `designproof.skillgraph.json` referencing the contract lock (no duplicated token values). Include **Requirement-to-Pixel Traceability** in the final receipt.
9. **Self-improvement order:** L0 episode capture → L1 memory/retrieval (instant) → L2 Skill Trials for skill/graph edits (human approved, rollbackable) → L3 batch model training (frozen holdout) → L4 offline meta-policy. No silent verifier or online weight updates.
10. **Skill Intelligence:** permissive-license ledger, injection/sandbox checks, DesignProof-native rewrite; never run untrusted skill code (implementation invariants in §3).
11. **Design Data Foundry (Backblaze B2):** record episodes locally on every run; upload only with explicit workspace training consent and pre-sync PII/secret redaction; store in object-lock B2 buckets + Postgres/DuckDB catalog (never git); enforce Bronze/Silver/Gold tiers and permanently locked holdout splits; validate "better than scraped data" claims by held-out ablation before publishing (local pipeline invariants in §3).

## 6. Local development and verification (local CI only)

Never trigger, wait on or gate work on GitHub Actions.

```bash
# Primary local gate
pnpm test && pnpm -F @designproof/schema build && pnpm -F @designproof/web typecheck
pnpm typecheck

# Dogfood & proof (UI work)
pnpm dogfood:web
pnpm eye:shell
pnpm proof:compare

# Phase 2 stateful assurance gates
pnpm eval:gate:phase2

# Phase 3 ACL / memory / Project Kit / native-lane eval gate
pnpm eval:gate:phase3

# Phase 4 Design Data Foundry / Skill Intelligence / training-data / ablation gate
pnpm -F @designproof/foundry test
pnpm eval:gate:phase4

# Python training scripts: stdlib data validation (no GPU deps required)
python3 training/scripts/train_critic.py --config training/configs/critic_lora.json --validate-data
python3 training/scripts/train_sft.py --config training/configs/planner_lora.json --task planner --validate-data
python3 training/scripts/train_sft.py --config training/configs/repair_lora.json --task repair --validate-data
python3 training/scripts/train_rlvr.py --config training/configs/rlvr_lora.json --validate-data
python3 training/scripts/eval_holdout.py --config training/configs/planner_lora.json --validate-data
python3 training/scripts/run_ablation.py --config training/configs/planner_lora.json --validate-data
# Headed motion lane (requires DISPLAY or xvfb-run; headless returns SKIPPED_UNVERIFIED)
xvfb-run -a pnpm -F @designproof/probe exec vitest run src/motion-headed.test.ts

# Local dev (stop ONLY this repo's own :3000 / :3001 next dev processes after checking cwd)
pnpm dev            # http://localhost:3000
pnpm dev:fixture    # http://localhost:3001
pnpm -F @designproof/mcp start

# After adding images under apps/web/public/**
pnpm media:site
```

Strict TypeScript (`noUncheckedIndexedAccess`); keep Vitest tests near the package (`packages/**/*.test.ts`); mock model fetches.

## 7. Definition of Done

1. Schema first in `packages/schema` with exports and tests; additive-compatible.
2. Unit/golden tests (detector changes assert against `fixtures/reports/capture.json`); 2.0 rules meet rule-admission fixtures.
3. Local gates green (`pnpm test`, schema build, web typecheck; UI dogfood/contrast/proof when UI changes).
4. Offline fixture fallback intact; MCP catalog drift checks updated whenever catalog changes.
5. Docs updated (`CHANGELOG.md` prepend, `FEATURE-MAP.md`, `TOOLS-AND-SKILLS.md`, `GOVERNANCE.md` / `AGENT-GUIDE.md` when workflow changes) and links verified. Never commit unrelated uncommitted work.

## 8. Autonomous Git workflow

DesignProof agents work in autonomous loops; the Git history must stay reviewable, pushed and recoverable while they do. The Phase 0–5 implementation, docs consolidation and agent-first docs baseline landed on `master` on 2026-12-30; all subsequent work follows this workflow.

- **Commit semantic, small, coherent commits frequently** (multiple per hour of work; never wait to accumulate hundreds of uncommitted files). Use Conventional Commits (`feat(scope): ...`, `fix(scope): ...`, `docs(scope): ...`, `test(scope): ...`, `chore(scope): ...`) and stage explicit paths so each commit is coherent and self-describing.
- **Push to `origin` frequently** (`git push`) after coherent commits so `master` on `origin` matches local work and survives machine loss. Never leave days of work only in the working tree.
- **Use short-lived feature branches** named `feat/…`, `fix/…`, `docs/…`, `test/…`, or `chore/…` for feature work, branched from the latest `origin/master`. Use optional **Git worktrees** (`git worktree add ../<name> -b <branch> origin/master`) for parallel features so concurrent agents do not share one working tree.
- **Before merging:** fetch and **rebase on the latest `origin/master`**, run the local gates (`pnpm docs:check`, `pnpm test`, `pnpm -F @designproof/schema build`, `pnpm -F @designproof/web typecheck`, `pnpm typecheck`; never gate on GitHub Actions), merge cleanly, and **delete the merged local and remote branches** (`git branch -d <branch>`; `git push origin --delete <branch>`).
- **Never force-push shared branches.** No secrets, `.env*` files, training JSONL, personal absolute paths or ignored local root docs (`AGENTS.md`, `CLAUDE.md`, `INSTRUCTIONS.md`, `RULES.md`, `DESIGN.md`) in commits. Include source fixtures/docs/assets required by tests; never commit generated `dist/`, `.next/`, `coverage/` or local caches.
- **Preserve unrelated WIP.** Do not use `git reset --hard` or `git clean` to reconcile; stage only your own paths, never rewrite or discard another agent's uncommitted work, and fix only genuine breakages caused by your commit ordering.
