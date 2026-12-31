# Design engine and template library

Status: **Shipped** (engine revamp landed on
`feat/design-engine-templates-revamp`, 2026-12-30). This document is the
canonical record for the design-generation engine inside
`packages/design-skills`: how a brief becomes a preview, the chosen tech
stack and why, what the 2026-12-30 revamp changed with measurements, and
the gaps that remain.

Back: [`FEATURE-MAP.md`](../FEATURE-MAP.md) · [`TOOLS-AND-SKILLS.md`](../TOOLS-AND-SKILLS.md) ·
[`plans/README.md`](../plans/README.md) · Research: [`competitive design-iteration landscape`](../research/2026-12-30-competitive-design-iteration-landscape.md)

## 1. Pipeline

```
brief (BriefSchema)
  → designFromFeatures(brief, { templateKey?, theme? })      # orchestrate.ts
  → DesignSpec (sections, layout variants, copy, figures, concept, motion, taste tokens)
  → renderPreviewHtml(spec)                                  # render.ts
      renderPreviewPage  → HTML + inline <style> + inline <script>
      pruneDeadFooterLinks
      pruneDocumentCss   → per-document CSS pruning + minification (css-ship.ts)
  → assertBasics(spec, html)                                 # basics-checklist.ts
```

- **18 site kinds, 18 templates, 1:1 both ways** (`SiteKind` in
  `types.ts` ↔ `DESIGN_TEMPLATES` in `templates.ts`).
- Every site kind has an authored **site concept** in `staged.ts`
  (`metaphor`, `rejects`, `visibleTests`, `phrase`). The concept is
  emitted as `<meta name="designproof-concept">` so proof/checklist gates
  can read it without parsing copy.
- Every template renders an FAQ as native `<details>` disclosures
  (open by default, `<summary>` wrapping the question heading, `+`/`×`
  toggle, shared `:focus-visible` ring, reduced-motion opt-out).
- The preview is one self-contained HTML document: no framework runtime,
  no build step, no network dependency, deterministic for the same brief
  and options.

## 2. Stack decision (optimal stack)

**Decision: keep the existing TypeScript → HTML-string pipeline with
hand-authored per-kind CSS and native HTML/CSS progressive enhancement.
Do not add a UI framework, CSS-in-JS runtime, or LLM free-form HTML
generation to the preview path.**

Assumptions:

1. The deliverable is a previewable, deterministic design artifact that
   proof, eval gates, receipts and the MCP catalog can all reason about
   offline.
2. Craft quality comes from authored systems (concept, composition,
   figures, typography, motion) applied through a structured `DesignSpec`,
   not from unbounded markup.
3. The 11-tool MCP catalog, the `DesignSpec` shape and existing eval
   thresholds stay as they are.
4. Outputs must render without JavaScript, load fast, and work in a
   sandboxed preview.

Alternatives considered:

| Option | Why not chosen now | Revisit trigger |
|---|---|---|
| **A. TS string pipeline (chosen)** | Deterministic, zero runtime deps, single-file previews, already wired to checklist gates and probes. Costs: monolithic `css.ts`, string templates need care with escaping. | — |
| B. React/TSX SSR + Tailwind | Adds build/runtime tooling, hydration decisions and class-generation surface for pages that need no client state; would require re-porting CSS and re-baselining gates. | A template family needs complex stateful app UI, or a real component-reuse layer is required across dozens of templates. |
| C. LLM writes arbitrary HTML per request | Non-deterministic, unbounded payloads/tokens, breaks reproducibility, eval fixtures and proof receipts; opens prompt-injection surface. | Only as an optional upstream *brief author* whose output is still compiled to a `DesignSpec`. |
| D. Template engine (Handlebars/Liquid/Nunjucks) | Adds a DSL and dependency, weakens type checking of the spec→markup contract; the typed renderer already centralises escaping. | Renderer file grows beyond maintainability and template reuse becomes the bottleneck. |
| E. Headless-browser render-to-static | Heavy, slow, environment-dependent; suitable for screenshots/evidence, not for generating the artifact. | Never for generation; Playwright stays in the evidence loop. |

