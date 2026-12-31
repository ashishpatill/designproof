# Team, cloud & paid-tier scaffolding (no external account to build)

**Status (2026-12-27):** scaffolding only — protocol + schemas + deterministic
reference implementations + a local-only API stub. There is **no hosted team
service, database, billing integration, SSO IdP connection or paid tier in
production**. Anything hosted requires user-provided infrastructure. `@designproof/team`
(`packages/team`) holds the implementation; schema lives in
`packages/schema/src/phase5.ts`; CLI is `designproof team ...`.

## 1. Team Design Memory sync protocol

Append-only op log for team decisions/exceptions/swaps/taste/builds:

- **Op shape** (`TeamMemoryOp`): `opId`, `workspaceId`, `kind`, `body` (JCS-safe data),
  `author`, `occurredAt`, `sequence` (logical clock), `previousHash`, `hash`.
  `hash = sha256(JCS(op without hash))` — any modified op fails hash verification.
- **Secrets never sync:** bodies are scanned for secret-like keys (`token`, `password`,
  `secret`, `api_key`, `authorization`, `cookie`, `private_key`, `credential`) and
  secret-like values (`sk-…`, `ghp_…`, `AKIA…`, `Bearer …`) and **rejected** (never
  silently redacted). `@designproof/memory`'s personal sync hook keeps its redaction-first
  semantics; team sync is stricter (fail closed).
- **Merge is deterministic + idempotent + order independent:** duplicates by `opId`
  with equal hash are dropped (`duplicate`); same `opId` with a different hash is
  rejected (`hash-chain-tamper`); two ops claiming the same `body.slot` resolve by
  LWW on `(sequence, occurredAt, opId)` — newer wins (`lww-newer-wins`), exact ties
  break on lexicographically **larger** hash (`tie-lexicographic`). Resulting op log
  is sorted by `(sequence, occurredAt, opId)`; `stateHash = sha256(JCS(sorted ops))`
  converges across replicas regardless of merge order.
- **Cursor:** `snap_<sha256(state)[:24]>`. If the client's cursor equals the current
  state cursor the response returns `ops: []` (already in sync); otherwise it returns
  the full sorted log (safe reconciliation). `accepted` lists newly merged ops,
  `conflicts` lists dropped/kept pairs; `stateHash` lets peers compare.
- **Reference API:** `createTeamSyncState`, `appendTeamOp`, `mergeTeamOps`,
  `handleSyncRequest`, `cursorForState`, `stateHashOf`.

## 2. SSO/RBAC policy config

`RbacPolicy` (validated by Zod, default deny): `orgId`, `sso {provider:
"none"|"oidc"|"saml", issuer, allowedDomains, enforceSso, secretEnv}`, `roles`
(owner/admin/maintainer/member/viewer → explicit `RbacPermission[]`), `members`,
`defaultDeny: true`.

- Default role map in `DEFAULT_ROLE_PERMISSIONS`. Owner must keep
  `members.manage` + `policy.write` (schema-enforced).
- `evaluatePermission(policy, subject, permission)` — unknown member ⇒ denied
  (`unknown-member-default-deny`). No permission inheritance; roles are explicit.
- `validateSsoIdentity(policy, {email, subject, provider})` checks provider match,
  email domain in `allowedDomains`, and `sso-not-configured` / `sso-required`
  behavior. `secretEnv` names an environment variable (regex `^[A-Z][A-Z0-9_]*$`)
  — the secret itself is never stored in the policy.
- An actual OIDC/SAML login flow and IdP configuration are **not implemented**;
  this is config validation + authorization evaluation only.

## 3. Usage metering schema

`MeteringEvent` (`eventId`, `workspaceId`, `plan: free|team|enterprise`,
`metric: verify_run|probe_minute|team_memory_write|audit_archive_byte|seat`,
`quantity`, `occurredAt`, `idempotencyKey`, scalar `metadata`) + `UsageAggregate`.

- `ingestMeteringEvents(existing, incoming)` — idempotent by `idempotencyKey`:
  identical redelivery increments `duplicates` (not totals); a conflicting payload
  under the same key is rejected (`payload-conflict` / `idempotency-key-reused`);
  first write wins. Secret-like metadata keys throw.
- `aggregateUsage(events)` sums per workspace/plan/metric; `checkQuotas(aggregates)`
  compares against `PLAN_LIMITS` (`free`: 100 verify runs, 120 probe minutes, 0 team
  memory writes, 1 MB archive, 1 seat; `team`: higher; `enterprise`: unmetered in
  this config — **limits are scaffolding defaults, not commercial pricing**).
