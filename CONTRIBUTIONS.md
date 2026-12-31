# CONTRIBUTIONS.md

> Project attribution requirement: clearly distinguish work created during the event from demo inputs.

## Original work (DesignProof team — built for DesignProof)

Everything under these paths is **original DesignProof work**:

- `packages/schema/` — zod data contracts
- `packages/core/` — capture, fingerprint, detectors
- `packages/taste/` — taste engine, deterministic/Gemini direction parsing, direction presets
- `packages/redesign/` — contrast-grounded reconciliation and redesign diff generation
- `packages/mcp/` — Cursor MCP server
- `packages/cli/` — `designproof` CLI and MCP installer
- `packages/design-skills/` — craft engine, templates, staged design primitives, training sink
- `apps/web/` — DesignProof product UI (editorial/print-atelier design system) + live capture/setup/voice API routes
- `apps/web/src/lib/repo-runner.ts`, `discover-routes.ts`, `run-diagnose.ts`, `use-voice.ts`, `cursor-redesign.ts` — local repo runner, Cursor-SDK patch enhancement, and live pipeline helpers
- `packages/redesign/src/reconcile.ts` — deterministic token reconciliation for live seam, including contrast-floor reporting
- `.cursor/` — rules, hooks, MCP config
- `README.md`, `docs/GOVERNANCE.md`, `docs/AGENT-GUIDE.md`, `docs/01_DESIGN_SYSTEM.md` (plus local gitignored agent files `AGENTS.md`, `CLAUDE.md`, `INSTRUCTIONS.md`, `DESIGN.md`, `RULES.md`)
- `fixtures/reports/designproof-report.json` — **generated report artifact** from our engine (not hand-authored fiction)
- Tests, scripts, and documentation in `docs/` adapted for DesignProof

## Demo input (NOT our contribution)

- `fixtures/generic-app/` — **deliberately bland** sample app hand-built to trigger DesignProof detectors for demo purposes. It simulates "Ashish's AI-built landing page" (including `/pricing` drift and `/account` demo auth gate). Licensed MIT for demo use only. Clearly labeled in UI as demo target.
- `fixtures/generic-app/auth-storage.json` — disposable Playwright storageState for authenticated scenario cells (demo cookie only; not a real login system).
- Public GitHub repositories pasted into DesignProof during a demo are **external inputs only**. DesignProof may clone, run, and scan them locally, but they are not part of this repository and are not claimed as original work.

## Third-party

- Fonts: Instrument Serif, Source Sans 3, IBM Plex Mono (Google Fonts)
- Icons: Lucide (ISC)
- Dependencies: see package.json files (standard OSS licenses)

## How to verify at demo time

1. We show DesignProof scanning `fixtures/generic-app` — the bland app is **input**, not the product.
2. The product is the capture → diagnose → art-direct → contrast-grounded reconcile loop in DesignProof UI + MCP.
3. Git history shows DesignProof engine and UI commits during the event window.

## Fork / attribution

If we fork any starter template, it will be noted here with license and link. Currently: greenfield scaffold.
