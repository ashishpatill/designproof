/**
 * Neon Managed Auth (Better Auth) — server config + session helpers.
 *
 * The auth API route (`/api/auth/[...all]`) proxies requests to Neon's managed
 * Better Auth backend via createNeonAuth. Route handlers resolve sessions from
 * incoming cookies via getSessionFromRequest below.
 *
 * Trusted domain note: designproof.site must be registered as the callback /
 * trust domain in the Neon Auth console — configured live, NOT here. Only env
 * is read (NEON_AUTH_BASE_URL, NEON_AUTH_COOKIE_SECRET).
 *
 * Cookie security: the SDK sets session cookies HttpOnly + Secure with
 * SameSite explicitly pinned to "lax" here so both the route handler and
 * middleware share one cookie contract.
 */
export type NeonAuthCookieSameSite = "strict" | "lax" | "none";

export const NEON_AUTH_COOKIE_SECRET_MIN_LENGTH = 32;
export const NEON_AUTH_SESSION_TIMEOUT_MS = 5_000;
export const NEON_AUTH_COOKIE_SAME_SITE: NeonAuthCookieSameSite = "lax";
/** Cookie names minted by @neondatabase/auth — cleared defensively on account deletion. */
export const NEON_AUTH_SESSION_COOKIE_NAME = "__Secure-neon-auth.session_token";
export const NEON_AUTH_SESSION_DATA_COOKIE_NAME = "__Secure-neon-auth.local.session_data";

export interface NeonAuthServerConfig {
  baseUrl: string;
  cookies: {
    secret: string;
    sameSite: NeonAuthCookieSameSite;
  };
}

export type NeonAuthConfigState =
  | { status: "configured"; config: NeonAuthServerConfig }
  | { status: "missing_base_url" }
  | { status: "missing_cookie_secret" }
  | { status: "weak_cookie_secret" }
  | { status: "invalid_base_url" };

function parseBaseUrl(raw: string | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (process.env.NODE_ENV === "production" && parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    // Managed Neon Auth lives at an origin root; strip trailing slashes.
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function neonAuthConfigState(): NeonAuthConfigState {
  const baseUrlRaw = process.env.NEON_AUTH_BASE_URL?.trim();
  if (!baseUrlRaw) return { status: "missing_base_url" };
  const baseUrl = parseBaseUrl(baseUrlRaw);
  if (!baseUrl) return { status: "invalid_base_url" };
  const secret = process.env.NEON_AUTH_COOKIE_SECRET?.trim();
  if (!secret) return { status: "missing_cookie_secret" };
  if (secret.length < NEON_AUTH_COOKIE_SECRET_MIN_LENGTH) return { status: "weak_cookie_secret" };
  return {
    status: "configured",
    config: {
      baseUrl,
      cookies: { secret, sameSite: NEON_AUTH_COOKIE_SAME_SITE },
    },
  };
}

/** Validated SDK config, or null when env is missing/invalid. */
export function neonAuthConfig(): NeonAuthServerConfig | null {
  const state = neonAuthConfigState();
  return state.status === "configured" ? state.config : null;
}

export function neonAuthConfigured(): boolean {
  return neonAuthConfigState().status === "configured";
}

export interface HostedSession {
  userId: string;
  email?: string;
  name?: string;
}

export interface GetSessionOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function readSessionUser(body: unknown): HostedSession | null {
  if (!body || typeof body !== "object") return null;
  const user = (body as { user?: { id?: unknown; email?: unknown; name?: unknown } | null }).user;
  if (!user || typeof user.id !== "string" || !user.id.trim()) return null;
  return {
    userId: user.id,
    email: typeof user.email === "string" && user.email.trim() ? user.email : undefined,
    name: typeof user.name === "string" && user.name.trim() ? user.name : undefined,
  };
}

/**
 * Resolve the signed-in user from an API request's cookies by forwarding them
 * to Neon Auth's managed /get-session endpoint. Returns null when
 * unauthenticated, misconfigured, timed out or unreachable (callers answer 401
 * honestly rather than trusting a stale client claim).
 */
export async function getSessionFromRequest(
  request: Request,
  options: GetSessionOptions = {},
): Promise<HostedSession | null> {
  const config = neonAuthConfig();
  if (!config) return null;

  const cookie = request.headers.get("cookie")?.trim();
  if (!cookie) return null;

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? NEON_AUTH_SESSION_TIMEOUT_MS;
  const signal =
    typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(timeoutMs)
      : undefined;

  try {
    const res = await fetchImpl(`${config.baseUrl}/get-session`, {
      method: "GET",
      headers: { cookie, accept: "application/json" },
      cache: "no-store",
      signal,
    });
    if (!res.ok) return null;
    const body: unknown = await res.json();
    return readSessionUser(body);
  } catch {
    return null;
  }
}
