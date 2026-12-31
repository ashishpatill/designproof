# Trusted proof & signing network (local protocol; hosted pieces need user infrastructure)

**Status (2026-12-27):** the signing/verification protocol is implemented and
locally validated in `@designproof/trust` (`packages/trust`) + `@designproof/bench` + CLI
`designproof trust ...`. No hosted verify service, public domain, Sigstore/Rekor
network verification or live GitHub/GitLab run is claimed — those require
user-provided infrastructure. The MCP catalog stays 11 tools.

## 1. Two-layer trust model

1. **Receipt integrity (`self-attested-local`).** A Receipt v1 (Phase 1) is sealed
   with `payloadHash = sha256(JCS(unsigned receipt))` and a registry pin. Anyone can
   verify it offline: payload hash, registry hash, phantom rules, gate/verdict
   consistency, artifact hashes. A locally generated receipt is **never called
   trusted**; its verdict is capped with `SELF_ATTESTED_LOCAL_ONLY`.
2. **Trusted replay (`trusted-ci-oidc`).** Trust is a detached statement over the
   receipt's canonical replay statement
   (`designproof-trusted-replay/v1`: `receiptPayloadHash`, `registrySha256`,
   `subjectCommit`, `issuedAt`) signed with Ed25519 (or verified by an external
   RS256/PS256/ES256/…/EdDSA verifier hook) and accompanied by OIDC claims
   (`issuer`, `subject`, `workflowRef`, `runId`, `commit`, `cleanCheckout`). The
   verifier must supply a trusted public key or external verifier — there is no
   "trust me" flag.

Trust is granted only when **all** checks pass (`verifyTrustedReplay` in
`@designproof/receipt` + policy checks in `@designproof/trust`):

- receipt integrity valid against the pinned registry;
- replay statement matches the receipt's payload hash, registry sha, commit and
  issuedAt;
- OIDC `commit` equals receipt `subject.commit`; `cleanCheckout === true` when
  policy requires; issuer is in `TrustPolicy.allowedIssuers`;
- receipt `subject.dirty !== true`; `environment.ci === true`; verifier name/version
  present;
- signature verifies via the supplied verifier (Ed25519 key map or injected
  external hook); optional `policy.trustedKeyIds` allow-list;
- receipt age ≤ `policy.maxReceiptAgeHours` (default 720 h);
- optional human-review metadata (`humanReview`) validates when supplied.

Any failed check ⇒ `trusted: false`, label `self-attested-local`, with structured
error codes (e.g. `TRUSTED_STATEMENT_MISMATCH`, `TRUSTED_COMMIT_MISMATCH`,
`TRUSTED_DIRTY_SUBJECT`, `TRUSTED_ENV_NOT_CI`, `TRUSTED_ISSUER_NOT_ALLOWED`,
`TRUSTED_RECEIPT_EXPIRED`, `TRUSTED_SIGNATURE_INVALID`, `TRUSTED_VERIFIER_UNAVAILABLE`).
A valid receipt with **no** evidence is not an error: it stays self-attested.

## 2. Signing hooks

- **Ed25519 keys (`@designproof/trust` `keys.ts`).** `generateEd25519KeyPair()`,
  `keyIdFromPublicKey(pem)` (`ed25519:<sha256(spki-der)[:16]>`),
  `publicKeyFromPrivate(pem)`, `signBytesEd25519`, `verifyBytesEd25519`,
  `signCanonicalStatement` / `verifyCanonicalStatement`. No signing key ships in the
  repo; `designproof trust keygen` writes a local JSON key file with mode `0600`
  (keep it out of git). CI templates read the private key from a secret env var.
- **Trusted replay (`replay.ts`).** `signTrustedReplay(receipt, oidc, privateKeyPem,
  keyId)` builds `TrustedReplayEvidence`; `createEd25519Verifier(publicKeys)` is the
  `TrustedSignatureVerifier` adapter; `verifyTrustedReceipt({receipt, registry,
  evidence, publicKeys, policy, humanReview, owners, at})` returns
  `{ok, receiptValid, trusted, label, report, errors, receiptErrors, replay,
  statementSha256, verifyUrlPath}`.
- **OIDC claims.** `buildOidcClaims({issuer, repository, workflowRef, runId, commit,
  cleanCheckout, provider})` builds GitHub (`repo:...:ref:...`) or GitLab
  (`project_path:...`) subjects; CLI `trust oidc-claims`.
- **Sigstore-style DSSE + keyless hook.** `buildDsseEnvelope(statement, key, keyId)`
  emits `payloadType: application/vnd.designproof.trusted-replay+json`; `verifyDsse
  Envelope(envelope, publicKeys)` verifies offline. `verifyWithKeylessHook(envelope,
  hook, policy)` requires an injected `SigstoreKeylessHook` (`verify(envelope) →
  {verified, issuer, identity?}`); with no hook it fails closed
  (`external-verifier-required`). Live Fulcio/Rekor/GitHub-JWKS verification is
  **not implemented here** — it needs network + keyless infrastructure you provide.

## 3. Commit binding, staleness & human review

