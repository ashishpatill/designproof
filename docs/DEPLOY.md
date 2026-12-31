# Deploy DesignProof

**Recommended production setup:** deploy **Vercel (UI)** + **Vultr or Render (capture)** and wire them together.

| Layer | Platform | Role |
|---|---|---|
| **UI (share this URL)** | Vercel | Fast Next.js app, seam, voice, redesign |
| **Capture engine** | **Vultr VPS** (Docker) or Render | Playwright + Chromium for live URL diagnosis |
| **Cursor MCP** | Local | Clone repo — stdio server in Cursor |

Set `DESIGNPROOF_CAPTURE_API_URL` on Vercel to your capture backend URL (Vultr: `http://YOUR_IP:3000`).

**Have Vultr credits?** → **[docs/DEPLOY-VULTR.md](./DEPLOY-VULTR.md)** (recommended over Render if MCP is broken)

---

## Hybrid deploy (Vercel + Render) — do this

### Step 1 — Push latest code

```bash
cd designproof
git add Dockerfile render.yaml apps/web/vercel.json docs/DEPLOY.md apps/web/src/lib/run-diagnose*.ts apps/web/src/app/api/diagnose/route.ts
git commit -m "Add hybrid Vercel UI + Render capture deployment"
git push origin master
```

### Step 2 — Deploy Render capture backend (Docker)

