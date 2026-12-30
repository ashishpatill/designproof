import { handleCheckoutGet, handleCheckoutPost } from "@/lib/billing/checkout-handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/billing/checkout — Dodo-native `{ productId }` (or legacy
 * `{ plan, cycle }`) → `{ url }` hosted checkout. Signed-in, same-origin.
 * GET  /api/billing/checkout — authoritative entitlement + usage snapshot.
 */
export function POST(request: Request) {
  return handleCheckoutPost(request);
}

export function GET(request: Request) {
  return handleCheckoutGet(request);
}