- `subject.commit`, `subject.contractHash`, `subject.bundleHash` bind the receipt to
  the tree; `checkStaleness(receipt, current, {at, maxAgeHours})` returns reasons
  `COMMIT_CHANGED`, `CONTRACT_CHANGED`, `BUNDLE_CHANGED`, `REGISTRY_CHANGED`,
  `RECEIPT_EXPIRED`, `SUBJECT_COMMIT_MISSING`, `CONTRACT_HASH_MISSING`. The verify
  page marks a stale receipt as `stale` (not verified) even if the signature checks
  out, when the caller supplies changed current values.
- `validateHumanReview(review, {owners, maintainers, at, author, expected:{contractSha256,
  baseContractSha256, diffSha256, subjectCommit}, requiredExceptions})` enforces:
  explicit `HumanReviewRecord` schema, CODEOWNER/maintainer approval, no author
  self-approval, no reject decisions, valid diff hash (`hashContractDiff(base,
  contract)`), matching contract/base/commit, required exceptions declared with
  justification + future `expiresAt` + repo-relative safe path + built-in `DP-*`
  rule, and at least one exception for `exception`/`waiver` kinds. Review metadata is
  advisory evidence linked into the verify page — it does not auto-approve anything.

## 4. Rendered surfaces (all local, deterministic)

- **Badges (`renderBadgeSvg(status)`)** for `verified | self-attested | failed |
  stale`; committed SVGs in `docs/assets/badges/`; served locally by
  `apps/web/src/app/api/badge/[status]/route.ts`. Markdown helper `badgeMarkdown`.
- **PR comment (`renderPrComment`)**: starts with `<!-- designproof-pr-comment:v1 -->`,
  includes status, receipt id, verdict, attestation label, subject commit, registry,
  gates table, optional findings table, verdict caps, staleness reasons, verification
  errors, human-review approvers/exceptions, gaps, verify URL. `badgeStatusFor` maps
  `{receipt, verification, stale}` → `verified | self-attested | failed | stale`.
  Snapshots: `fixtures/v2/verify/pr-comment.{trusted,self-attested}.md`.
- **Verify page data (`buildVerifyPageData`)**: schema-valid `VerifyPageData` shared
  by the local Next.js route `/verify/[id]` (server component), `/api/verify/[id]`
  (JSON) and `VerifyRecord` fixtures. Loader `apps/web/src/lib/verify-records.ts`
  reads `fixtures/v2/verify/` or `DESIGNPROOF_VERIFY_DIR`; public keys come from
  `keys/*.pem` or `DESIGNPROOF_VERIFY_PUBLIC_KEYS`; registry from the repo fixture.
  Records are `VerifyRecord` JSON: `{schemaVersion, verifyId, receipt, evidence,
  humanReview}`. `/verify` lists local records. Fixture snapshots:
  `fixtures/v2/verify/page.designproof-{trusted,self-attested}.json`.
- **CI templates**: `ci/templates/github-actions-designproof.yml`,
  `ci/templates/gitlab-ci-designproof.yml`, and `ci/README.md` (copy, secrets,
  pinned public key, infra table). Local dry run stays CLI-only.

## 5. CLI surface

```bash
designproof trust keygen --out key.json
designproof trust oidc-claims --repo owner/repo --workflow-ref refs/heads/main --run-id 1 --commit <sha> --out oidc.json
designproof trust sign-receipt --receipt receipt.json --key key.json --oidc oidc.json --out evidence.json
designproof trust verify-trusted --receipt receipt.json --evidence evidence.json --public-key public.pem [--policy policy.json] [--at iso]
designproof trust badge --status verified --out badge.svg
designproof trust comment --record record.json --public-key public.pem --verify-url https://.../verify/id [--out comment.md]
designproof trust verify-page --receipt receipt.json --evidence evidence.json --public-key public.pem --verify-url https://.../verify/id --out page.json
designproof trust staleness --receipt receipt.json --commit <sha> --contract-sha <sha> [--max-age-hours 24] [--at iso]
designproof trust review --review review.json --owners alice [--maintainers bob] [--author carol] [--at iso]
```

Exit codes: `verify-trusted` 0 trusted, 2 receipt valid but not trusted (or invalid),
1 tool error; `staleness` 0 current, 2 stale; `review` 0 accepted, 2 rejected.
`record.designproof-trusted.json` is a `VerifyRecord`, so pass `--record` to
`comment`/`verify-page`, or pass `--receipt` + `--evidence` (the CLI builds the
record). `verify-trusted` takes a bare Receipt v1 JSON in `--receipt`.

## 6. What requires user-provided infrastructure

| Capability | Status | Requires |
|---|---|---|
| Ed25519/OIDC/DSSE signing hooks, verifier, staleness, review validation | **Locally validated** (64/65 Phase 5 checks + trust tests) | Nothing |
| Trusted report round-trip over committed fixtures | **Locally validated** (ephemeral key; only public key committed) | Nothing |
| GitHub/GitLab CI trusted replay | **Template only** | Repo + CI runtime, private key secret, pinned public key |
| Public verify URL + record storage | **Local Next.js route only** | Domain + hosting + persistent record store (`DESIGNPROOF_VERIFY_DIR` or API) |
| Sigstore/Fulcio/Rekor or OIDC JWKS network verification | **Hook contract only** | Network verifier / identity provider |
| MCP Apps review surface | **Spec + data prototype** | MCP Apps host/UI integration (see [`docs/specs/mcp-apps-review-surface.md`](../specs/mcp-apps-review-surface.md)) |
| Public transparency log / timestamping | Not built | External service |
