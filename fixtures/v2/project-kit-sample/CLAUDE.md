# CLAUDE.md — Field Notes

Generated for the target project `Field Notes` (grammar `marketing`). This is the project's Claude adapter, not DesignProof's root documentation.

## Read first
- `AGENTS.md` — agent routes, skills and exception policy.
- `DESIGN.md` — design contract source of truth.
- `RULES.md` — enforceable rules and exception policy.
- `INSTRUCTIONS.md` — working instructions, token discipline and verification.
- `llms.txt` — compact index of every canonical file.

## Guardrails
- Use `var(--token)`; never copy literal token values from `design-tokens.json` or compiled bundles.
- No raw colour values, hand-flattened aliases or taste overrides of P0 gates.
- Every exception needs a rule, scope, rationale and expiry date.
- Keep generated docs and the contract lock in sync; verify with `verifyKit`.
