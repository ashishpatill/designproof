# DesignProof 2.0 — Strategy & Delivery Plan

Status: Plan of record — approved direction 2026-12-27; implementation not started; phases gated by exit criteria.
Scope: DesignProof (formerly Tell Proof), repo `ashishpatill/designproof`.
Companion: `2026-12-27-designproof-2.0-addendum-adaptive-creative-loop-and-data-foundry.md`.

---

## 1. Executive verdict

DesignProof already has the broadest **end-to-end design loop** in the market: capture → diagnose → art-direct → draft patch → prove before/after → author. No single OSS repo or commercial tool covers that loop.

The attached research briefs describe the right *next layer* — a deterministic verification engine, contracts, receipts and an eval harness. The mistake would be to ship that as "48 more rules and a CLI." The market has moved: prompt skills and slop detectors are becoming free at massive scale, Google's `DESIGN.md` is becoming an interchange format, and frontier models are getting better at taste.

**The winning position is not another design generator or rule list. It is the independent design assurance layer for AI-built software.**

**Thesis: Contract → Prove → Remember.**

- **Contract** — turn design intent (`DESIGN.md`, tokens, grammar, brand DNA, budgets, exceptions) into a provenance-locked, machine-checked contract.
- **Prove** — deterministically verify rendered UI across routes, states, viewports, motion and accessibility, and emit a signed, replayable **Design Proof Receipt** with strict separation between proof, provisional estimates and taste.
- **Remember** — keep project/team design decisions, rejected directions, exceptions and house tells so every agent and session stays coherent and does not converge on the same AI style.

---

## 2. What DesignProof already does better — protect these

| Strength | What exists today |
|---|---|
| **Full design loop** | Capture, 21 detectors (13 genericness tells + 8 drift), taste verdicts, art direction, source-grounded patches, disposable proof checkout with recapture/revert, Studio authoring |
| **Rendered composition evidence** | Frame/fold tells (`TitleOnFold`, `MobileFirstScreen`, `FrameGutter`, `BlankStretch`) with screenshot-region evidence |
| **Proof sandbox & scenario matrix** | `tell_proof_verify` (patch + preview modes), before/after scores, banned tells, regression signals, bounded critique (3 rounds × 3 fixes), matrix across route × viewport × theme × interaction × auth |
| **Dated tells registry** | Every tell has status, dated provenance, enforcement truth (`enforcedInProof`), and fix *procedures* (not recipes) |
| **Authoring & craft** | 18–19 offerings, site-kind routing, staged 8-stage primitives, named themes, swap test, motion review, preview performance budgets, 50+ craft skills |
| **Agent distribution** | 11 typed MCP tools, `tell` CLI, Cursor + Codex plugins, 19-host compatibility catalog, in-repo hooks |
| **Honest stance** | `tell_apply` never writes files; human approval; local CI; explicit "not a replacement for functional/a11y/security testing" |

**Where DesignProof is behind:** edit-time/Stop enforcement, source-level design-system contracts, provenance-validated `DESIGN.md`/DTCG, signed receipts and meta-validation, stateful runtime probing, motion evidence, cross-route variant budgets, planted-defect evaluation, persistent design memory, native platforms, and separation of proof from taste in the verdict model.

---

## 3. What the repos — and the wider OSS market — do better

