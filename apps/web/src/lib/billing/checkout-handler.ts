/**
 * Billing checkout handler (provider-neutral).
 *
 * POST /api/billing/checkout — signed-in, same-origin JSON only. Validates the
 * requested product against the products configured for the active billing
 * mode, reuses a prior session for the same Idempotency-Key, and forwards to
 * the configured provider adapter with a server-derived return URL and the
 * authenticated user's id in metadata (the webhook grant key).
 *
 * GET /api/billing/checkout — authoritative entitlement + usage snapshot used
 * by Settings, the pricing page, and the post-checkout return strip.
 */
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import {
  findCheckoutIntent,
  getEntitlementExecutor,
  readUsage,
  resolveUserPlan,
  saveCheckoutIntent,
  usageWindowStart,
  type SqlExecutor,
} from "@/lib/entitlements";
import { getSessionFromRequest, type HostedSession } from "@/lib/neon-auth";
import { hasForeignOrigin } from "@/lib/account-service";
import {
  checkoutProductIds,
  planFromProductId,
  productForCheckout,
  productMap,
  type BillingCycle,
} from "@/lib/dodo";
import { planCaps, secondsUntilWindowReset } from "@/lib/hosted-access";
import { getBillingProvider, type BillingProvider } from "@/lib/billing/provider";

export { secondsUntilWindowReset };

export const BILLING_NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
  Pragma: "no-cache",
  Vary: "Cookie",
} as const;

export const MAX_CHECKOUT_BODY_BYTES = 4096;
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

export type CheckoutProductResolution =
  | { ok: true; productId: string; plan?: "maker" | "studio"; cycle?: BillingCycle }
  | { ok: false; status: number; code: string; error: string };

/**
 * Validate the checkout body. Accepts the Dodo-native `{ productId }` or the
 * legacy `{ plan, cycle }` alias. A product must belong to the active billing
 * mode — a LIVE product id in TEST mode (or vice versa) is rejected instead
 * of silently handing the provider a product it cannot sell.
 */
export function resolveCheckoutProduct(
  body: unknown,
  env: Record<string, string | undefined> = process.env,
): CheckoutProductResolution {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {
      ok: false,
      status: 400,
      code: "invalid_body",
      error: "invalid_body: send a JSON object",
    };
  }
  const input = body as { productId?: unknown; plan?: unknown; cycle?: unknown };
  const productId = typeof input.productId === "string" ? input.productId.trim() : "";

  if (!productId) {
    const plan = input.plan === "maker" || input.plan === "studio" ? input.plan : undefined;
    const cycle: BillingCycle | undefined =
      input.cycle === "yearly" ? "yearly" : input.cycle === "monthly" ? "monthly" : undefined;
    if (!plan || !cycle) {
      return {
        ok: false,
        status: 400,
        code: "invalid_plan",
        error:
          'invalid body: provide productId, or plan ("maker"|"studio") + cycle ("monthly"|"yearly")',
      };
    }
    const mapped = productForCheckout(plan, cycle, env);
    if (!mapped) {
      return {
        ok: false,
        status: 503,
        code: "billing_not_configured",
        error: `billing_not_configured: no product configured for ${plan}/${cycle}`,
      };
    }
    return { ok: true, productId: mapped.productId, plan, cycle };
  }

  if (!checkoutProductIds(env).has(productId)) {
    return {
      ok: false,
      status: 400,
      code: "unknown_product",
      error: `unknown_product: not a DesignProof product for the ${(env.DODO_ENVIRONMENT?.trim() || "test").toLowerCase() === "live" || (env.DODO_ENVIRONMENT?.trim() || "test").toLowerCase() === "production" ? "live" : "test"} billing mode`,
    };
  }
  const entry = productMap(env).find((e) => e.productId === productId);
  const plan = entry ? planFromProductId(productId, env) : undefined;
  return {
    ok: true,
    productId,
    ...(plan === "maker" || plan === "studio" ? { plan } : {}),
    ...(entry ? { cycle: entry.cycle } : {}),
  };
}

export interface CheckoutHandlerDeps {
  getSession?: (request: Request) => Promise<HostedSession | null>;
  executor?: SqlExecutor | null;
  getExecutor?: () => SqlExecutor | null;
  provider?: BillingProvider | null;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

function sanitize(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "postgresql://***").slice(0, 200);
}

function resolveExecutor(deps: CheckoutHandlerDeps): SqlExecutor | null {
  if (deps.executor !== undefined) return deps.executor;
  if (deps.getExecutor) return deps.getExecutor();
  return getEntitlementExecutor();
}

