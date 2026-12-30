/**
 * Billing portal handler — opens the payment provider's hosted customer
 * portal (manage payment method, invoices, cancel or resume) for the signed-in
 * user's linked provider customer. Never uses a client-supplied customer id
 * or return URL: both come from the entitlement row and request origin.
 */
import { NextResponse } from "next/server";
import {
  getEntitlementExecutor,
  resolveUserPlan,
  type SqlExecutor,
} from "@/lib/entitlements";
import { getSessionFromRequest, type HostedSession } from "@/lib/neon-auth";
import { hasForeignOrigin } from "@/lib/account-service";
import { getBillingProvider, type BillingProvider } from "@/lib/billing/provider";

export interface PortalHandlerDeps {
  getSession?: (request: Request) => Promise<HostedSession | null>;
  executor?: SqlExecutor | null;
  getExecutor?: () => SqlExecutor | null;
  provider?: BillingProvider | null;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

export async function handlePortalPost(
  request: Request,
  deps: PortalHandlerDeps = {},
): Promise<NextResponse> {
  const env = deps.env ?? process.env;
  if (hasForeignOrigin(request)) {
    return NextResponse.json(
      { ok: false, code: "forbidden_origin", error: "forbidden_origin: cross-site portal request rejected" },
      { status: 403 },
    );
  }
  const session = await (deps.getSession ?? getSessionFromRequest)(request);
  if (!session) {
    return NextResponse.json(
      { ok: false, code: "auth_required", error: "auth_required: sign in to manage billing" },
      { status: 401 },
    );
  }
  const executor =
    deps.executor !== undefined
      ? deps.executor
      : deps.getExecutor
        ? deps.getExecutor()
        : getEntitlementExecutor();
  if (!executor) {
    return NextResponse.json(
      {
        ok: false,
        code: "entitlements_unavailable",
        error: "entitlements_unavailable: set DATABASE_URL (Neon)",
      },
      { status: 503 },
    );
  }
  const provider = deps.provider !== undefined ? deps.provider : getBillingProvider(env);
  if (!provider) {
    return NextResponse.json(
      {
        ok: false,
        code: "billing_provider_unsupported",
        error: "billing_provider_unsupported: set BILLING_PROVIDER to a supported provider",
      },
      { status: 503 },
    );
  }

  let customerId: string | null | undefined;
  try {
    const row = await resolveUserPlan(executor, session.userId);
    customerId = row.customerId;
    if (!customerId) {
      return NextResponse.json(
        {
          ok: false,
          code: "no_billing_account",
          error: "no_billing_account: no paid subscription is linked to this account",
        },
        { status: 409 },
      );
    }
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      {
        ok: false,
        code: "entitlement_lookup_failed",
        error: raw.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "postgresql://***").slice(0, 200),
      },
      { status: 500 },
    );
  }

  if (!provider.checkoutConfigured(env)) {
    return NextResponse.json(
      {
        ok: false,
        code: "billing_not_configured",
        error: "billing_not_configured: set the payment provider API key for this environment",
      },
      { status: 503 },
    );
  }

  const origin = new URL(request.url).origin;
  const result = await provider.createPortalSession({
    customerId,
    returnUrl: `${origin}/pricing`,
    env,
    fetchImpl: deps.fetchImpl,
  });
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, code: result.code, error: result.message },
      { status: result.status },
    );
  }
  return NextResponse.json(
    { ok: true, url: result.url },
    { headers: { "Cache-Control": "no-store", Vary: "Cookie" } },
  );
}
