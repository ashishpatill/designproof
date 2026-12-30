"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import {
  FREE_CAPS,
  PLAN_CTA_LABELS,
  PLAN_LADDER,
  TIP_AMOUNT_USD,
  TIP_CTA_LABEL,
  TIP_PRODUCT_ID,
  productIdFor,
  type Cadence,
} from "@/lib/billing/plans";
import {
  BILLING_REFRESH_EVENT,
  fetchBillingSnapshot,
  type BillingSnapshot,
} from "@/lib/billing/billing-events";
import { openBillingPortal, startCheckout } from "@/lib/billing/start-checkout";
import { PlanChip, type PlanChipState } from "./PlanChip";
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
    return `$${monthly}/month or $${yearly}/year`;
  }
  if (typeof monthly === "number") return monthly === 0 ? "$0" : `$${monthly}/month`;
  return "";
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
  }, [signedIn]);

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
  const periodEnd = snapshot?.periodEnd ? snapshot.periodEnd.slice(0, 10) : null;
  const paymentIssue =
    paid && (statusValue === "past_due" || statusValue === "paused" || statusValue === "on_hold");
  const cancelled = paid && statusValue === "cancelled";

  const price = priceLine(plan);
  const bodyLine =
    plan === "free"
      ? `Free · hosted flash · ${FREE_CAPS.generationsPerUserPerDay} generations/day · resets ${FREE_CAPS.resetLabel}`
      : `${planName(plan)} · ${price}${snapshot?.cycle ? ` · billed ${snapshot.cycle}` : ""}`;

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
    stateLine = `${planName(plan)} renews on ${periodEnd}.`;
  }

  const usageLine = snapshot
    ? plan === "free"
      ? `${snapshot.usedToday} of ${snapshot.dailyCap} hosted flash generations used today · resets ${FREE_CAPS.resetLabel}`
      : snapshot.dailyCap < 100_000
        ? `${snapshot.usedToday} of ${snapshot.dailyCap} generations used today · resets ${FREE_CAPS.resetLabel}`
        : `${snapshot.usedToday} generated today · higher daily pool · resets ${FREE_CAPS.resetLabel}`
    : loading
      ? "Checking your plan with the entitlement service…"
      : null;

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
        {planState ? <PlanChip state={chipState} /> : null}
      </div>

      <p className="billing-plan__body">{bodyLine}</p>

      {usageLine ? (
        <p className="billing-plan__usage" data-testid="settings-plan-usage" role="status">
          {usageLine}
        </p>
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
        <p className="billing-plan__state" role="status" data-testid="settings-plan-unavailable">
          Live billing details are temporarily unavailable. We’re showing the plan from your
          account, not inventing usage or a renewal date — try opening Settings again shortly.
        </p>
      ) : null}

      <div className="billing-plan__actions">
        {plan === "free" ? (
          <>
            <button
              type="button"
              className="billing-btn billing-btn--primary"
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
            className="billing-btn billing-btn--primary"
            data-testid="settings-plan-cta-studio"
            disabled={busy !== null}
            onClick={() => begin("studio", productIdFor("studio", cadence))}
          >
            {busy === "studio" ? "Opening…" : PLAN_CTA_LABELS.studio}
          </button>
        ) : null}

        {snapshot?.hasBillingAccount || paid ? (
          <button
            type="button"
            className="billing-btn billing-btn--secondary"
            data-testid="settings-plan-manage"
            disabled={busy !== null}
            onClick={manageBilling}
          >
            {busy === "portal" ? "Opening…" : "Manage billing"}
          </button>
        ) : null}

        <Link className="billing-btn billing-btn--ghost" href="/pricing">
          Compare plans
        </Link>
      </div>

      {plan === "studio" ? (
        <p className="billing-plan__note">You’re on Studio — our highest plan.</p>
      ) : null}

      <div className="billing-plan__tip">
        <p className="billing-plan__tip-copy">
          Tip ${TIP_AMOUNT_USD} — gratitude only, no extra capacity.
        </p>
        <button
          type="button"
          className="billing-btn billing-btn--ghost"
          data-testid="settings-plan-cta-tip"
          disabled={busy !== null}
          onClick={() => begin("tip", TIP_PRODUCT_ID)}
        >
          {busy === "tip" ? "Opening…" : TIP_CTA_LABEL}
        </button>
      </div>

      {status ? (
        <p className="billing-status" role="status" data-testid="settings-plan-status">
          {status}
        </p>
      ) : null}
    </section>
  );
}