- **Distribution giants:** `Leonxlnx/taste-skill` (~134k★; skill + `consistency.mjs` + Stop hook) and `pbakaus/impeccable` (~131.6k★; 63-rule Rust CLI + design hook scanning every UI edit) are prompt-first with light enforcement.
- **Enforcement-first tools worth studying:** `google-labs-code/design.md` (~30k★; spec + lint/diff/DTCG/Tailwind export — becoming the interchange standard), `shadcn-ui/lint` (agent-first Tailwind linter with per-component policies and fixes), `plugin87/ux-ui-agent-skills` (52 objective gates, 16 frameworks), `auteur` (slopscan/motionqa/systemscan/chromadiff), `bitjaru/styleseed` (hash-locked per-screen rule bundles), `KyaniteLabs/tastecheck` (CDP probes via network-filtering proxy; `not_run ⇒ HOLD`), `Paldom/design-system-skills` (DESIGN.md + evidence ledger), `EnchStyle/ui-ux-audit-skill` (severity registry + report-arithmetic validator), `colbymchenry/frontend-audit-skill` (mockup-vs-live 4-input diff), `funboy322/avoid-ai-design` (second-order defaults + model-default drift), `Moddingflow/better-design` (anti-rut direction deal), `codeswithroh/tastemaker` (persistent `profile.md` / `style-lock.md` / `decisions.log`), `dickwu/apple-design-skill` / `wholiver/swiftui-design-skill` (native packs), `CarGod/ai-ui-design-skills` (AI-chat UI rules).

| Capability | Best in class | Gap in DesignProof today | What we adapt |
|---|---|---|---|
| Edit-time + Stop enforcement | impeccable, taste-skill, auteur, XIAS | MCP is pull-based; in-repo hook only lints dogfood files | `designproof scan` in PostToolUse, fail-closed Stop, git pre-commit, CI action |
| Contract & provenance | Paldom, styleseed, google-labs `design.md` | `parseDesignDoc` only extracts fonts/hex strings | DTCG 2025.10 validator, provenance ledger, hash-locked grammar bundles; import/export Google `design.md` |
| Source-level design-system lint | shadcn/lint, onsystem, tinte | None general | AST rules with fix-bearing diagnostics; component `cva`/`tv` variant + prop checks |
| State-aware variant budgets | auteur `systemscan` | Single URL; no cross-route clustering | Route crawl, state stripping, per-role budgets, Variant Tile Sheets, B&W silhouettes |
| Rendered truth probe | EnchStyle, tastecheck, Paldom | Capture exists, but no composited-pixel contrast, focus-paint delta, touch targets, accessible names, optical geometry | Probe rules with tie-breakers; isolated network proxy; `not_run` never passes |
| Honest motion & state matrix | auteur `motionqa`, genjutsu `kai`, tastecheck | Motion packs/budgets not measured in browser | Headed DPR-2 production-only motion QA; state/environment matrix |
| Mockup convergence | frontend-audit-skill, refdiff | None | 4-input Figma/PNG parity (goal + live + computed CSS + region geometry) |
| Agent-UI rules | CarGod, wwewtech | Generic detectors only | Dedicated `agent-ui` grammar + streaming fixture harness |
| Persistent design memory | tastemaker, better-design | Only web localStorage profile; no project memory or anti-rut dealing | Design Genome + decision/exception ledger + anti-rut dealer |
| Eval rigor | EnchStyle, apple-design-skill, refdiff | Unit tests + fixtures, no planted-defect metrics | `dp-eval` fixture suite + precision/recall/TDR/determinism/agent-repair gates |

**Commodity vs. moat:** regex slop lists, prompt-only skills, axe/contrast checks, basic multi-viewport capture, token generators, `DESIGN.md` linting, MCP plumbing are commodity. **Moat:** measured efficacy of the verification loop, precision/calibration and rule endurance, convergent fixing, licensed grounding corpus, evidence integrity (replay, isolation, signing), and workflow/data lock-in.

---

## 4. What the market, experts and frontier models say

### 4.1 Commercial whitespace

