import { describe, expect, it } from "vitest";
import {
  PAYMENT_GRACE_DAYS,
  applyBillingEvent,
  describeEntitlement,
  effectivePlan,
  normalizeStatus,
  type BillingEvent,
  type EntitlementState,
} from "./entitlement-state";

const NOW = new Date("2026-12-15T12:00:00.000Z");
const ms = (iso: string) => Date.parse(iso);

function event(overrides: Partial<BillingEvent>): BillingEvent {
  return { provider: "dodo", eventId: "evt_1", rawType: "subscription.active", kind: "grant", ...overrides };
}

describe("effectivePlan", () => {
  it("returns free for null/unknown plans", () => {
    expect(effectivePlan(null, NOW)).toBe("free");
    expect(effectivePlan({ plan: "free" }, NOW)).toBe("free");
    expect(effectivePlan({ plan: "owner" as never }, NOW)).toBe("free");
  });

  it("grants active and trialing paid plans", () => {
    expect(effectivePlan({ plan: "maker", status: "active" }, NOW)).toBe("maker");
    expect(effectivePlan({ plan: "studio", status: "trialing" }, NOW)).toBe("studio");
  });

  it("treats legacy rows with no status as active (what setUserPlan wrote)", () => {
    expect(effectivePlan({ plan: "studio", status: null }, NOW)).toBe("studio");
    expect(normalizeStatus(undefined)).toBe("active");
  });

  it("keeps grace statuses through periodEnd, then falls back to free", () => {
    for (const status of ["past_due", "paused", "on_hold", "cancelled"] as const) {
      expect(effectivePlan({ plan: "maker", status, periodEnd: "2026-12-20T00:00:00.000Z" }, NOW)).toBe("maker");
      expect(effectivePlan({ plan: "maker", status, periodEnd: "2026-12-01T00:00:00.000Z" }, NOW)).toBe("free");
      expect(effectivePlan({ plan: "maker", status, periodEnd: null }, NOW)).toBe("free");
    }
  });

  it("revoked statuses are always free", () => {
    expect(effectivePlan({ plan: "studio", status: "expired", periodEnd: "2027-01-01T00:00:00.000Z" }, NOW)).toBe("free");
    expect(effectivePlan({ plan: "studio", status: "failed" }, NOW)).toBe("free");
  });

  it("a paid plan with no periodEnd still works while active", () => {
    expect(effectivePlan({ plan: "maker", status: "active" }, NOW)).toBe("maker");
  });
});

