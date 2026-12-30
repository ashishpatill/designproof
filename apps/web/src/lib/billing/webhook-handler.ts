/**
 * Billing webhook handler (provider-neutral).
 *
 * Pipeline: configured secret → raw-body timing-safe signature verification →
 * JSON parse → canonical event → safe ignore/422 → event-id dedupe → monotonic
 * state machine → entitlement persist. Retries after a failed persist forget
 * the event id so the provider's next retry can apply it.
 */
import { NextResponse } from "next/server";
import {
  forgetBillingEvent,
  getEntitlementExecutor,
  readEntitlementRow,
  recordBillingEvent,
  saveEntitlementState,
  type SqlExecutor,
} from "@/lib/entitlements";
import {
  applyBillingEvent,
  type EntitlementState,
} from "@/lib/billing/entitlement-state";
import { getBillingProvider, type BillingProvider } from "@/lib/billing/provider";

export interface WebhookHandlerDeps {
  provider?: BillingProvider | null;
  executor?: SqlExecutor | null;
  getExecutor?: () => SqlExecutor | null;
  secret?: string;
  now?: () => number;
  env?: Record<string, string | undefined>;
}

function sanitize(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "postgresql://***").slice(0, 200);
}

function headerTimestampMs(value: string | null): number | undefined {
  if (!value) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) return undefined;
  return Math.abs(n) > 1e12 ? n : n * 1000;
}

export async function handleBillingWebhook(
  request: Request,
  deps: WebhookHandlerDeps = {},
): Promise<NextResponse> {
  const env = deps.env ?? process.env;
  const provider = deps.provider !== undefined ? deps.provider : getBillingProvider(env);
  if (!provider) {
    return NextResponse.json(
      { ok: false, reason: "billing_provider_unsupported: set BILLING_PROVIDER to a supported provider" },
      { status: 503 },
    );
  }
  const secret = deps.secret ?? provider.webhookSecret(env);
  if (!secret) {
    return NextResponse.json(
      {
        ok: false,
        reason: `webhook_secret_not_configured: ${provider.webhookSecretHint}`,
      },
      { status: 503 },
    );
  }

  const rawBody = await request.text();
  const headers = {
    webhookId: request.headers.get("webhook-id"),
    webhookTimestamp: request.headers.get("webhook-timestamp"),
    webhookSignature: request.headers.get("webhook-signature"),
  };
  const nowMs = deps.now ? deps.now() : Date.now();
  if (!provider.verifyWebhook(rawBody, headers, secret, nowMs)) {
    return NextResponse.json({ ok: false, reason: "invalid webhook signature" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ ok: false, reason: "invalid JSON body" }, { status: 400 });
  }

  const event = provider.parseEvent(payload, {
    occurredAt: headerTimestampMs(headers.webhookTimestamp),
    env,
  });
  if (!event.eventId && headers.webhookId) event.eventId = headers.webhookId.trim();

  if (event.kind === "ignored") {
    return NextResponse.json({
      ok: true,
      applied: false,
      reason: "event not mapped to entitlement",
    });
  }

  if (!event.userId) {
    return NextResponse.json(
      {
        ok: false,
        reason:
          "missing user_id: checkout must carry metadata.user_id so the entitlement attaches to a Neon Auth user",
      },
      { status: 422 },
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
      { ok: false, reason: "entitlements_unavailable: set DATABASE_URL (Neon)" },
      { status: 503 },
    );
  }

  const eventId = event.eventId || `${provider.id}:${event.rawType}:${event.userId}:${nowMs}`;
  const userId = event.userId;

  let recorded = false;
  try {
    recorded = await recordBillingEvent(executor, {
      eventId,
      provider: provider.id,
      type: event.rawType,
      userId,
      outcome: "received",
    });
  } catch {
    // Dedupe storage is unavailable — the state machine below is still
    // monotonic and idempotent for identical payloads, so fail soft.
    recorded = true;
  }
  if (!recorded) {
    return NextResponse.json({ ok: true, applied: false, duplicate: true, eventId });
  }

  try {
    const row = await readEntitlementRow(executor, userId);
    const current: EntitlementState = {
      plan: row.plan,
      status: row.status,
      cycle: row.cycle ?? null,
      periodEnd: row.periodEnd ?? null,
      subscriptionId: row.subscriptionId ?? null,
      customerId: row.customerId ?? null,
      lastEventAt: row.lastEventAt ?? null,
    };
    const decided = applyBillingEvent(current, event, new Date(nowMs));
    if (decided.outcome === "stale") {
      return NextResponse.json({
        ok: true,
        applied: false,
        stale: true,
        reason: "ignored out-of-order event older than the current entitlement state",
      });
    }
    if (decided.outcome === "no_change") {
      return NextResponse.json({ ok: true, applied: false, reason: "no entitlement change" });
    }
    const saved = await saveEntitlementState(
      executor,
      userId,
      {
        plan: decided.state.plan,
        status: decided.state.status ?? "active",
        cycle: decided.state.cycle ?? null,
        periodEnd: decided.state.periodEnd ?? null,
        subscriptionId: decided.state.subscriptionId ?? null,
        customerId: decided.state.customerId ?? null,
        lastEventAt: decided.state.lastEventAt ?? null,
      },
      provider.id,
    );
    return NextResponse.json({ ok: true, applied: true, entitlement: saved });
  } catch (error) {
    try {
      if (recorded) await forgetBillingEvent(executor, eventId);
    } catch {
      /* best effort — retry will hit dedupe or reapply idempotently */
    }
    return NextResponse.json({ ok: false, reason: sanitize(error) }, { status: 500 });
  }
}
