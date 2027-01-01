import { describe, expect, it, vi } from "vitest";
import {
  BILLING_CAP_EVENT,
  checkoutFailureMessage,
  fetchBillingSnapshot,
  reportBillingError,
} from "./billing-events";

describe("billing-events", () => {
  it("dispatches cap-reached for free_cap_reached and quota_exceeded", () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal("window", { dispatchEvent });
    try {
      const code = reportBillingError(429, {
        code: "free_cap_reached",
        plan: "free",
        error: "rate_limited",
        resetAt: "2026-12-16T00:00:00.000Z",
      });
      expect(code).toBe("free_cap_reached");
      expect(dispatchEvent).toHaveBeenCalledTimes(1);
      const event = dispatchEvent.mock.calls[0]![0] as CustomEvent;
      expect(event.type).toBe(BILLING_CAP_EVENT);
      expect(event.detail).toMatchObject({ code: "free_cap_reached", plan: "free" });

      reportBillingError(429, { code: "quota_exceeded", plan: "maker" });
      expect(dispatchEvent).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("ignores non-quota errors and missing codes", () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal("window", { dispatchEvent });
    try {
      expect(reportBillingError(429, { code: "concurrency_limited" })).toBe("concurrency_limited");
      expect(reportBillingError(401, { code: "auth_required" })).toBe("auth_required");
      expect(reportBillingError(500, null)).toBeNull();
      expect(dispatchEvent).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("maps failure codes to honest, non-success copy", () => {
    expect(checkoutFailureMessage(503, { code: "billing_not_configured" })).toContain(
      "not configured",
    );
    expect(checkoutFailureMessage(502, { code: "checkout_provider_error" })).toContain(
      "Nothing was charged",
    );
    expect(checkoutFailureMessage(401, { code: "auth_required" })).toBe("Sign in to continue.");
    expect(checkoutFailureMessage(409, { code: "no_billing_account" })).toContain(
      "No paid subscription",
    );
    expect(checkoutFailureMessage(400, { error: "invalid_plan: detail" })).toBe("invalid_plan: detail");
    expect(checkoutFailureMessage(418, {})).toBe("Checkout could not start (HTTP 418).");
  });

  it("drains non-ok snapshot responses and returns null instead of leaking the body", async () => {
    const text = vi.fn().mockResolvedValue('{"error":"auth_required"}');
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 401, text });
    vi.stubGlobal("fetch", fetchMock);
    try {
      await expect(fetchBillingSnapshot()).resolves.toBeNull();
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/billing/checkout",
        expect.objectContaining({ method: "GET", cache: "no-store" }),
      );
      expect(text).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