export async function handleCheckoutPost(
  request: Request,
  deps: CheckoutHandlerDeps = {},
): Promise<NextResponse> {
  const env = deps.env ?? process.env;
  if (hasForeignOrigin(request)) {
    return NextResponse.json(
      { ok: false, code: "forbidden_origin", error: "forbidden_origin: cross-site checkout request rejected" },
      { status: 403 },
    );
  }

  const session = await (deps.getSession ?? getSessionFromRequest)(request);
  if (!session) {
    return NextResponse.json(
      { ok: false, code: "auth_required", error: "auth_required: sign in before checking out" },
      { status: 401 },
    );
  }

  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.includes("application/json")) {
    return NextResponse.json(
      { ok: false, code: "invalid_content_type", error: "invalid_content_type: send application/json" },
      { status: 415 },
    );
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json(
      { ok: false, code: "invalid_body", error: "invalid_body: request body could not be read" },
      { status: 400 },
    );
  }
  if (rawBody.length > MAX_CHECKOUT_BODY_BYTES) {
    return NextResponse.json(
      { ok: false, code: "body_too_large", error: "body_too_large: checkout body must be under 4 KB" },
      { status: 413 },
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { ok: false, code: "invalid_json", error: "invalid_json: body must be valid JSON" },
      { status: 400 },
    );
  }

  const resolution = resolveCheckoutProduct(parsed, env);
  if (!resolution.ok) {
    return NextResponse.json(
      { ok: false, code: resolution.code, error: resolution.error },
      { status: resolution.status },
    );
  }

  const provider = deps.provider !== undefined ? deps.provider : getBillingProvider(env);
  if (!provider) {
    return NextResponse.json(
      {
        ok: false,
        code: "billing_provider_unsupported",
        error: "billing_provider_unsupported: set BILLING_PROVIDER to a supported provider",
      },
      { status: 503 },
    );
  }
  if (!provider.checkoutConfigured(env)) {
    return NextResponse.json(
      {
        ok: false,
        code: "billing_not_configured",
        error:
          "billing_not_configured: set DODO_DESIGNPROOF_TEST_API_KEY or DODO_DESIGNPROOF_LIVE_API_KEY",
      },
      { status: 503 },
    );
  }

  const rawKey = request.headers.get("idempotency-key")?.trim() || "";
  if (rawKey && !IDEMPOTENCY_KEY_RE.test(rawKey)) {
    return NextResponse.json(
      {
        ok: false,
        code: "invalid_idempotency_key",
        error: "invalid_idempotency_key: 8-128 chars from A-Z a-z 0-9 . _ : -",
      },
      { status: 400 },
    );
  }
  const idempotencyKey = rawKey || `chk_${randomUUID()}`;
  const executor = resolveExecutor(deps);

  if (rawKey && executor) {
    try {
      const cached = await findCheckoutIntent(executor, idempotencyKey, session.userId, resolution.productId);
      if (cached) {
        return NextResponse.json(
          {
            ok: true,
            url: cached,
            checkoutUrl: cached,
            productId: resolution.productId,
            reused: true,
            ...(resolution.plan ? { plan: resolution.plan } : {}),
            ...(resolution.cycle ? { cycle: resolution.cycle } : {}),
          },
          { headers: BILLING_NO_STORE_HEADERS },
        );
      }
    } catch {
      /* intent store unavailable — proceed without cached session reuse */
    }
  }

  const origin = new URL(request.url).origin;
  const result = await provider.createCheckout({
    productId: resolution.productId,
    userId: session.userId,
    email: session.email,
    name: session.name,
    returnUrl: `${origin}/studio?checkout=success`,
    idempotencyKey,
    env,
    fetchImpl: deps.fetchImpl,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, code: result.code, error: result.message },
      { status: result.status, headers: BILLING_NO_STORE_HEADERS },
    );
  }

  if (executor) {
    try {
      await saveCheckoutIntent(executor, idempotencyKey, session.userId, resolution.productId, result.url);
    } catch {
      /* best-effort reuse cache; the provider still holds the idempotency key */
    }
  }

  // Dodo-native `url`; `checkoutUrl` kept as alias for any older readers.
  return NextResponse.json(
    {
      ok: true,
      url: result.url,
      checkoutUrl: result.url,
      productId: resolution.productId,
      ...(resolution.plan ? { plan: resolution.plan } : {}),
      ...(resolution.cycle ? { cycle: resolution.cycle } : {}),
    },
    { headers: BILLING_NO_STORE_HEADERS },
  );
}

export async function handleCheckoutGet(
  request: Request,
  deps: CheckoutHandlerDeps = {},
): Promise<NextResponse> {
  const session = await (deps.getSession ?? getSessionFromRequest)(request);
  if (!session) {
    return NextResponse.json(
      { ok: false, code: "auth_required", error: "auth_required: not signed in" },
      { status: 401, headers: BILLING_NO_STORE_HEADERS },
    );
  }
  const executor = resolveExecutor(deps);
  if (!executor) {
    return NextResponse.json(
      {
        ok: false,
        code: "entitlements_unavailable",
        error: "entitlements_unavailable: set DATABASE_URL (Neon)",
      },
      { status: 503, headers: BILLING_NO_STORE_HEADERS },
    );
  }
  try {
    const row = await resolveUserPlan(executor, session.userId);
    const plan = row.plan;
    const caps = planCaps(plan, deps.env ?? process.env);
    const now = new Date();
    const windowStart = usageWindowStart(now).toISOString();
    const used = await readUsage(executor, `user:${session.userId}:daily`, new Date(windowStart));
    return NextResponse.json(
      {
        ok: true,
        plan,
        status: row.status ?? "active",
        cycle: row.cycle ?? null,
        periodEnd: row.periodEnd ?? null,
        hasBillingAccount: Boolean(row.customerId),
        usedToday: used,
        dailyCap: caps.userDailyCap,
        ipDailyCap: caps.ipDailyCap,
        remaining: Math.max(0, caps.userDailyCap - used),
        windowStart,
        resetAt: new Date(now.getTime() + secondsUntilWindowReset(now) * 1000).toISOString(),
      },
      { headers: BILLING_NO_STORE_HEADERS },
    );
  } catch (error) {
    return NextResponse.json(
      { ok: false, code: "entitlement_lookup_failed", error: sanitize(error) },
      { status: 500, headers: BILLING_NO_STORE_HEADERS },
    );
  }
}
