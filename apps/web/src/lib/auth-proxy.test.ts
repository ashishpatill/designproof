import { afterEach, describe, expect, it, vi } from "vitest";
import { handleAuthProxy, type AuthProxyDeps } from "@/lib/auth-proxy";
import type { NeonAuthServerConfig } from "@/lib/neon-auth";

const CONFIG: NeonAuthServerConfig = {
  baseUrl: "https://auth.example.test",
  cookies: { secret: "s".repeat(32), sameSite: "lax" },
};

function makeDeps(overrides: Partial<AuthProxyDeps> = {}): AuthProxyDeps {
  const response = new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { "content-type": "application/json", "set-cookie": "session=; Max-Age=0" },
  });
  const handler = {
    GET: vi.fn(async () => response.clone()),
    POST: vi.fn(async () => response.clone()),
  };
  return {
    config: () => CONFIG,
    createHandler: vi.fn(() => handler),
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("handleAuthProxy", () => {
  it("returns 503 when Neon Auth is not configured", async () => {
    const deps = makeDeps({ config: () => null });
    const response = await handleAuthProxy(new Request("https://designproof.site/api/auth/sign-in/email", { method: "POST" }), ["sign-in", "email"], "POST", deps);
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ ok: false, error: "auth_not_configured" });
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(deps.createHandler).not.toHaveBeenCalled();
  });

  it("returns 200/null session when Neon Auth is not configured", async () => {
    const deps = makeDeps({ config: () => null });
    const response = await handleAuthProxy(
      new Request("https://designproof.site/api/auth/get-session"),
      ["get-session"],
      "GET",
      deps,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toBeNull();
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(deps.createHandler).not.toHaveBeenCalled();
  });

  it("rejects cross-site POST origins before calling the provider", async () => {
    const deps = makeDeps();
    const request = new Request("https://designproof.site/api/auth/sign-in/email", {
      method: "POST",
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      body: "{}",
    });
    const response = await handleAuthProxy(request, ["sign-in", "email"], "POST", deps);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ ok: false, error: "forbidden_origin" });
    expect(deps.createHandler).not.toHaveBeenCalled();
  });

  it("forwards POSTs with matching origin or absent origin (non-browser)", async () => {
    const headerCases: Array<Record<string, string>> = [
      { origin: "https://designproof.site", "content-type": "application/json" },
      { "content-type": "application/json" },
    ];
    for (const headers of headerCases) {
      const deps = makeDeps();
      const request = new Request("https://designproof.site/api/auth/sign-in/email", {
        method: "POST",
        headers,
        body: "{}",
      });
      const response = await handleAuthProxy(request, ["sign-in", "email"], "POST", deps);
      expect(response.status).toBe(200);
      expect(deps.createHandler).toHaveBeenCalledWith(CONFIG);
    }
  });

  it("preserves Set-Cookie and adds no-store headers", async () => {
    const upstream = new Response("upstream-body", {
      status: 200,
      headers: [
        ["content-type", "application/json"],
        ["set-cookie", "a=1; Path=/; HttpOnly; Secure; SameSite=Lax"],
        ["set-cookie", "b=2; Path=/; HttpOnly; Secure; SameSite=Lax"],
        ["vary", "Accept-Encoding"],
      ],
    });
    const deps: AuthProxyDeps = {
      config: () => CONFIG,
      createHandler: () => ({
        GET: async () => upstream,
        POST: async () => upstream,
      }),
    };
    const response = await handleAuthProxy(
      new Request("https://designproof.site/api/auth/sign-out", { method: "POST", headers: { origin: "https://designproof.site" } }),
      ["sign-out"],
      "POST",
      deps,
    );
    expect(await response.text()).toBe("upstream-body");
    expect(response.headers.get("cache-control")).toBe("no-store, no-cache, must-revalidate");
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("vary")).toContain("Cookie");
    expect(response.headers.get("vary")).toContain("Accept-Encoding");
    const cookies = response.headers.getSetCookie?.() ?? [];
    expect(cookies).toEqual([
      "a=1; Path=/; HttpOnly; Secure; SameSite=Lax",
      "b=2; Path=/; HttpOnly; Secure; SameSite=Lax",
    ]);
  });

  it("does not reject GETs with a foreign referer/origin (OAuth-style redirects)", async () => {
    const deps = makeDeps();
    const request = new Request("https://designproof.site/api/auth/get-session", {
      headers: { origin: "https://other.example" },
    });
    const response = await handleAuthProxy(request, ["get-session"], "GET", deps);
    expect(response.status).toBe(200);
  });

  it("hides provider throws behind a generic 503 and logs only the error name", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const deps: AuthProxyDeps = {
      config: () => CONFIG,
      createHandler: () => {
        throw new Error("secret upstream detail");
      },
    };
    const response = await handleAuthProxy(
      new Request("https://designproof.site/api/auth/sign-out", { method: "POST" }),
      ["sign-out"],
      "POST",
      deps,
    );
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body).toMatchObject({ ok: false, error: "auth_unavailable" });
    expect(JSON.stringify(body)).not.toContain("secret upstream detail");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(spy.mock.calls[0])).not.toContain("secret upstream detail");
  });

  it("supports x-forwarded-host origins behind a proxy", async () => {
    const deps = makeDeps();
    const request = new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        origin: "https://designproof.site",
        host: "localhost:3000",
        "x-forwarded-host": "designproof.site",
        "x-forwarded-proto": "https",
      },
    });
    const response = await handleAuthProxy(request, ["sign-in", "email"], "POST", deps);
    expect(response.status).toBe(200);
  });
});
