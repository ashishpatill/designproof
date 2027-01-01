"use client";

/**
 * Client-side billing signals. Hosted generation routes answer 429 with a
 * machine-readable `code`; the UI listens for `designproof:billing:cap-reached`
 * and the billing status island opens the upgrade modal (Free) or refreshes
 * the usage meter (paid). Never carries payment state as truth — the
 * entitlement snapshot from GET /api/billing/checkout is always authoritative.
 */

export const BILLING_CAP_EVENT = "designproof:billing:cap-reached";
export const BILLING_REFRESH_EVENT = "designproof:billing:refresh";

export interface BillingSnapshot {
  ok: true;
  plan: "free" | "maker" | "studio";
  status: string;
  cycle: "monthly" | "yearly" | null;
  periodEnd: string | null;
  hasBillingAccount: boolean;
  usedToday: number;
  dailyCap: number;
  ipDailyCap: number;
  remaining: number;
  windowStart: string;
  resetAt: string;
}

export interface BillingCapDetail {
  code: string;
  plan?: string;
  resetAt?: string;
  retryAfter?: number;
  message?: string;
}

export type BillingErrorBody = {
  code?: unknown;
  error?: unknown;
  plan?: unknown;
  resetAt?: unknown;
  retryAfter?: unknown;
} | null;

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.dispatchEvent === "function";
}

/**
 * Inspect a failed hosted-generation response. Dispatches the cap-reached
 * event for quota denials (Free daily cap or paid quota) and returns the
 * machine code so callers can shape their own error copy.
 */
export function reportBillingError(status: number, body: BillingErrorBody): string | null {
  const code = typeof body?.code === "string" ? body.code : null;
  if (!code) return null;
  if (status === 429 && (code === "free_cap_reached" || code === "quota_exceeded")) {
    if (isBrowser()) {
      const detail: BillingCapDetail = {
        code,
        plan: typeof body?.plan === "string" ? body.plan : undefined,
        resetAt: typeof body?.resetAt === "string" ? body.resetAt : undefined,
        retryAfter: typeof body?.retryAfter === "number" ? body.retryAfter : undefined,
        message: typeof body?.error === "string" ? body.error : undefined,
      };
      window.dispatchEvent(new CustomEvent<BillingCapDetail>(BILLING_CAP_EVENT, { detail }));
    }
  }
  return code;
}

export function dispatchBillingRefresh(): void {
  if (isBrowser()) window.dispatchEvent(new Event(BILLING_REFRESH_EVENT));
}

/** Fetch the authoritative entitlement + usage snapshot. Null on 401/unavailable. */
export async function fetchBillingSnapshot(
  signal?: AbortSignal,
): Promise<BillingSnapshot | null> {
  try {
    const res = await fetch("/api/billing/checkout", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });
    if (!res.ok) {
      // Drain the error body so the connection is released instead of left
      // pending (keeps the page network-quiet for QA tooling and browsers).
      await res.text().catch(() => "");
      return null;
    }
    const body = (await res.json().catch(() => null)) as BillingSnapshot | null;
    if (!body?.ok || !body.plan) return null;
    return body;
  } catch {
    return null;
  }
}

/** Friendly copy for a checkout/session failure body, never inventing success. */
export function checkoutFailureMessage(status: number, body: BillingErrorBody): string {
  const code = typeof body?.code === "string" ? body.code : "";
  switch (code) {
    case "billing_not_configured":
    case "billing_provider_unsupported":
      return "Checkout is not configured in this environment yet. No payment was taken.";
    case "billing_provider_unreachable":
    case "checkout_provider_error":
    case "checkout_provider_unreachable":
    case "portal_provider_error":
    case "portal_provider_unreachable":
      return "The payment provider could not start the session. Nothing was charged — try again in a moment.";
    case "forbidden_origin":
      return "Checkout was blocked for security (cross-site request). Reload the page and try again.";
    case "auth_required":
      return "Sign in to continue.";
    case "no_billing_account":
      return "No paid subscription is linked to this account yet.";
    default:
      if (typeof body?.error === "string" && body.error.trim()) return body.error;
      return `Checkout could not start (HTTP ${status}).`;
  }
}
