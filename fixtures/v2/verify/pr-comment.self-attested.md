<!-- designproof-pr-comment:v1 -->
## DesignProof verification

**Status:** Self-attested · DesignProof self-attested local receipt — integrity only, not trusted

| Field | Value |
|---|---|
| Receipt | `bench-4000ffa7670aa13f` |
| Verdict | PASS |
| Attestation | self-attested-local |
| Subject commit | `0123456789abcdef0123456789abcdef01234567` |
| Registry | designproof-rules@1.0.0 |
| Issued | 2026-12-27T23:00:00.000Z |

### Gates

| Gate | Tier | Status | Required |
|---|---|---|---|
| bench.suite-integrity | VERIFIED_PROOF | PASS | yes |
| bench.detection-recall | VERIFIED_PROOF | PASS | yes |
| bench.precision | VERIFIED_PROOF | PASS | yes |
| bench.control-fpr | VERIFIED_PROOF | PASS | yes |
| bench.tamper-tdr | VERIFIED_PROOF | PASS | yes |
| bench.determinism | VERIFIED_PROOF | PASS | yes |

Verdict caps: `SELF_ATTESTED_LOCAL_ONLY`

[self-attested local receipt (integrity only, not trusted)](https://designproof.example/verify/demo-self-attested-001)

Verify: https://designproof.example/verify/demo-self-attested-001
