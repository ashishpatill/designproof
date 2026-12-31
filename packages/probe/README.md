# @designproof/probe — Multi-viewport runtime probe (Phase 1)

Playwright + Chromium CDP probe at 360×800 (mobile), 768×1024 (tablet) and
1280×800 (desktop). Refuses to run against dev servers (Vite/Next HMR
signatures) and exposes `not_run` as `SKIPPED_UNVERIFIED`, never `PASS`.

## Gates

| Gate id | Rule | Severity | Required |
|---|---|---|---|
| probe.contrast | DP-CONTRAST-001 | P0 | yes |
| probe.horizontal-overflow | DP-OVERFLOW-001 | P0 | yes |
| probe.overlap | DP-OVERLAP-001 | P0 | yes |
| probe.accessible-name | DP-A11Y-001 | P0 | yes |
| probe.focus-visible | DP-FOCUS-001 | P0 | yes |
| probe.text-clipping | DP-CLIP-001 | P1 | yes |
| probe.touch-target | DP-TARGET-001 | P1 | yes (mobile) |
| probe.concentric-radii | DP-RADIUS-001 | P1 | yes |
| probe.oklch-ceiling | DP-COLOR-002 | P1 | yes |
| probe.popover-origin | DP-POPOVER-001 | P2 | no |

- Contrast is measured from composited screenshot pixels (WCAG 2.1 luminance)
  with a dependency-free zlib PNG codec (`src/png.ts`) instead of sharp.
- Accessible names come from Chromium's accessibility tree; focus-visible uses
  a painted pixel delta; popover `transform-origin` is normalised from computed
  pixels back to box percentages; OKLCH ceilings default 0.92 lightness / 0.18
  chroma.
- Network isolation blocks loopback/private non-target requests (configurable
  via `allowPrivateNetwork` / `allowedOrigins`); external requests are allowed
  by default (`allowExternal`).
- Chromium resolution: explicit override → `DESIGNPROOF_CHROMIUM_PATH` /
  `DESIGNPROOF_CHROMIUM_PATH` → newest cached `ms-playwright/chromium-*` build →
  Playwright default.

Production mode runs on deterministic event-based waits (`networkidle` / element
presence), not fixed sleeps.
CLI: `designproof probe --url <url> [--routes /] [--out dir] [--json]`.

## Phase 2 stateful assurance modules

- `src/state-matrix.ts` — `runStateMatrix`: routes × roles × 9 states (hover, focus-visible, active, disabled, loading, empty, error, validation, long-content) × 11 environments (360/768/1280, 200% zoom equivalent, 320px reflow, RTL, forced-colors, dark, light, reduced-motion, print). Route interception mocks 800 ms latency plus normal/empty/error API responses. Coverage reports tested/failed/skipped/not_applicable cells plus missing routes/roles/states/environments; required gaps keep status `PROVISIONAL`, never `PASS`. Rules `DP-STATE-002..006` have declared tie-breakers.
- `src/agent-ui.ts` — `runAgentUiHarness`: 8 deterministic Agent-UI rules `DP-AGENT-001..008` over a `data-dp-*` fixture contract and optional `window.__dpAgent` controller (stream layout stability, scroll-lock escape, Stop ≤300 ms by button and Escape, approval gate safety, tool-trace hygiene, citation grounding, inline-diff a11y, composer ergonomics). Missing selectors/scenarios are `SKIPPED_UNVERIFIED`.
- `src/motion-qa.ts` — `runMotionQa`: headed Chromium DPR-2 production-build-only gate measuring rAF p50/p95/max, CDP `Tracing` (`toplevel`/`devtools.timeline`) `RunTask` long tasks >50 ms, click-to-next-paint lab INP proxy and reduced-motion via `document.getAnimations()`. If the CDP trace yields no `RunTask` events the long-task gate stays `SKIPPED_UNVERIFIED`. Headless, dev-server, missing display, non-DPR-2 or skipped gates return `SKIPPED_UNVERIFIED` with gaps — never `PASS`.
- `src/a11y-evidence.ts` — `runAccessibilityEvidencePack`: runtime WCAG 2.2 AA gates (composited contrast, focus visibility, accessible names, target size, 320px reflow + 200% zoom, keyboard trap, reduced motion, lang/title), `axe-core` 4.14.1 supplementary only (`replacesRenderedChecks: false`), 24-item manual checklist, dated JSON + HTML + PDF evidence pack with SHA-256 artifacts and `packHash`, VPAT/ACR draft mapped to EAA / ADA Title II / EN 301 549. Explicit "not legal certification" disclaimers; pack stays `PROVISIONAL` while manual items are pending.
- `src/parity.ts` — `evaluateParity` / `loadParityFixture`: deterministic four-input gate (goal PNG, live PNG, computed CSS, supplied region geometry) using the zlib PNG codec; `DP-PARITY-001` colour (dominant colour RGB distance >24) and `DP-PARITY-002` spacing/geometry (>1 px) emit property-level actions. Accuracy limits are emitted in every report (no OmniParser/OCR/typography/auto-segmentation; gradients and imagery out of scope; captures must share viewport/DPR).
- Fixtures live under `fixtures/v2/{state-clean,state-broken,agent-clean,agent-broken,motion-clean,motion-broken,parity-exact,parity-color,parity-spacing}`. Parity PNGs can be regenerated with `packages/probe/scripts/generate-parity-fixtures.mjs` after `pnpm -F @designproof/probe build`.
- CLI: `designproof state`, `designproof agent-ui`, `designproof motion`, `designproof a11y`, `designproof parity` (motion skipped exits 3). `@designproof/probe` depends on `playwright`, `zod` via `@designproof/schema` and `axe-core` (supplementary only).
