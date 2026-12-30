import { describe, expect, it } from "vitest";
import { parseDodoEvent, planFromProductId, checkoutProductIds } from "@/lib/dodo";

const ENV = { DODO_ENVIRONMENT: "test" };
const TEST_MAKER_MONTHLY = "pdt_0NqZTGWaRlbfCbvCVWDlU";
const TEST_STUDIO_YEARLY = "pdt_0NqZTGkycZ8wq9qqlJG3X";
const TEST_TIP = "pdt_0NqZTWiGZkR5T3hw1gBsk";
const LIVE_MAKER_MONTHLY = "pdt_0NqZOdQEPoUYY52egd9hw";

function event(type: string, data: Record<string, unknown> = {}, ts = "2026-12-15T12:00:00.000Z") {
  return {
    id: "evt_1",
    type,
    timestamp: ts,
    data: {
      product_id: TEST_MAKER_MONTHLY,
      subscription_id: "sub_1",
      customer_id: "cus_1",
      next_billing_date: "2027-01-15T12:00:00.000Z",
      metadata: { user_id: "user_a" },
      ...data,
    },
  };
}

describe("parseDodoEvent", () => {
  it("maps active lifecycle events to grants with product plan/cycle and identity", () => {
    for (const type of ["subscription.active", "subscription.activated", "subscription.renewed", "subscription.resumed"]) {
      const parsed = parseDodoEvent(event(type), { env: ENV });
      expect(parsed).toMatchObject({
        provider: "dodo",
        eventId: "evt_1",
        rawType: type,
        kind: "grant",
        plan: "maker",
        cycle: "monthly",
        status: "active",
        userId: "user_a",
        subscriptionId: "sub_1",
        customerId: "cus_1",
        periodEnd: "2027-01-15T12:00:00.000Z",
        occurredAt: Date.parse("2026-12-15T12:00:00.000Z"),
      });
    }
  });

  it("maps studio yearly and ignores unknown products", () => {
    expect(parseDodoEvent(event("subscription.active", { product_id: TEST_STUDIO_YEARLY }), { env: ENV })).toMatchObject({
      kind: "grant",
      plan: "studio",
      cycle: "yearly",
    });
    expect(parseDodoEvent(event("subscription.active", { product_id: "pdt_unknown" }), { env: ENV })).toMatchObject({
      kind: "ignored",
    });
    // A live product id is not recognized while the server is in test mode.
    expect(parseDodoEvent(event("subscription.active", { product_id: LIVE_MAKER_MONTHLY }), { env: ENV })).toMatchObject({
      kind: "ignored",
    });
  });

  it("maps payment issues to grace states", () => {
    expect(parseDodoEvent(event("subscription.paused"), { env: ENV })).toMatchObject({
      kind: "payment_issue",
      status: "paused",
    });
    expect(parseDodoEvent(event("subscription.on_hold"), { env: ENV })).toMatchObject({
      kind: "payment_issue",
      status: "on_hold",
    });
    expect(parseDodoEvent(event("subscription.halted"), { env: ENV })).toMatchObject({
      kind: "payment_issue",
      status: "on_hold",
    });
    expect(parseDodoEvent(event("subscription.past_due"), { env: ENV })).toMatchObject({
      kind: "payment_issue",
      status: "past_due",
    });
  });

  it("maps cancellation and terminal events", () => {
    expect(parseDodoEvent(event("subscription.cancelled"), { env: ENV })).toMatchObject({
      kind: "cancel",
      status: "cancelled",
    });
    expect(parseDodoEvent(event("subscription.expired"), { env: ENV })).toMatchObject({
      kind: "revoke",
      status: "expired",
    });
    expect(parseDodoEvent(event("subscription.failed"), { env: ENV })).toMatchObject({
      kind: "revoke",
      status: "failed",
    });
  });

  it("maps unrelated events and malformed payloads to ignored without throwing", () => {
    expect(parseDodoEvent(event("payment.succeeded"), { env: ENV }).kind).toBe("ignored");
    expect(parseDodoEvent(event("subscription.updated", { product_id: TEST_TIP }), { env: ENV }).kind).toBe("ignored");
    expect(parseDodoEvent(null, { env: ENV })).toMatchObject({ kind: "ignored", rawType: "" });
    expect(parseDodoEvent({ type: "subscription.active" }, { env: ENV })).toMatchObject({
      kind: "ignored",
    });
  });

  it("handles nested data.object payloads and alternate period-end fields", () => {
    const parsed = parseDodoEvent(
      {
        id: "evt_nested",
        type: "subscription.renewed",
        data: {
          object: {
            product_id: TEST_STUDIO_YEARLY,
            id: "sub_nested",
            customer: { customer_id: "cus_nested" },
            current_period_end: "2027-12-15T12:00:00.000Z",
            metadata: { user_id: "user_nested" },
          },
        },
      },
      { env: ENV },
    );
    expect(parsed).toMatchObject({
      kind: "grant",
      plan: "studio",
      cycle: "yearly",
      userId: "user_nested",
      subscriptionId: "sub_nested",
      customerId: "cus_nested",
      periodEnd: "2027-12-15T12:00:00.000Z",
    });
  });

  it("uses the delivery timestamp as a fallback when the payload has none", () => {
    const parsed = parseDodoEvent(
      { id: "evt_2", type: "subscription.active", data: { product_id: TEST_MAKER_MONTHLY, metadata: {} } },
      { env: ENV, occurredAt: 1234567890 },
    );
    expect(parsed.occurredAt).toBe(1234567890);
    expect(parsed.userId).toBeUndefined();
  });
});

describe("mode-aware product helpers", () => {
  it("resolve checkout products for the active mode only", () => {
    const testIds = checkoutProductIds(ENV);
    expect(testIds.has(TEST_MAKER_MONTHLY)).toBe(true);
    expect(testIds.has(TEST_TIP)).toBe(true);
    expect(testIds.has(LIVE_MAKER_MONTHLY)).toBe(false);

    const liveIds = checkoutProductIds({ DODO_ENVIRONMENT: "live" });
    expect(liveIds.has(LIVE_MAKER_MONTHLY)).toBe(true);
    expect(liveIds.has(TEST_MAKER_MONTHLY)).toBe(false);
  });

  it("maps test product ids to plans", () => {
    expect(planFromProductId(TEST_MAKER_MONTHLY, ENV)).toBe("maker");
    expect(planFromProductId(TEST_STUDIO_YEARLY, ENV)).toBe("studio");
    expect(planFromProductId("pdt_unknown", ENV)).toBeUndefined();
  });
});
