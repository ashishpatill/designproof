/**
 * Provider-neutral entitlement state machine.
 *
 * The billing provider only ever tells us facts ("subscription became active",
 * "payment failed", "cancelled", "expired"). This module turns those facts
 * into a plan entitlement that the rest of the app can trust, with three
 * hard rules:
 *
 * 1. Access is derived, never trusted from a single boolean: a paid subscription
 *    stays active through its paid period (and a short grace window for payment
 *    issues), then falls back to Free on its own even if a webhook is missed.
 * 2. Events are monotonic: an older event arriving after a newer one is ignored
 *    so out-of-order webhook delivery cannot resurrect a cancelled plan.
 * 3. Pure functions only — unit-testable with injected time, no network/DB.
 */
import type { HostedPlan } from "@/lib/entitlements";
import type { BillingCycle } from "@/lib/dodo";

export type SubscriptionStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "paused"
  | "on_hold"
  | "cancelled"
  | "expired"
  | "failed";

/** Billing states that grant the paid plan outright. */
const ACTIVE_STATUSES: ReadonlySet<SubscriptionStatus> = new Set(["active", "trialing"]);

/**
 * Billing states that keep the paid plan until `periodEnd` (they were paid up
 * through the current period; a cancelled-at-period-end subscription keeps the
 * remaining time it paid for, and a payment issue gets a short grace window).
 */
const GRACE_STATUSES: ReadonlySet<SubscriptionStatus> = new Set([
  "past_due",
  "paused",
  "on_hold",
  "cancelled",
]);

export const PAYMENT_GRACE_DAYS = 7;

export interface EntitlementState {
  plan: HostedPlan;
  /** Defaults to "active" for legacy rows written before status tracking. */
  status?: SubscriptionStatus | string | null;
  cycle?: BillingCycle | string | null;
  /** ISO timestamp when the paid period (or grace window) ends. */
  periodEnd?: string | null;
  subscriptionId?: string | null;
  customerId?: string | null;
  /** ISO timestamp of the newest provider event applied to this row. */
  lastEventAt?: string | null;
}

export type BillingEventKind =
  | "grant"
  | "payment_issue"
  | "cancel"
  | "revoke"
  | "ignored";

/** Canonical, provider-neutral billing event. */
export interface BillingEvent {
  provider: string;
  eventId: string;
  /** Provider event name, e.g. `subscription.renewed` (diagnostics only). */
  rawType: string;
  kind: BillingEventKind;
  userId?: string;
  plan?: HostedPlan;
  cycle?: BillingCycle | null;
  status?: SubscriptionStatus;
  subscriptionId?: string;
  customerId?: string;
  periodEnd?: string | null;
  /** Epoch milliseconds of the provider event (or delivery timestamp). */
  occurredAt?: number;
}

export function normalizeStatus(status: unknown): SubscriptionStatus {
  const value = typeof status === "string" ? status.trim().toLowerCase() : "";
  switch (value) {
    case "active":
    case "trialing":
    case "past_due":
    case "paused":
    case "on_hold":
    case "cancelled":
    case "expired":
    case "failed":
      return value;
    default:
      // Rows from before status tracking: paid plans were only written by an
      // active subscription, so treat a missing status as active.
      return "active";
  }
}

function parseTime(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    // Accept unix seconds or milliseconds.
    return value < 1e12 ? Math.round(value * 1000) : value;
  }
  if (typeof value === "string" && value.trim()) {
    const t = Date.parse(value);
    return Number.isFinite(t) ? t : null;
  }
  return null;
}

export function periodEndTime(state: Pick<EntitlementState, "periodEnd">): number | null {
  return parseTime(state.periodEnd);
}

/**
 * The plan a user may actually use right now. A paid row whose status is
 * active keeps its plan; grace statuses keep it until `periodEnd`; everything
 * else is Free. Missing/expired period ends never grant a paid plan.
 */
export function effectivePlan(
  state: EntitlementState | null | undefined,
  now: Date = new Date(),
): HostedPlan {
  if (!state) return "free";
  if (state.plan !== "maker" && state.plan !== "studio") return "free";
  const status = normalizeStatus(state.status);
  if (ACTIVE_STATUSES.has(status)) return state.plan;
  if (GRACE_STATUSES.has(status)) {
    const end = periodEndTime(state);
    return end !== null && end > now.getTime() ? state.plan : "free";
  }
  return "free";
}

export interface ApplyEventResult {
  /** `applied` mutated state, `stale` ignored an older event, `no_change` is a no-op. */
  outcome: "applied" | "stale" | "no_change";
  state: EntitlementState;
}

/**
 * Apply a canonical billing event to the current entitlement state.
 *
 * Ordering: events older than `current.lastEventAt` are stale and ignored.
 * Same-millisecond events are still applied (renewals can share a second).
 */
