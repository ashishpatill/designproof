import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { type SqlExecutor } from "@/lib/entitlements";
import { handleBillingWebhook } from "./webhook-handler";

const NOW_MS = Date.parse("2026-12-15T12:00:00.000Z");
const NOW_SEC = Math.floor(NOW_MS / 1000);
const SECRET = "whsec_test_secret";
const ORIGIN = "https://designproof.site";
const PRODUCT_MAKER = "pdt_0NqZTGWaRlbfCbvCVWDlU"; // TEST maker monthly (lib/dodo)
const PRODUCT_STUDIO = "pdt_0NqZTGgoHwGbvwR1MfR4J"; // TEST studio monthly (lib/dodo)

type Row = {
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

function fakeDb(initial?: Partial<Row> & { userId?: string }) {
  const rows = new Map<string, Row>();
  const events = new Set<string>();
  if (initial?.userId) {
    rows.set(initial.userId, {
      user_id: initial.userId,
      plan: initial.plan ?? "free",
      source: initial.source ?? "default",
      updated_at: new Date(NOW_MS).toISOString(),
      status: initial.status ?? "active",
      billing_cycle: initial.billing_cycle ?? null,
      current_period_end: initial.current_period_end ?? null,
      provider_subscription_id: initial.provider_subscription_id ?? null,
      provider_customer_id: initial.provider_customer_id ?? null,
      last_event_at: initial.last_event_at ?? null,
    });
  }
  let failSave = false;
  const executor: SqlExecutor & {
    rows: Map<string, Row>;
    events: Set<string>;
    setFailSave(v: boolean): void;
  } = {
    rows,
    events,
    setFailSave(v: boolean) {
      failSave = v;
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
            updated_at: new Date(NOW_MS).toISOString(),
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
      if (t.includes("insert into user_entitlements") && t.includes("do update set plan")) {
        if (failSave) throw new Error("write failed for postgresql://user:pass@db.example/neon");
        const p = params as Array<string | null>;
        const userId = p[0] ?? "";
        const plan = p[1] ?? "free";
        const source = p[2] ?? "dodo";
        const status = p[3] ?? "active";
        const cycle = p[4] ?? null;
        const periodEnd = p[5] ?? null;
        const subId = p[6] ?? null;
        const custId = p[7] ?? null;
        const lastEventAt = p[8] ?? null;
        const row: Row = {
          user_id: userId,
          plan,
          source,
          status,
          billing_cycle: cycle,
          current_period_end: periodEnd,
          provider_subscription_id: subId,
          provider_customer_id: custId,
          last_event_at: lastEventAt,
          updated_at: new Date(NOW_MS).toISOString(),
        };
        rows.set(userId, row);
        return [row];
      }
      if (t.startsWith("select user_id, plan, source, updated_at, status, billing_cycle")) {
        const row = rows.get(String(params[0]));
        return row ? [row] : [];
      }
      if (t.includes("insert into billing_events")) {
        const id = String(params[0]);
        if (events.has(id)) return [];
        events.add(id);
        return [{ event_id: id }];
      }
      if (t.includes("delete from billing_events")) {
        events.delete(String(params[0]));
        return [];
      }
      return [];
    },
  };
  return executor;
}

function sign(body: string, id: string, ts: number, secret = SECRET): string {
  return createHmac("sha256", secret).update(`${id}.${ts}.${body}`).digest("base64");
}

function signedRequest(
  payload: unknown,
  opts: { id?: string; ts?: number; secret?: string; rawBody?: string; omit?: string[] } = {},
): Request {
  const body = opts.rawBody ?? JSON.stringify(payload);
  const id = opts.id ?? (payload as { id?: string })?.id ?? "evt_1";
  const ts = opts.ts ?? NOW_SEC;
  const headers = new Headers({
    "content-type": "application/json",
    "webhook-id": id,
    "webhook-timestamp": String(ts),
    "webhook-signature": `v1,${sign(body, id, ts, opts.secret ?? SECRET)}`,
  });
  for (const name of opts.omit ?? []) headers.delete(name);
  return new Request(`${ORIGIN}/api/webhooks/dodo`, { method: "POST", headers, body });
}

function payload(
  type: string,
  over: {
    id?: string;
    userId?: string | null;
    timestamp?: string;
    data?: Record<string, unknown>;
  } = {},
) {
  const data: Record<string, unknown> = {
    product_id: PRODUCT_MAKER,
    subscription_id: "sub_1",
    customer_id: "cus_1",
    next_billing_date: "2027-01-15T12:00:00.000Z",
    metadata: over.userId === null ? {} : { user_id: over.userId ?? "user_a" },
    ...over.data,
  };
  return {
    id: over.id ?? "evt_1",
    type,
    timestamp: over.timestamp ?? "2026-12-15T12:00:00.000Z",
    data,
  };
}

const NOW = () => NOW_MS;
const ENV = { DODO_ENVIRONMENT: "test" };

describe("handleBillingWebhook", () => {
  it("503 when the billing provider is unsupported", async () => {
    const res = await handleBillingWebhook(signedRequest(payload("subscription.active")), {
      provider: null,
    });
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.reason).toContain("billing_provider_unsupported");
  });

  it("503 when the webhook secret is not configured", async () => {
    const res = await handleBillingWebhook(signedRequest(payload("subscription.active")), {
      env: {},
    });
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.reason).toContain("webhook_secret_not_configured");
    expect(JSON.stringify(body)).not.toContain("whsec_");
  });

  it("401 for a tampered body, wrong secret, or missing headers", async () => {
    const good = payload("subscription.active");
    const raw = JSON.stringify(good);

    const tampered = new Request(`${ORIGIN}/api/webhooks/dodo`, {
      method: "POST",
      headers: {
        "webhook-id": good.id,
        "webhook-timestamp": String(NOW_SEC),
        "webhook-signature": `v1,${sign(raw, good.id, NOW_SEC)}`,
      },
      body: raw.replace("user_a", "user_b"),
    });
    const r1 = await handleBillingWebhook(tampered, { executor: fakeDb(), secret: SECRET, now: NOW, env: ENV });
    expect(r1.status).toBe(401);

    const wrongSecret = await handleBillingWebhook(
      signedRequest(good, { secret: "whsec_other" }),
      { executor: fakeDb(), secret: SECRET, now: NOW, env: ENV },
    );
    expect(wrongSecret.status).toBe(401);

    const missing = await handleBillingWebhook(
      signedRequest(good, { omit: ["webhook-signature"] }),
      { executor: fakeDb(), secret: SECRET, now: NOW, env: ENV },
    );
    expect(missing.status).toBe(401);
  });

  it("401 for an expired timestamp (replay window)", async () => {
    const res = await handleBillingWebhook(
      signedRequest(payload("subscription.active"), { ts: NOW_SEC - 6 * 60 }),
      { executor: fakeDb(), secret: SECRET, now: NOW, env: ENV },
    );
    expect(res.status).toBe(401);
  });

  it("400 for a validly signed but non-JSON body", async () => {
    const res = await handleBillingWebhook(
      signedRequest(null, { rawBody: "not json" }),
      { executor: fakeDb(), secret: SECRET, now: NOW, env: ENV },
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.reason).toContain("invalid JSON");
  });

  it("200 ignored for unmapped events and no state is touched", async () => {
    const executor = fakeDb();
    const res = await handleBillingWebhook(
      signedRequest(payload("payment.succeeded", { id: "evt_pay" })),
      { executor, secret: SECRET, now: NOW, env: ENV },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, applied: false, reason: "event not mapped to entitlement" });
    expect(executor.rows.size).toBe(0);
  });

  it("422 when a grant event has no metadata.user_id", async () => {
    const res = await handleBillingWebhook(
      signedRequest(payload("subscription.active", { userId: null })),
      { executor: fakeDb(), secret: SECRET, now: NOW, env: ENV },
    );
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.reason).toContain("missing user_id");
  });

  it("grants a paid entitlement from subscription.active and persists metadata", async () => {
    const executor = fakeDb();
    const res = await handleBillingWebhook(
      signedRequest(payload("subscription.active")),
      { executor, secret: SECRET, now: NOW, env: ENV },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.applied).toBe(true);
    expect(body.entitlement).toMatchObject({
      userId: "user_a",
      plan: "maker",
      source: "dodo",
      status: "active",
      cycle: "monthly",
      periodEnd: "2027-01-15T12:00:00.000Z",
      subscriptionId: "sub_1",
      customerId: "cus_1",
      lastEventAt: "2026-12-15T12:00:00.000Z",
    });
    expect(executor.events.has("evt_1")).toBe(true);
  });

  it("deduplicates a replayed event id", async () => {
    const executor = fakeDb();
    const first = await handleBillingWebhook(signedRequest(payload("subscription.active")), {
      executor,
      secret: SECRET,
      now: NOW,
      env: ENV,
    });
    expect((await first.json()).applied).toBe(true);

    const replay = await handleBillingWebhook(signedRequest(payload("subscription.active")), {
      executor,
      secret: SECRET,
      now: NOW,
      env: ENV,
    });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ ok: true, applied: false, duplicate: true });
  });

  it("ignores an out-of-order older event after a newer renewal", async () => {
    const executor = fakeDb();
    const newer = await handleBillingWebhook(
      signedRequest(
        payload("subscription.renewed", {
          id: "evt_new",
          timestamp: "2026-12-14T12:00:00.000Z",
          data: { next_billing_date: "2027-02-15T12:00:00.000Z" },
        }),
      ),
      { executor, secret: SECRET, now: NOW, env: ENV },
    );
    expect((await newer.json()).applied).toBe(true);

    const older = await handleBillingWebhook(
      signedRequest(
        payload("subscription.active", {
          id: "evt_old",
          timestamp: "2026-12-10T12:00:00.000Z",
          data: { next_billing_date: "2027-01-15T12:00:00.000Z" },
        }),
      ),
      { executor, secret: SECRET, now: NOW, env: ENV },
    );
    expect(older.status).toBe(200);
    expect(await older.json()).toMatchObject({ ok: true, applied: false, stale: true });
    expect(executor.rows.get("user_a")?.current_period_end).toBe("2027-02-15T12:00:00.000Z");
  });

  it("keeps paid access through the paid period when cancelled", async () => {
    const executor = fakeDb({
      userId: "user_a",
      plan: "maker",
      status: "active",
      source: "dodo",
      billing_cycle: "monthly",
      current_period_end: "2027-01-15T12:00:00.000Z",
      provider_subscription_id: "sub_1",
      provider_customer_id: "cus_1",
      last_event_at: "2026-12-15T00:00:00.000Z",
    });
    const res = await handleBillingWebhook(
      signedRequest(payload("subscription.cancelled", { id: "evt_cancel" })),
      { executor, secret: SECRET, now: NOW, env: ENV },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.applied).toBe(true);
    expect(body.entitlement).toMatchObject({
      plan: "maker",
      status: "cancelled",
      periodEnd: "2027-01-15T12:00:00.000Z",
    });
  });

  it("revokes to Free on subscription.expired", async () => {
    const executor = fakeDb({
      userId: "user_a",
      plan: "studio",
      status: "active",
      source: "dodo",
      provider_customer_id: "cus_1",
    });
    const res = await handleBillingWebhook(
      signedRequest(payload("subscription.expired", { id: "evt_exp", data: { product_id: PRODUCT_STUDIO } })),
      { executor, secret: SECRET, now: NOW, env: ENV },
    );
    expect(res.status).toBe(200);
    expect((await res.json()).entitlement).toMatchObject({
      plan: "free",
      status: "expired",
      periodEnd: null,
      cycle: null,
    });
  });

  it("records past_due as a grace state without dropping access", async () => {
    const executor = fakeDb({
      userId: "user_a",
      plan: "maker",
      status: "active",
      source: "dodo",
      current_period_end: "2026-12-15T00:00:00.000Z",
      last_event_at: "2026-12-01T00:00:00.000Z",
    });
    const res = await handleBillingWebhook(
      signedRequest(payload("subscription.past_due", { id: "evt_pd" })),
      { executor, secret: SECRET, now: NOW, env: ENV },
    );
    const body = await res.json();
    expect(body.entitlement.plan).toBe("maker");
    expect(body.entitlement.status).toBe("past_due");
    expect(Date.parse(body.entitlement.periodEnd)).toBeGreaterThan(NOW_MS);
  });

  it("sanitizes DB errors, forgets the event id, and lets the retry apply", async () => {
    const executor = fakeDb();
    executor.setFailSave(true);
    const req = () => signedRequest(payload("subscription.active"));
    const failed = await handleBillingWebhook(req(), { executor, secret: SECRET, now: NOW, env: ENV });
    expect(failed.status).toBe(500);
    const failedBody = await failed.json();
    expect(failedBody.reason).toContain("postgresql://***");
    expect(failedBody.reason).not.toContain("user:pass");
    expect(executor.events.has("evt_1")).toBe(false);

    executor.setFailSave(false);
    const retry = await handleBillingWebhook(req(), { executor, secret: SECRET, now: NOW, env: ENV });
    expect(retry.status).toBe(200);
    expect((await retry.json()).applied).toBe(true);
    expect(executor.rows.get("user_a")?.plan).toBe("maker");
  });

  it("ignores unknown product ids even for subscription events", async () => {
    const executor = fakeDb();
    const res = await handleBillingWebhook(
      signedRequest(payload("subscription.active", { data: { product_id: "pdt_unknown" } })),
      { executor, secret: SECRET, now: NOW, env: ENV },
    );
    expect(res.status).toBe(200);
    expect((await res.json()).applied).toBe(false);
    expect(executor.rows.size).toBe(0);
  });
});
