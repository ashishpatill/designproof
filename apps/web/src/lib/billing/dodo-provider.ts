/**
 * Dodo Payments adapter implementing BillingProvider. All Dodo-specific HTTP
 * and payload details stay in this file plus `lib/dodo.ts`; no other layer
 * knows Dodo exists.
 */
import {
  billingMode,
  dodoApiBaseUrl,
  dodoApiKey,
  dodoWebhookSecret,
  parseDodoEvent,
  verifyDodoSignature,
} from "@/lib/dodo";
import type {
  BillingProvider,
  CheckoutSessionInput,
  PortalSessionInput,
  ProviderCheckoutResult,
  ProviderPortalResult,
} from "./provider";

function sanitize(message: string): string {
  return message.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "postgresql://***").slice(0, 200);
}

function statusFor(status: number): number {
  if (status === 422 || status === 400) return 502;
  return 502;
}

export const dodoProvider: BillingProvider = {
  id: "dodo",

  checkoutConfigured(env = process.env) {
    return Boolean(dodoApiKey(env));
  },

  webhookSecret(env = process.env) {
    return dodoWebhookSecret(env);
  },

  webhookSecretHint:
    "set DODO_DESIGNPROOF_TEST_WEBHOOK_SECRET or DODO_DESIGNPROOF_LIVE_WEBHOOK_SECRET (ask GTM)",

  async createCheckout(input: CheckoutSessionInput): Promise<ProviderCheckoutResult> {
    const env = input.env ?? process.env;
    const apiKey = dodoApiKey(env);
    if (!apiKey) {
      return {
        ok: false,
        status: 503,
        code: "billing_not_configured",
        message: `billing_not_configured: set DODO_DESIGNPROOF_${billingMode(env) === "live" ? "LIVE" : "TEST"}_API_KEY`,
      };
    }
    const fetchImpl = input.fetchImpl ?? fetch;
    const headers: Record<string, string> = {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    };
    if (input.idempotencyKey) headers["Idempotency-Key"] = input.idempotencyKey;
    try {
      const res = await fetchImpl(`${dodoApiBaseUrl(env)}/checkouts`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          product_cart: [{ product_id: input.productId, quantity: 1 }],
          ...(input.email
            ? {
                customer: {
                  email: input.email,
                  ...(input.name ? { name: input.name } : {}),
                },
              }
            : {}),
          return_url: input.returnUrl,
          metadata: { user_id: input.userId },
        }),
      });
      const payload = (await res.json().catch(() => null)) as
        | { checkout_url?: string; url?: string }
        | null;
      const url = payload?.checkout_url || payload?.url;
      if (!res.ok || typeof url !== "string" || !url) {
        return {
          ok: false,
          status: statusFor(res.status),
          code: "checkout_provider_error",
          message: `checkout_provider_error: provider rejected the checkout (HTTP ${res.status})`,
        };
      }
      return { ok: true, url };
    } catch (error) {
      return {
        ok: false,
        status: 502,
        code: "checkout_provider_unreachable",
        message: `checkout_provider_unreachable: ${sanitize(
          error instanceof Error ? error.message : "network error",
        )}`,
      };
    }
  },

  async createPortalSession(input: PortalSessionInput): Promise<ProviderPortalResult> {
    const env = input.env ?? process.env;
    const apiKey = dodoApiKey(env);
    if (!apiKey) {
      return {
        ok: false,
        status: 503,
        code: "billing_not_configured",
        message: `billing_not_configured: set DODO_DESIGNPROOF_${billingMode(env) === "live" ? "LIVE" : "TEST"}_API_KEY`,
      };
    }
    const fetchImpl = input.fetchImpl ?? fetch;
    try {
      const res = await fetchImpl(
        `${dodoApiBaseUrl(env)}/customers/${encodeURIComponent(input.customerId)}/customer-portal/session`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${apiKey}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ return_url: input.returnUrl }),
        },
      );
      const payload = (await res.json().catch(() => null)) as { link?: string } | null;
      if (!res.ok || typeof payload?.link !== "string" || !payload.link) {
        return {
          ok: false,
          status: 502,
          code: "portal_provider_error",
          message: `portal_provider_error: provider rejected the portal request (HTTP ${res.status})`,
        };
      }
      return { ok: true, url: payload.link };
    } catch (error) {
      return {
        ok: false,
        status: 502,
        code: "portal_provider_unreachable",
        message: `portal_provider_unreachable: ${sanitize(
          error instanceof Error ? error.message : "network error",
        )}`,
      };
    }
  },

  verifyWebhook(rawBody, headers, secret, now) {
    return verifyDodoSignature(rawBody, headers, secret, now !== undefined ? { now } : {});
  },

  parseEvent(payload, opts) {
    return parseDodoEvent(payload, opts);
  },
};
