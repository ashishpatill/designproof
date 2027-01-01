# Billing, subscriptions, paywall & free-vs-paid

Status: **Shipped in code; live provider E2E pending configured credentials.** Everything
below is verified by mocked Vitest suites and local typecheck/build; no live Dodo or Neon
call was executed in the authoring environment (no keys present). Provider-side steps are
listed in [Live Dodo verification checklist](#live-dodo-verification-checklist).

Back: [`../README.md`](../README.md) · [`../FEATURE-MAP.md`](../FEATURE-MAP.md) ·
[`auth-and-account.md`](./auth-and-account.md) · [`../DEPLOY.md`](../DEPLOY.md)

## What the user sees

| Surface | Behaviour |
|---|---|
| `/pricing` | Three-card ladder (Free, Maker, Studio) with monthly/yearly toggle, yearly savings derived from the locked plan config, `$5` tip as a footnote (never a tier). Signed-out visitors are checked with `authClient.getSession()` before any billing request: their paid CTAs open the sign-in dialog directly instead of firing a guaranteed-401 checkout, and the snapshot is only fetched once signed in (a session that expires between load and click still falls back to the server 401). Signed-in Free users start checkout. Signed-in paid users see a **Current plan** badge on their card; paid cards route to **Manage billing** / **Change plan in billing** (provider customer portal) so a second subscription cannot be bought by accident. Trust line under the cards: secure checkout by Dodo Payments, cancel/change anytime, access continues through the paid period. |
| `/studio` and `/create` | `BillingStatusIsland`: authoritative entitlement snapshot, **Free cap reached** banner when Free has no generations left today, **Free daily cap reached** modal when a hosted route answers `429 free_cap_reached` (paid users get a `quota_exceeded` variant, never Free copy), checkout-return polling that only shows the success strip once the paid plan is actually active server-side, and a payment-issue/cancelled warning for paid plans. |
| Settings → Account → Plan | `SettingsPlanSection` reads the entitlement snapshot: plan-aware CTAs (Free → Maker + Studio; Maker → Studio upgrade; Studio → highest-plan note), **Manage billing** only when a provider customer exists, renewal date, payment-issue/cancelled state, honest usage line, and the `$5` tip row. The old always-render upgrade buttons are gone. |
| Settings → Account | `PlanChip` carries real `remainingToday` / cycle where known. Account unavailable still shows the honest "plan temporarily unavailable" state from the auth card. |
| Auth | Signing-in returns the user to the page they came from (`AccountDialog`), and checkout/paywall surfaces never claim payment from a query parameter. |

All new copy uses semantic tokens and existing `billing.css` / `pricing.css` conventions;
components keep `data-testid` hooks (`free-cap-modal`, `free-cap-cta-*`, `pricing-card-*`,
`pricing-current-badge`, `pricing-trust`, `settings-plan-*`, `billing-status`,
`billing-confirming`, `billing-unconfirmed`, `billing-status-warning`).

## Architecture

```
Browser (pricing / studio / create / settings)
   │  startCheckout(productId) / openBillingPortal()
   ▼
POST /api/billing/checkout          POST /api/billing/portal          GET /api/billing/checkout
   │  lib/billing/checkout-handler.ts    lib/billing/portal-handler.ts    (entitlement snapshot)
   ▼                                         │
lib/billing/provider.ts  ── BillingProvider boundary ──►  lib/billing/dodo-provider.ts ──► lib/dodo.ts
   ▲                                                                                      (Dodo HTTP + payloads)
   │  POST /api/billing/dodo/webhook (alias /api/webhooks/dodo)
lib/billing/webhook-handler.ts ──► lib/billing/entitlement-state.ts (pure state machine) ──► lib/entitlements.ts
```

- **Provider boundary** (`lib/billing/provider.ts`): checkout, portal, webhook signature
  verification and event parsing are the only provider-facing operations. `BILLING_PROVIDER`
  selects an adapter (default `dodo`; unknown value → honest `503
  billing_provider_unsupported`). Migrating providers means writing one adapter; UI,
  entitlements and the paywall never import Dodo directly.
- **Dodo adapter** (`lib/billing/dodo-provider.ts`) uses raw `fetch` against
  `https://test.dodopayments.com` / `https://live.dodopayments.com` (`DODO_API_BASE_URL`
  override), never the retired `api.dodopayments.com`. Keys are mode-scoped:
  `DODO_DESIGNPROOF_TEST_API_KEY` or `DODO_DESIGNPROOF_LIVE_API_KEY` (legacy `DODO_API_KEY`
  is a local fallback). Webhook secrets are mode-scoped in the same way. No `dodopayments`
  SDK dependency was added.
- **Checkout** (`POST /api/billing/checkout`): same-origin check (`hasForeignOrigin`), Neon
  Auth session required (`401 auth_required`), JSON content type (`415`), 4 KB body cap
  (`413`), strict body parse (`400`), product validation **against the active billing
  mode** (a LIVE product id in TEST mode is rejected with `400 unknown_product`; legacy
  `{plan, cycle}` is validated and mapped). Missing server key → `503
  billing_not_configured`. Provider failures → `502` with sanitized copy; no key/secret
  ever appears in a response. `Idempotency-Key` header (optional, `[A-Za-z0-9._:-]{8,128}`)
  is forwarded to Dodo and the returned checkout URL is cached for 10 minutes in
  `billing_checkout_intents` so a retry/double-submit reuses the same session (`reused:
  true`) instead of opening a second checkout. The return URL is always derived
  server-side (`<request-origin>/studio?checkout=success`) and the authenticated user's id
  is attached as `metadata.user_id`.
- **GET snapshot** (`GET /api/billing/checkout`): returns the effective plan, stored
  status, cycle, period end, whether a provider customer is linked, today's usage,
  caps, remaining, window start and reset time. `Cache-Control: no-store`.
- **Portal** (`POST /api/billing/portal`): same-origin + auth; looks up the provider
  customer id from the stored entitlement (never from the request), calls Dodo's
  customer-portal session endpoint and returns `{ url }` valid for 24 h per Dodo docs.
  No linked customer → `409 no_billing_account`; unconfigured key → `503`.
- **Webhooks** (`POST /api/billing/dodo/webhook`, re-exported at
  `/api/webhooks/dodo`): mode secret required (`503`), timing-safe HMAC-SHA256 over the
  exact raw body with a 5-minute timestamp tolerance (`401`), JSON parse (`400`), event
  normalization, unknown events answered `200 {applied:false}` without state change,
  missing `metadata.user_id` on an entitlement event → `422`. Event ids are recorded in
  `billing_events`; replays return `200 {duplicate:true}`. A failed persist forgets the
  event id so the provider retry can apply it. DB errors are sanitized
  (`postgresql://***`, 200-char cap).

## Subscription state machine (`lib/billing/entitlement-state.ts`)

Pure functions with injected time; stored in `user_entitlements` columns `plan`, `status`,
`billing_cycle`, `current_period_end`, `provider_subscription_id`, `provider_customer_id`,
`last_event_at` (all additive `IF NOT EXISTS` migrations; legacy rows default
`status = 'active'`).

| Provider event | Canonical kind | Stored effect | Access |
|---|---|---|---|
| `subscription.active` / `activated` / `renewed` / `resumed` / `updated` / `plan_changed` | `grant` | sets plan from product id (maker/studio), status `active`, cycle, extends period end (never shortens it), records ids | paid while `active` |
| `subscription.past_due` | `payment_issue` | keeps plan; status `past_due`; period end = max(existing, provider, now + 7-day grace) | paid through period end, then Free |
| `subscription.paused` / `on_hold` / `halted` | `payment_issue` | keeps plan; status `paused` / `on_hold`; same grace floor | paid through period end, then Free |
| `subscription.cancelled` | `cancel` | if a future paid period exists: keep plan/cycle with status `cancelled` until that period end; otherwise Free immediately | paid through paid period |
| `subscription.expired` / `failed` | `revoke` | plan `free`, status `expired` / `failed`, clears cycle/period end | Free immediately |
| anything else | `ignored` | no change | unchanged |

Rules: events older than the stored `lastEventAt` are **stale** and ignored (out-of-order
delivery cannot resurrect a cancelled/expired plan); events with the same timestamp apply
(revive after cancel works when newer); effective access is derived on every read
(`effectivePlan`), so a missed cancellation/expiry webhook still falls back to Free once
the paid period or grace window ends. Legacy `setUserPlan()` rows with no status resolve as
active, preserving the pre-existing upgrade path.

Events the webhook accepts but which intentionally do **not** change entitlements
(`payment.succeeded`, tip purchases, unknown subscription types) return
`200 {applied:false, reason:"event not mapped to entitlement"}`. Receipt of a tip never
grants a plan.

## Entitlements, caps and paywall enforcement

- `lib/entitlements.ts` gains `readEntitlementRow`, `saveEntitlementState`,
  `recordBillingEvent`, `forgetBillingEvent`, `findCheckoutIntent`, `saveCheckoutIntent`,
  and idempotent DDL for `user_entitlements` columns, `billing_events` and
  `billing_checkout_intents`.
- `lib/hosted-access.ts` remains the single gate for `/api/design`, `/api/redesign`,
  `/api/restyle` and `/api/voice`:
  - `401 auth_required` signed out;
  - `503 entitlements_unavailable` when `DATABASE_URL` is missing (was a misleading 401;
    corrected because the user is authenticated but the server is unconfigured);
  - Free ignores BYOK headers; Maker/Studio may override keys;
  - per-user + per-IP daily caps and in-flight concurrency (`Retry-After`) are enforced
    server-side; 429 bodies now carry a machine-readable `code`:
    `free_cap_reached` (Free user cap), `quota_exceeded` (paid daily pool),
    `ip_rate_limited` (IP cap hit while the user's own cap is not), `concurrency_limited`;
    daily denials include `retryAfter` and `resetAt`.
- Free caps remain the locked CEO-interim numbers (`10/user/day`, `20/IP/day`,
  `concurrency 1`, reset `00:00 UTC`). Maker/Studio numeric defaults remain
  intentionally huge placeholders (`HOSTED_MAKER_*` / `HOSTED_STUDIO_*` overrides) and are
  never printed as marketing numbers in pricing/settings copy.
- Client wiring: `reportBillingError(status, body)` in `lib/billing/billing-events.ts`
  turns `429` cap codes into a `designproof:billing:cap-reached` event; `/studio` and
  `/create` call it from `/api/design`, `/api/redesign`, `/api/voice` and
  `/api/restyle` failure paths. `BillingStatusIsland` opens the modal (focus-trapped,
  Escape/backdrop close, sign-in handoff on 401) and refreshes the snapshot.
  Checkout return polling only shows `CheckoutSuccessStrip` when the plan is active and
  `status === "active"`; otherwise an honest "haven't received payment confirmation yet"
  notice appears. No claim rests on the query string.

## Error taxonomy

| Status | Code(s) | Where |
|---|---|---|
| 400 | `invalid_body`, `invalid_json`, `invalid_plan`, `unknown_product`, `invalid_idempotency_key` | checkout |
| 401 | `auth_required` | checkout/portal + hosted routes + webhook invalid signature (webhook uses `{ok:false, reason:"invalid webhook signature"}`) |
| 403 | `forbidden_origin` | checkout/portal |
| 409 | `no_billing_account` | portal |
| 413 / 415 | `body_too_large` / `invalid_content_type` | checkout |
| 422 | `missing user_id` reason | webhook |
| 429 | `free_cap_reached`, `quota_exceeded`, `ip_rate_limited`, `concurrency_limited` | hosted generation gate |
| 500 | sanitized `reason` / `entitlement_lookup_failed` | webhook / snapshot |
| 502 | `checkout_provider_error`, `checkout_provider_unreachable`, `portal_provider_error`, `portal_provider_unreachable` | provider adapter |
| 503 | `billing_not_configured`, `billing_provider_unsupported`, `entitlements_unavailable` | all billing routes |

## Environment variables (names only)

Required for live billing: `DATABASE_URL` (or `POSTGRES_URL`, `POSTGRES_PRISMA_URL`,
`NEON_DATABASE_URL`), `DODO_ENVIRONMENT` (`live` in production; anything else is test),
`DODO_DESIGNPROOF_TEST_API_KEY` / `DODO_DESIGNPROOF_LIVE_API_KEY`,
`DODO_DESIGNPROOF_TEST_WEBHOOK_SECRET` / `DODO_DESIGNPROOF_LIVE_WEBHOOK_SECRET`,
`NEXT_PUBLIC_DODO_ENVIRONMENT` (must match the server mode for storefront product ids).
Optional: `BILLING_PROVIDER` (default `dodo`), `DODO_API_BASE_URL`, product override vars,
`HOSTED_{FREE,MAKER,STUDIO}_{DAILY_LIMIT,IP_DAILY_LIMIT,CONCURRENCY}`. Local/hermetic only:
`DODO_API_KEY`, `DODO_WEBHOOK_SECRET`. `.env.example` carries names with empty values; no
secret is committed.

## Tests (mocked, no external calls)

| File | Checks |
|---|---|
| `lib/billing/entitlement-state.test.ts` | 20 checks: effective plan/legacy rows/grace windows, renewal never shortens, stale ordering, past_due/paused grace, cancellation semantics, revoke, revive, status labels. |
| `lib/billing/webhook-handler.test.ts` | 15 checks: unsupported provider 503, missing secret 503, tampered body/wrong secret/missing header 401, expired timestamp 401, bad JSON 400, unknown event ignored, missing user_id 422, grant persist, duplicate replay, out-of-order stale, cancel-keeps-paid, expire revokes, past_due grace, DB error sanitization + retry succeeds, unknown product ignored. |
| `lib/billing/checkout-handler.test.ts` | 32 checks incl. portal + Dodo adapter: product/mode validation, legacy alias, auth/origin/content-type/JSON/size/key validation, not-configured and unsupported-provider 503, created checkout args (return URL, metadata, idempotency), session reuse, provider error 502, GET snapshot states (free usage, paid cycle/period, past_due grace, cancelled-expired), portal 401/403/409/200/502/503, adapter `/checkouts` and portal endpoint calls, idempotency header, base URL/live key selection, error sanitization. |
| `lib/billing/provider.test.ts` | 9 checks: `parseDodoEvent` mapping for all lifecycle/issue/cancel/revoke/ignored events, nested payloads, timestamp fallback, mode-aware product ids. |
| `lib/billing/billing-events.test.ts` | 4 checks: cap event dispatch only for quota codes, honest error copy mapping, non-ok snapshot responses are drained before returning `null`. |
| `lib/billing.test.ts` (existing) | 20 checks: entitlements SQL fakes, signature verification, product helpers. |
| `lib/hosted-access.test.ts` | 15 checks: 401/503/429 semantics, free/maker caps, BYOK override, IP cap code, concurrency code, usage bumps. |
| `lib/hosted-access-policy.test.ts` | 12 checks: cap policy math unchanged. |

Run: `pnpm exec vitest run apps/web/src/lib/billing/ apps/web/src/lib/billing.test.ts apps/web/src/lib/hosted-access.test.ts apps/web/src/lib/hosted-access-policy.test.ts`.

## Live Dodo verification checklist

Not executed in this environment (no provider/DB credentials, per task rules). To verify
for real in **test mode** first:

1. **Env (Vercel Preview/test or local `.env.local`)**: `DATABASE_URL` (Neon),
   `DODO_ENVIRONMENT=test`, `DODO_DESIGNPROOF_TEST_API_KEY` (Dodo test key, `dodo_test_…`),
   `DODO_DESIGNPROOF_TEST_WEBHOOK_SECRET` (`whsec_…` from the Dodo test webhook endpoint),
   `NEXT_PUBLIC_DODO_ENVIRONMENT=test`, and optionally `HOSTED_MAKER_DAILY_LIMIT` etc.
   Confirm `GET /api/billing/checkout` returns `401` signed out (not 500).
2. **Webhook endpoint**: in Dodo test dashboard add `https://<deployed-host>/api/billing/dodo/webhook`
   (or `/api/webhooks/dodo`) subscribed to subscription lifecycle events (active/activated,
   renewed, resumed, updated/plan change, cancelled, expired, failed, paused, on_hold,
   halted, past_due). Use the same signing secret as env. Deliver a test event from the
   dashboard; expect `200`, and a `billing_events` row.
3. **Entitlement grant**: sign in on `/pricing` → choose Maker (monthly or yearly) →
   complete checkout with Dodo's test payment method (dashboard-provided; never a real
   card). Expect redirect to `/studio?checkout=success`, the status island to show
   "Confirming…" then the success strip once the webhook has written the row. In Neon:
   `user_entitlements` row has plan `maker`, source `dodo`, status `active`, cycle, future
   `current_period_end`, `provider_subscription_id`, `provider_customer_id`, `last_event_at`.
   Settings → Plan shows Maker, renewal date, real usage line, **Manage billing**. The
   Studio hosted route should use Maker caps (`HOSTED_MAKER_*`).
4. **Replay/ordering**: redeliver the same event from the dashboard → `200` with
   `duplicate: true` and no second row/change. Send an older test event after a newer one →
   `stale: true` (state unchanged). Tamper the request body with curl against a captured
   signature → `401`.
5. **Portal**: click **Manage billing** on `/pricing` or Settings → Dodo customer portal
   opens; update payment method, view invoice, then cancel the subscription. Return to
   `/pricing`: snapshot shows `status: cancelled` with access through `periodEnd`; Settings
   shows the cancellation warning. Simulate the period ending by updating
   `current_period_end` to the past in Neon (or wait) → snapshot resolves `plan: free`.
6. **Payment issue grace**: with the test subscription active, trigger/deliver
   `subscription.past_due` → status `past_due`, plan kept through max(period end, event +
   7 days); Settings and the studio island show the payment-issue warning; hosted
   generation still allowed until the grace end.
7. **Free cap + paywall**: on a Free account, call a hosted route until 10/day → `429
   {code:"free_cap_reached", resetAt}`, the studio/create modal opens with focus trap; the
   API JSON snapshot shows `remaining: 0`; a second concurrent request → `429
   {code:"concurrency_limited"}` with `Retry-After: 5`.
8. **Live-mode cutover**: when ready, set `DODO_ENVIRONMENT=live`,
   `DODO_DESIGNPROOF_LIVE_API_KEY`, `DODO_DESIGNPROOF_LIVE_WEBHOOK_SECRET`,
   `NEXT_PUBLIC_DODO_ENVIRONMENT=live`, register the LIVE webhook endpoint, and repeat steps
   3–6 with a real card/refund taste if the business allows. Never mix test keys with the
   live host or live product ids with the test host (`dodo_test_` keys are rejected by
   `live.dodopayments.com`).

## Honest limits

- Live Dodo checkout, webhook delivery and customer-portal calls are **unverified** here;
  the adapter paths follow Dodo's published docs (`POST /checkouts`, `POST
  /customers/{id}/customer-portal/session`, `Idempotency-Key`, `whsec_…` signatures). If
  Dodo changes the portal endpoint, only `dodo-provider.ts` changes.
- No provider-hosted webhook replay queue, no emails/receipts, no proration or plan-switch
  API inside our app — plan switches go through the Dodo customer portal. Customer-portal
  session links are valid 24 h per Dodo docs.
- Maker/Studio numeric caps are placeholders (huge defaults) pending the GTM plan of
  record; pricing/settings keep them qualitative for that reason.
- `billing_events` is dedupe-only; it is not a full webhook audit log, and failure handling
  assumes the provider retries non-2xx responses.
- Payment method / invoice data live only at the provider; nothing sensitive is stored in
  analytics or logs. No live-mode load testing, tax/VAT setup, dunning emails, or refund
  flows are built here.