- **Authoring is commoditizing:** v0 Design Mode, Lovable Design Systems, Bolt Design System Agents, Replit Agent 4, Figma Make/agent/MCP/motion, Framer 3.0 audits, Webflow, Wix Studio Two, Relume, Subframe, Magic Patterns, Tempo Visual Review, Paper, Google Stitch `DESIGN.md`, Claude Design, design-to-code plugins — every one now bundles design-system awareness and an agent.
- **Verification is agent-native but fragmented:** Chromatic for agents, Percy Visual Review Agent, Applitools MCP, Storybook MCP, Polypane, axe MCP, Stark, Level Access, Argos, Tempo Visual Review; Figma's AI design QA agent checks *design files*, not shipped UI.
- **The unowned cell:** independent, rendered-code design-quality verification for AI-written UI — across agents and stacks, covering art direction, design-system conformance, stateful runtime, accessibility and auditable proof.
- **Window is closing:** signed receipts and staleness-bound visual proof are appearing (Oct 2026); MCP Apps (Jan 2026) enables in-chat review boards. Move now.

### 4.2 Evidence from practitioners and researchers

- **AI lowers the floor but not the ceiling.** Dylan Field (Figma, Jun 2026): vibe-coded UX is wrong "at a conceptual level," not just at pixels. CHI 2026: visually high-scoring AI UIs still fail error recovery, prevention, efficiency and help. NN/g 2026: AI lacks trade-off judgment.
- **LLM judges are weak proxies.** ICSE 2026: best of multiple LLMs agreed poorly with 39 HCI experts on 84 AI-generated UIs (best r = 0.546). `DiffSpot` (2026): best of 13 VLMs found only 40.7% of fine-grained UI changes; hard-tier recall <23%. Vercel: "Use evidence, not taste"; "Never claim visual verification from code alone."
- **Optional tools don't get called.** Vercel found agents failed to invoke an available design skill 56% of the time. Enforcement must be automatic (hooks/CI), not an MCP the model may forget.
- **Constraints beat freedom.** PLOS One (Nov 2026): constrained generation outperformed unconstrained by +18.9% visual design, +13.3% UX, +19.6% business effectiveness. Vercel `design.md`: 57% fewer known failures — yet every output still had at least one ship-blocking issue. zeroheight (May 2026): 59% of design-system teams report UI bypassing the system; 21st Design System Bench (Nov 2026): 61% reuse of same component, 15% another, 7% hand-built.
- **AI convergence is measurable.** HumanSignal (Oct 2026, 100 sites, 10 models): Inter in 47%, gradients in 91%, shadowed cards in 88%; 8/10 models chose nearly the same teal for telemedicine. Design Arena (Jul 2026): models already learn to suppress purple/bento clichés — static slop lists decay; user-specific context and proof endure.
- **Quality failures are concrete.** Designpixil (Sep 2026): 40% of 409 Lovable apps had ≥3 of 5 default markers vs 8% of YC sites. OverlayQA: ~160 issues per app, 40–50% layout, tokens ignored. WebAIM Million 2026: 95.9% of top 1M homepages fail, 56.1 errors/page (+10.1%), reversing six years of gains; W4A 2026: AI-generated interfaces at 29% WCAG compliance across 21,880 assessments; AudioEye: 15/15 AI-built sites failed Level A while 81% of developers thought they passed.
- **Accessibility is now a deadline:** EAA in force since 28 Jun 2025; French court ordered Carrefour to remediate within six months (Jun 2026, €500/day); ADA Title II deadlines Apr 2027 / Apr 2028; EN 301 549 v4.1.1 moves to WCAG 2.2 AA.
- **Own the 90→100%.** States, edge cases, error recovery, loading, empty, motion and localization are where AI stops and trust is won. Motion is now first-class at Figma Config 2026, Material 3 Expressive and Apple's Liquid Glass — but models still review stills and "design blind" to motion.
- **Roles merge.** Figma 2026 AI Report: 41% of designers now do development, 60% of developers do design; review and multiplayer are where quality happens.

### 4.3 Frontier model trajectory

