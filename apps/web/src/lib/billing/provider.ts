/**
 * Billing provider boundary.
 *
 * Routes and the entitlement/UI layers speak only these types. A payment
 * provider adapter (currently Dodo Payments in `dodo-provider.ts`) translates
 * them to the provider's HTTP/webhook contract, so migrating providers later
 * means writing one adapter — not rewriting checkout, webhooks, entitlements
 * or the paywall UI.
 */
import type { BillingEvent } from "./entitlement-state";
import { dodoProvider } from "./dodo-provider";

export interface CheckoutSessionInput {
  productId: string;
  userId: string;
  email?: string;
  name?: string;
  /** Server-derived absolute URL to return to after checkout. */
  returnUrl: string;
  idempotencyKey?: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

export interface PortalSessionInput {
  customerId: string;
  returnUrl: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

export type ProviderFailure = {
  ok: false;
  /** Recommended upstream HTTP status for our API response. */
  status: number;
  code: string;
  message: string;
};

export type ProviderCheckoutResult = { ok: true; url: string } | ProviderFailure;
export type ProviderPortalResult = { ok: true; url: string } | ProviderFailure;

export interface WebhookCredentials {
  webhookId?: string | null;
  webhookTimestamp?: string | null;
  webhookSignature?: string | null;
}

export interface BillingProvider {
  id: string;
  /** True when the server has the credentials this provider needs. */
  checkoutConfigured(env?: Record<string, string | undefined>): boolean;
  /** Webhook signing secret for the active mode, or undefined when unset. */
  webhookSecret(env?: Record<string, string | undefined>): string | undefined;
  /** Human hint naming the env vars to set (never contains a secret). */
  webhookSecretHint: string;
  createCheckout(input: CheckoutSessionInput): Promise<ProviderCheckoutResult>;
  createPortalSession(input: PortalSessionInput): Promise<ProviderPortalResult>;
  /** Timing-safe signature verification over the exact raw body. */
  verifyWebhook(
    rawBody: string,
    headers: WebhookCredentials,
    secret: string,
    now?: number,
  ): boolean;
  /** Normalize a verified provider payload into a canonical billing event. */
  parseEvent(
    payload: unknown,
    opts?: { occurredAt?: number; env?: Record<string, string | undefined> },
  ): BillingEvent;
}

const PROVIDERS: Record<string, BillingProvider> = {
  dodo: dodoProvider,
};

export function configuredProviderId(
  env: Record<string, string | undefined> = process.env,
): string {
  return (env.BILLING_PROVIDER?.trim() || "dodo").toLowerCase();
}

/** Resolve the configured provider, or null when BILLING_PROVIDER is unknown. */
export function getBillingProvider(
  env: Record<string, string | undefined> = process.env,
): BillingProvider | null {
  return PROVIDERS[configuredProviderId(env)] ?? null;
}
