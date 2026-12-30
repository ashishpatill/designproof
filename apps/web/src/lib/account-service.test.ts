import { describe, expect, it, vi } from "vitest";
import {
  defaultAccountDeps,
  handleAccountDelete,
  handleAccountGet,
  handleAccountPatch,
  hasForeignOrigin,
  isSameOriginMutation,
  originAllowedForRequest,
  requestOrigins,
  type AccountServiceDeps,
} from "@/lib/account-service";
import type { HostedSession, NeonAuthServerConfig } from "@/lib/neon-auth";

const SITE = "https://designproof.site";
const CONFIG: NeonAuthServerConfig = {
  baseUrl: "https://auth.example.test",
  cookies: { secret: "s".repeat(32), sameSite: "lax" },
};
const SESSION: HostedSession = { userId: "user_1", email: "ada@example.com", name: "Ada Lovelace" };

interface MockOptions {
  session?: HostedSession | null;
  plan?: "free" | "maker" | "studio" | null;
  planThrows?: boolean;
  config?: NeonAuthServerConfig | null;
  upstream?: () => Promise<Response>;
  getSession?: (request: Request) => Promise<HostedSession | null>;
}

function makeDeps(options: MockOptions = {}) {
  const fetchImpl = vi.fn(
    options.upstream ?? (async () => Response.json({ ok: true })),
  );
  const deps: AccountServiceDeps = {
    getSession: vi.fn(options.getSession ?? (async () => ("session" in options ? options.session ?? null : SESSION))),
    resolvePlan: vi.fn(async () => {
      if (options.planThrows) throw new Error("db down");
      return "plan" in options ? options.plan ?? null : "free";
    }),
    fetchImpl: fetchImpl as unknown as typeof fetch,
    neonAuthConfig: vi.fn(() => ("config" in options ? options.config ?? null : CONFIG)),
  };
  return { deps, fetchImpl };
}

function jsonRequest(
  url: string,
  method: string,
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request(url, {
    method,
    headers: {
      origin: SITE,
      "content-type": "application/json",
      cookie: "session=abc",
      ...headers,
    },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("origin helpers", () => {
  it("recognizes direct and proxied origins", () => {
    const proxied = new Request("http://localhost:3000/api/account", {
      headers: {
        host: "localhost:3000",
        "x-forwarded-host": "designproof.site",
        "x-forwarded-proto": "https,http",
      },
    });
    const origins = requestOrigins(proxied);
    expect(origins).toContain(SITE);
    expect(origins).toContain("http://localhost:3000");
    expect(originAllowedForRequest(SITE, proxied)).toBe(true);
    expect(originAllowedForRequest("https://evil.example", proxied)).toBe(false);
    expect(originAllowedForRequest("null", proxied)).toBe(false);
    expect(originAllowedForRequest("https://designproof.site.evil", proxied)).toBe(false);
  });

  it("ignores malformed host headers", () => {
    const request = new Request("https://designproof.site/api/account", {
      headers: { "x-forwarded-host": "evil.example/path", host: "bad host" },
    });
    expect(requestOrigins(request)).toEqual([SITE]);
  });

  it("requires an origin for account mutations but not for auth GETs", () => {
    const noOrigin = new Request(`${SITE}/api/account`, { method: "PATCH" });
    expect(isSameOriginMutation(noOrigin)).toBe(false);
    expect(hasForeignOrigin(noOrigin)).toBe(false);
    const evil = new Request(`${SITE}/api/account`, { method: "PATCH", headers: { origin: "https://evil.example" } });
    expect(isSameOriginMutation(evil)).toBe(false);
    expect(hasForeignOrigin(evil)).toBe(true);
    const good = new Request(`${SITE}/api/account`, { method: "PATCH", headers: { origin: SITE } });
    expect(isSameOriginMutation(good)).toBe(true);
    expect(hasForeignOrigin(good)).toBe(false);
  });
});

describe("GET /api/account", () => {
  it("answers 401 honestly without a session and sets no-store", async () => {
    const { deps } = makeDeps({ session: null });
    const response = await handleAccountGet(new Request(`${SITE}/api/account`), deps);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ signedIn: false, error: "unauthenticated" });
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("vary")).toContain("Cookie");
    expect(deps.resolvePlan).not.toHaveBeenCalled();
  });

  it("returns the authoritative plan and own user fields", async () => {
    const { deps } = makeDeps({ plan: "maker" });
    const response = await handleAccountGet(new Request(`${SITE}/api/account`), deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      signedIn: true,
      plan: "maker",
      user: { email: "ada@example.com", name: "Ada Lovelace" },
    });
  });

  it("never reports Free when plan lookup fails", async () => {
    for (const options of [{ plan: null }, { planThrows: true }] as MockOptions[]) {
      const { deps } = makeDeps(options);
      const response = await handleAccountGet(new Request(`${SITE}/api/account`), deps);
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ signedIn: true, plan: null, error: "plan_unavailable" });
    }
  });

  it("provides defaults for the route handler", () => {
    expect(typeof defaultAccountDeps().getSession).toBe("function");
  });
});

