import { handleBillingWebhook } from "@/lib/billing/webhook-handler";

export const runtime = "nodejs";

/**
 * Dodo Payments webhook → user_entitlements.
 * Verification, dedupe, out-of-order protection and subscription-state mapping
 * live in lib/billing/webhook-handler.ts + lib/billing/entitlement-state.ts.
 */
export function POST(request: Request) {
  return handleBillingWebhook(request);
}
