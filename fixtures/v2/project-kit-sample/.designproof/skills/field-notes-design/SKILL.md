---
name: field-notes-design
description: Use when designing or changing UI in Field Notes.
---

# field-notes-design

## Workflow

1. Read `DESIGN.md`, `RULES.md` and the requirements graph before editing UI for the `marketing` grammar.
2. Use `var(--token)` references from `.designproof/contract/bundle.<grammar>.json`; never paste literal token values.
3. When a requirement is ambiguous, ask at most 3 option questions with concrete options and "Decide for me".
4. Check all component states and record exceptions with an expiry date.
5. Run the project's verification and `verifyKit`; fix drift before proposing changes.

## Contract references
- `DESIGN.md`, `RULES.md`, `designproof.contract.json`.
- Use `var(--token)`; never copy literal token values from `design-tokens.json` or bundles.