describe("PATCH /api/account", () => {
  it("rejects cross-origin and origin-less requests before touching auth", async () => {
    const { deps } = makeDeps();
    const noOrigin = new Request(`${SITE}/api/account`, { method: "PATCH", body: "{}" });
    expect((await handleAccountPatch(noOrigin, deps)).status).toBe(403);
    const foreign = jsonRequest(`${SITE}/api/account`, "PATCH", { name: "Ada" }, { origin: "https://evil.example" });
    expect((await handleAccountPatch(foreign, deps)).status).toBe(403);
    expect(deps.getSession).not.toHaveBeenCalled();
  });

  it("requires a session", async () => {
    const { deps } = makeDeps({ session: null });
    const response = await handleAccountPatch(jsonRequest(`${SITE}/api/account`, "PATCH", { name: "Ada" }), deps);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ ok: false, error: "unauthenticated" });
  });

  it("requires JSON content type and small valid JSON objects", async () => {
    const { deps } = makeDeps();
    const form = new Request(`${SITE}/api/account`, {
      method: "PATCH",
      headers: { origin: SITE, "content-type": "application/x-www-form-urlencoded", cookie: "s=1" },
      body: "name=Ada",
    });
    expect((await handleAccountPatch(form, deps)).status).toBe(415);

    const badJson = jsonRequest(`${SITE}/api/account`, "PATCH", "{oops");
    expect((await handleAccountPatch(badJson, deps)).status).toBe(400);

    const array = jsonRequest(`${SITE}/api/account`, "PATCH", [1, 2]);
    expect((await handleAccountPatch(array, deps)).status).toBe(400);

    const huge = jsonRequest(`${SITE}/api/account`, "PATCH", { name: "a".repeat(5000) });
    expect((await handleAccountPatch(huge, deps)).status).toBe(413);
    expect(deps.fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects unknown fields and invalid names with field errors", async () => {
    const { deps } = makeDeps();
    const unknown = jsonRequest(`${SITE}/api/account`, "PATCH", { name: "Ada", email: "evil@example.com" });
    const unknownRes = await handleAccountPatch(unknown, deps);
    expect(unknownRes.status).toBe(400);
    expect(await unknownRes.json()).toMatchObject({ error: "unsupported_fields" });

    for (const body of [{}, { name: "" }, { name: "   " }, { name: "a".repeat(81) }, { name: "Ada\u0007" }]) {
      const response = await handleAccountPatch(jsonRequest(`${SITE}/api/account`, "PATCH", body), deps);
      expect(response.status).toBe(400);
      const data = await response.json();
      expect(data).toMatchObject({ ok: false, error: "invalid_name" });
      expect(data.fieldErrors.name).toBeTruthy();
    }
    expect(deps.fetchImpl).not.toHaveBeenCalled();
  });

  it("calls Neon Auth update-user with cookie/origin and returns trimmed name", async () => {
    const { deps, fetchImpl } = makeDeps({
      upstream: async () =>
        Response.json({ ok: true }, { headers: { "set-cookie": "session=refreshed; Path=/; HttpOnly; Secure" } }),
    });
    const request = jsonRequest(`${SITE}/api/account`, "PATCH", { name: "  Ada Byron  " });
    const response = await handleAccountPatch(request, deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, user: { name: "Ada Byron", email: "ada@example.com" } });
    expect(response.headers.get("set-cookie")).toContain("session=refreshed");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://auth.example.test/update-user");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.cookie).toBe("session=abc");
    expect(headers.origin).toBe(SITE);
    expect(headers["content-type"]).toBe("application/json");
    expect(headers["x-neon-auth-proxy"]).toBe("nextjs");
    expect(JSON.parse(String(init.body))).toEqual({ name: "Ada Byron" });
  });

  it("maps upstream failures without leaking provider messages", async () => {
    const leaked = "provider-internal-stack-detail";
    const cases: Array<{ upstream: Response; status: number; error: string }> = [
      { upstream: Response.json({ message: leaked }, { status: 401 }), status: 401, error: "unauthenticated" },
      { upstream: Response.json({ message: leaked }, { status: 429 }), status: 429, error: "rate_limited" },
      { upstream: Response.json({ message: leaked }, { status: 500 }), status: 503, error: "account_update_failed" },
      { upstream: Response.json({ code: "INVALID_EMAIL", message: leaked }, { status: 400 }), status: 400, error: "account_update_failed" },
    ];
    for (const entry of cases) {
      const { deps } = makeDeps({ upstream: async () => entry.upstream });
      const response = await handleAccountPatch(jsonRequest(`${SITE}/api/account`, "PATCH", { name: "Ada" }), deps);
      expect(response.status).toBe(entry.status);
      const body = await response.json();
      expect(body.error).toBe(entry.error);
      expect(JSON.stringify(body)).not.toContain(leaked);
    }
  });

  it("returns 503 when auth config is missing or upstream is unreachable", async () => {
    const noConfig = makeDeps({ config: null });
    expect((await handleAccountPatch(jsonRequest(`${SITE}/api/account`, "PATCH", { name: "Ada" }), noConfig.deps)).status).toBe(503);

    const down = makeDeps({
      upstream: async () => {
        throw new TypeError("fetch failed");
      },
    });
    const response = await handleAccountPatch(jsonRequest(`${SITE}/api/account`, "PATCH", { name: "Ada" }), down.deps);
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ ok: false, error: "account_service_unavailable" });
  });
});