- **One-shot page generation approaches human golden pages:** Frontier Design (Nov 2026) — human golden 1739 vs Claude Fable 5.2 1714; Design Arena top 10 within 56 Elo (Dec 2026). Design2Code saturated (0.948).
- **Commoditizing:** screenshot critique, palette extraction, basic a11y lint, browser driving, image-to-code.
- **Still unsolved:** multi-turn/multi-screen drift ("forgetting"), state coverage, motion, legal evidence, long-horizon computer use (OSWorld 2.0 ~44% binary; VisualWebArena 54–58% vs human 88.7%), exact fine-grained diff perception, self-grading bias.
- **New possibilities:** image models (Nano Banana 2.1, GPT Image 2.5) produce legible mockups; motion-aware models (GPT-6.3 Astra sees video/audio); per-repo agent memory (`MEMORY.md`); MCP Apps review surfaces; signed receipts.
- **Implication:** bet on **independent verification, proprietary context/memory, stateful/legal evidence, and an open standard + benchmark**, not "AI has no taste forever."

---

## 5. The five first-of-its-kind bets

### 5.1 Design Proof Receipt + Open Verifier — "attestation standard for UI quality"

Canonical commit-bound receipt (RFC 8785 JCS + SHA-256): environment, pinned registry/tool versions, contract hash, bundle hash, gates, findings with locators/predicates/tie-breakers, verified vs provisional vs taste counts, explicit `unverified_gaps`, artifact hashes (screenshots, tile sheets, silhouettes), verdict caps.

**Upgrade over attached docs:** a self-hash is integrity, not authenticity. Local receipts are **self-attested** only. Trusted proof requires:

- re-execute pinned verifier in clean checkout/CI from the lockfile;
- sign (Ed25519 / OIDC / Sigstore-style) with a key the coding agent cannot access;
- reproducible isolated probe (network-filtering proxy, fixed clock/seed, production build required);
- `not_run` required gate ⇒ `PROVISIONAL`/HOLD, never PASS;
- staleness invalidation when commit, `DESIGN.md`, tokens or compiled bundle change;
- contract/exception diffs human-reviewed (CODEOWNERS); inline `dp-ignore` rejected unless declared in contract.

Ships as `designproof verify-receipt`, public verify URL, PR comment, "DesignProof Verified" badge, open verifier spec/SDK.

### 5.2 Design Genome + Design Memory — the anti-convergence moat

- **Contract:** `designproof.contract.json` (or `DESIGN.md` with Google `design.md`/DTCG 2025.10 import-export and provenance ledger) → `.designproof/contract.lock.json` + grammar-scoped hash-locked bundles.
- **Brand-DNA extraction:** computed CSS/DOM as ground truth (screenshots for verification, not extraction).
- **Decision memory:** append-only ledger of accepted/rejected directions, rationale, expiry-bound exceptions, house tells, swap-test outcomes; local-first, optional team sync.
- **Anti-rut dealer:** never deal the model's top-two habits; ledger of recent builds/fonts/hues; seeded generators; house-tell self-check so DesignProof's own recommendations don't become the next cliché.
- This compounds as proprietary customer context that a model release cannot copy.

### 5.3 Stateful Runtime + Agent-UI Assurance — owning the 90→100%

- **State/environment matrix:** routes × roles × states (hover, focus-visible, active, disabled, loading, empty, error, validation, long content) × environments (360/768/1280, 200% zoom/reflow, RTL, forced-colors, dark/light, reduced motion, print) with mocked latency/empty responses; coverage map shows what was actually rendered; contract can fail PRs on coverage gaps.
- **Agent-UI grammar pack (first standard):** streaming layout stability (CLS outside active bubble; composer must not move), scroll-lock escape on wheel-up during streaming, real interruptible Stop (DOM stops within 300 ms), destructive approval gate (scope/diff preview, separated Approve/Reject, no bare-Enter approval), tool-trace hygiene with text+icon status, citation grounding, inline-diff accessibility (not color alone), composer ergonomics (chips, Enter vs Shift+Enter).

### 5.4 Accessibility Evidence Vault

