import { describe, expect, it, vi } from "vitest";
import { type SqlExecutor } from "@/lib/entitlements";
import { usageWindowStart } from "@/lib/entitlements";
import { handleCheckoutGet, handleCheckoutPost, resolveCheckoutProduct } from "./checkout-handler";
import { handlePortalPost } from "./portal-handler";
import { dodoProvider } from "./dodo-provider";
import { getBillingProvider, type BillingProvider } from "./provider";

const ORIGIN = "https://designproof.site";
const ENV = { DODO_ENVIRONMENT: "test" };
const TEST_MAKER_MONTHLY = "pdt_0NqZTGWaRlbfCbvCVWDlU";
const TEST_MAKER_YEARLY = "pdt_0NqZTGcX6azPETLjN69zj";
const TEST_STUDIO_MONTHLY = "pdt_0NqZTGgoHwGbvwR1MfR4J";
const TEST_TIP = "pdt_0NqZTWiGZkR5T3hw1gBsk";
const LIVE_MAKER_MONTHLY = "pdt_0NqZOdQEPoUYY52egd9hw";

const SIGNED_IN = { userId: "user_a", email: "ada@example.com", name: "Ada" };
const getSession = async () => SIGNED_IN;
const signedOut = async () => null;

type EntRow = {
  user_id: string;
  plan: string;
  source: string;
  updated_at: string;
  status: string;
  billing_cycle: string | null;
  current_period_end: string | null;
  provider_subscription_id: string | null;
  provider_customer_id: string | null;
  last_event_at: string | null;
};

function fakeExecutor(initial?: { ent?: Partial<EntRow>; intents?: Map<string, { url: string; user: string; product: string }> }) {
  const rows = new Map<string, EntRow>();
  const intents = initial?.intents ?? new Map<string, { url: string; user: string; product: string }>();
  const usage = new Map<string, number>();
  if (initial?.ent) {
    rows.set(initial.ent.user_id ?? "user_a", {
      user_id: "user_a",
      plan: "free",
      source: "default",
      updated_at: new Date().toISOString(),
      status: "active",
      billing_cycle: null,
      current_period_end: null,
      provider_subscription_id: null,
      provider_customer_id: null,
      last_event_at: null,
      ...initial.ent,
    });
  }
  const executor: SqlExecutor & {
    rows: Map<string, EntRow>;
    intents: Map<string, { url: string; user: string; product: string }>;
    setUsage(bucket: string, windowIso: string, count: number): void;
  } = {
    rows,
    intents,
    setUsage(bucket, windowIso, count) {
      usage.set(`${bucket}|${windowIso}`, count);
    },
    async query(text: string, params: unknown[] = []) {
      const t = text.toLowerCase();
      if (t.startsWith("create table") || t.startsWith("alter table")) return [];
      if (t.includes("insert into user_entitlements") && t.includes("do nothing")) {
        const userId = String(params[0]);
        if (!rows.has(userId)) {
          rows.set(userId, {
            user_id: userId,
            plan: "free",
            source: "default",
            updated_at: new Date().toISOString(),
            status: "active",
            billing_cycle: null,
            current_period_end: null,
            provider_subscription_id: null,
            provider_customer_id: null,
            last_event_at: null,
          });
        }
        return [];
      }
      if (t.startsWith("select user_id, plan, source, updated_at, status, billing_cycle")) {
        const row = rows.get(String(params[0]));
        return row ? [row] : [];
      }
      if (t.includes("insert into billing_checkout_intents")) {
        const [key, user, product, url] = params as string[];
        intents.set(key!, { user: user!, product: product!, url: url! });
        return [];
      }
      if (t.startsWith("select url from billing_checkout_intents")) {
        const [key] = params as string[];
        const found = intents.get(key!);
        return found ? [{ url: found.url }] : [];
      }
      if (t.startsWith("select count from generation_usage")) {
        const [bucket, window] = params as string[];
        const count = usage.get(`${bucket}|${window}`);
        return count !== undefined ? [{ count }] : [];
      }
      return [];
    },
  };
  return executor;
}

