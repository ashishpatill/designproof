# AGENTS.md — Field Notes

Generated for the target project `Field Notes` (grammar `marketing`). Do not confuse with DesignProof's own root `AGENTS.md`.

## Routes
- Design changes: read `DESIGN.md`, `RULES.md`, `.designproof/skills/field-notes-design/SKILL.md`.
- Requirements: `requirements.graph.json`; ask at most 3 option questions per turn, never invent product facts.
- Contract values: reference `var(--token)`; never hard-code colours, fonts, spacing or durations.
- Exceptions: every exception needs ruleId, scope, rationale and an expiry date.
- Memory: decisions/swap tests append to `.designproof/memory/ledger.jsonl`; episodes stay local (`.designproof/episodes/`).

## Skills
- `.designproof/skills/field-notes-design/SKILL.md` — Use when designing or changing UI in Field Notes.