describe("DELETE /api/account", () => {
  it("requires same-origin, session, JSON and exact confirmation + password", async () => {
    const { deps } = makeDeps();
    const foreign = jsonRequest(`${SITE}/api/account`, "DELETE", { confirm: "DELETE", password: "Password123" }, { origin: "https://evil.example" });
    expect((await handleAccountDelete(foreign, deps)).status).toBe(403);

    const noSession = makeDeps({ session: null });
    expect((await handleAccountDelete(jsonRequest(`${SITE}/api/account`, "DELETE", { confirm: "DELETE", password: "Password123" }), noSession.deps)).status).toBe(401);

    const wrongType = new Request(`${SITE}/api/account`, {
      method: "DELETE",
      headers: { origin: SITE, "content-type": "text/plain", cookie: "s=1" },
      body: "DELETE",
    });
    expect((await handleAccountDelete(wrongType, deps)).status).toBe(415);

    for (const [body, error] of [
      [{ confirm: "delete", password: "Password123" }, "confirmation_required"],
      [{ password: "Password123" }, "confirmation_required"],
      [{ confirm: "DELETE" }, "password_required"],
      [{ confirm: "DELETE", password: "" }, "password_required"],
      [{ confirm: "DELETE", password: "x".repeat(129) }, "invalid_password"],
      [{ confirm: "DELETE", password: "Password123", extra: true }, "unsupported_fields"],
    ] as Array<[Record<string, unknown>, string]>) {
      const response = await handleAccountDelete(jsonRequest(`${SITE}/api/account`, "DELETE", body), deps);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ ok: false, error });
    }
    expect(deps.fetchImpl).not.toHaveBeenCalled();
  });

  it("deletes via Neon Auth and forwards the cookie-clearing headers", async () => {
    const { deps, fetchImpl } = makeDeps({
      upstream: async () =>
        Response.json(
          { success: true },
          {
            headers: [
              ["set-cookie", "session=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax"],
              ["set-cookie", "session_data=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax"],
            ],
          },
        ),
    });
    const response = await handleAccountDelete(
      jsonRequest(`${SITE}/api/account`, "DELETE", { confirm: "DELETE", password: "Password123" }),
      deps,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, deleted: true });
    expect(response.headers.get("cache-control")).toContain("no-store");
    const cookies = response.headers.getSetCookie?.() ?? [];
    expect(cookies.length).toBe(4);
    expect(cookies.some((cookie) => cookie.startsWith("__Secure-neon-auth.session_token=;"))).toBe(true);
    expect(cookies.some((cookie) => cookie.startsWith("__Secure-neon-auth.local.session_data=;"))).toBe(true);
    expect(cookies.every((cookie) => cookie.includes("Max-Age=0"))).toBe(true);
    expect(cookies.every((cookie) => cookie.includes("HttpOnly") && cookie.includes("Secure") && cookie.includes("SameSite=Lax"))).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://auth.example.test/delete-user");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ password: "Password123" });
    expect((init.headers as Record<string, string>).cookie).toBe("session=abc");
    expect((init.headers as Record<string, string>).origin).toBe(SITE);
  });

  it("maps upstream deletion failures honestly", async () => {
    const cases: Array<{ upstream: Response; status: number; error: string }> = [
      { upstream: Response.json({ code: "INVALID_PASSWORD" }, { status: 400 }), status: 400, error: "invalid_password" },
      { upstream: Response.json({ code: "SESSION_EXPIRED" }, { status: 400 }), status: 401, error: "unauthenticated" },
      { upstream: Response.json({ code: "CREDENTIAL_ACCOUNT_NOT_FOUND" }, { status: 400 }), status: 400, error: "password_unavailable" },
      { upstream: Response.json({ message: "disabled" }, { status: 404 }), status: 503, error: "delete_unavailable" },
      { upstream: Response.json({}, { status: 401 }), status: 401, error: "unauthenticated" },
      { upstream: Response.json({}, { status: 429 }), status: 429, error: "rate_limited" },
      { upstream: Response.json({ message: "secret boom" }, { status: 500 }), status: 503, error: "delete_failed" },
    ];
    for (const entry of cases) {
      const { deps } = makeDeps({ upstream: async () => entry.upstream });
      const response = await handleAccountDelete(
        jsonRequest(`${SITE}/api/account`, "DELETE", { confirm: "DELETE", password: "Password123" }),
        deps,
      );
      expect(response.status).toBe(entry.status);
      const body = await response.json();
      expect(body.error).toBe(entry.error);
      expect(JSON.stringify(body)).not.toContain("secret boom");
    }
  });

  it("returns 503 when auth config is missing or upstream is unreachable", async () => {
    const noConfig = makeDeps({ config: null });
    expect(
      (
        await handleAccountDelete(
          jsonRequest(`${SITE}/api/account`, "DELETE", { confirm: "DELETE", password: "Password123" }),
          noConfig.deps,
        )
      ).status,
    ).toBe(503);

    const down = makeDeps({
      upstream: async () => {
        throw new Error("socket hang up");
      },
    });
    const response = await handleAccountDelete(
      jsonRequest(`${SITE}/api/account`, "DELETE", { confirm: "DELETE", password: "Password123" }),
      down.deps,
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ ok: false, error: "account_service_unavailable" });
  });
});
