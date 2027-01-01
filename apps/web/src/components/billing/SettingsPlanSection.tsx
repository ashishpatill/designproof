"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import {
  FREE_CAPS,
  PLAN_CTA_LABELS,
  PLAN_LADDER,
  productIdFor,
  type Cadence,
} from "@/lib/billing/plans";
import {
  BILLING_REFRESH_EVENT,
  fetchBillingSnapshot,
  type BillingSnapshot,
} from "@/lib/billing/billing-events";
import { openBillingPortal, startCheckout } from "@/lib/billing/start-checkout";
import type { PlanChipState } from "./PlanChip";
import "./billing.css";

function planName(plan: "free" | "maker" | "studio"): string {
  return plan === "studio" ? "Studio" : plan === "maker" ? "Maker" : "Free";
}

function priceLine(plan: "free" | "maker" | "studio"): string {
  const config = PLAN_LADDER.find((entry) => entry.id === plan);
  if (!config) return "";
  const monthly = config.prices.monthly;
  const yearly = config.prices.yearly;
  if (typeof monthly === "number" && typeof yearly === "number") {
    return `$${monthly}/mo or $${yearly}/yr`;
  }
  if (typeof monthly === "number") return monthly === 0 ? "$0" : `$${monthly}/mo`;
  return "";
}

function formatDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/**
 * Settings → Plan section.
 *
 * Reads the authoritative entitlement snapshot (GET /api/billing/checkout)
 * and renders plan-aware actions: upgrade CTAs for the next tier, "Manage
 * billing" (provider customer portal) only when the account actually has a
 * linked provider customer, renewal/payment-issue state, and honest usage.
 * "Compare plans" routes to /pricing; the tip row is gratitude only.
 */
