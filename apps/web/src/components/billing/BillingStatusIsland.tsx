"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  BILLING_CAP_EVENT,
  BILLING_REFRESH_EVENT,
  fetchBillingSnapshot,
  type BillingCapDetail,
  type BillingSnapshot,
} from "@/lib/billing/billing-events";
import { CheckoutSuccessStrip } from "./CheckoutSuccessStrip";
import { FreeCapBanner } from "./FreeCapBanner";
import { FreeCapReachedModal } from "./FreeCapReachedModal";
import { AccountDialog } from "@/components/account/AccountDialog";
import { authClient } from "@/lib/auth-client";
import "./billing.css";

type ReturnState = "idle" | "confirming" | "unconfirmed";

const RETURN_POLL_ATTEMPTS = 8;
const RETURN_POLL_MS = 1500;

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}

function paidPlanOf(snapshot: BillingSnapshot | null): "maker" | "studio" | null {
  return snapshot?.plan === "maker" || snapshot?.plan === "studio" ? snapshot.plan : null;
}

/**
 * Billing status island for hosted-generation pages (/studio, /create).
 *
 * - Reads the authoritative entitlement snapshot from GET /api/billing/checkout.
 * - Handles the hosted-checkout return (`?checkout=success`): polls the
 *   entitlement briefly and only shows the success strip once the paid plan is
 *   actually active server-side — never from the query string alone.
 * - Shows the inline Free-cap banner when Free has no generations left today.
 * - Opens the Free-cap modal when a hosted route answers 429 free_cap_reached.
 */