function fakeProvider(overrides: Partial<BillingProvider> = {}) {
  const createCheckout = vi.fn(async () => ({
    ok: true as const,
    url: "https://checkout.dodopayments.com/session/abc",
  }));
  const createPortalSession = vi.fn(async () => ({
    ok: true as const,
    url: "https://test.dodopayments.com/portal/abc",
  }));
  const provider: BillingProvider = {
    id: "dodo",
    checkoutConfigured: () => true,
    webhookSecret: () => "whsec_x",
    webhookSecretHint: "set the webhook secret",
    createCheckout,
    createPortalSession,
    verifyWebhook: () => true,
    parseEvent: () => ({
      provider: "dodo",
      eventId: "evt",
      rawType: "ignored",
      kind: "ignored",
    }),
    ...overrides,
  };
  return { provider, createCheckout, createPortalSession };
}

function postRequest(
  body: unknown,
  opts: { headers?: Record<string, string>; rawBody?: string; url?: string } = {},
) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    origin: ORIGIN,
    host: "designproof.site",
    ...opts.headers,
  };
  return new Request(opts.url ?? `${ORIGIN}/api/billing/checkout`, {
    method: "POST",
    headers,
    body: opts.rawBody ?? JSON.stringify(body),
  });
}

describe("resolveCheckoutProduct", () => {
  it("accepts a test-mode product id only in test mode", () => {
    const ok = resolveCheckoutProduct({ productId: TEST_MAKER_MONTHLY }, ENV);
    expect(ok).toMatchObject({ ok: true, productId: TEST_MAKER_MONTHLY, plan: "maker", cycle: "monthly" });

    const liveInTest = resolveCheckoutProduct({ productId: LIVE_MAKER_MONTHLY }, ENV);
    expect(liveInTest).toMatchObject({ ok: false, status: 400, code: "unknown_product" });

    const liveInLive = resolveCheckoutProduct(
      { productId: LIVE_MAKER_MONTHLY },
      { DODO_ENVIRONMENT: "live" },
    );
    expect(liveInLive).toMatchObject({ ok: true, productId: LIVE_MAKER_MONTHLY, plan: "maker" });
  });

  it("accepts the mode-specific tip product", () => {
    expect(resolveCheckoutProduct({ productId: TEST_TIP }, ENV)).toMatchObject({ ok: true, productId: TEST_TIP });
  });

  it("supports the legacy plan+cycle alias with validation", () => {
    expect(resolveCheckoutProduct({ plan: "maker", cycle: "yearly" }, ENV)).toMatchObject({
      ok: true,
      productId: TEST_MAKER_YEARLY,
      plan: "maker",
      cycle: "yearly",
    });
    expect(resolveCheckoutProduct({ plan: "studio", cycle: "monthly" }, ENV)).toMatchObject({
      ok: true,
      productId: TEST_STUDIO_MONTHLY,
    });
    expect(resolveCheckoutProduct({ plan: "studio" }, ENV)).toMatchObject({ ok: false, status: 400, code: "invalid_plan" });
    expect(resolveCheckoutProduct({ plan: "free", cycle: "monthly" }, ENV)).toMatchObject({
      ok: false,
      status: 400,
      code: "invalid_plan",
    });
  });

  it("rejects non-object bodies", () => {
    for (const body of [null, [], "x", 3]) {
      expect(resolveCheckoutProduct(body, ENV)).toMatchObject({ ok: false, status: 400 });
    }
  });
});

