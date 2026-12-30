import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  NEON_AUTH_COOKIE_SECRET_MIN_LENGTH,
  getSessionFromRequest,
  neonAuthConfig,
  neonAuthConfigState,
  neonAuthConfigured,
} from "@/lib/neon-auth";

const ENV_KEYS = ["NEON_AUTH_BASE_URL", "NEON_AUTH_COOKIE_SECRET"] as const;
let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  delete process.env.NEON_AUTH_BASE_URL;
  delete process.env.NEON_AUTH_COOKIE_SECRET;
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

function configure() {
  process.env.NEON_AUTH_BASE_URL = "https://auth.example.test/";
  process.env.NEON_AUTH_COOKIE_SECRET = "s".repeat(NEON_AUTH_COOKIE_SECRET_MIN_LENGTH);
}

describe("neonAuthConfigState", () => {
  it("reports exact missing/invalid states", () => {
    expect(neonAuthConfigState()).toEqual({ status: "missing_base_url" });
    process.env.NEON_AUTH_BASE_URL = "https://auth.example.test";
    expect(neonAuthConfigState()).toEqual({ status: "missing_cookie_secret" });
    process.env.NEON_AUTH_COOKIE_SECRET = "too-short";
    expect(neonAuthConfigState()).toEqual({ status: "weak_cookie_secret" });
    process.env.NEON_AUTH_COOKIE_SECRET = "s".repeat(32);
    expect(neonAuthConfigured()).toBe(true);
  });

  it("rejects non-http, credentialed or malformed base URLs", () => {
    process.env.NEON_AUTH_COOKIE_SECRET = "s".repeat(32);
    for (const bad of ["not a url", "ftp://auth.example.test", "https://user:pass@auth.example.test"]) {
      process.env.NEON_AUTH_BASE_URL = bad;
      expect(neonAuthConfigState()).toEqual({ status: "invalid_base_url" });
      expect(neonAuthConfig()).toBeNull();
      expect(neonAuthConfigured()).toBe(false);
    }
  });

  it("requires https for the auth base URL in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    process.env.NEON_AUTH_COOKIE_SECRET = "s".repeat(32);
    process.env.NEON_AUTH_BASE_URL = "http://auth.example.test";
    expect(neonAuthConfigState()).toEqual({ status: "invalid_base_url" });
    process.env.NEON_AUTH_BASE_URL = "https://auth.example.test";
    expect(neonAuthConfigured()).toBe(true);
    vi.unstubAllEnvs();
  });

  it("normalizes config and pins SameSite lax", () => {
    configure();
    const config = neonAuthConfig();
    expect(config).toEqual({
      baseUrl: "https://auth.example.test",
      cookies: { secret: "s".repeat(32), sameSite: "lax" },
    });
  });
});

describe("getSessionFromRequest", () => {
  it("returns null when unconfigured or when no cookie is present", async () => {
    const request = new Request("https://designproof.site/api/account", { headers: { cookie: "a=b" } });
    const fetchImpl = vi.fn();
    expect(await getSessionFromRequest(request, { fetchImpl: fetchImpl as unknown as typeof fetch })).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();

    configure();
    const cookieless = new Request("https://designproof.site/api/account");
    expect(await getSessionFromRequest(cookieless, { fetchImpl: fetchImpl as unknown as typeof fetch })).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("forwards the cookie to get-session and maps the user", async () => {
    configure();
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ user: { id: "user_1", email: "ada@example.com", name: "Ada" } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    ) as unknown as typeof fetch;
    const request = new Request("https://designproof.site/api/account", {
      headers: { cookie: "session=abc; other=1" },
    });
    const session = await getSessionFromRequest(request, { fetchImpl });
    expect(session).toEqual({ userId: "user_1", email: "ada@example.com", name: "Ada" });
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://auth.example.test/get-session");
    expect(init.method).toBe("GET");
    expect(init.cache).toBe("no-store");
    expect((init.headers as Record<string, string>).cookie).toBe("session=abc; other=1");
    expect((init.headers as Record<string, string>).accept).toBe("application/json");
  });

  it("drops blank optional fields and rejects malformed users", async () => {
    configure();
    const cookieRequest = new Request("https://designproof.site/api/account", { headers: { cookie: "s=1" } });
    const blank = await getSessionFromRequest(cookieRequest, {
      fetchImpl: (async () => Response.json({ user: { id: "u1", email: "  ", name: 42 } })) as unknown as typeof fetch,
    });
    expect(blank).toEqual({ userId: "u1", email: undefined, name: undefined });

    for (const payload of [null, {}, { user: null }, { user: { id: "" } }, { user: { id: 3 } }]) {
      const result = await getSessionFromRequest(cookieRequest, {
        fetchImpl: (async () => Response.json(payload)) as unknown as typeof fetch,
      });
      expect(result).toBeNull();
    }
  });

  it("returns null on upstream error, network failure or invalid JSON", async () => {
    configure();
    const request = new Request("https://designproof.site/api/account", { headers: { cookie: "s=1" } });
    expect(
      await getSessionFromRequest(request, {
        fetchImpl: (async () => new Response("nope", { status: 500 })) as unknown as typeof fetch,
      }),
    ).toBeNull();
    expect(
      await getSessionFromRequest(request, {
        fetchImpl: (async () => {
          throw new TypeError("fetch failed");
        }) as unknown as typeof fetch,
      }),
    ).toBeNull();
    expect(
      await getSessionFromRequest(request, {
        fetchImpl: (async () => new Response("<html>oops</html>", { status: 200 })) as unknown as typeof fetch,
      }),
    ).toBeNull();
  });
});