- No billing provider/checkout/invoicing is integrated.

## 4. Audit archive manifests

`AuditArchiveManifest` (`designproof-audit-archive/v1`): `archiveId`, `workspaceId`,
`generatedAt`, `retentionDays`, entries (`receipt|human-review|team-sync|metering|
benchmark` with id, sha256, bytes, recordedAt), `totalBytes`, `chainRoot`.

`chainRoot` = `sha256` chain over entries sorted by `(kind,id,sha256,recordedAt)`
starting from `sha256(JCS({archiveId, workspaceId, retentionDays}))`; deterministic
and order independent. `verifyAuditArchiveManifest` recomputes chain root + total
bytes and reports mismatches. Storage/retention enforcement (B2, S3, legal hold) is
user-provided infrastructure.

## 5. Feature flags & local API stub

`resolveFeatureFlags(overrides)` — every flag defaults **false**:
`team_memory_sync`, `audit_archive`, `sso_rbac`, `usage_metering`,
`public_verify_page`, `bench_signed_reports`. `parseFeatureFlagsEnv("a=true,b=false")`
strictly parses `DESIGNPROOF_FEATURES`; unknown names/invalid values throw.
`designproof team flags [--env ...] [--enable a,b]`.

`createTeamApiServer({token, flags, policy, host, port, workspaceId, allowNonLoopback?})`
is a **local-only** `node:http` stub (no framework, no database):

- binds `127.0.0.1` by default; non-loopback refuses unless `allowNonLoopback: true`;
- every `/api/v1/*` route requires `Authorization: Bearer <token>` (constant-time
  digest compare; token ≥16 chars; never logged). `GET /healthz` is unauthenticated;
- 1 MB body cap, JSON only, `405` on wrong methods, `404` on unknown routes;
- routes: `GET /api/v1/flags`, `POST /api/v1/team/memory/sync`,
  `POST /api/v1/metering/events`, `POST /api/v1/policy/evaluate`,
  `GET|POST /api/v1/audit/manifests`. Every non-flags route requires its flag or
  returns `403 {error:"feature_disabled", flag}`.
- state is in-memory per process (sync ops, metering ledger, audit manifests).

Run manually:

```bash
DESIGNPROOF_TEAM_TOKEN='<32+ char random>' designproof team serve \
  --enable team_memory_sync,usage_metering,audit_archive,sso_rbac \
  --policy policy.json --workspace ws_demo --port 4319
curl -s http://127.0.0.1:4319/healthz
```

## 6. CLI

```bash
designproof team op --state state.json --workspace ws_demo --kind decision --body '{"value":"clay"}' --slot accent --author alice --at <iso>
designproof team sync --state state.json --request request.json [--out response.json]
designproof team rbac --policy policy.json --subject alice --permission memory.write
designproof team rbac --policy policy.json --sso-email a@example.com --sso-provider oidc
designproof team meter --ledger ledger.json --events events.json [--write]
designproof team audit --entries entries.json --archive-id arc --workspace ws_demo --retention-days 90 --out manifest.json
designproof team audit-verify --manifest manifest.json
designproof team flags --env "team_memory_sync=true"
designproof team serve --token-env DESIGNPROOF_TEAM_TOKEN --enable team_memory_sync --port 4319
```

## 7. Deployment, secrets & environment (never commit secrets)

| Variable | Purpose |
|---|---|
| `DESIGNPROOF_TEAM_TOKEN` | Bearer token for the local team API stub (generate ≥32 random chars; secret manager only) |
| `DESIGNPROOF_FEATURES` | Flag overrides for `team flags`/CLI demos (`name=true,...`) |
| `DESIGNPROOF_SSO_CLIENT_SECRET` | Referenced by `RbacPolicy.sso.secretEnv` name only; resolved by a future IdP integration |
| `DESIGNPROOF_VERIFY_DIR` / `DESIGNPROOF_VERIFY_PUBLIC_KEYS` / `DESIGNPROOF_VERIFY_COMMIT` | Local verify page record directory / key map / commit staleness check (web) |
| `DESIGNPROOF_TRUSTED_SIGNING_KEY` | CI-only secret referenced by the CI templates (private key PEM) |

A real deployment would add TLS termination, a database, session cookies/OIDC
callback routes, rate limiting, audit retention jobs and billing — all **requires
user-provided infrastructure** and is out of scope for the scaffold. Paid tiers
(`team`, `enterprise`) exist only as metering plans/quotas and feature-flag gates;
no payment or entitlement service is implemented or claimed.
