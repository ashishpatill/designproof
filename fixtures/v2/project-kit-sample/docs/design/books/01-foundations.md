# Foundations — Field Notes

This book is part of the generated Project Design Kit. Values are never duplicated here.

## Tokens
- Colour: reference `var(--color-*)` from `.designproof/contract/bundle.<grammar>.json`.
- Type: reference `var(--font-body)` / `var(--font-display)` / `var(--font-mono)`.
- Space & radius: reference `var(--space-*)` and `var(--radius-*)`.
- Motion: reference `var(--motion-*)`; respect `prefers-reduced-motion`.

## Verification
- `designproof.kit.json` lists every file with its sha256.
- `designproof.contract.lock.json` pins `DESIGN.md`, `design-tokens.json` and each bundle.
- Drift fails verification; update the token source and recompile instead of editing bundles.
