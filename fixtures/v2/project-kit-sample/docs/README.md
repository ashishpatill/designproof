# Field Notes — Documentation

Entry point for the generated Project Design Kit of `Field Notes` (grammar `marketing`).

**Read this when:** changing UI, tokens, requirements or project rules in this repository.
**Source of truth:** `DESIGN.md` and `design-tokens.json` define the contract; `designproof.contract.lock.json` pins it; [`manifest.json`](./manifest.json) lists canonical docs.

## Reading order
1. [AGENTS.md](../AGENTS.md) — agent routes, skills and exception policy.
2. [CLAUDE.md](../CLAUDE.md) — thin Claude adapter pointing at these docs.
3. [INSTRUCTIONS.md](../INSTRUCTIONS.md) — working instructions and verification.
4. [DESIGN.md](../DESIGN.md) — design contract source of truth.
5. [RULES.md](../RULES.md) — enforceable rules and exception policy.
6. [llms.txt](../llms.txt) — compact llmstxt-style index.
7. [docs/design/books/00-index.md](./design/books/00-index.md) — generated design books.

## Machine-readable files
- [manifest.json](./manifest.json) — canonical doc inventory (path, title, purpose, audience, status, source of truth, last verified).
- [designproof.contract.json](../designproof.contract.json) and [designproof.contract.lock.json](../designproof.contract.lock.json) — compiled contract and hash lock.
- [designproof.skillgraph.json](../designproof.skillgraph.json) — skill routing graph and gates.
- [requirements.graph.json](../requirements.graph.json) — sourced requirements, decisions and open questions.
- [design-tokens.json](../design-tokens.json) — token source; literal values live here and in compiled bundles.

## Verification
- `verifyKit` checks manifest hashes, required agent docs, `docs/manifest.json`, the contract lock, skill-graph targets and token-reference discipline.
- Drift fails verification. Update the source (`DESIGN.md` or `design-tokens.json`) and recompile rather than editing compiled bundles.
- Status labels follow the agent docs standard: `authoritative`, `reference`, `history`, `research`, `local-only`.