describe("handleCheckoutPost", () => {
  it("401 when signed out", async () => {
    const { provider, createCheckout } = fakeProvider();
    const res = await handleCheckoutPost(postRequest({ productId: TEST_MAKER_MONTHLY }), {
      getSession: signedOut,
      provider,
      executor: fakeExecutor(),
      env: ENV,
    });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.code).toBe("auth_required");
    expect(createCheckout).not.toHaveBeenCalled();
  });

  it("403 on a foreign Origin", async () => {
    const { provider } = fakeProvider();
    const res = await handleCheckoutPost(
      postRequest({ productId: TEST_MAKER_MONTHLY }, { headers: { origin: "https://evil.example" } }),
      { getSession, provider, executor: fakeExecutor(), env: ENV },
    );
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("forbidden_origin");
  });

  it("415 without application/json", async () => {
    const { provider } = fakeProvider();
    const res = await handleCheckoutPost(
      postRequest({ productId: TEST_MAKER_MONTHLY }, { headers: { "content-type": "text/plain" } }),
      { getSession, provider, executor: fakeExecutor(), env: ENV },
    );
    expect(res.status).toBe(415);
  });

  it("400 for invalid JSON and for oversized bodies", async () => {
    const { provider } = fakeProvider();
    const bad = await handleCheckoutPost(postRequest(null, { rawBody: "{nope" }), {
      getSession,
      provider,
      executor: fakeExecutor(),
      env: ENV,
    });
    expect(bad.status).toBe(400);
    expect((await bad.json()).code).toBe("invalid_json");

    const big = await handleCheckoutPost(
      postRequest({ productId: TEST_MAKER_MONTHLY, pad: "x".repeat(5000) }),
      { getSession, provider, executor: fakeExecutor(), env: ENV },
    );
    expect(big.status).toBe(413);
  });

  it("400 for an unknown product id", async () => {
    const { provider } = fakeProvider();
    const res = await handleCheckoutPost(postRequest({ productId: "pdt_nope" }), {
      getSession,
      provider,
      executor: fakeExecutor(),
      env: ENV,
    });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("unknown_product");
  });

  it("400 for a malformed Idempotency-Key", async () => {
    const { provider } = fakeProvider();
    const res = await handleCheckoutPost(
      postRequest({ productId: TEST_MAKER_MONTHLY }, { headers: { "idempotency-key": "x" } }),
      { getSession, provider, executor: fakeExecutor(), env: ENV },
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("invalid_idempotency_key");
  });

  it("503 billing_not_configured when the provider has no API key", async () => {
    const res = await handleCheckoutPost(postRequest({ productId: TEST_MAKER_MONTHLY }), {
      getSession,
      executor: fakeExecutor(),
      env: { DODO_ENVIRONMENT: "test" },
    });
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.code).toBe("billing_not_configured");
    expect(body.error).toContain("DODO_DESIGNPROOF_TEST_API_KEY");
    expect(body.error).not.toContain("whsec");
  });

  it("503 when BILLING_PROVIDER is unknown", async () => {
    const res = await handleCheckoutPost(postRequest({ productId: TEST_MAKER_MONTHLY }), {
      getSession,
      executor: fakeExecutor(),
      env: { ...ENV, BILLING_PROVIDER: "mystery" },
    });
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("billing_provider_unsupported");
  });

  it("creates a checkout with server-derived return URL, user metadata and idempotency key", async () => {
    const { provider, createCheckout } = fakeProvider();
    const executor = fakeExecutor();
    const res = await handleCheckoutPost(
      postRequest({ productId: TEST_STUDIO_MONTHLY }, { headers: { "idempotency-key": "chk_test_12345" } }),
      { getSession, provider, executor, env: ENV },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      ok: true,
      url: "https://checkout.dodopayments.com/session/abc",
      checkoutUrl: "https://checkout.dodopayments.com/session/abc",
      productId: TEST_STUDIO_MONTHLY,
      plan: "studio",
      cycle: "monthly",
    });
    expect(createCheckout).toHaveBeenCalledTimes(1);
    const arg = (createCheckout.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(arg).toMatchObject({
      productId: TEST_STUDIO_MONTHLY,
      userId: "user_a",
      email: "ada@example.com",
      name: "Ada",
      returnUrl: `${ORIGIN}/studio?checkout=success`,
      idempotencyKey: "chk_test_12345",
    });
    expect(executor.intents.get("chk_test_12345")).toMatchObject({
      user: "user_a",
      product: TEST_STUDIO_MONTHLY,
      url: "https://checkout.dodopayments.com/session/abc",
    });
    expect(res.headers.get("cache-control")).toContain("no-store");
  });

  it("reuses the stored session for the same idempotency key without calling the provider again", async () => {
    const { provider, createCheckout } = fakeProvider();
    const executor = fakeExecutor();
    const req = () =>
      postRequest({ productId: TEST_MAKER_MONTHLY }, { headers: { "idempotency-key": "chk_same_key_1" } });
    const first = await handleCheckoutPost(req(), { getSession, provider, executor, env: ENV });
    expect((await first.json()).reused).toBeUndefined();

    const second = await handleCheckoutPost(req(), { getSession, provider, executor, env: ENV });
    const body = await second.json();
    expect(body).toMatchObject({ ok: true, reused: true, url: "https://checkout.dodopayments.com/session/abc" });
    expect(createCheckout).toHaveBeenCalledTimes(1);
  });

  it("maps provider failures to a clean 502 without leaking credentials", async () => {
    const { provider } = fakeProvider({
      createCheckout: vi.fn(async () => ({
        ok: false as const,
        status: 502,
        code: "checkout_provider_error",
        message: "checkout_provider_error: provider rejected the checkout (HTTP 422)",
      })),
    });
    const res = await handleCheckoutPost(postRequest({ productId: TEST_MAKER_MONTHLY }), {
      getSession,
      provider,
      executor: fakeExecutor(),
      env: ENV,
    });
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body).toMatchObject({ ok: false, code: "checkout_provider_error" });
    expect(body.error).toContain("HTTP 422");
  });

  it("accepts the legacy {plan, cycle} alias end to end", async () => {
    const { provider, createCheckout } = fakeProvider();
    const res = await handleCheckoutPost(postRequest({ plan: "maker", cycle: "yearly" }), {
      getSession,
      provider,
      executor: fakeExecutor(),
      env: ENV,
    });
    expect(res.status).toBe(200);
    expect((await res.json()).productId).toBe(TEST_MAKER_YEARLY);
    expect((createCheckout.mock.calls[0] as unknown as [{ productId: string }])[0].productId).toBe(
      TEST_MAKER_YEARLY,
    );
  });
});