Rendered WCAG 2.2 AA checks (composited contrast, focus paint visibility, accessible names via Chromium accessibility tree, target size, zoom/reflow, keyboard traps, motion) + axe-core supplementary coverage + documented manual checklist for undecidable criteria. Exports a dated, hashed **evidence pack** (JSON + HTML/PDF + artifacts + registry version) mapped to EAA / ADA Title II / EN 301 549, with a VPAT/ACR draft. Integrate with axe/Stark; be the independent rendered/evidence layer. Never call it legal certification.

### 5.5 Open DesignBench + Verified Program — category flywheel

Two-tier eval harness with fixtures: broken apps planting defects across all rules, clean controls, deliberately unconventional controls (brutalist/editorial contract), adversarial decoys (states vs variants, exempted art), and integrity-tamper pack. Metrics: precision, recall, control FPR, tie-breaker discrimination, determinism Jaccard, contract tamper, agent regression-free repair; hard release gates.

Publish it: **"DesignBench — SWE-bench for design quality"** with leaderboard across agents/models (evidence-driven, reproducible), periodic **State of AI-Built UI** report, and component certification ("born verified" scorecard). Makes DesignProof the standard, not just a tool.

---

## 6. Capability plan & priority

Initial scope: ship **24–30 high-confidence deterministic rules** in Phase 1, not all 48 at once. Every rule admitted only with ≥2 planted positives and ≥1 decoy fixture, a declared tie-breaker, and a registry entry.

