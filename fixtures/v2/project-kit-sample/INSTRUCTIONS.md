# Field Notes — Instructions

Generated Project Design Kit for `Field Notes` (grammar `marketing`). This is the target project's own instructions, separate from DesignProof's root docs.

## Read first
- `DESIGN.md` — contract source of truth (front matter + design intent).
- `RULES.md` — enforceable rules and exception policy.
- `AGENTS.md` — agent workflow for this project.
- `requirements.graph.json` — sourced requirements (user / repo fact / assumption).
- `designproof.contract.json` + `designproof.contract.lock.json` — compiled contract and hash lock.

## Token discipline
- Literal token values live only in `design-tokens.json` and compiled bundles.
- Reference them as `var(--token)`; token groups: var(--color-bg), var(--color-surface), var(--color-ink), var(--color-accent), var(--color-accentInk), var(--color-semantic), var(--font-display), var(--font-body), var(--font-mono), var(--space-1), var(--space-2), var(--space-4).
- `verifyKit` fails when docs copy token values or a bundle drifts from its lock.

## Verification
- Compile/verify the contract against `DESIGN.md` + `design-tokens.json` and `designproof.contract.lock.json`.
- Run project tests before requesting review.
