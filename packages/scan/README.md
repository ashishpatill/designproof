# @designproof/scan — Static design-contract scanner (Phase 1)

Deterministic static scanner using the TypeScript compiler API (TS/TSX/JS/JSX)
and PostCSS (CSS). Zero LLM calls. 12 rules, each with `ruleId` (`DP-AREA-NNN`),
`slug`, `severity`, file/line/column evidence + snippet and remediation:

| Rule | Slug | Severity |
|---|---|---|
| DP-COLOR-001 | raw-hex | P0 |
| DP-TOKEN-001 | alias-flattening | P0 |
| DP-TOKEN-002 | arbitrary-token-bypass | P0 |
| DP-TOKEN-003 | undeclared-token | P0 |
| DP-SCALE-001 | spacing-off-scale | P1 |
| DP-SCALE-002 | radius-off-scale | P1 |
| DP-MOTION-001 | layout-thrash-animation | P1 |
| DP-MOTION-002 | missing-reduced-motion | P1 |
| DP-LAYOUT-001 | modal-overscroll | P1 |
| DP-STATE-001 | missing-state-hooks | P1 |
| DP-COPY-001 | fake-kpi-boilerplate | P1 |
| DP-SLOP-001 | slop-signature | P1 |

Token files (`tokens.*`, `design-tokens.*`, `/tokens/`) are exempt from
raw-hex/alias-flattening; `url(#id)` and JSX `href="#add"` are decoys; the
reduced-motion guard is checked project-wide. Measured max 30 ms/file on the
committed fixtures (target <150 ms/file).

API: `scanSource(file, text, { declaredTokens?, spacingScale?, radiusScale?, exceptions?, globalReducedMotion? })`,
`scanDirectory(rootDir, options)`, `SCAN_RULES`.
CLI: `designproof scan [paths...] [--tokens file] [--json] [--out file]`.