export function SettingsPlanSection({
  planState,
  cadence = "monthly",
}: {
  planState: PlanChipState | null;
  cadence?: Cadence;
}) {
  const [snapshot, setSnapshot] = useState<BillingSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [snapshotUnavailable, setSnapshotUnavailable] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [, startTransition] = useTransition();

  const signedIn = Boolean(planState?.plan);

  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      const next = await fetchBillingSnapshot(controller.signal);
      if (cancelled) return;
      if (next) {
        setSnapshot(next);
        setSnapshotUnavailable(false);
      } else {
        setSnapshotUnavailable(true);
      }
      setLoading(false);
    };
    void load();
    const onRefresh = () => {
      void load();
    };
    window.addEventListener(BILLING_REFRESH_EVENT, onRefresh);
    return () => {
      cancelled = true;
      controller.abort();
      window.removeEventListener(BILLING_REFRESH_EVENT, onRefresh);
    };
  }, [signedIn, refreshKey]);

  const begin = (id: string, productId?: string) => {
    if (!productId) {
      setStatus("That plan isn’t available for purchase right now. See the pricing page for details.");
      return;
    }
    setStatus(null);
    setBusy(id);
    startTransition(async () => {
      const result = await startCheckout(productId);
      if (!result.ok) setStatus(result.message);
      setBusy(null);
    });
  };

  const manageBilling = () => {
    setStatus(null);
    setBusy("portal");
    startTransition(async () => {
      const result = await openBillingPortal();
      if (!result.ok) setStatus(result.message);
      setBusy(null);
    });
  };

  const plan = snapshot?.plan ?? planState?.plan ?? "free";
  const chipState: PlanChipState = {
    plan,
    remainingToday: snapshot
      ? snapshot.remaining
      : planState?.remainingToday ?? null,
    capToday: snapshot?.dailyCap ?? planState?.capToday ?? null,
    period:
      snapshot?.cycle === "yearly" || snapshot?.cycle === "monthly"
        ? snapshot.cycle
        : planState?.period ?? null,
  };

  const paid = plan === "maker" || plan === "studio";
  const statusValue = snapshot?.status ?? "active";
  const periodEnd = snapshot?.periodEnd ? formatDay(snapshot.periodEnd) : null;
  const paymentIssue =
    paid && (statusValue === "past_due" || statusValue === "paused" || statusValue === "on_hold");
  const cancelled = paid && statusValue === "cancelled";

  // The headline states the billed amount only — the chip beside "Plan"
  // already names the tier, so repeating "Maker" three times is noise.
  const planConfig = PLAN_LADDER.find((entry) => entry.id === plan);
  const cycle =
    snapshot?.cycle === "yearly" || snapshot?.cycle === "monthly" ? snapshot.cycle : null;
  let bodyLine: string;
  if (plan === "free") {
    bodyLine = `${FREE_CAPS.generationsPerUserPerDay} hosted generations a day`;
  } else if (planConfig && cycle && typeof planConfig.prices[cycle] === "number") {
    const amount = planConfig.prices[cycle] as number;
    bodyLine = cycle === "yearly" ? `$${amount} a year` : `$${amount} a month`;
  } else {
    bodyLine = priceLine(plan) || planName(plan);
  }

  // Renewal is calm metadata; only a real payment/cancel state earns a callout.
  let renewalLine: string | null = null;
  let stateLine: string | null = null;
  if (paymentIssue) {
    stateLine = periodEnd
      ? `Payment needs attention — your ${planName(plan)} plan stays active through ${periodEnd}. Update payment details in billing.`
      : `Payment needs attention — your ${planName(plan)} plan stays active during a short grace period. Update payment details in billing.`;
  } else if (cancelled) {
    stateLine = periodEnd
      ? `Cancelled — ${planName(plan)} stays active through ${periodEnd}. Reactivate in billing if you want to keep it.`
      : "Cancelled — your plan has ended. You can restart any plan from the pricing page.";
  } else if (paid && periodEnd) {
    renewalLine = `Renews ${periodEnd}`;
  }

  const metered = plan === "free" || (snapshot ? snapshot.dailyCap < 100_000 : false);
  const usageLine = snapshot
    ? `${snapshot.usedToday.toLocaleString("en-US")} of ${snapshot.dailyCap.toLocaleString("en-US")} daily generations used`
    : loading
      ? "Checking your plan with the entitlement service…"
      : null;
  const resetLine = snapshot && metered ? `Resets ${FREE_CAPS.resetLabel}` : null;

  const showPortal = Boolean(snapshot?.hasBillingAccount) || paid;

  return (
    <section
      className="billing-plan"
      aria-labelledby="billing-plan-title"
      aria-busy={loading}
      data-testid="settings-plan"
    >
      <div className="billing-plan__head">
        <h3 id="billing-plan-title" className="billing-plan__title">
          Plan
        </h3>
        {planState ? (
          <span className="billing-plan__tier">
            {planName(plan)}
            {chipState.period ? ` · ${chipState.period}` : ""}
          </span>
        ) : null}
      </div>

      <p className="billing-plan__body">{bodyLine}</p>

      {renewalLine || usageLine ? (
        <div className="billing-plan__meta">
          {renewalLine ? (
            <span data-testid="settings-plan-state" role="status">
              {renewalLine}
            </span>
          ) : null}
          {usageLine ? (
            <span data-testid="settings-plan-usage" role="status">
              {usageLine}
              {resetLine ? <span className="billing-plan__meta-reset"> · {resetLine}</span> : null}
            </span>
          ) : null}
        </div>
      ) : null}

      {stateLine ? (
        <p
          className={`billing-plan__state${paymentIssue || cancelled ? " billing-plan__state--warn" : ""}`}
          data-testid="settings-plan-state"
          role="status"
        >
          {stateLine}
        </p>
      ) : null}

      {!snapshot && snapshotUnavailable && !loading ? (
        <p className="billing-plan__unavailable" role="status" data-testid="settings-plan-unavailable">
          <span>
            Live billing details are unavailable right now. Showing your plan from account data —
            no usage or renewal date is invented.
          </span>
          <button
            type="button"
            className="billing-link"
            data-testid="settings-plan-retry"
            onClick={() => setRefreshKey((value) => value + 1)}
          >
            Retry
          </button>
        </p>
      ) : null}

      <div className="billing-plan__actions">
        {plan === "free" ? (
          <>
            <button
              type="button"
              className="billing-btn billing-btn--secondary"
              data-testid="settings-plan-cta-maker"
              disabled={busy !== null}
              onClick={() => begin("maker", productIdFor("maker", cadence))}
            >
              {busy === "maker" ? "Opening…" : PLAN_CTA_LABELS.maker}
            </button>
            <button
              type="button"
              className="billing-btn billing-btn--secondary"
              data-testid="settings-plan-cta-studio"
              disabled={busy !== null}
              onClick={() => begin("studio", productIdFor("studio", cadence))}
            >
              {busy === "studio" ? "Opening…" : PLAN_CTA_LABELS.studio}
            </button>
          </>
        ) : null}

        {plan === "maker" ? (
          <button
            type="button"
            className="billing-btn billing-btn--secondary"
            data-testid="settings-plan-cta-studio"
            disabled={busy !== null}
            onClick={() => begin("studio", productIdFor("studio", cadence))}
          >
            {busy === "studio" ? "Opening…" : PLAN_CTA_LABELS.studio}
          </button>
        ) : null}

        {showPortal ? (
          <button
            type="button"
            className="billing-btn billing-btn--ghost"
            data-testid="settings-plan-manage"
            disabled={busy !== null}
            onClick={manageBilling}
          >
            {busy === "portal" ? "Opening…" : "Manage billing"}
          </button>
        ) : null}
      </div>

      {status ? (
        <p className="billing-status" role="status" data-testid="settings-plan-status">
          {status}
        </p>
      ) : null}

      <div className="billing-plan__foot">
        <Link className="billing-link" href="/pricing">
          Compare all plans and pricing
        </Link>
      </div>
    </section>
  );
}