| Priority | Capability | Adapted from | DesignProof implementation |
|---|---|---|---|
| **P0** | Contract compiler | Paldom, styleseed, google-labs `design.md` | `designproof compile`: `DESIGN.md` + DTCG 2025.10 + provenance + component-prop checks; hash-locked grammar bundles; import/export Google format |
| **P0** | Rule registry + Receipts v1 | EnchStyle, auteur, tastemaker | `VERIFIED_PROOF / PROVISIONAL_ESTIMATE / TASTE_JUDGMENT`; P0/P1/P2/ADVISORY; verdict caps; `verify-receipt`; JCS+SHA-256; tamper tests |
| **P0** | CLI + hooks + CI | impeccable, taste-skill, auteur | `designproof init`; commands `compile, scan, probe, budget, verify, verify-receipt`; PostToolUse fast scan; fail-closed Stop with retry cap; git pre-commit; GitHub Action/GitLab template; MCP wraps same engine |
| **P0** | Static scanner v1 | auteur, avoid-ai-design, shadcn/lint | OXC/LightningCSS AST; ~10–12 rules: raw hex/arbitrary tokens, alias flattening, undeclared scales, layout-thrash, reduced-motion, overscroll, missing state hooks, 1st/2nd-order slop signatures |
| **P0** | Runtime probe v1 | EnchStyle, tastecheck, auteur | Reuse capture; add composited-pixel contrast, viewport overflow, overlap/clipping, touch targets, accessible names, focus paint delta, concentric radii, popover transform-origin, asymmetric OKLCH chroma/lightness ceiling; network-isolated page; `not_run ⇒ HOLD` |
| **P0** | Route variant budgeter | auteur `systemscan` | Multi-route crawl; strip states; fingerprint controls; enforce per-role budgets; Variant Tile Sheet PNG + B&W silhouette |
| **P0** | Eval harness v1 | EnchStyle, apple-design-skill | 4–6 fixtures first (broken, clean, unconventional, decoy/tamper); precision/recall/TDR/determinism; CI baseline; rule admission gate |
| **P0** | Epistemic UI fix | tastemaker, ICSE evidence | Proof gates separate from genericness score; taste advisory and contestable; pluggable model provider, deterministic default; no blended "design score" in gates |
| **P1** | State/environment matrix | EnchStyle, tastecheck, XIAS | Mocked latency/empty/error; validation; zoom 200%/reflow; RTL; forced-colors; reduced-motion; coverage map; rules DP-STATE-* |
| **P1** | Agent-UI grammar + streaming fixture | CarGod, wwewtech + research | 8 rules DP-AGENT-001..008; SSE fixture; Playwright wheel/keyboard/observers |
| **P1** | Honest motion QA | auteur `motionqa`, genjutsu | Headed DPR-2 production builds; p95 frame time, long tasks, reduced motion; headless/dev ⇒ `SKIPPED_UNVERIFIED` gap, never PASS |
| **P1** | Accessibility Evidence Pack | axe/Stark integration, compliance deadlines | WCAG 2.2 AA runtime checks + axe supplement; EAA/ADA/EN 301 549 evidence export; VPAT draft; manual checklist; hashed/dated archive |
| **P1** | Mockup/Figma parity | frontend-audit-skill, refdiff | Goal PNG + live PNG + computed CSS + region geometry; property-level diff actions; Figma MCP token import; parity gate |
| **P1→P2** | Design Genome + Memory | tastemaker, better-design + research | Start ledger schema P1; GA in Phase 3: brand-DNA, decision/exception ledger, anti-rut dealer, house-tell self-check |
| **P2** | Grammar packs + single-playbook context | styleseed, anti-ui-slop | dashboard, marketing, editorial, agent-ui, mobile-native (later commerce, docs); compile only active rules; exception expiry |
| **P2** | Native / app platforms | apple-design-skill, swiftui-design-skill, genjutsu, ai-design-check | React Native/Expo first, then Flutter, SwiftUI (simulator, macOS lane), Compose (screenshot/instrumentation); shared contract + platform packs (HIG/Liquid Glass, Material 3 Expressive) |
| **P2** | Content & brand-asset integrity | BoilerplateCopyTell, apple Brand Asset Protocol | Placeholder/fake KPI/unverifiable claim checks; official logo/font/asset verification with license ledger |
| **P2** | Staged authoring with receipts (BIM-203) | current `staged.ts` + research | Each approved stage gets a receipt; swap test + motion review gates; single dispatcher tool rather than 8 new tools unless decided otherwise |
| **P2** | Born-verified component catalogue | one-system plan | Component admission scorecard; every component certified against contract; CI re-verification |
| **P3** | Public DesignBench + report | research | Open fixtures + leaderboard + periodic report; agent/model comparisons |
| **P3** | Hosted CI/attestation + network | research | Trusted replay/signing, public verify URL, PR bot, badge, MCP Apps review board, team memory sync, SSO/audit, paid tiers |

---

## 7. Architecture & trust model

Keep the pnpm monorepo and `@tell/*` internal scope; do **not** create a parallel `@designproof/*` universe. Expose product as DesignProof with a `designproof` CLI (`tell` alias) and keep `tell_*` MCP tools compatible.

```text
packages/schema      ← extend: tiers, severities, receipt v1, contract, grammar, eval manifest
packages/contract    ← NEW: DESIGN.md/DTCG validator, provenance, bundle compiler
packages/scan        ← NEW: fast static AST scanner (zero browser)
packages/core        ← existing capture/fingerprint/detectors (probe helpers move/extend)
packages/probe       ← NEW: multi-viewport DOM/contrast/a11y/optical/state/motion probes
packages/budget      ← NEW: route crawler, state-aware variant clustering, tile sheets
packages/receipt     ← NEW: rule registry, JCS canonicalizer, meta-validator, sign/verify
packages/eval        ← NEW: fixtures, matcher, metrics, baselines, tamper suite
packages/memory      ← NEW: genome, decision/exception ledger, anti-rut
packages/grammars    ← rule packs as data per grammar
packages/taste       ← keep model taste advisory; pluggable provider
packages/redesign    ← contract-aware repair packets
packages/design-skills ← authoring stays (staged, templates, swap test)
packages/mcp, cli    ← same engine; hooks, CI, MCP surfaces
apps/web             ← receipt viewer / evidence report / review room (not dashboard-first)
```

