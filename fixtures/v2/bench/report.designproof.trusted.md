# DesignBench report — DesignProof built-in agent

![DesignProof: verified](../../../docs/assets/badges/designproof-verified.svg)

- Report: `bench-report-db80a92bf4c6aed5`
- Suite: `designproof-designbench-open@1.0.0` (open)
- Suite SHA-256: `171d97162285d429bfc041f7798939468ccb3f26cdcf01412628d4e6c65a8a2c`
- Agent: `designproof-cli` · model `deterministic-engine` · version `0.1.0` · harness `designproof bench`
- Generated: 2026-12-27T23:00:00.000Z
- Attestation: trusted-ci-oidc
- All gates passed: yes

## Metrics

| Metric | Value |
|---|---|
| Precision | 1.000 |
| Recall | 1.000 |
| Control FPR | 0.000 |
| Tamper TDR | 1.000 (12/12) |
| Determinism Jaccard | 1.000 |
| Planted defects detected | 23/23 |
| Control false positives | 0/115 |
| Fixtures evaluated | 6 |

## Gates

| Gate | Result |
|---|---|
| integrity | PASS |
| precision | PASS |
| recall | PASS |
| controlFpr | PASS |
| tamperTdr | PASS |
| determinism | PASS |

## Receipt

- Receipt: `bench-4000ffa7670aa13f` · verdict PASS · self-attestation `self-attested`
- Payload hash: `ee13a4ec0f80677a41849540a1c135bc7e9a73c100f6dad623ccbc6c05037738`
- Registry: `designproof-rules@1.0.0` · `cf58430f8ede4f59921c1495701a1180da31511b1538460beff0991a6cef91cc`
- Subject commit: `0123456789abcdef0123456789abcdef01234567`

Verify: https://designproof.example/verify/demo-trusted-001

## Reading notes

- Receipts are `self-attested` locally until a trusted CI replay signature (Ed25519/OIDC or Sigstore-style hook) verifies against a pinned public key and clean checkout.
- Benchmark scores are fixture-scale measurements on the open DesignBench slice, not product-wide or human-preference claims.
- External agents submit a `BenchSubmission` JSON; the runner scores presence-level detections deterministically.
