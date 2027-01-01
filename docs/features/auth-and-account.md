# Auth & account (Neon Managed Auth)

Status: **local verification complete; live Neon Auth E2E pending credentials**.
The auth/account flow, server handlers, security checks and UI are implemented and
covered by mocked unit/integration tests plus headless browser checks against the
local Next.js server with mocked `/api/auth/*` responses. No live Neon project
credentials are present in this environment, so sign-up/sign-in against the real
managed service, real email delivery and real database entitlements have **not**
been executed here. See the [live smoke checklist](#live-neon-auth-smoke-checklist).

## Architecture

| Layer | Files | Responsibility |
|---|---|---|
| Server config + session | `apps/web/src/lib/neon-auth.ts` | Validates `NEON_AUTH_BASE_URL` (http/https, no credentials, trailing slash stripped) and `NEON_AUTH_COOKIE_SECRET` (≥32 chars); pins `SameSite=Lax`; resolves sessions by forwarding cookies to `${baseUrl}/get-session` with a 5 s timeout and `cache: "no-store"`. |
| Auth proxy | `apps/web/src/lib/auth-proxy.ts`, `apps/web/src/app/api/auth/[...all]/route.ts` | GET/POST proxy to `createNeonAuth(...).handler()`. When unconfigured, `GET get-session` answers `200` with a `null` session (so local/unconfigured builds stay console-clean while the client still knows nobody is signed in); other paths and POSTs return 503. 403 on cross-site POST `Origin`, `Cache-Control: no-store` on every response, `Set-Cookie` headers preserved, provider throws reduced to a generic 503. |
| Account API | `apps/web/src/lib/account-service.ts`, `apps/web/src/app/api/account/route.ts` | `GET` session + plan + own `user{name,email}`; `PATCH {name}`; `DELETE {confirm:"DELETE", password}`. |
| Client auth | `apps/web/src/lib/auth-client.ts` | `createAuthClient()` from `@neondatabase/auth/next` (same-origin `/api/auth/*`). |
| Auth helpers | `apps/web/src/lib/auth-{redirect,validation,errors,flow}.ts` | Safe `next` allowlist, field validation/OTP normalization, error normalization, mode copy/cooldown helpers. |
| Auth UI | `apps/web/src/components/account/{AccountForm,AuthScreen,AccountDialog,AccountPanel}.tsx`, `account.css`, `apps/web/src/app/auth/[view]/page.tsx` | Split editorial auth page, pricing sign-in dialog, Settings account panel. |
| Middleware | `apps/web/middleware.ts` | Refreshes sessions only on `/studio/*` and `/showcase/*`; never redirects the whole app (BYOK capture stays usable signed out). Refresh failures fail open to `next()` because route handlers still enforce auth. |

## Flows

- **Sign up**: `authClient.signUp.email({email, password, name})`. If Neon returns a
  session token, continue to the safe `next` destination; otherwise send an email
  verification OTP and switch to the verify step. If OTP delivery fails the account
  is still created; the UI says so and offers a resend on a 30 s cooldown.
- **Sign in**: `authClient.signIn.email`. `EMAIL_NOT_VERIFIED`
  (`email_not_confirmed` from the Neon client adapter) triggers an OTP send and the
  verify step. Invalid credentials always read “Email or password is incorrect.”
- **Verify email**: `authClient.emailOtp.verifyEmail`; on success re-read the session
  and continue to the safe destination, or return to sign-in with a notice.
- **Recover/reset password**: `emailOtp.requestPasswordReset` → `resetPassword`.
  The response never reveals whether an account exists: unknown-email errors
  (`user_not_found`) are treated exactly like a sent code and the flow advances to
  the reset step. Reset success returns to sign-in with a notice.
- **Sign out**: Settings → `authClient.signOut()` (via the same-origin auth proxy, so
  provider `Set-Cookie` expiry headers are forwarded), then a full navigation to
  `/` so server components re-render signed out. Failure shows “Could not sign out.
  Try again.”
- **Session persistence**: cookies are managed by the Neon Auth server adapter and
  forwarded by the auth proxy. Middleware refreshes on `/studio` and `/showcase`;
  every route handler validates cookies server-side via `getSessionFromRequest`.
- **Safe return-to**: `/auth/[view]?next=` accepts only `/studio` or `/pricing`
  (optional query string), with no protocol-relative, credentialed, backslash,
  control-character, fragment or out-of-allowlist values. Anything else becomes
  `/studio`.
- **Signed-in visitors** opening `/auth/sign-in` or `/auth/sign-up` are redirected
  server-side to the safe destination when a valid session cookie resolves.

## API contracts

### `GET /api/account`

Headers: `Cache-Control: no-store, no-cache, must-revalidate`, `Pragma: no-cache`,
`Vary: Cookie`.

| Status | Body |
|---|---|
| 200 | `{ signedIn: true, plan: "free" \| "maker" \| "studio", user: { name, email } }` |
| 401 | `{ signedIn: false, error: "unauthenticated" }` |
| 503 | `{ signedIn: true, plan: null, user, error: "plan_unavailable" }` — never reports a paid user as Free |

### `PATCH /api/account`

Requires same-origin `Origin`, `Content-Type: application/json`, session cookie,
and `{ "name": string }` (1–80 characters, no control characters; unknown fields
rejected). Calls Neon Auth `POST /update-user` with the caller’s cookie and origin,
forwards `Set-Cookie`, and returns `{ ok: true, user: { name, email } }`.

### `DELETE /api/account`

Requires same-origin `Origin`, JSON, session cookie, `{ "confirm": "DELETE",
"password": "<current password>" }`. Calls Neon Auth `POST /delete-user` with the
password, forwards `Set-Cookie` headers so the browser session is cleared, and
returns `{ ok: true, deleted: true }`. Upstream errors map honestly:

- wrong password → 400 `invalid_password`
- stale session (`SESSION_EXPIRED`) → 401
- password credential unavailable → 400 `password_unavailable`
- provider deletion disabled (404) → 503 `delete_unavailable`
- rate limited → 429; provider 5xx/unreachable → 503 generic.

### `GET|POST /api/auth/[...all]`

Pass-through to Neon Auth via the SDK handler. Only GET/POST are exported (the
client uses those). Unconfigured env returns 503
`{ok:false,error:"auth_not_configured"}` with a generic message for every request
except `GET get-session`, which answers `200` with body `null` and `no-store` so a
signed-out/unconfigured page does not log a guaranteed error. Cross-site POSTs
with a mismatched `Origin` return 403 before reaching the provider. All responses
are `no-store`.

## Security checklist

| Control | Implementation / note |
|---|---|
| Cookie flags | Neon Auth server adapter sets `HttpOnly` and `Secure` on session cookies; `SameSite` is pinned to `Lax` in `neonAuthConfig()` for both proxy and middleware. Production requires an `https://` auth base URL. |
| Session validation | Every protected route handler resolves the session server-side from cookies; hosted generation keeps using `requireHostedGenerationAccess` (`lib/hosted-access.ts`), which ignores client-side BYOK claims on Free. |
| CSRF / origin | State-changing account requests require a matching `Origin` (derived from request URL, `Host`, or trusted proxy `X-Forwarded-Host`/`X-Forwarded-Proto`). Auth-proxy POSTs reject foreign origins. Cookies are `SameSite=Lax`. |
| Open redirects | `safeNextPath()` allowlist; redirects only to `/studio` or `/pricing`. |
| Input validation | Pure validators for email/name/password/OTP; account JSON body capped at 4 KB; only expected fields accepted; strict Content-Type checks. |
| Error disclosure | Provider codes are mapped to fixed user copy; raw provider messages/stack details are never returned or logged. Proxy errors log only the error name. |
| Secret handling | Only env vars are read; no secrets are embedded in client bundles, logs, docs or tests. `tests` use fake config values. |
| Session timeout/reliability | `getSessionFromRequest` aborts after 5 s and fails closed to unauthenticated; upstream account calls abort after 8 s and return an honest 503. |
| Logout | Sign-out clears provider cookies (forwarded, including the SDK session-data cookie) and hard-navigates to `/`; failure is surfaced instead of silently pretending success. |
| Account deletion | Password + typed `DELETE` confirmation; provider cookie clearing is forwarded plus defensive expiry of both session and session-data cookies; provider-disabled state reported honestly. |
| Brute force / rate limits | Delegated to Neon Auth’s managed rate limiting; 429s map to a calm retry message. The app does not add its own login counter. |
| Enumeration | Sign-in uses one generic credential error; password recovery always advances to the reset step regardless of account existence. |
| Proxy headers | `X-Forwarded-Host`/`Proto` are trusted for origin reconstruction. Deploy behind a reverse proxy that overwrites these headers; do not expose the app directly to untrusted clients that can spoof them. |
| Captcha / MFA / OAuth | Not surfaced in this card; Neon Auth can add providers later. Email/password + OTP verification/recovery are the supported flows. |

## UX & accessibility

- Split editorial layout: dark trust rail with numbered claims (only claims the
  code actually enforces), warm paper form card; terracotta top rule; three-font
  system; semantic tokens only in Tailwind; raw hex is confined to `globals.css`;
  `account.css` uses those token variables/channels plus a few translucent
  ink/paper alpha values derived from the same palette.
- Auth card: segmented Sign in / Create account control, labelled fields,
  password reveal with accessible pressed state, live password-strength signal
  (text + bars, never colour alone), 30 s resend cooldown, honest loading copy,
  `role="alert"` error with focus moved to it, field errors linked with
  `aria-invalid`/`aria-describedby`, focus moved to the first invalid field.
- Mobile: compact brand header (157 px), no autofocus on initial load (avoids
  mobile keyboard jump), 16 px inputs to prevent iOS zoom, safe-area bottom
  padding, 44 px password-reveal and recovery link hit areas, bottom-sheet dialog.
- Dialog: native `<dialog>` with `showModal()`, initial focus on the first field,
  Escape/backdrop close, focus returned to the opener, close button 44 px.
- Settings account panel: deduplicated identity (Profile shows name/email once),
  plan section keeps the honest “plan temporarily unavailable” state without
  claiming Free, inline display-name edit, password change revoking other
  sessions, explicit delete-account danger zone, skeleton loading, error retry,
  `no-store` fetch and `same-origin` credentials.
- State matrix (interactive auth controls): default, hover, focus-visible, active,
  disabled/busy, invalid, loading, success notice, error alert, long text/email
  wrap; all styled in `account.css` and exercised in the mock browser flows.

## Verification (local, offline)

Commands run in the card worktree:

- `pnpm -F @designproof/web typecheck` — pass
- `pnpm exec vitest run apps/web/src/lib/auth-helpers.test.ts apps/web/src/lib/neon-auth.test.ts apps/web/src/lib/auth-proxy.test.ts apps/web/src/lib/account-service.test.ts` — 52 tests pass
- Full `pnpm test` — 129 test files passed, 1 skipped (1229 tests passed, 3 skipped)
- Headless Chromium flows against `next dev` with Playwright-routed
  `/api/auth/**` mocks: sign-up → verify → `/pricing`; unverified sign-in →
  verification resend; recover → reset → sign-in notice; Settings name update and
  delete-account error; desktop + 390 px screenshots; no horizontal overflow;
  dialog `:modal`/Escape/focus checks.

## Live Neon Auth smoke checklist

Required env (never committed): `DATABASE_URL`, `NEON_AUTH_BASE_URL`,
`NEON_AUTH_COOKIE_SECRET` (32+ chars, e.g. `openssl rand -base64 32`).
In the Neon console: enable Auth on the project, configure the Better Auth
provider with the app trust/callback domain (`designproof.site`), enable
email/password, email verification and password-reset email delivery, and confirm
account deletion (`delete-user`) is enabled. Run the app with those env vars and
an inbox you can read, then:

1. `/auth/sign-up` → create an account with a real email → receive a 6-digit code
   → verify → land on `/studio` (or `/pricing` when `?next=/pricing`).
2. Reload and open a new tab: session persists; revisit `/auth/sign-in` while
   signed in and confirm the server redirects to the safe destination.
3. Sign out in Settings → confirm you land on `/` and a reload stays signed out;
   `/api/account` returns 401.
4. Sign in with the wrong password → confirm the generic credential error; sign in
   with a session-expired/cleared cookie → confirm no stale signed-in UI.
5. Sign in with a fresh unverified account → confirm the `EMAIL_NOT_VERIFIED` path
   sends a new code and continues to verification.
6. `/auth/sign-in` → Forgot password → request a code for a real and a nonexistent
   email → both show the same “if an account exists…” step; reset with the real
   code → sign in with the new password.
7. In Settings: edit display name → success notice and value persists after reload.
   Change password → old password rejected, new password works, other sessions are
   signed out.
8. Delete account with wrong password (rejected), then with the correct password +
   `DELETE` → session cleared, sign-in with that account fails, and its entitlement
   row is gone.
9. Check Set-Cookie headers on auth responses: `HttpOnly`, `Secure`, `SameSite=Lax`;
   confirm no secrets or tokens appear in response bodies/logs.
10. Hosted generation: Free signed-in user is capped; signed-out `/api/restyle`
    returns 401; a plan upgrade made by the billing webhook is reflected by
    `GET /api/account` after reload.

## Honest limits

- Live Neon Auth E2E, real email delivery and real entitlement DB checks remain
  external until the env vars above are configured.
- No OAuth/social providers, magic links, MFA or email-change UI in this card.
- Login rate limiting is whatever Neon Auth enforces; there is no custom app-level
  lockout.
- Account deletion depends on the Neon project enabling delete-user; if disabled the
  UI shows an explicit unavailable message rather than pretending success.