**Verification pipeline**

```text
DESIGN.md + tokens + assets
  │ designproof compile
  ▼
contract.lock.json + bundle.<grammar>.json   (provenance + hashes)
  │
  ├─ edit ─► designproof scan (PostToolUse, <150ms) ─► P0 fix hints on stderr
  │
  └─ turn-end / PR ─► designproof verify
        serve production build
        → probe DOM / contrast / a11y / optical / states / motion
        → crawl routes, fingerprint controls, enforce variant budgets
        → receipt (JCS, tiers, verdict caps, unverified gaps, artifact hashes)
        → trusted CI replay + signing → PR comment / badge / evidence pack
        → Design Memory update (decisions, exceptions, rejected directions, house tells)
```

**Trust boundaries**

- Local hooks give fast feedback and are **not** tamper-proof: store hook loop state outside the repo (not `.designproof/` inside working tree as in the attached draft code); treat local receipts as self-attested.
- Trusted receipts come from re-running a pinned CLI/action in clean environment and signing with CI/OIDC keys; receipts stale when code/contract changes.
- Contract/allowlist changes versioned and human-reviewed; inline ignores rejected unless declared in contract with rationale and expiry.
- MCP surface small: upgrade `tell_proof_verify` to full verify returning a receipt; add `tell_contract`, `tell_verify`, `tell_memory` (catalog change requires schema + drift guard + docs in same PR). Staged flow via dispatcher if BIM-203 proceeds.
- Model independence: taste providers pluggable; no mandatory Gemini; every LLM output advisory and human-overrulable.

---

## 8. Delivery roadmap & exit gates

| Phase | Scope | Exit gate |
|---|---|---|
| **0 — Foundation** (1–2 wks) | Naming/brand consolidation, schema v2, registry skeleton, receipt fixture, eval fixture baseline, hooks and DTCG spikes | Existing 734 tests green; sample receipt passes `verify-receipt`; tamper cases rejected; BIM-203 decision recorded |
| **1 — Proof core** (4–6 wks) | P0: contract compiler, ~24–30 rules (static+probe+budget), receipts, CLI, PostToolUse + Stop hooks, pre-commit, GitHub Action, eval v1, integrate `tell_proof_verify`; fix-bearing diagnostics | Precision ≥98% (target 99%), P0 recall 100% goal/≥98 floor, 0 control FPs, TDR ≥97%, tamper 10/10, determinism J=1.0; verify ≤20s on fixture; contract tamper 0 |
| **2 — Stateful assurance** (4–6 wks) | P1: state/environment matrix, Agent-UI grammar + streaming fixture, headed DPR-2 motion lane, accessibility evidence pack, mockup parity beta, receipt UI polish | State/agent/motion fixtures pass; headed CI certifies motion; EAA/ADA evidence export works; every new rule has ≥2 positives + ≥1 decoy; `not_run` gates yield PROVISIONAL |
| **3 — Memory & platforms** (6–8 wks) | P2: Design Genome/Memory + anti-rut, grammar packs + single-playbook bundles, content/asset integrity, native lane (RN first, then Flutter/SwiftUI/Compose), staged flow with receipts, component certification | Same contract across web + one native target; pilot shows reduced direction repetition and design-system bypass; automatic hook invocation = 100% post-install |
| **4 — Standard & network** (ongoing) | P3: public DesignBench + leaderboard + State of AI-Built UI report; hosted trusted replay/signing, public verifier, badge, PR bot/MCP Apps, team memory sync, SSO/audit; SDK/rule packs | External repos adopt `designproof verify`; benchmark reproducible; paying teams; category citations |

Sizing assumes 1–2 focused engineers for Phases 0–2 and 2–3 for Phases 1–3; Phases 1–2 are the critical path.

---

## 9. Success metrics