1. [dashboard.render.com](https://dashboard.render.com) → **New → Blueprint** → connect `ashishpatill/designproof`.
2. Or **New Web Service** → Docker → repo root → `Dockerfile`.
3. **Plan:** Starter (1 GB+) — Playwright needs memory.
4. Note the URL: `https://designproof-xxxx.onrender.com` (or `designproof-capture.onrender.com`).
5. Add env vars: `GEMINI_API_KEY`, `CURSOR_API_KEY` (optional).

**Smoke test:** `curl -X POST https://YOUR-RENDER-URL.onrender.com/api/diagnose -H 'content-type: application/json' -d '{"url":"https://example.com"}'`

### Step 3 — Deploy Vercel UI

1. [vercel.com/new](https://vercel.com/new) → import same repo.
2. **Root Directory:** `apps/web`
3. Environment variables:

```
GEMINI_API_KEY=...
CURSOR_API_KEY=...              # optional
DESIGNPROOF_DISABLE_REPO_SETUP=1
DESIGNPROOF_CAPTURE_API_URL=https://YOUR-RENDER-URL.onrender.com
DESIGNPROOF_CAPTURE_TIMEOUT_MS=90000
```

4. Deploy. **Share the Vercel URL** — live capture works via Render proxy.

### Step 4 — Wire with Cursor MCP (optional)

Once both are live, ask in Cursor Agent chat:

> "Using Render MCP, set env vars on designproof-capture. Using Vercel MCP, set `DESIGNPROOF_CAPTURE_API_URL` to the Render URL and redeploy."

Render MCP must be authenticated (Cursor Settings → MCP → Render → sign in). Same for Vercel.

### Step 5 — Demo flow (60 seconds)

1. Open **Vercel URL** → paste any public site → **Capture** (Render runs Playwright).
2. Drag the **before/after seam**.
3. Art-direct → **Draft diff** → copy to Cursor.
4. Optional: show **MCP** locally with `designproof_diagnose`.

---

## Single-platform options

Two deployment paths if you only want one host.

| | Option A — Vercel only | Option B — Docker only (Render) |
|---|---|---|
| **Time to ship** | ~10 minutes | ~30–45 minutes |
| **Cost** | Free tier | Free / starter tier |
| **Demo UI** | Yes | Yes |
| **Offline fixture fallback** | Yes | Yes |
| **Live URL capture (Playwright)** | No (serverless limits) | Yes |
| **GitHub “Set up & run”** | Disabled (security) | Disabled (security) |
| **Cursor MCP** | Local only (clone repo) | Local only (clone repo) |

Repo configs added for you:

- `apps/web/vercel.json` — Vercel monorepo build
- `Dockerfile` + `.dockerignore` — full server with Chromium
- `render.yaml` — one-click Render deploy
- `railway.toml` — Railway Docker deploy

---

## Before you deploy

### 1. Push to GitHub

A stable public URL is useful for demos. Vercel and Render both deploy from Git.

```bash
cd designproof
git add .
git commit -m "Add Vercel and Docker deployment configs"
git push origin main
```

If the repo root is `Raise Build sprint/` and `designproof/` is a subfolder, note that path — you'll set it as the **Root Directory** in Vercel/Render.

### 2. Prepare secrets (never commit these)

Copy keys from your local `.env` into the hosting dashboard only:

| Variable | Required | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | Recommended | Richer voice/taste parsing |
| `CURSOR_API_KEY` | Optional | Cursor-SDK redesign drafts |
| `CURSOR_MODEL` | Optional | Defaults to `composer-2.5` |
| `CURSOR_AGENT_TIMEOUT_MS` | Optional | Defaults to `75000` |

**Do not commit `.env` or `.env.local`.** They are gitignored.

### 3. What works where

- **Vercel (Option A):** Full UI, seam, voice direction, redesign, offline demo report. Live capture falls back to `fixtures/reports/designproof-report.json`.
- **Docker (Option B):** Everything above **plus** live capture of any public HTTP URL.
- **Both:** GitHub repo setup is off (`DESIGNPROOF_DISABLE_REPO_SETUP=1`) — it runs arbitrary code and is local-dev only.
- **Cursor MCP:** Always local. Share the Vercel/Docker URL for the web demo; point viewers at README → “Use it in Cursor” for MCP.

---

## Option A — Vercel (recommended first)

Best for: **a public link in under 10 minutes** for demo viewers.

### Step 1 — Create the project

1. Go to [vercel.com/new](https://vercel.com/new) and sign in with GitHub.
2. **Import** your repository.
3. Set **Root Directory** to `designproof/apps/web` if the repo contains other folders (e.g. `Problem Disection/`). If `designproof` *is* the repo root, use `apps/web`.
4. Vercel should detect **Next.js**. The repo ships `apps/web/vercel.json` with monorepo install/build commands.

| Setting | Value |
|---|---|
| Root Directory | `designproof/apps/web` (adjust if your path differs) |
| Framework | Next.js |
| Install Command | *(from vercel.json)* `cd ../.. && pnpm install` |
| Build Command | *(from vercel.json)* `cd ../.. && pnpm -F @designproof/web build` |
| Output Directory | *(default)* `.next` |

### Step 2 — Environment variables

In **Project → Settings → Environment Variables**, add:

```
GEMINI_API_KEY=your-key
CURSOR_API_KEY=your-key          # optional
DESIGNPROOF_DISABLE_REPO_SETUP=1        # already in vercel.json; safe to set again
DATABASE_URL=postgresql://…@….neon.tech/neondb?sslmode=require
```

`DESIGNPROOF_DISABLE_REPO_SETUP=1` blocks the GitHub clone-and-run route on the public internet.

**Neon (durable share links):** Vercel → **Storage → Create Database → Neon**, or create at [console.neon.tech](https://console.neon.tech) and paste `DATABASE_URL`. DesignProof auto-creates the `shared_reports` table on first share.

### Step 3 — Deploy

**Dashboard:** Click **Deploy**. First build takes ~2–4 minutes (pnpm monorepo).

**CLI** (from repo root, requires a token from [vercel.com/account/tokens](https://vercel.com/account/tokens)):

```bash
export VERCEL_TOKEN=…
pnpm deploy:vercel
```

You get: `https://designproof-xxxx.vercel.app` (or your custom domain). Then set GitHub Actions variable `DESIGNPROOF_PREVIEW_URL` to that URL.

### Step 4 — Demo script for viewers

1. Open the Vercel URL.
2. The app loads with the committed fixture report — drag the seam, pick a direction, draft a diff.
3. To show **live capture**, paste a **public** URL (e.g. `https://example.com`). If capture fails (expected on Vercel), DesignProof loads the offline artifact and shows a clear message.
4. For **full live capture**, use Option B or run locally: `pnpm dev` + `pnpm dev:fixture`.

### Vercel troubleshooting

| Issue | Fix |
|---|---|
| Build fails on `pnpm` | Ensure Root Directory is `apps/web` and Node 20+ is selected (Project → Settings → General). |
| `workspace:*` not found | Install/build must run from monorepo root — verify `vercel.json` install command. |
| Capture always shows offline demo | Expected on Vercel. Use Option B or local dev for Playwright. |
| API keys not working | Redeploy after adding env vars (Production environment). |

---

## Option B — Docker on Render or Railway (live capture)

Best for: **live URL capture** in production (Playwright + Chromium on a real server).

### Local smoke test (optional)

From the `designproof/` directory:

```bash
docker build -t designproof .
docker run --rm -p 3000:3000 \
  -e GEMINI_API_KEY="your-key" \
  -e CURSOR_API_KEY="your-key" \
  designproof
```

Open [http://localhost:3000](http://localhost:3000), paste a public URL, hit **Capture**. First capture may take ~30s while Chromium starts.

Requires **~2 GB RAM** for the container.

---

### B1 — Render

1. Go to [render.com](https://render.com) → **New → Blueprint** (or **Web Service**).
2. Connect the GitHub repo.
3. **Blueprint:** Render reads `render.yaml` at repo root — set root to `designproof` if needed.
4. **Manual Web Service:**
   - **Root Directory:** `designproof`
   - **Runtime:** Docker
   - **Dockerfile path:** `Dockerfile`
   - **Instance type:** at least **Starter** (512 MB may OOM on Playwright; prefer 1 GB+)
5. Add environment variables (same as Vercel table above). `DESIGNPROOF_REPO_ROOT` and `DESIGNPROOF_DISABLE_REPO_SETUP` are set in `render.yaml`.
6. Deploy. Note the URL: `https://designproof-xxxx.onrender.com`.

Free tier may spin down after idle — first request after sleep is slow (~30–60s).

---

### B2 — Railway

1. Go to [railway.app](https://railway.app) → **New Project → Deploy from GitHub**.
2. Select the repo; set **Root Directory** to `designproof` if applicable.
3. Railway picks up `railway.toml` and `Dockerfile`.
4. **Variables** tab — add `GEMINI_API_KEY`, `CURSOR_API_KEY` (optional).
5. **Settings → Networking → Generate Domain**.
6. Deploy.

---

### Option B troubleshooting

| Issue | Fix |
|---|---|
| Container OOM / crash on capture | Upgrade to 1–2 GB RAM. |
| `pnpm exec tsx` not found | Rebuild image; ensure full `pnpm install` ran before `playwright install`. |
| Capture timeout | Increase `DESIGNPROOF_CAPTURE_TIMEOUT_MS` (default `90000` in Docker). |
| Slow cold start (Render free) | Warm the URL before the demo; or use Railway/paid tier. |

---

## Environment reference

| Variable | Default | Description |
|---|---|---|
| `DESIGNPROOF_REPO_ROOT` | auto-detected | Monorepo root (set to `/app` in Docker) |
| `DESIGNPROOF_DISABLE_REPO_SETUP` | unset (enabled locally) | Set to `1` in production to disable GitHub clone-and-run |
| `DESIGNPROOF_CAPTURE_TIMEOUT_MS` | `60000` local / `90000` Docker | Max wait for Playwright capture |
| `GEMINI_API_KEY` | — | Gemini taste/voice |
| `CURSOR_API_KEY` | — | Cursor SDK redesign drafts |
| `DESIGNPROOF_FIXTURE_URL` | `http://localhost:3001` | Local fixture only |
| `DESIGNPROOF_REPORT_ARTIFACT` | `fixtures/reports/designproof-report.json` | Offline demo fallback |
| `DATABASE_URL` | — | Neon (or Postgres) connection string for durable `/api/reports/share` |
| `BLOB_READ_WRITE_TOKEN` | — | Optional Vercel Blob fallback for share links |
| `DESIGNPROOF_PREVIEW_URL` | — | GitHub repo variable for PR preview diagnosis CI |
| `NEON_AUTH_BASE_URL` | — | Neon Auth base URL (Console → Auth) for hosted sign-in; with `NEON_AUTH_COOKIE_SECRET` (32+ chars) enables `/api/auth/*` and the `/studio` gate |
| `NEON_AUTH_COOKIE_SECRET` | — | Cookie signing secret for Neon Auth sessions (32+ chars). Console also needs email/password + verification/reset email delivery and delete-user enabled — see [auth live smoke](features/auth-and-account.md#live-neon-auth-smoke-checklist) |
| `DODO_ENVIRONMENT` | `test` | Billing mode. Production must set `live`; anything else is test mode (test keys, test products, test.dodopayments.com) |
| `BILLING_PROVIDER` | `dodo` | Billing provider adapter (`lib/billing/provider.ts`). Unknown value → honest 503; only `dodo` ships today |
| `DODO_DESIGNPROOF_LIVE_API_KEY` | — | Dodo LIVE API key for `/api/billing/checkout` and `/api/billing/portal` in production |
| `DODO_DESIGNPROOF_TEST_API_KEY` | — | Dodo TEST API key for test-mode checkout/portal runs |
| `DODO_DESIGNPROOF_LIVE_WEBHOOK_SECRET` | — | Dodo LIVE webhook signing secret (`whsec_…`) for `/api/billing/dodo/webhook` (alias `/api/webhooks/dodo`) |
| `DODO_DESIGNPROOF_TEST_WEBHOOK_SECRET` | — | Dodo TEST webhook signing secret for test-mode webhook runs |
| `NEXT_PUBLIC_DODO_ENVIRONMENT` | `live` | Storefront product-ID mode on the pricing page; set `test` only for test-mode storefront runs (must match `DODO_ENVIRONMENT`) |
| `HOSTED_{FREE,MAKER,STUDIO}_DAILY_LIMIT` / `_IP_DAILY_LIMIT` / `_CONCURRENCY` | code defaults | Server-side hosted generation caps per plan (`lib/hosted-access.ts`). Maker/Studio defaults are large placeholders pending the GTM plan of record |

### Billing (Dodo Payments) deployment checklist

1. Set `DATABASE_URL` (Neon) — entitlements, usage, in-flight leases, `billing_events`
   and `billing_checkout_intents` are created idempotently on first use.
2. Set the mode: `DODO_ENVIRONMENT=live` in production and `NEXT_PUBLIC_DODO_ENVIRONMENT=live`;
   use the test pair only on a preview/test deployment. A missing `DODO_ENVIRONMENT`
   defaults to `test` and never charges real cards.
3. Add the mode's API key and webhook signing secret
   (`DODO_DESIGNPROOF_LIVE_API_KEY` / `DODO_DESIGNPROOF_LIVE_WEBHOOK_SECRET` in production).
4. In the Dodo dashboard (same mode), register `https://<host>/api/billing/dodo/webhook`
   for subscription lifecycle events (active/activated, renewed, resumed, updated/plan
   change, cancelled, expired, failed, paused, on_hold, halted, past_due). Events must carry
   `metadata.user_id` — the checkout route attaches the signed-in Neon Auth user id.
5. Optionally set `HOSTED_MAKER_*` / `HOSTED_STUDIO_*` caps before advertising paid numeric
   limits; pricing/settings stay qualitative until then.
6. Run the full [live Dodo verification checklist](features/billing-and-paywall.md#live-dodo-verification-checklist)
   in test mode, then repeat the purchase/cancel/portal steps in live mode. Live provider
   calls are **not** verified by local tests.

### Share links on Vercel (Neon preferred)

Shared reports (`POST /api/reports/share`) pick a backend in this order:

1. **Neon / Postgres** when `DATABASE_URL` (or `POSTGRES_URL` / `NEON_DATABASE_URL`) is set — preferred; survives cold starts.
2. **Vercel Blob** when `BLOB_READ_WRITE_TOKEN` is set.
3. **Local disk** in dev only — ephemeral on serverless.

#### Neon setup (recommended)

1. Create a Neon project at [console.neon.tech](https://console.neon.tech) (or **Vercel → Storage → Create Database → Neon**).
2. Copy the connection string into Vercel **Project → Settings → Environment Variables** as `DATABASE_URL` (Production + Preview).
3. Redeploy. DesignProof auto-creates `shared_reports` on first share (`scripts/sql/shared-reports.sql` is the schema reference).
4. Optional: also link a Blob store as a secondary fallback.

Without Neon or Blob, share links are ephemeral (lost on cold start).

### PR preview diagnosis CI

In GitHub **Settings → Secrets and variables → Actions → Variables**, set:

| Variable | Example | Purpose |
|---|---|---|
| `DESIGNPROOF_PREVIEW_URL` | `https://your-app.vercel.app` | Stable URL for `.github/workflows/pr-diagnose.yml` |
| `DESIGNPROOF_FAIL_GENERIC_ABOVE` | `6` | Optional — fail CI when generic tell count exceeds threshold |

The workflow falls back to the first URL in the PR body when `DESIGNPROOF_PREVIEW_URL` is unset.

After a fresh Vercel deploy, update `DESIGNPROOF_PREVIEW_URL` to the new production hostname — older hosts like `designproof.site` may 404 if the deployment was removed.

---

## Production demo checklist

When you're back:

- [ ] **Option A:** Vercel deployed, URL copied to submission form
- [ ] **Option A:** Open URL — seam + report load without errors
- [ ] **Option B (optional):** Docker service live, capture works on a public URL
- [ ] Env vars set on host (not in git)
- [ ] README demo GIF loads on GitHub
- [ ] Cursor MCP path documented for viewers who clone the repo
- [ ] Practice 60-second pitch: problem → capture → tells → seam → diff → Cursor

### Suggested demo flow (60 seconds)

1. **Web (Vercel):** “Every AI-built UI has a tell — paste a URL, get evidence-backed findings.”
2. **Seam:** Drag before/after — same page, reconciled tokens.
3. **Cursor (local):** “Same pipeline in MCP — `designproof_diagnose` on localhost, draft diff, apply in editor.”
4. **Option B (if live):** Capture a real site on the deployed Docker URL.

---

## Updating after code changes

| Platform | Trigger |
|---|---|
| Vercel | Auto-deploy on push to `main` (if Git integration enabled) |
| Render / Railway | Auto-deploy on push, or manual redeploy in dashboard |

After changing env vars, **redeploy** so runtime picks them up.

### Proof verify on hosted deployments

| Mode | Where it runs | Body |
|---|---|---|
| `compare` | Vercel UI (no Playwright needed) | `{ "mode": "compare", "url", "beforeReport", "afterReport" }` |
| `patch` | Capture backend (needs git + Playwright) | `{ "url", "patch", "projectRoot" }` |

On Vercel, `POST /api/proof/verify` proxies patch mode to `DESIGNPROOF_CAPTURE_API_URL` when configured. Compare mode scores two already-captured reports — useful for Vercel preview before/after links.

---

## What not to deploy

- **Supabase / Neon / Grafana** — not app hosts; use only if you add a database later (DesignProof doesn't need one today).
- **MCP server** — stdio-only, runs inside Cursor on the reviewer's machine.
- **`.env` files** — secrets belong in the host dashboard only.