describe("handleCheckoutGet", () => {
  const getReq = () =>
    new Request(`${ORIGIN}/api/billing/checkout`, {
      method: "GET",
      headers: { origin: ORIGIN, host: "designproof.site" },
    });

  it("401 when signed out", async () => {
    const res = await handleCheckoutGet(getReq(), {
      getSession: signedOut,
      executor: fakeExecutor(),
      env: ENV,
    });
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe("auth_required");
  });

  it("503 when entitlements storage is unavailable", async () => {
    const res = await handleCheckoutGet(getReq(), { getSession, executor: null, env: ENV });
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("entitlements_unavailable");
  });

  it("returns the free snapshot with usage, remaining and reset time", async () => {
    const executor = fakeExecutor();
    const start = usageWindowStart(new Date()).toISOString();
    executor.setUsage(`user:user_a:daily`, start, 3);
    const res = await handleCheckoutGet(getReq(), { getSession, executor, env: ENV });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      ok: true,
      plan: "free",
      status: "active",
      cycle: null,
      periodEnd: null,
      hasBillingAccount: false,
      usedToday: 3,
      dailyCap: 10,
      ipDailyCap: 20,
      remaining: 7,
      windowStart: start,
    });
    expect(Date.parse(body.resetAt)).toBeGreaterThan(Date.now());
    expect(res.headers.get("cache-control")).toContain("no-store");
  });

  it("returns paid subscription state for Maker and Studio rows", async () => {
    const end = "2027-01-15T12:00:00.000Z";
    const executor = fakeExecutor({
      ent: {
        user_id: "user_a",
        plan: "studio",
        source: "dodo",
        status: "active",
        billing_cycle: "yearly",
        current_period_end: end,
        provider_customer_id: "cus_1",
        last_event_at: "2026-12-15T12:00:00.000Z",
      },
    });
    const res = await handleCheckoutGet(getReq(), { getSession, executor, env: ENV });
    const body = await res.json();
    expect(body).toMatchObject({
      plan: "studio",
      status: "active",
      cycle: "yearly",
      periodEnd: end,
      hasBillingAccount: true,
      dailyCap: 1_000_000,
    });
  });

  it("keeps a past_due paid plan active during the grace window", async () => {
    const future = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const executor = fakeExecutor({
      ent: {
        user_id: "user_a",
        plan: "maker",
        source: "dodo",
        status: "past_due",
        billing_cycle: "monthly",
        current_period_end: future,
        provider_customer_id: "cus_1",
      },
    });
    const body = await (await handleCheckoutGet(getReq(), { getSession, executor, env: ENV })).json();
    expect(body.plan).toBe("maker");
    expect(body.status).toBe("past_due");
  });

  it("resolves a cancelled plan to Free once the paid period has ended", async () => {
    const past = new Date(Date.now() - 3 * 86_400_000).toISOString();
    const executor = fakeExecutor({
      ent: {
        user_id: "user_a",
        plan: "maker",
        source: "dodo",
        status: "cancelled",
        current_period_end: past,
        provider_customer_id: "cus_1",
      },
    });
    const body = await (await handleCheckoutGet(getReq(), { getSession, executor, env: ENV })).json();
    expect(body.plan).toBe("free");
    expect(body.status).toBe("cancelled");
    expect(body.hasBillingAccount).toBe(true);
  });
});