export function applyBillingEvent(
  current: EntitlementState,
  event: BillingEvent,
  now: Date = new Date(),
): ApplyEventResult {
  const occurredAt = event.occurredAt ?? now.getTime();
  const lastEvent = parseTime(current.lastEventAt);
  if (lastEvent !== null && occurredAt < lastEvent) {
    return { outcome: "stale", state: current };
  }

  const base: EntitlementState = {
    plan: current.plan,
    status: normalizeStatus(current.status),
    cycle: current.cycle ?? null,
    periodEnd: current.periodEnd ?? null,
    subscriptionId: current.subscriptionId ?? null,
    customerId: current.customerId ?? null,
    lastEventAt: new Date(occurredAt).toISOString(),
  };
  const identity = {
    ...(event.subscriptionId ? { subscriptionId: event.subscriptionId } : {}),
    ...(event.customerId ? { customerId: event.customerId } : {}),
  };

  if (event.kind === "ignored") {
    return { outcome: "no_change", state: current };
  }

  if (event.kind === "grant") {
    if (event.plan !== "maker" && event.plan !== "studio") {
      return { outcome: "no_change", state: current };
    }
    const incomingEnd = parseTime(event.periodEnd);
    const currentEnd = periodEndTime(current);
    // Renewals extend the period; a shorter/absent period must not shorten an
    // already-paid window.
    const periodEnd =
      incomingEnd !== null
        ? new Date(Math.max(incomingEnd, currentEnd ?? 0)).toISOString()
        : base.periodEnd;
    return {
      outcome: "applied",
      state: {
        ...base,
        ...identity,
        plan: event.plan,
        status: event.status ?? "active",
        cycle: event.cycle ?? base.cycle,
        periodEnd,
      },
    };
  }

  if (event.kind === "payment_issue") {
    const status = event.status ?? "past_due";
    const incomingEnd = parseTime(event.periodEnd);
    const currentEnd = periodEndTime(current);
    const graceEnd = occurredAt + PAYMENT_GRACE_DAYS * 24 * 60 * 60 * 1000;
    // Keep access through whatever is later: the paid period we know about, the
    // provider's period end, or a short grace window from the failure.
    const periodEnd = new Date(Math.max(currentEnd ?? 0, incomingEnd ?? 0, graceEnd)).toISOString();
    if (current.plan === "free") {
      // A payment issue on a Free row has no plan to protect; remember the
      // status for the account UI but never invent a paid plan.
      return {
        outcome: "applied",
        state: { ...base, ...identity, plan: "free", status, periodEnd: base.periodEnd },
      };
    }
    return {
      outcome: "applied",
      state: { ...base, ...identity, plan: current.plan, status, periodEnd },
    };
  }

  if (event.kind === "cancel") {
    if (current.plan === "free") {
      return {
        outcome: "applied",
        state: { ...base, ...identity, plan: "free", status: "cancelled", periodEnd: base.periodEnd },
      };
    }
    const incomingEnd = parseTime(event.periodEnd);
    const currentEnd = periodEndTime(current);
    const paidThrough = Math.max(incomingEnd ?? 0, currentEnd ?? 0);
    // Cancelled at period end: keep what was paid for. No known future end →
    // cancellation is effective now (never grant indefinite access).
    const periodEnd =
      paidThrough > occurredAt ? new Date(paidThrough).toISOString() : new Date(occurredAt).toISOString();
    const effectiveNow = new Date(occurredAt);
    const stillPaid = paidThrough > effectiveNow.getTime();
    return {
      outcome: "applied",
      state: {
        ...base,
        ...identity,
        plan: stillPaid ? current.plan : "free",
        status: "cancelled",
        cycle: stillPaid ? base.cycle : null,
        periodEnd: stillPaid ? periodEnd : null,
      },
    };
  }

  if (event.kind === "revoke") {
    return {
      outcome: "applied",
      state: {
        ...base,
        ...identity,
        plan: "free",
        status: event.status ?? "expired",
        cycle: null,
        periodEnd: null,
      },
    };
  }

  return { outcome: "no_change", state: current };
}

/** Human-facing renewal/period line for Settings (never invents a date). */
export function describeEntitlement(state: EntitlementState | null | undefined): {
  label: string;
  tone: "neutral" | "warn";
} {
  if (!state || state.plan === "free") return { label: "Free", tone: "neutral" };
  const name = state.plan === "studio" ? "Studio" : "Maker";
  const status = normalizeStatus(state.status);
  const end = periodEndTime(state);
  const endLabel = end !== null ? new Date(end).toISOString().slice(0, 10) : null;
  if (status === "past_due" || status === "paused" || status === "on_hold") {
    return {
      label: endLabel ? `${name} · payment issue — access through ${endLabel}` : `${name} · payment issue`,
      tone: "warn",
    };
  }
  if (status === "cancelled") {
    return {
      label: endLabel ? `${name} · cancelled — access through ${endLabel}` : `${name} · cancelled`,
      tone: "warn",
    };
  }
  return { label: endLabel ? `${name} · renews ${endLabel}` : name, tone: "neutral" };
}