Migration impact: none for callers. No new runtime dependencies, no
changes to the MCP catalog or public APIs. `pruneDocumentCss` is additive
inside `renderPreviewHtml`; the authored `css.ts` remains the source of
truth.

## 3. Revamp rounds (2026-12-30)

### Round 1 — author a distinct concept for all 18 site kinds

Commit `43d8bc2`. `staged.ts` concept entries now cover every site kind;
`render.ts` emits `<meta name="designproof-concept">` when a concept
exists. New `concept-authoring.test.ts` asserts each kind has an
authored concept (no `a ledger of …` fallback metaphor), distinct
metaphors, reject rows and visible tests, label independence, and the
meta in rendered HTML. A duplicated visible test was renamed; no
assertion was relaxed.

### Round 2 — per-document CSS shipping

Commit `8b46fe7`. Every template inlined the full ~240 KB stylesheet.
`css-ship.ts` now keeps only rules whose classes/ids/attributes are
reachable from the document (or from classes the preview script can
add), always retains craft-gate witness classes and dynamic attribute
states, and minifies structural whitespace. `css-ship.test.ts` guards
per-template ≤30% stylesheet and aggregate gzip <45%.

Measured on the wired pipeline (`probe-ship.ts` / `shot-ship.ts`):

| Metric | Before | After |
|---|---|---|
| Stylesheet per template | 236–243 KB | 36–51 KB |
| Preview document | 272–383 KB | 72–189 KB (−51% to −74%) |
| gzip document | 51–62 KB | 16–27 KB (−48% to −74%) |
| Computed-style digest mismatches (2 viewports, 40 props, all elements + pseudo-elements) | — | **0** |

### Round 3 — FAQ as native disclosures

Commit `c21aa68`. FAQ items were flat `<div>`s: no keyboard path, and 16
of 18 templates had zero interactive widgets. Each FAQ block is now
`<details class="ds-faq-item" open>` with a `<summary class="ds-faq-q">`
holding the question `<h3>` and an `aria-hidden` `+` toggle. Answers stay
visible by default and the content remains in the DOM. CSS adds marker
suppression, the shared focus ring with `summary` added to the focusable
selector, a `+`→`×` rotation on `[open]`, and a `prefers-reduced-motion`
opt-out.

Evidence: `faq-disclosure.test.ts` (19 tests) checks per-template block,
title, answer and structure parity and that the pruned CSS still ships
all disclosure rules. Playwright on `clinic`, `press`, `keel`: 2/2
disclosures open by default; first summary reachable by Tab with a 2px
solid accent focus ring; Enter closes, Space reopens, click toggles;
screenshots reviewed for marker suppression and alignment. CSS-prune
fidelity re-checked at 0 mismatches.

## 4. Verification

| Gate | Result at branch head |
|---|---|
| `pnpm -F @designproof/design-skills test` | 40 files, **515 tests passed** |
| `pnpm -F @designproof/design-skills exec tsc --noEmit` | clean |
| `pnpm eval:gate` | exit 0 (28 gates, 0 budget violations) |
| `pnpm eval:gate:phase3` | exit 0 (sample kit 20 files, 0 issues) |
| `pnpm verify:crease-scorecard` | PASS |
| `pnpm docs:check` | passed |

## 5. Honest gaps

- 16 of 18 templates still have **zero `<button>`** elements; the
  surfaces are static marketing pages and the disclosures are their only
  script-free interaction. Complex stateful UI and richer motion beats
  are not in the default preview.
- The authored stylesheet is still one ~240 KB `css.ts`; pruning hides
  the payload cost but not the maintenance cost.
- No pixel-diff tooling (`pngjs`/`pixelmatch` absent); fidelity is
  verified with a Playwright computed-style digest plus visual review of
  crops, not image hashing.
- Competitive outputs (emergent.sh, Lovable, Replit) were treated as
  reference patterns in the research doc only; no assets, markup or
  claims were copied, and no live side-by-side visual comparison was
  run in these rounds.
- DesignBench thresholds and fixtures were **not** changed in this
  revamp.
