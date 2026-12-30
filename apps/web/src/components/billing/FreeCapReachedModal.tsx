"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { X } from "lucide-react";
import {
  FREE_CAPS,
  PLAN_CTA_LABELS,
  productIdFor,
  type Cadence,
} from "@/lib/billing/plans";
import { startCheckout } from "@/lib/billing/start-checkout";
import "./billing.css";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Cap-reached modal.
 *
 * `variant="free"` (default) is the Free exhausted prompt: upgrade CTAs start
 * checkout via startCheckout(); "Compare plans" routes to /pricing; "Not now"
 * dismisses. `variant="quota"` is shown to a paid user who hit their plan's
 * daily pool — it never pretends they are on Free.
 *
 * Accessibility: focus moves into the dialog on open, Tab is trapped, Escape
 * and backdrop close, and focus returns to the opener. When checkout replies
 * 401 the modal asks the host to open sign-in via `onNeedSignIn`.
 */
export function FreeCapReachedModal({
  open,
  onClose,
  cadence = "monthly",
  onWired,
  onNeedSignIn,
  variant = "free",
  planName,
}: {
  open: boolean;
  onClose: () => void;
  /** Checkout cadence to use for the upgrade CTAs. */
  cadence?: Cadence;
  /** Called after a checkout attempt resolves (ok or not) — host refresh hook. */
  onWired?: () => void;
  /** Host opens the sign-in dialog when checkout says auth is required. */
  onNeedSignIn?: () => void;
  /** "free" (Free cap) or "quota" (paid plan daily cap). */
  variant?: "free" | "quota";
  /** Display name for the paid plan when variant="quota". */
  planName?: string;
}) {
  const [busy, setBusy] = useState<"maker" | "studio" | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const focusIn = useCallback(() => {
    const node = dialogRef.current;
    if (!node) return;
    const first = node.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? node).focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timer = window.setTimeout(focusIn, 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const node = dialogRef.current;
      if (!node) return;
      const items = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (!items.length) {
        e.preventDefault();
        node.focus();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || active === node) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey, true);
      if (opener && document.contains(opener)) {
        window.setTimeout(() => opener.focus(), 0);
      }
    };
  }, [open, focusIn]);

  useEffect(() => {
    if (open) setStatus(null);
  }, [open]);

  if (!open) return null;

  const upgrade = (plan: "maker" | "studio") => {
    const productId = productIdFor(plan, cadence);
    if (!productId) {
      setStatus("That plan isn’t available for purchase right now. See the pricing page for details.");
      return;
    }
    setStatus(null);
    setBusy(plan);
    startTransition(async () => {
      const result = await startCheckout(productId);
      if (!result.ok) {
        if (result.needsSignIn) {
          setBusy(null);
          onClose();
          onNeedSignIn?.();
          onWired?.();
          return;
        }
        setStatus(result.message);
      }
      setBusy(null);
      onWired?.();
    });
  };

  const isFree = variant === "free";
  const title = isFree ? "Free daily cap reached" : `${planName ?? "Plan"} daily cap reached`;
  const titleId = "free-cap-modal-title";
  const bodyId = "free-cap-modal-body";
  const showMakerCta = isFree;
  const showStudioCta = isFree || planName === "Maker";

  return (
    <div
      className="billing-modal-backdrop"
      role="presentation"
      onClick={onClose}
      data-testid="free-cap-modal"
    >
      <div
        ref={dialogRef}
        className="billing-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
        data-variant={variant}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="billing-modal__head">
          <h2 id={titleId} className="billing-modal__title">
            {title}
          </h2>
          <button
            type="button"
            className="billing-modal__close"
            aria-label="Close"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p id={bodyId} className="billing-modal__body">
          {isFree ? (
            <>
              You’ve used {FREE_CAPS.generationsPerUserPerDay} hosted flash generations today. Cap
              resets at {FREE_CAPS.resetLabel}. Continue with Maker or Studio for a higher pool and
              stronger models.
            </>
          ) : (
            <>
              You’ve reached your {planName ?? "plan"} daily generation allowance. Your allowance
              resets at {FREE_CAPS.resetLabel}.
              {planName === "Maker"
                ? " Studio raises the daily pool and adds priority."
                : " Full usage details are in Settings."}
            </>
          )}
        </p>
        <div className="billing-modal__actions">
          {showMakerCta ? (
            <button
              type="button"
              className="billing-btn billing-btn--primary"
              data-testid="free-cap-cta-maker"
              disabled={busy !== null}
              onClick={() => upgrade("maker")}
            >
              {busy === "maker" ? "Opening…" : PLAN_CTA_LABELS.maker}
            </button>
          ) : null}
          {showStudioCta ? (
            <button
              type="button"
              className={`billing-btn ${isFree ? "billing-btn--secondary" : "billing-btn--primary"}`}
              data-testid="free-cap-cta-studio"
              disabled={busy !== null}
              onClick={() => upgrade("studio")}
            >
              {busy === "studio" ? "Opening…" : PLAN_CTA_LABELS.studio}
            </button>
          ) : null}
          <Link className="billing-btn billing-btn--ghost" href="/pricing">
            Compare plans
          </Link>
          <button
            type="button"
            className="billing-btn billing-btn--plain"
            onClick={onClose}
            data-testid="free-cap-dismiss"
          >
            Not now
          </button>
        </div>
        {status ? (
          <p className="billing-status" role="status" data-testid="free-cap-status">
            {status}
          </p>
        ) : null}
      </div>
    </div>
  );
}
