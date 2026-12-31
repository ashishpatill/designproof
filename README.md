<div align="center">

# DesignProof

### The independent design layer for coding agents.

**Agents write code. DesignProof proves the UI — then helps you ship design that looks intentional, not AI-default.**

[Specimens](#specimens) · [Why DesignProof](#why-designproof) · [Demo](#demo) · [Features](#features) · [DesignProof 2.0 Roadmap](#designproof-20-roadmap-phases-05-landed-locally-hosted-parts-user-provided) · [DesignBench](#designbench--trusted-verification-phase-5-locally-validated) · [Quick Start](#quick-start) · [Cursor MCP](#cursor-mcp) · [Platform Compatibility](#platform-compatibility) · [Architecture](#architecture) · [Deploy](#deploy) · [Docs](#documentation)

[![DesignProof verified (local fixture)](./docs/assets/badges/designproof-verified.svg)](./docs/features/trusted-proof-network.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](./LICENSE)
[![Built for Cursor](https://img.shields.io/badge/built%20for-Cursor-black.svg)](https://cursor.com)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6.svg)](https://www.typescriptlang.org/)
[![Next.js 14](https://img.shields.io/badge/Next.js-14-black.svg)](https://nextjs.org/)
[![MCP](https://img.shields.io/badge/MCP-stdio-black.svg)](https://modelcontextprotocol.io/)

<br/>

[![DesignProof product demo: capture the generic fixture, name tells, drag the before/after seam, art-direct with voice, draft a Cursor patch, then Studio and specimens](./docs/media/designproof-demo-poster.webp)](./docs/media/designproof-demo.mp4)

<p><a href="./docs/media/designproof-demo.mp4">Watch the product demo</a> · ~47s · captioned walkthrough of capture → named tells → seam → voice → draft fix, then Studio and specimens</p>

</div>

---

## Specimens

DesignProof ships **17 engine offerings** plus Crease and Baseline matchday specimens under [`/showcase`](./apps/web/src/app/showcase). These recaptured stills show current progress: Crease and Baseline matchday, Tiller's session helm, Roundspool's care pathway, Ember Gate's path atlas, and the first-five marketing folds after the Lattice Z-stroke and pipeline-rail fixes.

Each offering appears **once**. We do not stack a fold still and a craft reel of the same page. GitHub shows the reel as that fold's first frame, which made every template look repeated.

| Specimens gallery | Crease · cricket | Baseline · tennis |
|:---:|:---:|:---:|
| [![DesignProof Specimens featured tour](./docs/media/showcase/01-showcase-featured.webp)](./docs/media/designproof-demo.mp4) | ![Crease fold](./docs/media/showcase/crease-fold.webp) | ![Baseline fold](./docs/media/showcase/baseline-fold.webp) |
| 19 offerings · hover reels on `/showcase` | Live score spine | Nested sets / games / points |

| Agent harness · Tiller | Care pathway · Roundspool | Lantern path · Ember Gate |
|:---:|:---:|:---:|
| ![Tiller fold](./docs/media/showcase/harness-fold.webp) | ![Care pathway fold](./docs/media/showcase/clinic-fold.webp) | ![Ember Gate fold](./docs/media/showcase/lantern-fold.webp) |
| Turn tape + permit plate | Stage rail + care plate | Path atlas, not a broken diagram |

| SaaS · Northstar | Operator console · Queueboard | Trust narrative · Lattice |
|:---:|:---:|:---:|
| ![Northstar fold](./docs/media/showcase/saas-fold.webp) | ![Queueboard fold](./docs/media/showcase/dashboard-fold.webp) | ![Lattice fold](./docs/media/showcase/corporate-fold.webp) |
| Pipeline board, no title-rail reprint | Priority rail + queue console | Posture grid without a Z-stroke |

| Filmstrip | Press atelier · Forme Desk | Field guide |
|:---:|:---:|:---:|
| ![DesignProof Specimens filmstrip](./docs/media/showcase/02-showcase-gallery.webp) | ![Press fold](./docs/media/showcase/press-fold.webp) | ![Herbarium fold](./docs/media/showcase/herbarium-fold.webp) |
| Distinct cells - Crease then Baseline | Imposition sheet + densitometer | Glassine tray |

The poster links the full demo video. Craft reels play on [`/showcase`](./apps/web/src/app/showcase) on hover; this README keeps stills only so GitHub does not reprint the same fold twice.

```bash
pnpm capture:readme-showcase   # one fold still per offering
pnpm capture:readme-steps      # docs/media/step-{capture,detect,art-direct,repair,prove}.webp
pnpm media:webp
```

---

## Why DesignProof

Coding agents inside Cursor (and other harnesses) are extraordinary at shipping working software. They are much weaker at **visual authorship**. Ask an agent to "make it prettier" and you usually get the same defaults again: system fonts, violet accents, shadow-on-every-card, emoji chrome, monotone radius, mushy gray hierarchy.

That is not a failure of effort. It is a structural gap:

| What the harness optimizes | What production UI actually needs |
|---|---|
| Compiling code that runs | A composition users trust in the first viewport |
| Local file edits that "look better" | Measured contrast, token rhythm, and state coverage |
| The same model judging its own output | An independent visual proof loop |
| Prompt-only taste / one universal layout kit | Kind-specific craft + detectors that cannot be waved away |

**DesignProof is the missing design runtime for agent-built software.** It sits beside Cursor as an independent critic and craft engine:

1. **Observe** - Playwright captures the rendered page users actually see.
2. **Name** - 21 detector types (13 genericness tells + 8 consistency-drift) call out genericness and drift with evidence.
3. **Direct** - Voice/text art-direction becomes concrete action items and a reconciled after-state.
4. **Repair** - Source-ranked diffs land as reviewable patches - never silent auto-apply.
5. **Prove** - Disposable checkouts recapture before/after so the harness can trust the fix.
6. **Author** - DesignProof Studio turns product features into premium, lean-distinct layouts via a skill graph - so Cursor is not inventing another generic SaaS template from scratch.

The authoring agent proposes. DesignProof measures, critiques, redesigns, and verifies. Humans stay in control.

### Why this is a higher bar than "generate a pretty page"

> **Design process and quality:** see the [DesignProof redesign plan](https://linear.app/bimlabz/document/designproof-redesign-plan-concept-first-step-by-step-design-7f1f65ec2bc3). It proposes concept-first, staged and reviewed generation instead of today's one-pass `designproof_design_from_features`, plus its own review for motion between art direction and refinement (not a separate stage), performance budgets, explicit colour themes and a swap test. It also makes keep / rework / drop calls on the templates, so the specimens below are work in progress, not finished. **BIM-203 was decided in DesignProof 2.0 Phase 0:** the staged flow uses a single `designproof_stage` dispatcher with per-stage receipts (the 8-stage order in `packages/design-skills/src/staged.ts` is unchanged; the 19-tool split was rejected), shipped CLI-first and **not registered in MCP** — the catalog stays 11.

| Prompt-only / generic kit | DesignProof |
|---|---|
| One layout grammar restyled per product | **Nineteen offerings** with distinct fold grammar (press sheet, ledger, lattice, path atlas, session helm, …) |
| Taste lives only in the model's prior | **Deterministic detectors + critique bands** - scores and evidence, not vibes |
| Nav crop as "proof" of craft | **Craft reels** that scroll to plate / spread / imprint beats |
| Filler tiers and lorem sections | **Feature-derived** pricing, proof, and instruments from the brief you typed |
| "Looks better" with no receipt | **Contrast floor, token rhythm, state coverage** reported on the after-state |
| Agent grades its own homework | **Independent capture → diagnose → reconcile → proof** loop beside Cursor |

### How harnesses (especially Cursor) get better

| Harness pain | DesignProof response |
|---|---|
| Agent grades its own homework | Independent browser capture + scored findings |
| "Make it nice" loops regenerate sameness | Named tells + direction presets with measurable deltas |
| Patches look fine in chat, break in the browser | Disposable proof: apply → HMR → recapture → compare |
| No designer on the team | Studio skill graph + MCP tools inside Agent chat |
| Demo tomorrow, UI still generic | Capture → seam → voice → draft fix → apply in Cursor |

---

## Demo

**[Watch the ~47s MP4](./docs/media/designproof-demo.mp4)** - captioned, no narrator. It is the product loop, not a dashboard tour. The bland landing in the capture is [`fixtures/generic-app`](./fixtures/generic-app) (demo input, not DesignProof).

| Beat | On screen |
|---|---|
| Setup | Paste `http://127.0.0.1:3001` - shipped in a weekend with AI, looks familiar |
| Capture + diagnose | Live capture, then deterministic findings (`SystemFontTell`, drift, generic); committed demo report has 14 findings |
| Taste | Click a named tell; evidence on the rendered page, not a vibe check |
| Before / after | Drag the seam - captured purple vs reconciled editorial, contrast floor held |
| Voice + Cursor | "Warmer, more editorial, less shadow" → draft fix → Send to Cursor |
| Studio + specimens | Feature brief → Northstar landing; Crease / filmstrip close |
| Dogfood | DesignProof runs on itself: zero tells |

The stills below are the same Report UI, frozen, if you cannot play the video.

### 1. Capture

![Capture: live URL composer with the fixture filled in](./docs/media/step-capture.webp)

Paste a live URL (or GitHub repo, or the offline fixture). DesignProof records screenshots, computed styles, CSS variables, and state probes.

### 2. Detect

![Detect: deterministic findings from rendered evidence](./docs/media/step-detect.webp)

DesignProof runs 21 detector types across genericness tells and consistency drift (13 tells + 8 drift), naming issues like `SystemFontTell`, radius monotony, shadow overuse, token misuse, spacing chaos and mobile first-screen failures with evidence on the rendered page. The screenshot/report above is the committed generic fixture's subset (14 findings).

### 3. Art-Direct

![Art-Direct: voice and text direction with Editorial selected](./docs/media/step-art-direct.webp)

Type or speak a direction ("warmer, more editorial, less shadow"). DesignProof maps it to a preset and concrete action items.

### 4. Repair

![Repair: designproof-overrides.css patch with Copy patch and Send to Cursor](./docs/media/step-repair.webp)

Source-aware diffs update the files responsible for the problem. Copy the patch or send it to Cursor. `designproof_apply` never writes files for you.

### 5. Prove

![Prove: captured vs reconciled seam with genericness 73 to 1](./docs/media/step-prove.webp)

Apply the candidate in a disposable checkout, recapture, and measure improvement (contrast, rhythm, spacing, state coverage) before anything lands.

Studio authoring sits on the same engine: generate a premium preview from a feature brief after the critic loop.

Regenerate the video and stills locally (web on `:3000`, fixture on `:3001`):

```bash
pnpm record:readme-demo    # docs/media/designproof-demo.mp4 + poster
pnpm capture:readme-showcase
pnpm capture:readme-steps
```

---

## Features

| Capability | What ships today |
|---|---|
| **Rendered capture** | Playwright opens the route and records screenshot evidence, DOM summary, computed styles, CSS variables, contrast samples, and interactive-state probes. |
| **21 detector types (13 genericness tells + 8 consistency drift)** | Registry covers system fonts, gradient crutches, shadow overuse, radius monotony, gray mush, token bypasses, spacing chaos, state gaps, focus inconsistency, frame gutter, blank stretch, plus proof-gate bans on title-below-fold and mobile-first-screen failures. A given capture triggers a subset (the committed generic fixture report has 14 findings). |
| **Taste engine** | Findings become plain-English verdicts: `generic`, `drift`, `intentional`, or `uncertain`, with confidence and rationale. Gemini can enrich judgment; deterministic fallback keeps the flow usable without keys. |
| **Voice and text art-direction** | Say or type directions like "warmer, more editorial, less shadow". DesignProof maps intent to a preset and concrete action items before model refinement. |
| **Before/after reveal** | The captured page is compared against a deterministic reconciliation that preserves content while improving hierarchy, contrast, depth, radius, and focus treatment. |
| **DesignProof Studio + design skills** | Feature brief → site-kind routing → tokens → sections → `previewHtml`. Lean codes (`minimal-clean`, `conversion-sharp`, `system-crafted`, `refined-story`) keep layouts distinctive without designer folklore. |
| **Source-grounded redesign diffs** | When a repo is available, DesignProof ranks real TSX/JSX/CSS files by rendered evidence and drafts a unified diff instead of guessing from a screenshot. |
| **Visual worktree proof** | Candidate patches run inside a disposable checkout. DesignProof applies, waits for HMR, recaptures, compares score/focus/structure, and auto-reverts failed attempts. |
| **GitHub setup runner** | Paste `github.com/owner/repo`; local DesignProof clones it, reads `README` and `package.json`, installs dependencies, starts the dev server, and captures the reachable URL. |
| **Multi-page scanning** | Routes discovered from the snapshot can be scanned individually, exposing drift that only appears on pricing, docs, onboarding, or secondary pages. |
| **Cursor MCP** | Eleven `designproof_*` tools expose the same engine inside Cursor Agent chat. Catalog matches `@designproof/schema` `MCP_TOOL_NAMES`. |
| **Scenario matrix** | Live Playwright capture across route × viewport × theme × interaction × auth (`storageState`), with CI smoke against the fixture and a DesignProof report panel. |

DesignProof is not a replacement for functional, responsive, accessibility, or security testing. It is a focused visual evidence and craft layer - the piece most agent harnesses still skip.

---

## How It Works

```mermaid
flowchart LR
    url["Public URL or local app"] --> capture["Browser capture"]
    capture --> fingerprint["Design fingerprint"]
    fingerprint --> detectors["Genericness + drift detectors"]
    detectors --> taste["Taste verdicts"]
    taste --> report["DesignProof report"]
    report --> direction["Voice/text art-direction"]
    direction --> diff["Source-grounded diff"]
    diff --> proof["Disposable proof checkout"]
    proof --> recapture["Recapture + measured comparison"]
    recapture --> cursor["Review and apply in Cursor"]
    features["Product features brief"] --> studio["DesignProof Studio skill graph"]
    studio --> preview["Premium preview HTML"]
    preview --> cursor
```

**Deterministic-first:** capture, fingerprinting, detector output, baseline reconciliation, Studio routing/tokens/sections, and score comparison do not depend on a model. Models are only used where judgment or drafting benefits from language.

**Human-reviewed by design:** DesignProof can prepare a patch and prove it in isolation, but the final change still lands through the developer's normal review workflow.

---

## DesignProof 2.0 Roadmap (phases 0–5 landed locally; hosted parts user-provided)

DesignProof 2.0 is the **plan of record (2026-12-27)** for turning DesignProof from a voluntary MCP design critic into an independent **design assurance and learning layer**. Vision, users, guardrails and status legend: [`docs/VISION.md`](./docs/VISION.md). Full plans and phase records: [`docs/plans/README.md`](./docs/plans/README.md):

- [Strategy & Delivery Plan](./docs/plans/2026-12-27-designproof-2.0-strategy-and-delivery-plan.md)
- [Addendum: Adaptive Creative Loop, Self-Improvement & Design Data Foundry](./docs/plans/2026-12-27-designproof-2.0-addendum-adaptive-creative-loop-and-data-foundry.md)

**Thesis: Contract → Prove → Remember**, plus the Adaptive Creative Loop and Design Data Foundry. Six flagship bets:

1. **Design Proof Receipt + Open Verifier** — canonical, commit-bound receipts separating `VERIFIED_PROOF`, `PROVISIONAL_ESTIMATE` and `TASTE_JUDGMENT`; trusted proof re-executed and signed in CI (local receipts are self-attested).
2. **Design Genome + Design Memory** — provenance-locked `DESIGN.md`/DTCG 2025.10 contracts, brand DNA, decision/exception ledgers and anti-rut direction dealing.
3. **Stateful Runtime + Agent-UI Assurance** — multi-route state/environment matrices, cross-route variant budgets, headed DPR-2 motion QA, streaming/agent-UI rules.
4. **Accessibility Evidence Vault** — rendered WCAG 2.2 AA checks plus audit-ready evidence packs for EAA / ADA Title II workflows (never "legal certification").
5. **Open DesignBench + Verified Program** — planted-defect, clean, unconventional, decoy and tamper fixtures with precision/recall/tie-breaker gates; component certification.
6. **Adaptive Creative Loop + Design Data Foundry** — RLM-R requirement loop (≤3 option questions per turn), hidden design tournament (5–7 → 2–3 finalists), taste elicitation and memory, bounded RLM-D (depth default 1, max 2), Requirement-to-Pixel traceability, and an L0–L4 self-improvement loop whose training episodes are opt-in, redacted and stored in **Backblaze B2**, never in this repo.

**Phase status (all committed on `master`; locally validated on 2026-12-27 with fixture-scale evidence):**

| Phase | What landed | Gate |
|---|---|---|
| 0 | `@designproof/schema` v2 types, receipt/eval skeletons, BIM-203 decision (`designproof_stage` dispatcher, catalog stays 11) | library-only |
| 1 | Proof core: `contract`, `scan` (12 rules), `probe` (3 viewports), `budget`, `receipt` (23 rules), `designproof` CLI + hooks/CI templates, `eval` v1 | `pnpm eval:gate` |
| 2 | Stateful assurance: state/environment matrix, Agent-UI rules, headed-only motion QA, Accessibility Evidence Vault, parity beta, 15-rule registry | `pnpm eval:gate:phase2` |
| 3 | ACL v1, Design Memory/Genome, Project Design Kit, 5 grammar packs, native theme bindings, `designproof_stage` CLI, component certification | `pnpm eval:gate:phase3` |
| 4 | Design Data Foundry (consent/redaction/sync/B2 adapter), Skill Intelligence, reward/planner/repair/RLVR datasets, deterministic ablation, GPU scripts | `pnpm eval:gate:phase4` (41/41) |
| 5 | DesignBench open suite + leaderboard + sealed holdout, Ed25519/OIDC/DSSE trusted replay, badges/verify page/PR comment, team/SDK scaffolding | `pnpm eval:gate:phase5` (65/65) |

Shipped today remains the 11-tool MCP server and engine below; `designproof_proof_verify` gained only an optional `receipt: true` flag (catalog stays 11). Local receipts remain self-attested unless a trusted replay signature is verified externally. **Requires user-provided infrastructure and not executed here:** public domain + hosted leaderboard/submission intake, hosted verify record store, paid team/catalogue services (IdP/DB/billing), live CI pipelines (templates only), Sigstore/OIDC network verification, live Backblaze B2 upload + catalog, GPU/LLM adapter training and human preference audits, human studies, native simulator runs; no external adoption is claimed. Feature details: [`docs/features/`](./docs/features/).

### DesignBench & trusted verification (Phase 5, locally validated)

DesignBench is the open, deterministic benchmark for AI-built UI quality: planted-defect, clean, unconventional and decoy fixtures with per-tree SHA-256 immutability, presence-level scoring (precision, recall, control FPR = 0, tamper TDR, repeat-run determinism), sealed receipts and a reproducible leaderboard. Reports are `self-attested-local` until a detached Ed25519/OIDC trusted-replay statement verifies against a pinned public key; the same data drives SVG badges, PR comments and the local `/verify/[id]` page. See [`docs/features/designbench.md`](./docs/features/designbench.md), [`docs/designbench-participating.md`](./docs/designbench-participating.md), [`docs/features/trusted-proof-network.md`](./docs/features/trusted-proof-network.md).

```bash
pnpm install && pnpm -r build
pnpm eval:gate:phase5                       # 65/65 checks incl. one live engine run
node packages/cli/dist/cli.js bench verify-suite --suite fixtures/v2/bench/suite.open.v1.json --repo .
node packages/cli/dist/cli.js bench score --suite fixtures/v2/bench/suite.open.v1.json \
  --submission fixtures/v2/bench/submission.designproof.reference.json
pnpm -F @designproof/web dev   # local /verify/[id] page + /api/verify/[id] + /api/badge/[status]
```

Fixture-scale numbers only (one real built-in agent + one clearly labelled synthetic baseline); no external submissions, public leaderboard or public domain are claimed. A public verify URL, live CI replay and Sigstore-style keyless verification require user-provided infrastructure — the repo ships local runnable artifacts, CI templates (`ci/`) and exact commands.

### Local proof core (`designproof` CLI)

```bash
pnpm -r build
designproof init                 # DESIGN.md + design.tokens.json + hook/pre-commit/CI templates
designproof compile              # hash-locked contract.lock.json + bundle.<grammar>.json
designproof scan [paths...]      # 12 static rules
designproof probe --url <url>    # 3-viewport runtime probe (production build; rejects dev servers)
designproof budget --url <url>   # route crawl, state-stripped variant budgets
designproof verify --root . --url <url> --receipt   # seals .designproof/verify/receipt.json
designproof verify-receipt .designproof/verify/receipt.json --artifact-root .
```

Exit codes: **0** PASS/PROVISIONAL, **1** tool/integrity error, **2** FAIL (plus **3** motion `SKIPPED_UNVERIFIED`). Unrun gates stay `SKIPPED_UNVERIFIED` → `PROVISIONAL`, never `PASS`. Phase 2–5 add CLI verbs (`state|agent-ui|motion|a11y|parity`, `stage|kit|memory|episode`, `data`/`skill`, `bench`/`trust`/`team`/`pack`); full registry: [`docs/TOOLS-AND-SKILLS.md`](./docs/TOOLS-AND-SKILLS.md).

## Documentation

- [`docs/VISION.md`](./docs/VISION.md) — vision, users, thesis, six flagship bets, guardrails, goals and honest status
- [`docs/GOVERNANCE.md`](./docs/GOVERNANCE.md) — workflow, authority order, standing rules and DoD
- [`docs/AGENT-GUIDE.md`](./docs/AGENT-GUIDE.md) — package map, subagent roles and skills routing
- [`docs/FEATURE-MAP.md`](./docs/FEATURE-MAP.md) · [`docs/TOOLS-AND-SKILLS.md`](./docs/TOOLS-AND-SKILLS.md) — feature status and exact tool/CLI registry
- [`docs/01_DESIGN_SYSTEM.md`](./docs/01_DESIGN_SYSTEM.md) — DesignProof's Print-Atelier UI design contract
- [`docs/plans/README.md`](./docs/plans/README.md) — DesignProof 2.0 Plan of Record and phase records
- [`docs/README.md`](./docs/README.md) — documentation entry point, reading paths and full index

## Quick Start

You need **Node 20+** and **pnpm 9+**.

```bash
git clone <your-repo-url> designproof
cd designproof
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) for DesignProof report, or [http://localhost:3000/studio](http://localhost:3000/studio) for DesignProof Studio. The report starts with a demo capture target and falls back to the committed offline report if live capture cannot run.

To use the seeded sample app in a second terminal:

```bash
pnpm dev:fixture   # http://localhost:3001
```

Useful checks:

```bash
pnpm test
pnpm typecheck
pnpm capture:fixture
pnpm diagnose:fixture
pnpm e2e:studio
pnpm record:readme-demo    # README hero MP4
pnpm capture:readme-showcase
```

---

## Cursor MCP

This repo already registers the DesignProof MCP server via `.cursor/mcp.json`. Open this repo in Cursor and ask Agent chat to run the tools directly.

```text
Run designproof_diagnose on http://localhost:3001 and draft an editorial redesign.
Design a dashboard from these features with designproof_design_from_features.
```

```bash
designproof mcp install cursor --project   # upsert .cursor/mcp.json
designproof mcp platforms                  # compatibility table
designproof mcp print-config               # all agent snippets + deeplink
```

| Tool | Purpose |
|---|---|
| `designproof_capture` | Capture screenshot and computed-style evidence for a URL. |
| `designproof_diagnose` | Return the full DesignProof report, findings, verdicts, and score. |
| `designproof_redesign` | Draft a redesign proposal for a finding or whole report. |
| `designproof_apply` | Return patch text and instructions; it never writes files for you. |
| `designproof_capture_matrix` | Live Playwright scenario matrix (route × viewport × theme × interaction × auth). |
| `designproof_proof_verify` | Apply a patch, recapture the URL, and return pass/review/fail with measured deltas. |
| `designproof_proof_revert` | Revert the last proof patch in the workspace. |
| `designproof_design_from_features` | Generate a premium layout from a product brief (Studio skill graph). |
| `designproof_voice` | Parse a voice/text transcript into a direction plan. |
| `designproof_install_info` | Return MCP install snippets, deeplink, and platform catalog. |
| `designproof_resolve_intent` | Route a free-text request to diagnose, redesign, or Studio authoring. |

Catalog must stay at **eleven** tools. `designproof_apply` returns patch text only.

> **Planned, not built: staged design tools.** Today `designproof_design_from_features` builds a whole site design in one call. The [DesignProof redesign plan](https://linear.app/bimlabz/document/designproof-redesign-plan-concept-first-step-by-step-design-7f1f65ec2bc3) proposes replacing it with one MCP (Model Context Protocol) tool for each of the eight reviewed design stages (brief, concepts, mood board, art direction, imagery, one key screen, section by section, and refinement), plus a review tool. Motion has its own review, after art direction and before refinement, through that same review tool. A stage can't run until the one before it is approved, and rejecting a stage reruns only that stage. **BIM-203 decided in Phase 0:** use one `designproof_stage` dispatcher with per-stage receipts instead of a 19-tool split; the 8-stage order in `packages/design-skills/src/staged.ts` is unchanged, and a stage cannot run until the previous one is approved. `designproof_stage` is CLI-only today (`designproof stage`) and is **not registered in MCP** — the eleven tools listed here are the real catalog.

---

## Plugins

Design Proof also ships as an installable plugin for Cursor and for Codex. Both packages declare the same MCP server — `.mcp.json` at the repo root, the `pnpm -F @designproof/mcp start` entry above — and bundle the skills from `.cursor/skills/`. Clone the repo and run `pnpm install` first; the server runs from your checkout.

**Cursor** — `.cursor-plugin/plugin.json`. Add this repository as a marketplace (Dashboard → Plugins & MCPs → Add Marketplace → Import from Repo), or copy the checkout to `~/.cursor/plugins/local/designproof` and reload Cursor. Opening the repo on its own also works, through the built-in `.cursor/mcp.json`.

**Grokbot (grok-kit in Cursor)** — Grokbot is the Grok harness running inside Cursor. grok-kit ships this server as a project snippet (`docs/mcp-snippets/designproof.json` in the grok-kit repo); `grok-kit apply --write-mcp` merges it into a project's `.cursor/mcp.json` when DesignProof is recommended. The Cursor plugin above works for Grokbot too.

**Codex** — `.codex-plugin/plugin.json`, with a repo marketplace at `.agents/plugins/marketplace.json`:

```bash
codex plugin marketplace add ashishpatill/designproof
codex plugin add designproof@designproof
```

**ChatGPT** — ChatGPT and Codex share one plugin directory and one package format, but ChatGPT cannot run a local stdio server. It needs the MCP server hosted at a public HTTPS endpoint, which is a later step. Today the package targets Codex (desktop and CLI) and Cursor.

---

## Platform Compatibility

DesignProof ships as **a CLI and an MCP server** that mainstream coding agents consume natively. Once the monorepo is installed, a single `designproof mcp install <platform>` wires the MCP server into that agent's config - same tools from inside any host.

| Coding agent / platform | Status | One-line MCP install |
|---|:---:|---|
| Cursor | Supported | `designproof mcp install cursor --project` |
| Claude Code | Supported | `designproof mcp install claude` |
| Codex CLI | Supported | `designproof mcp install codex --project` |
| Grok Build | Supported | `designproof mcp install grok --project` |
| OpenCode | Supported | `designproof mcp install opencode --project` |
| VS Code + GitHub Copilot | Supported | `designproof mcp install vscode --project` |
| Windsurf | Supported | `designproof mcp install windsurf --user` |
| Zed | Supported | `designproof mcp install zed --project` |
| Cline (VS Code) | Supported | `designproof mcp install cline --user` |
| Kiro | Supported | `designproof mcp install kiro --project` |
| Kimi Code | Supported | `designproof mcp install kimi --project` |
| Qwen Code | Supported | `designproof mcp install qwen --project` |
| Pi Agent | Supported | `designproof mcp install pi --user` |
| Trae | Supported | `designproof mcp install trae --user` |
| Antigravity | Supported | `designproof mcp install antigravity --user` |
| Hermes Agent | Supported | `designproof mcp install hermes --user` |
| OpenClaw | Supported | `designproof mcp install openclaw --user` |
| Muse Code | Snippet | `designproof mcp install muse --print` |
| Z Code | Snippet | `designproof mcp install zcode --print` |

```bash
designproof mcp platforms                          # markdown table
designproof mcp install <platform> --print         # dry-run snippet
designproof mcp print-config                       # all agent snippets + Cursor deeplink
designproof install-info --markdown                # catalog + snippets
```

DesignProof does **not** spawn third-party coding agents as subprocesses. Compatibility means MCP install into the agent you already use.

---

## Architecture

DesignProof is a pnpm monorepo (package scope `@designproof/*` today) with one shared engine behind the web app, MCP server and CLI. Shipped core packages sit alongside the 2.0 Phase 0–5 packages (locally validated): `contract`, `scan`, `probe`, `budget`, `receipt`, `eval`, `memory`, `acl`, `kit`, `foundry`, `trust`, `bench`, `team`, `sdk` — all inside the same monorepo, not a separate `@designproof/*` namespace. Full package map: [`docs/AGENT-GUIDE.md`](./docs/AGENT-GUIDE.md#2-monorepo-package-map).

```text
designproof/
├── apps/web/              # Next.js product UI and API routes
├── packages/schema/       # Zod contracts shared across every boundary
├── packages/core/         # Capture, fingerprint, detectors, diagnosis
├── packages/taste/        # Verdicts, direction presets, voice/text parsing
├── packages/redesign/     # Reconciliation, source patches, proof measures
├── packages/design-skills/# Feature → route → tokens → sections → preview HTML
├── packages/mcp/          # Cursor MCP stdio server (11 designproof_* tools)
├── packages/{contract,scan,probe,budget,receipt,eval}/   # 2.0 Phase 1 proof core
├── packages/{memory,acl,kit,foundry,trust,bench,team,sdk}/ # 2.0 Phase 3–5
├── fixtures/              # Generic input app, committed report artifacts, v2 fixtures
├── training/              # External GPU training recipes (no GPU run here)
├── ci/                    # Trusted-replay CI templates (not executed here)
├── examples/rule-packs/   # Example data-only third-party rule pack
└── docs/                  # Vision, governance, plans, features, specs
```

Key API routes:

| Route | Responsibility |
|---|---|
| `POST /api/diagnose` | Capture and diagnose a URL, using a remote capture backend when configured. |
| `POST /api/redesign` | Produce a source-aware redesign proposal with deterministic fallback. |
| `POST /api/voice` | Convert transcript/text into direction presets and action items. |
| `POST /api/design` | DesignProof Studio - generate or redesign from a feature brief. |
| `POST /api/setup/start` | Local-only GitHub clone/install/run/capture workflow. |
| `POST /api/proof/apply` | Apply a candidate patch in the disposable checkout and verify it. |
| `POST /api/proof/verify` | Hosted proof sandbox - compare two reports on Vercel, or apply+recapture on the capture backend. |
| `POST /api/proof/matrix` | Live scenario-matrix capture (+ optional self-compare). |
| `POST /api/proof/revert` | Revert the proof checkout. |
| `POST /api/reports/share` | Persist a DesignProof report (Neon → Blob → disk) and return a shareable `/report/[id]` link. |
| `GET /api/reports/[id]` | Load a previously shared report JSON. |
| `GET /api/health/capture` | Check Playwright capture readiness. |

---

## Deploy

The most reliable production shape is a hosted UI plus a separate Playwright capture backend.

| Layer | Platform | Role |
|---|---|---|
| UI | Vercel | Fast Next.js app, report, reveal, voice direction, Studio, redesign draft |
| Capture | Vultr, Render, or Docker host | Playwright + Chromium for live URL diagnosis |
| MCP | Local Cursor | Stdio tools for editor-native diagnosis and patch handoff |

Set `DESIGNPROOF_CAPTURE_API_URL` on the Vercel app to point at the capture backend. GitHub clone-and-run is local-only and should stay disabled on public hosts with `DESIGNPROOF_DISABLE_REPO_SETUP=1`.

For durable share links on Vercel, set `DATABASE_URL` from a Neon project (preferred) or link a Blob store (see [DEPLOY.md](./docs/DEPLOY.md)). For PR preview diagnosis CI, set the GitHub repo variable `DESIGNPROOF_PREVIEW_URL` to your stable Vercel URL.

Deployment guides:

- [Hybrid and single-platform deploy](./docs/DEPLOY.md)
- [Vultr capture backend](./docs/DEPLOY-VULTR.md)

---

## Contributing

Contributions are welcome. The highest-leverage additions are new detectors, stronger Studio skills, better evidence views, and tighter source mapping for harness workflows.

```bash
pnpm typecheck && pnpm test
```

The sample app under `fixtures/generic-app/` is intentionally bland input data, not the product itself. See [CONTRIBUTIONS.md](./CONTRIBUTIONS.md) for the attribution breakdown.

---

## License

Released under the [MIT License](./LICENSE).
