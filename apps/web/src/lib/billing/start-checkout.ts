/**
 * Checkout client. Thin on purpose: it POSTs `{ productId }` to
 * `/api/billing/checkout` with an Idempotency-Key (so a double-click or retry
 * reuses the same provider session) and either navigates to the returned
 * hosted checkout `{ url }` or surfaces an honest error string in the UI.
 *
 * Contract:
 *   POST /api/billing/checkout  body: { productId: string }
 *   -> 200 { url: string }  redirect to hosted checkout
 *   -> 401 { code: "auth_required" }  caller opens the sign-in dialog
 *   -> 4xx/5xx { code, error }  honest copy shown near the CTA
 */
import { checkoutFailureMessage, type BillingErrorBody } from "./billing-events";

export type CheckoutResult =
  | { ok: true }
  | { ok: false; message: string; needsSignIn?: boolean; code?: string };

function newIdempotencyKey(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `chk_${crypto.randomUUID()}`;
    }
  } catch {
    /* fall through */
  }
  return `chk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export async function startCheckout(productId: string): Promise<CheckoutResult> {
  if (!productId) {
    return { ok: false, message: "No product configured for this tier yet." };
  }
  try {
    const res = await fetch("/api/billing/checkout", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": newIdempotencyKey(),
      },
      body: JSON.stringify({ productId }),
    });
    const body = (await res.json().catch(() => null)) as
      | (BillingErrorBody & { url?: string })
      | null;

    if (res.status === 401) {
      return { ok: false, message: "Sign in to continue.", needsSignIn: true, code: "auth_required" };
    }
    if (!res.ok) {
      const code = typeof body?.code === "string" ? body.code : undefined;
      return { ok: false, message: checkoutFailureMessage(res.status, body), code };
    }
    const url = body?.url;
    if (!url || typeof url !== "string") {
      return { ok: false, message: "Checkout responded without a redirect URL." };
    }
    window.location.assign(url);
    return { ok: true };
  } catch {
    return { ok: false, message: "Checkout request failed — network unreachable. Nothing was charged." };
  }
}

/** Open the provider's customer portal (manage/cancel/invoices). */
export async function openBillingPortal(): Promise<
  { ok: true } | { ok: false; message: string; code?: string; needsSignIn?: boolean }
> {
  try {
    const res = await fetch("/api/billing/portal", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    const body = (await res.json().catch(() => null)) as
      | (BillingErrorBody & { url?: string })
      | null;
    if (res.status === 401) {
      return { ok: false, message: "Sign in to manage billing.", needsSignIn: true, code: "auth_required" };
    }
    if (!res.ok) {
      const code = typeof body?.code === "string" ? body.code : undefined;
      return { ok: false, message: checkoutFailureMessage(res.status, body), code };
    }
    const url = body?.url;
    if (!url || typeof url !== "string") {
      return { ok: false, message: "Billing portal responded without a redirect URL." };
    }
    window.location.assign(url);
    return { ok: true };
  } catch {
    return { ok: false, message: "Billing portal is unreachable right now. Try again in a moment." };
  }
}
