# DesignProof — Vision, Users, Thesis & Goals

Canonical product-vision document. Grounded in the DesignProof 2.0 Plan of Record
([`plans/README.md`](./plans/README.md)) and the shipped code; the plans remain the
authority for strategy detail and history. For rules and workflow see
[`GOVERNANCE.md`](./GOVERNANCE.md); for navigation see [`README.md`](./README.md).

## 1. What DesignProof is

**DesignProof** (internal package scope `@designproof/*`) is the
**independent design layer for coding agents**: a coding-agent plugin (MCP + CLI +
skills) for intentional site and app design. Agents write code; DesignProof observes
the rendered UI, names genericness and consistency drift, takes plain-English art
direction, drafts reviewable patches, proves changes in isolation, and authors
designs. **Humans approve — `designproof_apply` never writes files.**

Positioning: not another design generator or template marketplace. DesignProof is an
independent **design assurance and learning layer** that audits any model's output,
supplies the proof loop agent harnesses skip, and remembers each project's design
decisions so agent output stays coherent instead of converging on the same defaults.

## 2. The problem

Coding agents are strong at shipping working software and weak at visual authorship.
Left alone they repeat the same AI defaults — system fonts, violet accents,
shadow-on-every-card, monotone radius, mushy hierarchy — and they grade their own
homework. Teams also lack a replayable answer to "was the UI actually verified this
commit?", and repeated sessions drift from the project's design decisions.

## 3. Who it is for and the jobs to be done

**Primary users**

- **AI-native product teams and design engineers** (initial ICP) shipping web apps
  with coding agents and no designer in the loop.
- **Coding agents and agent harnesses** (Cursor, Claude Code, Codex and 19 hosts via
  stdio MCP + plugins) that need a design runtime they can call.
- **Agencies and builders** who want an inspectable report, badge or proof they can
  show a client.
- **Maintainers** of design systems who need contracts enforced and evidence kept.

**Jobs to be done**

1. *"Tell me with evidence what looks generic or inconsistent in the rendered UI."*
2. *"Turn a plain-English direction into concrete, measurable changes — and draft the
   patch without silently editing my files."*
3. *"Prove the fix in a disposable checkout before anything merges."*
4. *"Author a page from product features that looks intentional, not generic."*
5. *"Give me a replayable receipt that separates verified proof from estimates and
   taste."*
6. *"Remember this project's contract, decisions, exceptions and rejected directions so
   every agent and session stays consistent."*
7. *"Cover states, motion, agent-UI and accessibility — not just a happy-path
   screenshot."* (Phase 2 assurance, fixture-validated locally.)

## 4. Product thesis

**Contract → Prove → Remember**, plus the **Adaptive Creative Loop (ACL)** and the
**Design Data Foundry**:

- **Contract** — turn design intent (`DESIGN.md`, tokens, grammar, brand DNA, budgets,
  exceptions) into a provenance-locked, machine-checked contract.
- **Prove** — deterministically verify rendered UI across routes, states, viewports,
  motion and accessibility; emit a canonical, commit-bound **Design Proof Receipt**
  that keeps `VERIFIED_PROOF`, `PROVISIONAL_ESTIMATE` and `TASTE_JUDGMENT` separate.
- **Remember** — keep project/team design decisions, exceptions, rejected directions
  and house tells in an append-only memory so agents stay coherent and avoid rut.
- **Adaptive Creative Loop** — a requirement loop (RLM-R, ≤3 option questions per
  turn), a hidden design tournament (5–7 theses → 2–3 finalists), advisory taste
  elicitation, bounded recursive design/build (RLM-D depth 1, max 2), and
  requirement-to-pixel traceability.
- **Design Data Foundry** — consent-first, redacted episodes → quality-tiered
  datasets → reward/planner/repair/RLVR training recipes on Backblaze B2 (never git),
  with held-out ablation before any data-value claim.

## 5. The six flagship bets

