import { handlePortalPost } from "@/lib/billing/portal-handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/billing/portal → `{ url }` hosted customer portal session. */
export function POST(request: Request) {
  return handlePortalPost(request);
}
