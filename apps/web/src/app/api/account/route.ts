import { NextResponse } from "next/server";
import { getEntitlementExecutor, resolveUserPlan } from "@/lib/entitlements";
import { getSessionFromRequest } from "@/lib/neon-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return NextResponse.json({ signedIn: false }, { status: 401 });

  try {
    const executor = getEntitlementExecutor();
    if (executor) {
      const entitlement = await resolveUserPlan(executor, session.userId);
      return NextResponse.json({ signedIn: true, plan: entitlement.plan });
    }
  } catch {
    // A missing plan must never be displayed as Free for a paid user.
  }
  return NextResponse.json({ signedIn: true, plan: null }, { status: 503 });
}