describe("handlePortalPost", () => {
  const portalReq = (headers: Record<string, string> = {}) =>
    new Request(`${ORIGIN}/api/billing/portal`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, host: "designproof.site", ...headers },
      body: "{}",
    });

  it("401 signed out and 403 foreign origin", async () => {
    const { provider } = fakeProvider();
    const exec = fakeExecutor();
    expect((await handlePortalPost(portalReq(), { getSession: signedOut, provider, executor: exec, env: ENV })).status).toBe(401);
    expect(
      (
        await handlePortalPost(portalReq({ origin: "https://evil.example" }), {
          getSession,
          provider,
          executor: exec,
          env: ENV,
        })
      ).status,
    ).toBe(403);
  });

  it("409 when the account has no linked provider customer", async () => {
    const { provider, createPortalSession } = fakeProvider();
    const res = await handlePortalPost(portalReq(), {
      getSession,
      provider,
      executor: fakeExecutor(),
      env: ENV,
    });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("no_billing_account");
    expect(createPortalSession).not.toHaveBeenCalled();
  });

  it("creates a portal session for the stored customer id with a server-derived return URL", async () => {
    const { provider, createPortalSession } = fakeProvider();
    const executor = fakeExecutor({
      ent: {
        user_id: "user_a",
        plan: "studio",
        status: "active",
        source: "dodo",
        provider_customer_id: "cus_123",
      },
    });
    const res = await handlePortalPost(portalReq(), { getSession, provider, executor, env: ENV });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, url: "https://test.dodopayments.com/portal/abc" });
    const arg = (createPortalSession.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(arg).toMatchObject({ customerId: "cus_123", returnUrl: `${ORIGIN}/pricing` });
  });

  it("maps provider errors and unconfigured keys", async () => {
    const executor = fakeExecutor({
      ent: { user_id: "user_a", plan: "maker", status: "active", source: "dodo", provider_customer_id: "cus_123" },
    });
    const failing = fakeProvider({
      createPortalSession: vi.fn(async () => ({
        ok: false as const,
        status: 502,
        code: "portal_provider_error",
        message: "portal_provider_error: provider rejected the portal request (HTTP 500)",
      })),
    });
    const res = await handlePortalPost(portalReq(), {
      getSession,
      provider: failing.provider,
      executor,
      env: ENV,
    });
    expect(res.status).toBe(502);
    expect((await res.json()).code).toBe("portal_provider_error");

    const real = await handlePortalPost(portalReq(), {
      getSession,
      executor,
      env: { DODO_ENVIRONMENT: "test" },
    });
    expect(real.status).toBe(503);
    expect((await real.json()).code).toBe("billing_not_configured");
  });
});

