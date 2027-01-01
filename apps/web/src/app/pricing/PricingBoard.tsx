"use client";

import Link from "next/link";
import { AccountDialog } from "@/components/account/AccountDialog";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import {
  HONESTY_LINE,
  PLAN_CTA_LABELS,
  PLAN_LADDER,
  TIP_CTA_LABEL,
  TIP_FOOTNOTE_LABEL,
  TIP_PRODUCT_ID,
  productIdFor,
  yearlySavingsUsd,
  type Cadence,
  type PlanConfig,
} from "@/lib/billing/plans";
import {
  BILLING_REFRESH_EVENT,
  fetchBillingSnapshot,
  type BillingSnapshot,
} from "@/lib/billing/billing-events";
import { openBillingPortal, startCheckout } from "@/lib/billing/start-checkout";
import { authClient } from "@/lib/auth-client";

const PRICE_NOTE =
  "Prices in USD. Dodo Payments is the merchant of record — taxes are calculated at checkout; no hidden fees.";

/**
 * Pricing ladder UI.
 * Three plan cards; the $5 tip is a footnote, never a fourth column.
 * Free never checks out — its CTA opens the studio.
 *
 * Plan-aware:
 * - signed out → the sign-in dialog opens before any checkout request (no
 *   guaranteed 401 in the console); a session that expires between page load
 *   and click still falls back to the dialog on 401.
 * - signed in on Free → paid CTA starts checkout.
 * - signed in on Maker/Studio → the current plan is marked "Current plan";
 *   every paid card routes to the provider's customer portal ("Manage
 *   billing" / "Change plan in billing") so nobody can buy a duplicate
 *   subscription or downgrade by mistake. The portal returns to /pricing,
 *   where the entitlement snapshot refreshes.
 */
