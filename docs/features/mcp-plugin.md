# MCP plugin (Cursor / Grok Build)

Back: [`../FEATURE-MAP.md`](../FEATURE-MAP.md) · Entry: [`../AGENT-GUIDE.md`](../AGENT-GUIDE.md)

## Goal

DesignProof ships as skills + CLI + **stdio MCP** that Cursor and Grok Build (and other hosts) consume. That plugin loop **is** the product. Not a Studio web app.

## Done

- Eleven `designproof_*` tools; docs ≡ `@designproof/schema` `MCP_TOOL_NAMES` (catalog honesty closed 2026-08-21).
- `.cursor/mcp.json` → `pnpm -F @designproof/mcp start`.
- `designproof mcp install <platform>` (Cursor project json + deeplink; Grok `--project`; others print-config or native add).
- `GET /api/install-info` + `designproof_install_info` + `designproof_resolve_intent`.
- MCP training writes (when sibling `designproof-design-data` exists) — **not** the same as curated SFT/DPO (see [training-data-mcp-sink.md](./training-data-mcp-sink.md)).

## Remaining

- Web-only gaps by design: `/api/setup/*`, share links, health — not extra MCP tools.
- Do not add a twelfth tool without schema + drift-guard + docs in the same change.
- Plugin-first identity: do not spend a session polishing `/studio` as if it were the ship surface.

## How to verify

```bash
designproof mcp platforms
designproof mcp install cursor --print
pnpm -F @designproof/mcp start   # stdio; Agent chat: designproof_diagnose on http://localhost:3001
```

Catalog must stay at **eleven**. `designproof_apply` never writes files.

> **DesignProof 2.0 update (Phases 0–5 landed locally 2026-12-27):** the `designproof` CLI, hooks and CI templates are the default enforcement seam (agents skip optional tools ~56% of the time); MCP remains the interactive agent surface. Only one MCP change landed: `designproof_proof_verify` accepts optional `receipt: true` to attach a self-attested receipt. No `designproof_contract` / `designproof_verify` / `designproof_memory` tools were added. **BIM-203 was decided in Phase 0:** one `designproof_stage` dispatcher with per-stage receipts, implemented CLI-only (`designproof stage`) and **not registered in MCP** — the catalog stays 11. Any future catalog change lands schema + `registered-tools.ts` + drift tests + docs in one pass. See [`plans/README.md`](../plans/README.md).

> **Planned, not built: staged design tools.** Today `designproof_design_from_features` builds a whole site design in one call. The [DesignProof redesign plan](https://linear.app/bimlabz/document/designproof-redesign-plan-concept-first-step-by-step-design-7f1f65ec2bc3) proposes replacing it with one MCP (Model Context Protocol) tool for each of the eight reviewed design stages (brief, concepts, mood board, art direction, imagery, one key screen, section by section, and refinement), plus a review tool. Motion has its own review, after art direction and before refinement, through that same review tool. A stage can't run until the one before it is approved, and rejecting a stage reruns only that stage. **BIM-203 decided in Phase 0:** use one `designproof_stage` dispatcher with per-stage receipts instead of a 19-tool split; the 8-stage order is unchanged. `designproof_stage` is CLI-only today and not registered in MCP — the eleven tools listed here are the real catalog.

## Skills to load first

`designproof-mcp-tools` · (install copy) `designproof-demo-script`

MCP: the `designproof` server only; the Cursor/Codex plugin packages wrap this same stdio server (see [`TOOLS-AND-SKILLS.md`](../TOOLS-AND-SKILLS.md#plugins)).

## Related

[`TOOLS-AND-SKILLS.md`](../TOOLS-AND-SKILLS.md) · [`GOVERNANCE.md`](../GOVERNANCE.md) (capture tokens & security boundaries) · [`README.md`](../../README.md) (Cursor MCP + platform table)
