# Field Notes — Rules

Grammar: `marketing`. Contract hash: `ff0be064bc68cd726d55bc44ba18574c988a4a60911606236b5f16d89983cf93`.

## Contract rules
- `raw-hex` — enforced by the compiled contract; see `designproof.contract.json`.
- `alias-flattening` — enforced by the compiled contract; see `designproof.contract.json`.

## Non-negotiables
- No raw colour values outside `design-tokens.json` and compiled bundles; use `var(--token)`.
- Aliases are resolved by the contract compiler; never flatten them by hand.
- P0 gates (accessibility, states, contract) cannot be overridden by taste preferences.
- Generated docs must not duplicate token values (`verifyKit` checks).

## Exceptions
- No exceptions. New exceptions require a rule, scope, rationale and expiry date.