export function PricingBoard() {
  const [cadence, setCadence] = useState<Cadence>("monthly");
  const [status, setStatus] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingCheckout, setPendingCheckout] = useState(false);
  const [knownSignedOut, setKnownSignedOut] = useState(false);
  const [snapshot, setSnapshot] = useState<BillingSnapshot | null>(null);
  const cadenceTouched = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    const load = async () => {
      // Only signed-in visitors have an entitlement to read. Asking first
      // avoids a guaranteed 401 (and console noise) for every signed-out
      // visitor on this public page.
      let signedIn = false;
      let confirmedSignedOut = false;
      try {
        const { data, error } = await authClient.getSession();
        signedIn = Boolean(data);
        confirmedSignedOut = !data && !error;
      } catch {
        signedIn = false;
      }
      if (cancelled) return;
      setKnownSignedOut(confirmedSignedOut);
      if (!signedIn) {
        setSnapshot(null);
        return;
      }
      const next = await fetchBillingSnapshot(controller.signal);
      if (cancelled) return;
      if (!next) {
        setSnapshot(null);
        return;
      }
      setSnapshot(next);
      if (!cadenceTouched.current && (next.cycle === "yearly" || next.cycle === "monthly")) {
        setCadence(next.cycle);
      }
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
  }, []);

  function beginCheckout(id: string, productId?: string) {
    if (!productId) {
      setStatus("That plan isn’t available for purchase right now. See the details below.");
      return;
    }
    if (knownSignedOut) {
      setPendingCheckout(true);
      return;
    }
    setStatus(null);
    setBusyId(id);
    startTransition(async () => {
      const result = await startCheckout(productId);
      if (!result.ok) {
        if (result.needsSignIn) setPendingCheckout(true);
        else setStatus(result.message);
      }
      setBusyId(null);
    });
  }

  function manageBilling(id: string) {
    if (knownSignedOut) {
      setPendingCheckout(true);
      return;
    }
    setStatus(null);
    setBusyId(id);
    startTransition(async () => {
      const result = await openBillingPortal();
      if (!result.ok) {
        if (result.needsSignIn) setPendingCheckout(true);
        else setStatus(result.message);
      }
      setBusyId(null);
    });
  }

  function pickCadence(next: Cadence) {
    cadenceTouched.current = true;
    setCadence(next);
  }

  const paidPlan = snapshot?.plan === "maker" || snapshot?.plan === "studio" ? snapshot.plan : null;

  return (
    <div data-testid="pricing-board">
      {pendingCheckout && (
        <AccountDialog
          onClose={() => setPendingCheckout(false)}
          onSignedIn={() => {
            setPendingCheckout(false);
            setStatus("Signed in. Select your plan to continue to checkout.");
            window.dispatchEvent(new Event(BILLING_REFRESH_EVENT));
          }}
        />
      )}
      <div className="pr-cadence" role="group" aria-label="Billing cadence">
        <button
          type="button"
          className="pr-cadence__btn"
          data-testid="pricing-toggle-monthly"
          data-active={cadence === "monthly" ? "true" : "false"}
          aria-pressed={cadence === "monthly"}
          onClick={() => pickCadence("monthly")}
        >
          Monthly
        </button>
        <button
          type="button"
          className="pr-cadence__btn"
          data-testid="pricing-toggle-yearly"
          data-active={cadence === "yearly" ? "true" : "false"}
          aria-pressed={cadence === "yearly"}
          onClick={() => pickCadence("yearly")}
        >
          Yearly
        </button>
      </div>

      <ol className="pr-cards">
        {PLAN_LADDER.map((plan: PlanConfig) => {
          const price = cadence === "yearly" ? plan.prices.yearly : plan.prices.monthly;
          const savings = cadence === "yearly" ? yearlySavingsUsd(plan) : null;
          const productId = plan.purchasable ? productIdFor(plan.id, cadence) : undefined;
          const busy = busyId === plan.id;
          const isCurrent = snapshot?.plan === plan.id;
          const paidMember = Boolean(paidPlan);
          const isUpgradeFromMaker = paidPlan === "maker" && plan.id === "studio";

          let cta: ReactNode;
          if (plan.id === "free") {
            cta = (
              <Link
                className="pr-btn pr-btn--ghost"
                href="/studio"
                data-testid="pricing-cta-free"
              >
                {PLAN_CTA_LABELS.free}
              </Link>
            );
          } else if (isCurrent) {
            cta = (
              <button
                type="button"
                className="pr-btn pr-btn--secondary"
                data-testid={`pricing-manage-${plan.id}`}
                disabled={busyId !== null}
                onClick={() => manageBilling(plan.id)}
              >
                {busy ? "Opening…" : "Manage billing"}
              </button>
            );
          } else if (paidMember) {
            cta = (
              <button
                type="button"
                className="pr-btn pr-btn--secondary"
                data-testid={`pricing-cta-${plan.id}`}
                disabled={busyId !== null}
                onClick={() => manageBilling(plan.id)}
              >
                {busy
                  ? "Opening…"
                  : isUpgradeFromMaker
                    ? "Upgrade in billing"
                    : "Change plan in billing"}
              </button>
            );
          } else {
            cta = (
              <button
                type="button"
                className={`pr-btn ${plan.id === "studio" ? "pr-btn--primary" : "pr-btn--secondary"}`}
                data-testid={`pricing-cta-${plan.id}`}
                disabled={busy || !productId}
                onClick={() => beginCheckout(plan.id, productId)}
              >
                {busy ? "Opening…" : PLAN_CTA_LABELS[plan.id]}
              </button>
            );
          }

          return (
            <li
              key={plan.id}
              className={`pr-card${plan.id === "studio" ? " pr-card--featured" : ""}${isCurrent ? " pr-card--current" : ""}`}
              data-testid={`pricing-card-${plan.id}`}
              data-current={isCurrent ? "true" : "false"}
            >
              <header className="pr-card__head">
                <div className="pr-card__title-row">
                  <h2 className="pr-card__name">{plan.name}</h2>
                  {isCurrent ? (
                    <span className="pr-card__badge" data-testid="pricing-current-badge">
                      Current plan
                    </span>
                  ) : plan.id === "studio" && !paidMember ? (
                    <span className="pr-card__badge pr-card__badge--muted">Most complete</span>
                  ) : null}
                </div>
                <p className="pr-card__price">
                  <span className="pr-card__amount">${price}</span>
                  <span className="pr-card__per">
                    {plan.id === "free"
                      ? "always"
                      : cadence === "yearly"
                        ? "/ year"
                        : "/ month"}
                  </span>
                </p>
                {savings ? <p className="pr-card__save">Save ${savings} a year</p> : null}
              </header>
              <ul className="pr-card__blurb">
                {plan.blurb.split(" · ").map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
              {isCurrent && paidPlan ? (
                <p className="pr-card__current-note">
                  You’re on {paidPlan === "studio" ? "Studio" : "Maker"}. Billing changes and
                  invoices open in the secure payment portal.
                </p>
              ) : null}
              {cta}
            </li>
          );
        })}
      </ol>

      <p className="pr-cadence-note">{PRICE_NOTE}</p>

      <p className="pr-trust" data-testid="pricing-trust">
        Secure checkout by Dodo Payments · Cancel or change your plan anytime in the billing
        portal · Access continues through the period you paid for
      </p>

      <section className="pr-tip" aria-labelledby="pr-tip-title" data-testid="pricing-tip">
        <div className="pr-tip__copy">
          <h2 id="pr-tip-title" className="pr-tip__title">
            {TIP_FOOTNOTE_LABEL}{" "}
            <span className="pr-tip__blurb-inline">(one-time; no plan benefits)</span>
          </h2>
          <p className="pr-tip__blurb">
            A one-time thank-you. No tier, no entitlement, no extra generations.
          </p>
        </div>
        <button
          type="button"
          className="pr-btn pr-btn--ghost"
          data-testid="pricing-cta-tip"
          disabled={busyId === "tip"}
          onClick={() => beginCheckout("tip", TIP_PRODUCT_ID)}
        >
          {busyId === "tip" ? "Opening…" : TIP_CTA_LABEL}
        </button>
      </section>

      <p className="pr-honesty">{HONESTY_LINE}</p>

      <p data-testid="pricing-status" role="status" aria-live="polite" className="pr-status">
        {status}
      </p>
    </div>
  );
}
