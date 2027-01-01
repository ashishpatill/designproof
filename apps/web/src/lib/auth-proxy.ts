/**
 * Proxy wrapper for `/api/auth/[...all]`.
 *
 * The Neon SDK handler is created from validated config, then every response
 * gets `Cache-Control: no-store` while preserving upstream Set-Cookie headers.
 * Cross-site POSTs with a foreign Origin are rejected before reaching the auth
 * provider (defense in depth; the provider also validates trusted origins).
 */
import { neonAuthConfig, type NeonAuthServerConfig } from "@/lib/neon-auth";
import { hasForeignOrigin } from "@/lib/account-service";

export type AuthProxyMethod = "GET" | "POST";

export interface AuthProxyHandler {
  GET: (request: Request, ctx: { params: Promise<{ path: string[] }> }) => Promise<Response>;
  POST: (request: Request, ctx: { params: Promise<{ path: string[] }> }) => Promise<Response>;
}

export interface AuthProxyDeps {
  config: () => NeonAuthServerConfig | null;
  createHandler: (config: NeonAuthServerConfig) => AuthProxyHandler;
}

function jsonError(status: number, error: string, message: string): Response {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store, no-cache, must-revalidate",
    pragma: "no-cache",
  });
  return new Response(JSON.stringify({ ok: false, error, message }), { status, headers });
}

function noStoreHeaders(source: Headers): Headers {
  const headers = new Headers();
  source.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower === "set-cookie" || lower === "cache-control" || lower === "pragma" || lower === "vary") return;
    headers.set(key, value);
  });
  const extended = source as Headers & { getSetCookie?: () => string[] };
  if (typeof extended.getSetCookie === "function") {
    for (const cookie of extended.getSetCookie()) headers.append("set-cookie", cookie);
  } else {
    const cookie = source.get("set-cookie");
    if (cookie) headers.append("set-cookie", cookie);
  }
  const vary = source.get("vary");
  const varyValues = new Set(
    (vary ? `${vary},` : "")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean),
  );
  varyValues.add("Cookie");
  headers.set("vary", [...varyValues].join(", "));
  headers.set("cache-control", "no-store, no-cache, must-revalidate");
  headers.set("pragma", "no-cache");
  return headers;
}

export async function handleAuthProxy(
  request: Request,
  path: string[],
  method: AuthProxyMethod,
  deps: AuthProxyDeps,
): Promise<Response> {
  const config = deps.config();
  if (!config) {
    // Session reads are safe to answer honestly on deployments without Neon
    // Auth: there is no signed-in user. Returning 200/null keeps public pages
    // console-clean and lets billing/gating islands skip signed-in requests.
    if (method === "GET" && path.length === 1 && path[0] === "get-session") {
      return new Response("null", {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store, no-cache, must-revalidate",
          pragma: "no-cache",
        },
      });
    }
    return jsonError(
      503,
      "auth_not_configured",
      "Authentication is not configured on this deployment.",
    );
  }

  if (method === "POST" && hasForeignOrigin(request)) {
    return jsonError(
      403,
      "forbidden_origin",
      "This request did not come from DesignProof. Refresh and try again.",
    );
  }

  try {
    const handler = deps.createHandler(config);
    const response = await handler[method](request, { params: Promise.resolve({ path }) });
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: noStoreHeaders(response.headers),
    });
  } catch (error) {
    console.error("[auth] Neon Auth proxy failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return jsonError(
      503,
      "auth_unavailable",
      "Authentication is temporarily unavailable. Try again in a moment.",
    );
  }
}
