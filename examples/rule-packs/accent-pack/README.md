# Example rule pack — `accent-pack`

A minimal third-party rule pack demonstrating the `@designproof/sdk` protocol. It is
**data only** (no JavaScript, filesystem, network or process access) and uses the
declarative predicate DSL.

Files:

- `pack.json` — unsigned `RulePackManifest` (rule id `XP-ACCENTPACK-001`, namespace
  derived from `packId: "accent-pack"`).
- `input.json` — three host-supplied fact samples: two positives (`broken-a`,
  `broken-b`) and one clean decoy (`clean-a`).

Run locally from the repo root:

```bash
pnpm -F @designproof/sdk build
pnpm -F @designproof/cli build
designproof pack validate --file examples/rule-packs/accent-pack/pack.json
designproof pack evaluate --file examples/rule-packs/accent-pack/pack.json \
  --input examples/rule-packs/accent-pack/input.json --admission

# Sign + register with your own local key (never commit the private key)
designproof trust keygen --out /tmp/dp-key.json
designproof pack sign --file examples/rule-packs/accent-pack/pack.json \
  --key /tmp/dp-key.json --out /tmp/accent-pack.signed.json
node -e "require('fs').writeFileSync('/tmp/dp-public.pem', require('/tmp/dp-key.json').publicKeyPem)"
designproof pack register --store /tmp/pack-store.json \
  --file /tmp/accent-pack.signed.json --require-signature \
  --public-key /tmp/dp-public.pem
```

`evaluate --admission` should report `findings` (2) and
`admission.admitted: ["XP-ACCENTPACK-001"]`. Adding a control sample whose facts
match the predicate turns it into a `decoy-fixture-fired` rejection (the admission
gate in `@designproof/sdk`), which is what stops trivially over-firing packs.

See [`docs/features/rule-packs-sdk.md`](../../../docs/features/rule-packs-sdk.md)
for the full schema, security boundary and registration semantics.
