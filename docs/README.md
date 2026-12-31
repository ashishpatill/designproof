# DesignProof Documentation

Entry point for every DesignProof document. For a one-file agent entry index start at
[`../llms.txt`](../llms.txt); the machine-readable inventory is
[`manifest.json`](./manifest.json) and the doc rules are in
[`AGENT-DOCS-STANDARD.md`](./AGENT-DOCS-STANDARD.md). Run `pnpm docs:check` after doc
changes. **Status legend used across docs:**
**Shipped** (code in this checkout, tested) · **Local working-tree validation**
(landed locally with fixture-scale eval gates, committed on `master` 2026-12-30) · **Planned** (in the 2.0
Plan of Record, not built) · **External** (requires user-provided infrastructure, not
executed or claimed). Phases 0–5 of DesignProof 2.0 are **committed on `master`**
(baseline 2026-12-30) with fixture-scale local validation — see
[`VISION.md`](./VISION.md#8-current-state--what-is-shipped-vs-validated-vs-planned-vs-external).

> Root files `AGENTS.md`, `CLAUDE.md`, `INSTRUCTIONS.md`, `DESIGN.md` and `RULES.md` are
> gitignored local mirrors on maintainer machines. The tracked files linked below are
> authoritative for anyone cloning this repo. Tracked docs never link to ignored local
> files.

## Reading paths by audience

**New contributor** (first hour)
1. [`VISION.md`](./VISION.md) — what DesignProof is, who it is for, the thesis, what is
   real vs planned.
2. [`../README.md`](../README.md) — product overview, quick start, MCP tools.
3. [`01_DESIGN_SYSTEM.md`](./01_DESIGN_SYSTEM.md) — the Print-Atelier UI contract this
   repo dogfoods.
4. [`GOVERNANCE.md`](./GOVERNANCE.md) — authority order, standing rules, local gates.
5. [`FEATURE-MAP.md`](./FEATURE-MAP.md) — what ships today and what is 2.0.

**Coding agent** (load before editing)
1. [`../llms.txt`](../llms.txt) — concise entry index: reading order, commands, guardrails.
2. [`GOVERNANCE.md`](./GOVERNANCE.md) — binding rules and Definition of Done.
3. [`AGENT-GUIDE.md`](./AGENT-GUIDE.md) — package map, subagent roles, skills routing.
4. [`QUALITY-BAR.md`](./QUALITY-BAR.md) — UI/README bar and 2.0 quality gates.
5. [`TOOLS-AND-SKILLS.md`](./TOOLS-AND-SKILLS.md) — exact MCP/CLI/skill/plugin catalog.
6. [`plans/README.md`](./plans/README.md) — Plan of Record when doing roadmap work.
7. [`AGENT-DOCS-STANDARD.md`](./AGENT-DOCS-STANDARD.md) — doc layout, manifest schema and `pnpm docs:check` when editing docs or the kit generator.

**Maintainer / roadmap owner**
1. [`VISION.md`](./VISION.md) — flagship bets, goals, honest status.
2. [`plans/README.md`](./plans/README.md) — phase records, exit gates, gaps.
3. [`QUALITY-BAR.md`](./QUALITY-BAR.md) — acceptance bar + links to measured evidence.
4. [`FEATURE-MAP.md`](./FEATURE-MAP.md) · [`TOOLS-AND-SKILLS.md`](./TOOLS-AND-SKILLS.md).
5. Feature deep-dives under [`features/`](./features/) and specs under [`specs/`](./specs/).

**Product / design partner / external participant**
1. [`../README.md`](../README.md) — demo, features, platform compatibility.
2. [`VISION.md`](./VISION.md) — product thesis and guardrails.
3. [`features/designbench.md`](./features/designbench.md) +
   [`designbench-participating.md`](./designbench-participating.md) — benchmark and run
   protocol.
4. [`features/trusted-proof-network.md`](./features/trusted-proof-network.md) — what a
   verified receipt means and what still needs your CI/domain.

## Source of truth (one canonical home per topic)

| Topic | Canonical document | Notes |
|---|---|---|
| Product vision, users, thesis, bets, goals | [`VISION.md`](./VISION.md) | Summarises; does not replace the plans |
| Strategy detail, phase records, exit gates, open gaps | [`plans/README.md`](./plans/README.md) + the two plan documents | Facts/history live here |
| Standing rules, authority order, invariants, DoD, local gates | [`GOVERNANCE.md`](./GOVERNANCE.md) | Tracked mirror of root `INSTRUCTIONS.md`/`RULES.md` |
| Agent orchestration, package map, roles, skills routing | [`AGENT-GUIDE.md`](./AGENT-GUIDE.md) | Tracked mirror of root `AGENTS.md`/`CLAUDE.md` |
| Feature status → code/skills map | [`FEATURE-MAP.md`](./FEATURE-MAP.md) | Shipped vs Phase 0–5 vs planned |
| Exact MCP tools, CLI verbs, plugins, skills, rules | [`TOOLS-AND-SKILLS.md`](./TOOLS-AND-SKILLS.md) | Catalog truth also in code |
| Product UI/README bar and 2.0 quality gates | [`QUALITY-BAR.md`](./QUALITY-BAR.md) | Historical template locks kept, clearly marked |
| DesignProof's own UI design contract (Print Atelier) | [`01_DESIGN_SYSTEM.md`](./01_DESIGN_SYSTEM.md) + [`../design-tokens.json`](../design-tokens.json) | Machine-checked tokens |
| Product overview, install, demo, platform table | [`../README.md`](../README.md) | Public-facing |
| Dated change history | [`../CHANGELOG.md`](../CHANGELOG.md) | Prepend entries when code lands |
| Feature deep-dives | [`features/`](./features/) | One file per shipped/landed area |
| Contribution scope & attribution | [`../CONTRIBUTIONS.md`](../CONTRIBUTIONS.md) | Fixture vs product code |
| Agent entry index | [`../llms.txt`](../llms.txt) | llmstxt-style concise pointer list |
| Canonical doc inventory & schema | [`manifest.json`](./manifest.json) + [`AGENT-DOCS-STANDARD.md`](./AGENT-DOCS-STANDARD.md) | Enforced locally by `pnpm docs:check` |

## Full documentation index

### Canonical docs (this folder)

- [`VISION.md`](./VISION.md) — vision, target users, jobs-to-be-done, thesis, six
  flagship bets, guardrails, what it is/is not, measurable goals, status snapshot.
- [`GOVERNANCE.md`](./GOVERNANCE.md) — authority order, mission, standing rules, 2.0
  invariants, UI/fixture rules, local verification commands, Definition of Done.
- [`AGENT-GUIDE.md`](./AGENT-GUIDE.md) — shipped/2.0 package map, subagent roles and
  model pins, skills routing, feature→docs→code map, agent working loop.
- [`AGENT-DOCS-STANDARD.md`](./AGENT-DOCS-STANDARD.md) — agent-first documentation
  standard, required doc set, manifest schema, Project Design Kit alignment and
  `pnpm docs:check`.
- [`manifest.json`](./manifest.json) — machine-readable inventory of canonical docs
  (path, title, purpose, audience, status, source-of-truth topics, last verified).
- [`QUALITY-BAR.md`](./QUALITY-BAR.md) — product site/README bar, historical template
  locks (superseded items marked), 2.0 quality gates.
- [`FEATURE-MAP.md`](./FEATURE-MAP.md) — feature status table with code areas and
  links.
- [`TOOLS-AND-SKILLS.md`](./TOOLS-AND-SKILLS.md) — Cursor skills, 2.0 CLI/packages,
  MCP server, plugins, rules, hooks, model pins.
- [`01_DESIGN_SYSTEM.md`](./01_DESIGN_SYSTEM.md) — full Print-Atelier design system,
  tokens, components, dogfood checklist.
- [`../design-tokens.json`](../design-tokens.json) — machine-checked fonts/colours.

### DesignProof 2.0 Plan of Record

- [`plans/README.md`](./plans/README.md) — index, Phase 0–5 records, honest gaps.
- [`plans/2026-12-27-designproof-2.0-strategy-and-delivery-plan.md`](./plans/2026-12-27-designproof-2.0-strategy-and-delivery-plan.md)
  — Contract → Prove → Remember, flagship bets 1–5, market analysis, roadmap,
  success metrics, guardrails.
- [`plans/2026-12-27-designproof-2.0-addendum-adaptive-creative-loop-and-data-foundry.md`](./plans/2026-12-27-designproof-2.0-addendum-adaptive-creative-loop-and-data-foundry.md)
  — sixth flagship: Adaptive Creative Loop, Self-Improvement L0–L4, Skill
  Intelligence, Design Data Foundry.
- [`plans/2026-12-30-designproof-2.0-addendum-frontier-trajectory-moat-and-user-work-data-flywheel.md`](./plans/2026-12-30-designproof-2.0-addendum-frontier-trajectory-moat-and-user-work-data-flywheel.md)
  — proposed strategic addendum (decisions pending): trust-layer positioning,
  Receipt v2 artifact binding, Judge Admission Protocol, raw-event pairwise
  memory, consent-first work flywheel, DesignBench integrity and verification
  environments.

### Feature deep-dives

- [`features/capture-diagnose-prove.md`](./features/capture-diagnose-prove.md) — the
  shipped core loop.
- [`features/mcp-plugin.md`](./features/mcp-plugin.md) — MCP plugin, plugins,
  install/platform surface.
- [`features/training-data-mcp-sink.md`](./features/training-data-mcp-sink.md) —
  legacy developer-only training sink.
- [`features/design-data-foundry.md`](./features/design-data-foundry.md) — Phase 4
  Foundry, Skill Intelligence, training recipes, ablation.
- [`features/designbench.md`](./features/designbench.md) — Phase 5 DesignBench open
  suite, scoring, leaderboard, sealed holdout.
- [`features/trusted-proof-network.md`](./features/trusted-proof-network.md) — Phase 5
  Ed25519/OIDC/DSSE trusted replay, staleness, badges, verify page.
- [`features/team-cloud-scaffolding.md`](./features/team-cloud-scaffolding.md) —
  Phase 5 team sync, RBAC/SSO, metering, audit, flags, local API stub.
- [`features/rule-packs-sdk.md`](./features/rule-packs-sdk.md) — Phase 5 third-party
  rule-pack protocol and secure loader.
- [`features/auth-and-account.md`](./features/auth-and-account.md) — Neon Managed
  Auth flow, account API, security checklist, auth UX/accessibility and live smoke
  checklist.
- [`features/billing-and-paywall.md`](./features/billing-and-paywall.md) — Dodo
  Payments adapter boundary, checkout/portal/webhook hardening, subscription
  entitlement state machine, free caps/paywall wiring, pricing/settings UX and live
  Dodo verification checklist.

### Specs, guides and programmes

- [`designbench-participating.md`](./designbench-participating.md) — external
  participant guide for running and scoring DesignBench locally.
- [`specs/mcp-apps-review-surface.md`](./specs/mcp-apps-review-surface.md) — MCP Apps
  review-surface spec + data prototype (no host integration).
- [`one-system-dss-wss-design-proof-plan.md`](./one-system-dss-wss-design-proof-plan.md)
  — DSS/WSS integration plan and born-verified component library (extended by 2.0).
- [`DEPLOY.md`](./DEPLOY.md) — hybrid Vercel + Render/Docker/Vultr deployment and
  secrets handling.
- [`DEPLOY-VULTR.md`](./DEPLOY-VULTR.md) — Vultr capture-backend guide.
- [`research/2026-12-30-competitive-design-iteration-landscape.md`](./research/2026-12-30-competitive-design-iteration-landscape.md)
  — competitive research: OpenDesign deep dive and how the wider design-agent
  market grounds, critiques, iterates, remembers and verifies designs.
- [`research/2026-12-30-frontier-llm-trajectory-moat-and-user-work-data-flywheel.md`](./research/2026-12-30-frontier-llm-trajectory-moat-and-user-work-data-flywheel.md)
  — multi-iteration research: frontier LLM trajectory, moat analysis and the
  consent-gated user-work data flywheel.

### Skill stubs (planning docs, not runtime skills)

- [`skills/README.md`](./skills/README.md) — stub vs runtime twin policy and table.
- Stubs: [`designproof-anti-slop.md`](./skills/designproof-anti-slop.md),
  [`designproof-tells-registry.md`](./skills/designproof-tells-registry.md),
  [`designproof-taste-loop.md`](./skills/designproof-taste-loop.md),
  [`designproof-diagram.md`](./skills/designproof-diagram.md),
  [`designproof-demo-promo.md`](./skills/designproof-demo-promo.md),
  [`designproof-motion-timeline.md`](./skills/designproof-motion-timeline.md),
  [`designproof-physics-fold.md`](./skills/designproof-physics-fold.md),
  [`designproof-shader-band.md`](./skills/designproof-shader-band.md),
  [`designproof-audio-caption.md`](./skills/designproof-audio-caption.md),
  [`designproof-render-ship.md`](./skills/designproof-render-ship.md),
  [`later/README.md`](./skills/later/README.md).
- Runtime skills (when present locally) live under `.cursor/skills/` and
  `agent-skills/web-design/`; see [`TOOLS-AND-SKILLS.md`](./TOOLS-AND-SKILLS.md).

### Code-adjacent docs (outside `docs/`)

- Root: [`README.md`](../README.md) · [`CHANGELOG.md`](../CHANGELOG.md) ·
  [`CONTRIBUTIONS.md`](../CONTRIBUTIONS.md) · [`LICENSE`](../LICENSE).
- Phase 1 package docs: [`packages/contract/README.md`](../packages/contract/README.md)
  · [`packages/scan/README.md`](../packages/scan/README.md) ·
  [`packages/probe/README.md`](../packages/probe/README.md) ·
  [`packages/budget/README.md`](../packages/budget/README.md) ·
  [`packages/receipt/README.md`](../packages/receipt/README.md) ·
  [`packages/eval/README.md`](../packages/eval/README.md).
- Training recipes: [`training/README.md`](../training/README.md) (external GPU steps;
  data validation runs locally).
- Trusted-replay CI templates: [`ci/README.md`](../ci/README.md) (templates only, not
  executed here).
- Example third-party rule pack:
  [`examples/rule-packs/accent-pack/README.md`](../examples/rule-packs/accent-pack/README.md).
- Detector corpus: [`fixtures/corpus/README.md`](../fixtures/corpus/README.md).

### Documentation maintenance

- Agent entry index: [`../llms.txt`](../llms.txt). Edit it only when the reading order,
  commands or guardrails change.
- Canonical inventory: [`manifest.json`](./manifest.json). Every non-ignored Markdown doc
  must have one entry unless it matches an explicit generated exclusion.
- Local gate: `pnpm docs:check` validates manifest schema/coverage, required canonical
  docs, existence and relative links/anchors (including `llms.txt`), and blocks links to
  gitignored local-only files. See [`AGENT-DOCS-STANDARD.md`](./AGENT-DOCS-STANDARD.md).
- Generated kit fixture docs under `fixtures/v2/project-kit-sample/` are regenerated by
  `pnpm kit:sample`, not hand-edited; see [`plans/README.md`](./plans/README.md).
- Git workflow for autonomous agents (frequent semantic commits, frequent pushes,
  short-lived branches and worktrees, rebase before merge, never force-push shared
  branches): [`GOVERNANCE.md` §8 Autonomous Git workflow](./GOVERNANCE.md#8-autonomous-git-workflow).

### Local-only / not committed

Local maintainer research under `research/` (gitignored, not published) includes the
design-LLM training-data survey, motion/animation survey, sport-site vernacular
research, the recursive-improve learnings/ledger, and plumbing/design-data notes. Do
not link to these from tracked docs or copy their contents into tracked files.
