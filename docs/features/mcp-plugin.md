# MCP plugin (Cursor / Grok Build)

Back: [`../FEATURE-MAP.md`](../FEATURE-MAP.md) · Entry: [`../AGENT-GUIDE.md`](../AGENT-GUIDE.md)

## Goal

Tell ships as skills + CLI + **stdio MCP** that Cursor and Grok Build (and other hosts) consume. That plugin loop **is** the product. Not a Studio web app.

## Done

- Eleven `tell_*` tools; docs ≡ `@tell/schema` `MCP_TOOL_NAMES` (catalog honesty closed 2026-08-21).
- `.cursor/mcp.json` → `pnpm -F @tell/mcp start`.
- `tell mcp install <platform>` (Cursor project json + deeplink; Grok `--project`; others print-config or native add).
- `GET /api/install-info` + `tell_install_info` + `tell_resolve_intent`.
- MCP training writes (when sibling `tell-design-data` exists) — **not** the same as curated SFT/DPO (see [training-data-mcp-sink.md](./training-data-mcp-sink.md)).

## Remaining

- Web-only gaps by design: `/api/setup/*`, share links, health — not extra MCP tools.
- Do not add a twelfth tool without schema + drift-guard + docs in the same change.
- Plugin-first identity: do not spend a session polishing `/studio` as if it were the ship surface.

## How to verify

```bash
tell mcp platforms
tell mcp install cursor --print
pnpm -F @tell/mcp start   # stdio; Agent chat: tell_diagnose on http://localhost:3001
```

Catalog must stay at **eleven**. `tell_apply` never writes files.

> **DesignProof 2.0 update (Phases 0–5 landed locally 2026-12-27):** the `designproof` CLI, hooks and CI templates are the default enforcement seam (agents skip optional tools ~56% of the time); MCP remains the interactive agent surface. Only one MCP change landed: `tell_proof_verify` accepts optional `receipt: true` to attach a self-attested receipt. No `tell_contract` / `tell_verify` / `tell_memory` tools were added. **BIM-203 was decided in Phase 0:** one `tell_stage` dispatcher with per-stage receipts, implemented CLI-only (`designproof stage`) and **not registered in MCP** — the catalog stays 11. Any future catalog change lands schema + `registered-tools.ts` + drift tests + docs in one pass. See [`plans/README.md`](../plans/README.md).

> **Planned, not built: staged design tools.** Today `tell_design_from_features` builds a whole site design in one call. The [DesignProof redesign plan](https://linear.app/bimlabz/document/designproof-redesign-plan-concept-first-step-by-step-design-7f1f65ec2bc3) proposes replacing it with one MCP (Model Context Protocol) tool for each of the eight reviewed design stages (brief, concepts, mood board, art direction, imagery, one key screen, section by section, and refinement), plus a review tool. Motion has its own review, after art direction and before refinement, through that same review tool. A stage can't run until the one before it is approved, and rejecting a stage reruns only that stage. **BIM-203 decided in Phase 0:** use one `tell_stage` dispatcher with per-stage receipts instead of a 19-tool split; the 8-stage order is unchanged. `tell_stage` is CLI-only today and not registered in MCP — the eleven tools listed here are the real catalog.

## Skills to load first

`tell-mcp-tools` · (install copy) `tell-demo-script`

MCP: the `tell` server only; the Cursor/Codex plugin packages wrap this same stdio server (see [`TOOLS-AND-SKILLS.md`](../TOOLS-AND-SKILLS.md#plugins)).

## Related

[`TOOLS-AND-SKILLS.md`](../TOOLS-AND-SKILLS.md) · [`GOVERNANCE.md`](../GOVERNANCE.md) (capture tokens & security boundaries) · [`README.md`](../../README.md) (Cursor MCP + platform table)