| # | Bet | What it means | Local status (2026-12-27 working tree) |
|---|---|---|---|
| 1 | **Design Proof Receipt + Open Verifier** | Canonical, commit-bound receipts with epistemic separation; trusted proof re-executed and signed in CI | Local receipt/protocol validated at fixture scale; hosted verifier and CI/Sigstore execution **require user infrastructure** |
| 2 | **Design Genome + Design Memory** | Provenance-locked `DESIGN.md`/DTCG 2025.10 contracts, brand DNA, decision/exception ledgers, anti-rut | **Fixtures evaluated locally** (Phase 3); no remote sync transport; pilot is simulated, not a human study |
| 3 | **Stateful Runtime + Agent-UI Assurance** | State/environment matrix, cross-route variant budgets, headed DPR-2 motion QA, streaming/agent-UI rules | **Fixtures evaluated locally** (Phases 1–2); motion needs a headed display/xvfb; parity is deterministic beta |
| 4 | **Accessibility Evidence Vault** | Rendered WCAG 2.2 AA checks + audit-ready hashed evidence packs for EAA / ADA Title II | **Fixtures evaluated locally** (Phase 2); manual checklist pending; never "legal certification" |
| 5 | **Open DesignBench + Verified Program** | Planted-defect, clean, unconventional, decoy and tamper fixtures; leaderboard; component certification | **Fixtures evaluated locally** (Phase 5); no public leaderboard/domain, external submissions or endorsement |
| 6 | **Adaptive Creative Loop + Design Data Foundry** | Requirement loop, hidden tournament, taste memory, bounded RLM, Project Design Kit, Skill Intelligence, training flywheel | **Fixtures evaluated locally** (Phases 3–4); no live Backblaze B2 upload, GPU training or human preference study |

## 6. Principles and guardrails

- **Observe rendered truth.** Evidence comes from the browser and computed CSS, not
  from vibes or the model grading its own homework.
- **Deterministic core, model optional.** Capture, fingerprinting, detectors, baseline
  reconciliation, scan/probe/budget, and score comparison involve zero LLM calls.
  Models are advisory where judgment or drafting helps.
- **Epistemic honesty over one score.** Verified proof, provisional estimates and
  taste judgments never merge into a single pass/fail gate; `not_run` required gates
  yield `PROVISIONAL`/HOLD; taste is contestable.
- **Humans approve; nothing auto-applies.** `designproof_apply` returns patch text only;
  proof runs in a disposable checkout and reverts failures; merges are human.
- **Contract-scoped, not one house style.** Rules bind to the project contract;
  unconventional compliant designs are valid controls; exceptions carry expiry.
- **Self-attested ≠ trusted.** Local receipts are self-attested. Trusted proof needs
  clean-checkout re-execution, CI/OIDC signing with keys the agent cannot reach,
  staleness checks, and human-reviewed contract/exception diffs.
- **Honest status always.** Never claim a planned package, rule, number or study as
  live until code lands and its phase exit gate passes. Fixture-scale numbers are not
  production or human evidence.
- **Privacy and consent first.** Training episodes are opt-in, redacted and stored
  outside git; no third-party skill bodies are vendored ("learn, don't copy").
- **Local CI only.** Never gate on GitHub Actions; verify locally.

## 7. What DesignProof is not

- Not a design generator/template marketplace or a replacement for Figma, v0 or
  Lovable.
- Not a replacement for functional, responsive, security or full accessibility
  testing.
- Not a single blended "design score", not an LLM-judge-only verifier, and not a
  "guaranteed compliance" certificate.
- Not a dashboard product: the product is the loop, delivered through the plugin /
  MCP + CLI + skills; `/studio` and `/showcase` are dogfood and specimens.
- Not a hosted cloud service today: hosted leaderboard, verify store, team service,
  billing and public domain are user-provided infrastructure.

## 8. Current state — what is shipped vs validated vs planned vs external

**Status legend:** **Shipped** = code in this checkout with tests; **Local
validation** = landed locally with fixture-scale eval gates and committed on
`master`; **Planned** = designed in the Plan of Record, not built; **External**
= requires user-provided infrastructure and is not claimed.