| Layer | Metrics |
|---|---|
| **Engine** | Precision ≥98–99%, P0 recall ≥98–100%, control FPR 0, TDR ≥97%, tamper 10/10, determinism Jaccard 1.0, verify ≤20s fast / headed lane bounded, `verify-receipt` <50ms |
| **Agent-in-the-loop** | Post-install automatic hook/CI invocation 100%; regression-free repair ≥85% within 3 loops; contract tamper 0%; median time-to-green |
| **Customer outcomes** | Time-to-first-receipt <5 min; a11y P0 defects on gated repos → 0; repeat corrections and fixed-defect regressions ↓; design-system bypass rate ↓ in pilots; accessibility evidence packs generated |
| **Category/business** | Weekly verified repos; signed/replayed receipts; DesignBench participants; external rule-pack/SDK adopters; paid team conversion; "State of AI-Built UI" citations |

---

## 10. Second-pass review — what changed after the future-capability pass

1. **Lead with the proof protocol, not the rule count.** Rules decay; attestation, stateful evidence, memory and benchmark compound.
2. **Real anti-spoof.** Self-hashed receipts are forgeable locally; added clean-checkout re-execution, CI/OIDC signing, staleness, contract human review, hook state outside repo.
3. **Elevated Design Genome/Memory to a flagship bet.** Customer's encoded decisions and memory become the moat as model taste improves and converges.
4. **Elevated state/motion/Agent-UI and accessibility evidence to P1.** Model self-review misses >half of fine diffs; legal deadlines are now.
5. **Hooks/CI as default, MCP as convenience.** Agents skip optional skills ~56% of the time.
6. **Integrate standards, don't re-invent them.** Import/export Google `design.md` and DTCG 2025.10; wrap axe-core; verify above linters and generators.
7. **Don't copy the attached code verbatim.** Its probes use fixed `waitForTimeout` calls and unverified heuristics; its DTCG shape needs validation. Add network-isolated probes, deterministic event waits, `not_run ⇒ HOLD`, strict rule admission; start with 24–30 rules.
8. **Right-size interface and brand.** One DesignProof brand, `designproof` CLI with `tell` alias, keep `@tell/*` internals, small MCP surface; staged flow via dispatcher unless BIM-203 decides otherwise.
9. **Add the category flywheel.** Open DesignBench/leaderboard and "Verified" component badges are first-of-their-kind distribution and trust assets.
10. **Explicit uplift, not another generator.** DesignProof wins by auditing any model's output independently.

---

## 11. Guardrails and what we will not build

- No design generator/template marketplace; no competing with Figma/v0/Lovable.
- No universal blended "design score" gate; taste stays contestable, human-owned, out of pass/fail.
- No single house aesthetic; contract-scoped rules, unconventional controls in benchmark, allowlists with rationale/expiry.
- No LLM-judge-only verification and no sycophantic self-grading.
- No "guaranteed compliance" claims; evidence packs + manual checklist, explicit disclaimers.
- No auto-apply; patches human-reviewed. Local-first and private by default; opt-in telemetry/training.
- Avoid big-bang rule/platform coverage; admit rules/fixtures together, web proof core before native breadth.

---

## 12. Decisions needed

1. **Approve the reframe** — independent design assurance / proof + memory layer.
2. **BIM-203** — staged 8-stage authoring flow with single `tell_stage` dispatcher and receipts per stage (recommended) vs 19-tool catalog.
3. **Naming & compatibility** — `designproof` CLI with `tell` alias; DesignProof-only user-facing docs; keep `tell_*` MCP names with compatibility aliases.
4. **Initial ICP** — AI-native product teams/design engineers first; then agencies and builders via report/badge distribution.
5. **Open-core boundary** — MIT core/CLI/verifier + paid hosted trusted signing/replay, team Design Memory, audit archive, SSO; open DesignBench from day one.
6. **Native order** — React Native/Expo → Flutter → SwiftUI/Compose.