export function BillingStatusIsland() {
  const [snapshot, setSnapshot] = useState<BillingSnapshot | null>(null);
  const [checked, setChecked] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [capDetail, setCapDetail] = useState<BillingCapDetail | null>(null);
  const [signInOpen, setSignInOpen] = useState(false);
  const [successPlan, setSuccessPlan] = useState<"maker" | "studio" | null>(null);
  const [returnState, setReturnState] = useState<ReturnState>("idle");
  // Read the hosted-checkout return marker once, during the first client
  // render. The mount effect strips `?checkout=success` from the URL, so
  // reading it inside the effect loses the marker whenever React re-runs
  // effects (Strict Mode in development, fast refresh), leaving the visitor
  // without the confirming poll and the plan still showing as Free.
  const [returnedCheckout] = useState<string | null>(() =>
    typeof window === "undefined"
      ? null
      : new URLSearchParams(window.location.search).get("checkout"),
  );
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [stripDismissed, setStripDismissed] = useState(false);
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    let signedIn = false;
    try {
      const { data } = await authClient.getSession();
      signedIn = Boolean(data);
    } catch {
      signedIn = false;
    }
    if (controller.signal.aborted) return null;
    if (!signedIn) {
      setSnapshot(null);
      setSignedOut(true);
      setChecked(true);
      return null;
    }
    const next = await fetchBillingSnapshot(controller.signal);
    if (controller.signal.aborted) return next;
    if (!next) {
      // 401 or unavailable. Probe /api/account cheaply is unnecessary: a
      // previously loaded snapshot stays visible, otherwise stay silent.
      setChecked(true);
      return next;
    }
    setSnapshot(next);
    setSignedOut(false);
    setChecked(true);
    return next;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const returned = returnedCheckout;
    if (returned) {
      // Strip the return flag so a refresh doesn't replay the poll.
      params.delete("checkout");
      params.delete("plan");
      const query = params.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
      );
    }

    const run = async () => {
      let signedIn = false;
      try {
        const { data } = await authClient.getSession();
        signedIn = Boolean(data);
      } catch {
        signedIn = false;
      }
      if (cancelled) return;
      if (!signedIn) {
        setSignedOut(true);
        setChecked(true);
        return;
      }
      if (!returned) {
        const next = await fetchBillingSnapshot(controller.signal);
        if (cancelled) return;
        if (!next) {
          setSignedOut(true);
          setChecked(true);
          return;
        }
        setSnapshot(next);
        setChecked(true);
        return;
      }
      setReturnState("confirming");
      // Reveal the island immediately so the confirming notice is visible for
      // the whole poll window instead of flashing only after it finishes.
      setChecked(true);
      let latest: BillingSnapshot | null = null;
      for (let attempt = 0; attempt < RETURN_POLL_ATTEMPTS; attempt++) {
        const next = await fetchBillingSnapshot(controller.signal);
        if (cancelled || controller.signal.aborted) return;
        if (next) {
          latest = next;
          setSnapshot(next);
          const paid = paidPlanOf(next);
          if (paid && next.status === "active") {
            setSuccessPlan(paid);
            setReturnState("idle");
            setChecked(true);
            return;
          }
        }
        if (attempt < RETURN_POLL_ATTEMPTS - 1) {
          await sleep(RETURN_POLL_MS, controller.signal);
          if (cancelled || controller.signal.aborted) return;
        }
      }
      setSnapshot(latest);
      setReturnState(latest ? "unconfirmed" : "idle");
      if (!latest) setSignedOut(true);
      setChecked(true);
    };
    void run();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [returnedCheckout]);

  useEffect(() => {
    const onCap = (event: Event) => {
      const detail = (event as CustomEvent<BillingCapDetail>).detail;
      setCapDetail(detail ?? null);
      setModalOpen(true);
      void refresh();
    };
    const onRefresh = () => {
      void refresh();
    };
    window.addEventListener(BILLING_CAP_EVENT, onCap);
    window.addEventListener(BILLING_REFRESH_EVENT, onRefresh);
    return () => {
      window.removeEventListener(BILLING_CAP_EVENT, onCap);
      window.removeEventListener(BILLING_REFRESH_EVENT, onRefresh);
    };
  }, [refresh, snapshot?.plan]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  if (!checked || signedOut) return null;

  const plan = snapshot?.plan ?? null;
  const paid = paidPlanOf(snapshot);
  const exhaustedFree = plan === "free" && typeof snapshot?.remaining === "number" && snapshot.remaining <= 0;
  const statusWarning =
    paid && snapshot && (snapshot.status === "past_due" || snapshot.status === "paused" || snapshot.status === "on_hold" || snapshot.status === "cancelled");

  if (!snapshot && returnState === "idle") return null;

  return (
    <div className="billing-island" data-testid="billing-status">
      {successPlan && !stripDismissed ? (
        <CheckoutSuccessStrip plan={successPlan} onDismiss={() => setStripDismissed(true)} />
      ) : null}

      {returnState === "confirming" ? (
        <p className="billing-notice" role="status" data-testid="billing-confirming">
          Confirming your payment with the payment provider…
        </p>
      ) : null}

      {returnState === "unconfirmed" && !noticeDismissed ? (
        <aside className="billing-notice billing-notice--row" role="status" data-testid="billing-unconfirmed">
          <span>
            We haven’t received the payment confirmation yet. If you completed checkout, your plan
            will appear here within a minute — refresh shortly.
          </span>
          <button
            type="button"
            className="billing-banner__dismiss"
            onClick={() => setNoticeDismissed(true)}
          >
            Dismiss
          </button>
        </aside>
      ) : null}

      {statusWarning && snapshot ? (
        <aside
          className="billing-banner billing-banner--warn"
          role="status"
          data-testid="billing-status-warning"
        >
          <p className="billing-banner__text">
            <strong>
              {snapshot.status === "cancelled" ? "Subscription cancelled." : "Payment needs attention."}
            </strong>{" "}
            Your {plan === "studio" ? "Studio" : "Maker"} plan stays active
            {snapshot.periodEnd ? ` through ${snapshot.periodEnd.slice(0, 10)}` : " for a short grace window"}.
            Update payment or view invoices in{" "}
            <Link href="/pricing" className="billing-banner__link">
              billing
            </Link>
            .
          </p>
        </aside>
      ) : null}

      {exhaustedFree && !bannerDismissed ? (
        <FreeCapBanner onDismiss={() => setBannerDismissed(true)} />
      ) : null}

      <FreeCapReachedModal
        open={modalOpen}
        variant={capDetail?.code === "quota_exceeded" || (capDetail?.plan && capDetail.plan !== "free") ? "quota" : "free"}
        planName={
          (capDetail?.plan ?? plan) === "studio"
            ? "Studio"
            : (capDetail?.plan ?? plan) === "maker"
              ? "Maker"
              : "Free"
        }
        onClose={() => {
          setModalOpen(false);
          void refresh();
        }}
        onNeedSignIn={() => setSignInOpen(true)}
        onWired={() => {
          void refresh();
        }}
      />
      {signInOpen ? (
        <AccountDialog
          onClose={() => setSignInOpen(false)}
          onSignedIn={() => {
            setSignInOpen(false);
            void refresh();
          }}
        />
      ) : null}
    </div>
  );
}