| Phase | Scope | Status |
|---|---|---|
| Shipped core | Capture → diagnose → art-direct → repair → prove → author; 11 MCP tools (`designproof_apply` patch text only); 21 detector types (13 genericness tells + 8 drift); 19-host compatibility catalog, plugin + CLI; Studio/showcase | **Shipped** (committed fixture report has 14 findings; live capture needs Playwright) |
| Phase 0 | `@designproof/schema` v2 additive types, `@designproof/receipt`/`@designproof/eval` skeletons, BIM-203 decision (single `designproof_stage` dispatcher, catalog stays 11) | **Shipped (local)** |
| Phase 1 | Contract compiler, 12-rule static scanner, 3-viewport runtime probe, variant budgeter, 23 pinned receipt rules, `designproof` CLI + hooks/CI templates, eval v1 | **Local validation (committed)** (`pnpm eval:gate`) |
| Phase 2 | State/environment matrix, 8 Agent-UI rules, headed motion QA, Accessibility Evidence Vault, mockup parity beta, 15-rule Phase 2 registry | **Local validation (committed)** (`pnpm eval:gate:phase2`) |
| Phase 3 | Adaptive Creative Loop v1, Design Memory/Genome, Project Design Kit, 5 grammar packs, native theme bindings, `designproof_stage` CLI, component certification | **Local validation (committed)** (`pnpm eval:gate:phase3`; simulated pilot, no device runs) |
| Phase 4 | Design Data Foundry (consent/redaction/sync/B2 adapter), dataset tiers, Skill Intelligence, reward/planner/repair/RLVR datasets, deterministic ablation, external GPU scripts | **Local validation (committed)** (`pnpm eval:gate:phase4`, 41/41; no live B2 upload, no GPU training) |
| Phase 5 | DesignBench open suite/scoring/leaderboard, Ed25519/OIDC/DSSE trusted-replay protocol, badges/PR comment/local `/verify`, team/SDK scaffolding, CI templates | **Local validation (committed)** (`pnpm eval:gate:phase5`, 65/65; fixture-scale, one real built-in agent) |
| External / remaining | Hosted domain + leaderboard/submission intake, hosted verify/team/catalogue services, real IdP/DB/billing, Sigstore/OIDC network verification, live CI execution, live B2 upload + catalog, GPU/LLM training + human preference audit, human design studies, native simulator execution, MCP Apps host, registering `designproof_stage` in MCP | **External — not executed, not claimed** |

Phases 0–5 are **locally validated with fixture-scale evidence and committed on
`master`**. The MCP catalog remains **11 tools** (accepted Phase 0 decision;
BIM-203). Details and full phase records: [`plans/README.md`](./plans/README.md#phase-0-record-2026-12-27).

## 9. Measurable goals

Targets from the 2.0 Strategy & Delivery Plan (§9); measured numbers are fixture-scale
baselines only.

| Layer | Target / metric |
|---|---|
| Engine | Precision ≥98–99%, P0 recall ≥98–100%, control FPR 0, tamper TDR ≥97%, determinism Jaccard 1.0, `verify` ≤20 s (fast), `verify-receipt` <50 ms |
| Agent-in-the-loop | Post-install hook/CI invocation 100%, regression-free repair ≥85% within 3 loops, contract tamper 0%, median time-to-green |
| Customer outcomes | Time-to-first-receipt <5 min, zero a11y P0 defects on gated repos, fewer repeat corrections/fixed-defect regressions, lower design-system bypass rate, evidence packs generated |
| Category/business | Weekly verified repos, signed/replayed receipts, DesignBench participants, rule-pack/SDK adopters, paid team conversion, "State of AI-Built UI" citations |

**Fixture-scale measurements so far** (not production or human evidence): eval v1
precision 1.00 / recall 1.00 / control FPR 0 / tamper TDR 12/12; Phase 2 admission
15/15; Phase 3 min finalist distance 0.639, coverage 1.00, 3/3 kits verified;
Phase 4 41/41 checks, deterministic ablation proof-pass 0.00 / 0.00 / 1.00 (base /
generic / DesignProof); Phase 5 65/65 checks with reference agent run precision 1.00 /
recall 1.00 / control FPR 0. Phase 4 addendum numbers are deterministic synthetic
fixtures.

## 10. Where to go next

- Strategy detail and phase records: [`plans/README.md`](./plans/README.md) ·
  [Strategy & Delivery Plan](./plans/2026-12-27-designproof-2.0-strategy-and-delivery-plan.md) ·
  [ACL & Data Foundry Addendum](./plans/2026-12-27-designproof-2.0-addendum-adaptive-creative-loop-and-data-foundry.md).
- Rules that bind the work: [`GOVERNANCE.md`](./GOVERNANCE.md) · quality gates:
  [`QUALITY-BAR.md`](./QUALITY-BAR.md).
- What exists where: [`FEATURE-MAP.md`](./FEATURE-MAP.md) ·
  [`TOOLS-AND-SKILLS.md`](./TOOLS-AND-SKILLS.md) · [`AGENT-GUIDE.md`](./AGENT-GUIDE.md).
- Feature deep-dives: [`features/`](./features/) · Documentation index:
  [`README.md`](./README.md).