describe("dodoProvider adapter", () => {
  const KEY_ENV = {
    DODO_ENVIRONMENT: "test",
    DODO_DESIGNPROOF_TEST_API_KEY: "dodo_test_secret_key",
  };

  it("is the default provider for billing", () => {
    expect(getBillingProvider({})?.id).toBe("dodo");
    expect(getBillingProvider({ BILLING_PROVIDER: "unknown" })).toBeNull();
  });

  it("POSTs /checkouts with auth, idempotency, product cart, return URL and user metadata", async () => {
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => ({
      ok: true,
      status: 200,
      json: async () => ({ session_id: "chk_1", checkout_url: "https://pay.example/session/1" }),
    }));
    const res = await dodoProvider.createCheckout({
      productId: TEST_MAKER_MONTHLY,
      userId: "user_42",
      email: "ada@example.com",
      name: "Ada",
      returnUrl: `${ORIGIN}/studio?checkout=success`,
      idempotencyKey: "chk_key_12345",
      env: KEY_ENV,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res).toEqual({ ok: true, url: "https://pay.example/session/1" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://test.dodopayments.com/checkouts");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer dodo_test_secret_key");
    expect(headers["Idempotency-Key"]).toBe("chk_key_12345");
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({
      product_cart: [{ product_id: TEST_MAKER_MONTHLY, quantity: 1 }],
      return_url: `${ORIGIN}/studio?checkout=success`,
      metadata: { user_id: "user_42" },
      customer: { email: "ada@example.com", name: "Ada" },
    });
  });

  it("maps provider HTTP errors and sanitizes network errors", async () => {
    const rejected = await dodoProvider.createCheckout({
      productId: TEST_MAKER_MONTHLY,
      userId: "user_42",
      returnUrl: `${ORIGIN}/studio?checkout=success`,
      env: KEY_ENV,
      fetchImpl: vi.fn(async () => ({
        ok: false,
        status: 422,
        json: async () => ({ message: "bad product" }),
      })) as unknown as typeof fetch,
    });
    expect(rejected).toMatchObject({ ok: false, status: 502, code: "checkout_provider_error" });
    expect(JSON.stringify(rejected)).not.toContain("dodo_test_secret_key");

    const thrown = await dodoProvider.createCheckout({
      productId: TEST_MAKER_MONTHLY,
      userId: "user_42",
      returnUrl: `${ORIGIN}/studio?checkout=success`,
      env: KEY_ENV,
      fetchImpl: vi.fn(async () => {
        throw new Error("socket failed postgresql://u:p@host/db");
      }) as unknown as typeof fetch,
    });
    expect(thrown).toMatchObject({ ok: false, status: 502, code: "checkout_provider_unreachable" });
    expect(JSON.stringify(thrown)).not.toContain("u:p@host");
  });

  it("returns 503 when the API key is missing", async () => {
    const res = await dodoProvider.createCheckout({
      productId: TEST_MAKER_MONTHLY,
      userId: "user_42",
      returnUrl: `${ORIGIN}/studio`,
      env: { DODO_ENVIRONMENT: "test" },
    });
    expect(res).toMatchObject({ ok: false, status: 503, code: "billing_not_configured" });
  });

  it("respects DODO_API_BASE_URL and live mode key selection", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ checkout_url: "https://pay.example/x" }),
    }));
    await dodoProvider.createCheckout({
      productId: LIVE_MAKER_MONTHLY,
      userId: "user_42",
      returnUrl: "https://designproof.site/studio",
      env: {
        DODO_ENVIRONMENT: "live",
        DODO_DESIGNPROOF_LIVE_API_KEY: "dodo_live_key",
        DODO_API_BASE_URL: "https://sandbox.example",
      },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://sandbox.example/checkouts");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer dodo_live_key");
  });

  it("creates portal sessions at the customer portal endpoint", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ link: "https://test.dodopayments.com/portal/xyz" }),
    }));
    const res = await dodoProvider.createPortalSession({
      customerId: "cus_123",
      returnUrl: `${ORIGIN}/pricing`,
      env: KEY_ENV,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res).toEqual({ ok: true, url: "https://test.dodopayments.com/portal/xyz" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://test.dodopayments.com/customers/cus_123/customer-portal/session");
    expect(JSON.parse(String(init.body))).toEqual({ return_url: `${ORIGIN}/pricing` });
  });
});