describe("applyBillingEvent", () => {
  const free: EntitlementState = { plan: "free", status: "active" };

  it("grants a paid plan with cycle, period end and provider ids", () => {
    const res = applyBillingEvent(
      free,
      event({
        kind: "grant",
        plan: "maker",
        cycle: "yearly",
        status: "active",
        periodEnd: "2027-12-15T12:00:00.000Z",
        subscriptionId: "sub_1",
        customerId: "cus_1",
        occurredAt: ms("2026-12-15T12:00:00.000Z"),
      }),
      NOW,
    );
    expect(res.outcome).toBe("applied");
    expect(res.state).toMatchObject({
      plan: "maker",
      status: "active",
      cycle: "yearly",
      periodEnd: "2027-12-15T12:00:00.000Z",
      subscriptionId: "sub_1",
      customerId: "cus_1",
      lastEventAt: "2026-12-15T12:00:00.000Z",
    });
  });

  it("ignores grants of non-paid plans and unknown kinds", () => {
    expect(applyBillingEvent(free, event({ kind: "grant", plan: "free" }), NOW).outcome).toBe("no_change");
    expect(applyBillingEvent(free, event({ kind: "ignored" }), NOW).outcome).toBe("no_change");
  });

  it("never shortens an already-paid window on renewal", () => {
    const current: EntitlementState = {
      plan: "studio",
      status: "active",
      periodEnd: "2027-02-01T00:00:00.000Z",
      lastEventAt: "2026-12-01T00:00:00.000Z",
    };
    const res = applyBillingEvent(
      current,
      event({
        kind: "grant",
        plan: "studio",
        periodEnd: "2027-01-01T00:00:00.000Z",
        occurredAt: ms("2026-12-15T00:00:00.000Z"),
      }),
      NOW,
    );
    expect(res.outcome).toBe("applied");
    expect(res.state.periodEnd).toBe("2027-02-01T00:00:00.000Z");
  });

  it("ignores events older than the last applied event (out-of-order delivery)", () => {
    const current: EntitlementState = {
      plan: "maker",
      status: "active",
      periodEnd: "2027-01-15T00:00:00.000Z",
      lastEventAt: "2026-12-14T00:00:00.000Z",
    };
    const res = applyBillingEvent(
      current,
      event({ kind: "grant", plan: "studio", occurredAt: ms("2026-12-10T00:00:00.000Z") }),
      NOW,
    );
    expect(res.outcome).toBe("stale");
    expect(res.state).toBe(current);
  });

  it("applies events with the same timestamp", () => {
    const current: EntitlementState = {
      plan: "maker",
      status: "active",
      lastEventAt: "2026-12-15T12:00:00.000Z",
    };
    const res = applyBillingEvent(
      current,
      event({ kind: "grant", plan: "studio", occurredAt: ms("2026-12-15T12:00:00.000Z") }),
      NOW,
    );
    expect(res.outcome).toBe("applied");
    expect(res.state.plan).toBe("studio");
  });

  it("past_due keeps the plan with a grace window and records status", () => {
    const current: EntitlementState = {
      plan: "maker",
      status: "active",
      periodEnd: "2026-12-15T00:00:00.000Z",
      lastEventAt: "2026-12-01T00:00:00.000Z",
    };
    const res = applyBillingEvent(
      current,
      event({ kind: "payment_issue", rawType: "subscription.past_due", status: "past_due", occurredAt: ms("2026-12-15T09:00:00.000Z") }),
      NOW,
    );
    expect(res.outcome).toBe("applied");
    expect(res.state.plan).toBe("maker");
    expect(res.state.status).toBe("past_due");
    const graceEnd = ms("2026-12-15T09:00:00.000Z") + PAYMENT_GRACE_DAYS * 86_400_000;
    expect(ms(res.state.periodEnd!)).toBe(graceEnd);
    expect(effectivePlan(res.state, NOW)).toBe("maker");
    // After the grace window the same stored row resolves to Free.
    expect(effectivePlan(res.state, new Date(res.state.periodEnd!))).toBe("free");
  });

  it("payment_issue on a Free row never invents a paid plan", () => {
    const res = applyBillingEvent(
      { plan: "free", status: "active" },
      event({ kind: "payment_issue", status: "paused", occurredAt: ms("2026-12-15T09:00:00.000Z") }),
      NOW,
    );
    expect(res.state.plan).toBe("free");
    expect(res.state.status).toBe("paused");
    expect(effectivePlan(res.state, NOW)).toBe("free");
  });

  it("paused / on_hold / halted keep paid access until the stored period end", () => {
    const current: EntitlementState = {
      plan: "studio",
      status: "active",
      periodEnd: "2026-12-20T00:00:00.000Z",
      lastEventAt: "2026-12-01T00:00:00.000Z",
    };
    for (const status of ["paused", "on_hold"] as const) {
      const res = applyBillingEvent(
        current,
        event({ kind: "payment_issue", status, occurredAt: ms("2026-12-15T12:00:00.000Z") }),
        NOW,
      );
      expect(res.state.plan).toBe("studio");
      expect(res.state.status).toBe(status);
      expect(effectivePlan(res.state, NOW)).toBe("studio");
      expect(effectivePlan(res.state, new Date("2026-12-25T00:00:00.000Z"))).toBe("free");
    }
  });

  it("cancellation at period end keeps access through the paid period, then drops to Free", () => {
    const current: EntitlementState = {
      plan: "maker",
      status: "active",
      cycle: "monthly",
      periodEnd: "2026-12-31T00:00:00.000Z",
      lastEventAt: "2026-12-01T00:00:00.000Z",
    };
    const res = applyBillingEvent(
      current,
      event({ kind: "cancel", rawType: "subscription.cancelled", status: "cancelled", occurredAt: ms("2026-12-15T12:00:00.000Z") }),
      NOW,
    );
    expect(res.outcome).toBe("applied");
    expect(res.state.plan).toBe("maker");
    expect(res.state.status).toBe("cancelled");
    expect(res.state.periodEnd).toBe("2026-12-31T00:00:00.000Z");
    expect(effectivePlan(res.state, NOW)).toBe("maker");
    expect(effectivePlan(res.state, new Date("2027-01-01T00:00:00.000Z"))).toBe("free");
  });

  it("cancellation with no future paid period ends access immediately", () => {
    const current: EntitlementState = {
      plan: "maker",
      status: "active",
      periodEnd: null,
      lastEventAt: "2026-12-01T00:00:00.000Z",
    };
    const res = applyBillingEvent(
      current,
      event({ kind: "cancel", status: "cancelled", occurredAt: ms("2026-12-15T12:00:00.000Z") }),
      NOW,
    );
    expect(res.state.plan).toBe("free");
    expect(res.state.status).toBe("cancelled");
    expect(res.state.periodEnd).toBeNull();
    expect(effectivePlan(res.state, NOW)).toBe("free");
  });

  it("cancellation on a Free row records status without granting anything", () => {
    const res = applyBillingEvent(
      { plan: "free", status: "active" },
      event({ kind: "cancel", status: "cancelled", occurredAt: ms("2026-12-15T12:00:00.000Z") }),
      NOW,
    );
    expect(res.state.plan).toBe("free");
    expect(res.state.status).toBe("cancelled");
  });

  it("expired / failed revoke access immediately", () => {
    for (const status of ["expired", "failed"] as const) {
      const res = applyBillingEvent(
        { plan: "studio", status: "active", periodEnd: "2027-01-01T00:00:00.000Z", cycle: "yearly" },
        event({ kind: "revoke", status, occurredAt: ms("2026-12-15T12:00:00.000Z") }),
        NOW,
      );
      expect(res.state).toMatchObject({ plan: "free", status, cycle: null, periodEnd: null });
      expect(effectivePlan(res.state, NOW)).toBe("free");
    }
  });

  it("a cancel followed by a faster newer revive restores the plan", () => {
    const cancelled = applyBillingEvent(
      { plan: "maker", status: "active", periodEnd: "2027-01-01T00:00:00.000Z" },
      event({ kind: "cancel", status: "cancelled", occurredAt: ms("2026-12-10T00:00:00.000Z") }),
      NOW,
    ).state;
    const revived = applyBillingEvent(
      cancelled,
      event({
        kind: "grant",
        rawType: "subscription.resumed",
        plan: "maker",
        status: "active",
        periodEnd: "2027-01-01T00:00:00.000Z",
        occurredAt: ms("2026-12-12T00:00:00.000Z"),
      }),
      NOW,
    ).state;
    expect(revived).toMatchObject({ plan: "maker", status: "active" });
    expect(effectivePlan(revived, NOW)).toBe("maker");
  });
});

describe("describeEntitlement", () => {
  it("gives plain status labels", () => {
    expect(describeEntitlement({ plan: "free" }).label).toBe("Free");
    expect(describeEntitlement({ plan: "maker", status: "active", periodEnd: "2027-01-01T00:00:00.000Z" })).toEqual({
      label: "Maker · renews 2027-01-01",
      tone: "neutral",
    });
    expect(describeEntitlement({ plan: "studio", status: "past_due", periodEnd: "2026-12-22T00:00:00.000Z" })).toEqual({
      label: "Studio · payment issue — access through 2026-12-22",
      tone: "warn",
    });
    expect(describeEntitlement({ plan: "maker", status: "cancelled", periodEnd: "2027-01-01T00:00:00.000Z" })).toEqual({
      label: "Maker · cancelled — access through 2027-01-01",
      tone: "warn",
    });
  });
});
