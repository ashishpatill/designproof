/**
 * Account API handlers (`/api/account`).
 *
 * GET    — signed-in user + resolved plan (authoritative server-side).
 * PATCH  — update display name (session + same-origin + JSON only).
 * DELETE — delete the account (session + same-origin + JSON + password +
 *          typed DELETE confirmation); upstream session cookies are forwarded
 *          so the browser is signed out immediately.
 *
 * Everything here is dependency-injectable so unit tests never need live Neon
 * credentials. Upstream provider messages are never echoed to clients.
 */
import { NextResponse } from "next/server";
import { getEntitlementExecutor, resolveUserPlan, type HostedPlan } from "@/lib/entitlements";
import {
  NEON_AUTH_SESSION_COOKIE_NAME,
  NEON_AUTH_SESSION_DATA_COOKIE_NAME,
  getSessionFromRequest,
  neonAuthConfig,
  type HostedSession,
  type NeonAuthServerConfig,
} from "@/lib/neon-auth";
import { friendlyAuthError } from "@/lib/auth-errors";
import { NAME_MAX_LENGTH, PASSWORD_MAX_LENGTH, validateName } from "@/lib/auth-validation";

export const ACCOUNT_NO_STORE_HEADERS = {
  "cache-control": "no-store, no-cache, must-revalidate",
  pragma: "no-cache",
  vary: "Cookie",
} as const;

const MAX_JSON_BODY_BYTES = 4_096;
const UPSTREAM_TIMEOUT_MS = 8_000;

export interface AccountServiceDeps {
  getSession: (request: Request) => Promise<HostedSession | null>;
  resolvePlan: (userId: string) => Promise<HostedPlan | null>;
  fetchImpl: typeof fetch;
  neonAuthConfig: () => NeonAuthServerConfig | null;
}

async function defaultResolvePlan(userId: string): Promise<HostedPlan | null> {
  try {
    const executor = getEntitlementExecutor();
    if (!executor) return null;
    const entitlement = await resolveUserPlan(executor, userId);
    return entitlement.plan;
  } catch {
    // Never display Free for a paid user when entitlement storage fails.
    return null;
  }
}

export function defaultAccountDeps(): AccountServiceDeps {
  return {
    getSession: (request) => getSessionFromRequest(request),
    resolvePlan: defaultResolvePlan,
    fetchImpl: fetch,
    neonAuthConfig: () => neonAuthConfig(),
  };
}

type Json = Record<string, unknown>;

function jsonResponse(
  status: number,
  body: Json,
  extraHeaders?: Record<string, string> | Headers,
): NextResponse {
  const headers = new Headers(extraHeaders);
  for (const [key, value] of Object.entries(ACCOUNT_NO_STORE_HEADERS)) {
    headers.set(key, value);
  }
  return NextResponse.json(body, { status, headers });
}

function firstHeaderValue(value: string | null): string | undefined {
  const first = value?.split(",")[0]?.trim();
  return first ? first : undefined;
}

/** Origins that legitimately correspond to this request (direct or proxied). */
export function requestOrigins(request: Request): string[] {
  const origins = new Set<string>();
  try {
    const url = new URL(request.url);
    if (url.protocol === "http:" || url.protocol === "https:") origins.add(url.origin);
  } catch {
    // fall through to header-derived origins
  }

  let protocol = "http:";
  try {
    protocol = new URL(request.url).protocol;
  } catch {
    // keep default
  }
  const forwardedProto = firstHeaderValue(request.headers.get("x-forwarded-proto"))?.replace(/:$/, "");
  if (forwardedProto === "http" || forwardedProto === "https") protocol = `${forwardedProto}:`;

  const hosts = [
    firstHeaderValue(request.headers.get("x-forwarded-host")),
    request.headers.get("host")?.trim(),
  ].filter((host): host is string => Boolean(host));

  for (const host of hosts) {
    if (!/^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(:\d{1,5})?$/i.test(host)) continue;
    try {
      origins.add(new URL(`${protocol}//${host}`).origin);
    } catch {
      // ignore malformed header values
    }
  }
  return [...origins];
}

export function originAllowedForRequest(origin: string, request: Request): boolean {
  if (!origin || origin === "null") return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    return requestOrigins(request).includes(parsed.origin);
  } catch {
    return false;
  }
}

/**
 * True only when a browser provided an Origin header that matches this host.
 * Account mutations require this (defense against cross-site form/fetch CSRF).
 */
export function isSameOriginMutation(request: Request): boolean {
  const origin = request.headers.get("origin")?.trim();
  if (!origin) return false;
  return originAllowedForRequest(origin, request);
}

/** For auth proxy POSTs: absent Origin is allowed (non-browser), foreign is not. */
export function hasForeignOrigin(request: Request): boolean {
  const origin = request.headers.get("origin")?.trim();
  if (!origin) return false;
  return !originAllowedForRequest(origin, request);
}

function isJsonContentType(request: Request): boolean {
  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  return contentType.split(";")[0]?.trim() === "application/json";
}

type ParsedBody = { ok: true; value: Json } | { ok: false; response: NextResponse };

async function readJsonBody(request: Request): Promise<ParsedBody> {
  if (!isJsonContentType(request)) {
    return {
      ok: false,
      response: jsonResponse(415, {
        ok: false,
        error: "unsupported_media_type",
        message: "Send this request as JSON.",
      }),
    };
  }
  const declaredLength = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_JSON_BODY_BYTES) {
    return {
      ok: false,
      response: jsonResponse(413, { ok: false, error: "payload_too_large", message: "Request body is too large." }),
    };
  }
  let text: string;
  try {
    text = await request.text();
  } catch {
    return {
      ok: false,
      response: jsonResponse(400, { ok: false, error: "invalid_json", message: "Send a valid JSON body." }),
    };
  }
  if (text.length > MAX_JSON_BODY_BYTES) {
    return {
      ok: false,
      response: jsonResponse(413, { ok: false, error: "payload_too_large", message: "Request body is too large." }),
    };
  }
  try {
    const value: unknown = JSON.parse(text || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return {
        ok: false,
        response: jsonResponse(400, { ok: false, error: "invalid_json", message: "Send a JSON object." }),
      };
    }
    return { ok: true, value: value as Json };
  } catch {
    return {
      ok: false,
      response: jsonResponse(400, { ok: false, error: "invalid_json", message: "Send a valid JSON body." }),
    };
  }
}

function copySetCookies(upstream: Response, target: Headers): void {
  const headers = upstream.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === "function") {
    for (const cookie of headers.getSetCookie()) target.append("set-cookie", cookie);
    return;
  }
  const single = upstream.headers.get("set-cookie");
  if (single) target.append("set-cookie", single);
}

/**
 * Clear both the provider session cookie and the SDK's cached session-data
 * cookie after account deletion, so no stale server session survives even if
 * the provider omits a Set-Cookie header.
 */
function appendClearedSessionCookies(headers: Headers): void {
  for (const name of [NEON_AUTH_SESSION_COOKIE_NAME, NEON_AUTH_SESSION_DATA_COOKIE_NAME]) {
    headers.append(
      "set-cookie",
      `${name}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Lax`,
    );
  }
}

function abortSignal(): AbortSignal | undefined {
  return typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
    ? AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
    : undefined;
}

function readUpstreamCode(body: unknown): string | undefined {
  if (!body || typeof body !== "object") return undefined;
  const record = body as { code?: unknown };
  return typeof record.code === "string" ? record.code : undefined;
}

async function readJsonSafe(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function callNeonAccountEndpoint(
  deps: AccountServiceDeps,
  config: NeonAuthServerConfig,
  request: Request,
  path: "update-user" | "delete-user",
  payload: Json,
): Promise<{ response: Response } | { response: null; error: NextResponse }> {
  const origin = request.headers.get("origin")!.trim();
  const cookie = request.headers.get("cookie")?.trim() ?? "";
  try {
    const response = await deps.fetchImpl(`${config.baseUrl}/${path}`, {
      method: "POST",
      headers: {
        cookie,
        origin,
        "content-type": "application/json",
        accept: "application/json",
        "x-neon-auth-proxy": "nextjs",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: abortSignal(),
    });
    return { response };
  } catch {
    return {
      response: null,
      error: jsonResponse(503, {
        ok: false,
        error: "account_service_unavailable",
        message: "The account service is temporarily unavailable. Try again in a moment.",
      }),
    };
  }
}

// ---------------------------------------------------------------------------
// GET /api/account
// ---------------------------------------------------------------------------

export async function handleAccountGet(
  request: Request,
  deps: AccountServiceDeps = defaultAccountDeps(),
): Promise<Response> {
  const session = await deps.getSession(request);
  if (!session) {
    return jsonResponse(401, { signedIn: false, error: "unauthenticated" });
  }

  let plan: HostedPlan | null = null;
  try {
    plan = await deps.resolvePlan(session.userId);
  } catch {
    plan = null;
  }
  const user = {
    email: session.email ?? null,
    name: session.name ?? null,
  };

  if (plan) {
    return jsonResponse(200, { signedIn: true, plan, user });
  }
  return jsonResponse(503, { signedIn: true, plan: null, user, error: "plan_unavailable" });
}

// ---------------------------------------------------------------------------
// PATCH /api/account  { name }
// ---------------------------------------------------------------------------

export async function handleAccountPatch(
  request: Request,
  deps: AccountServiceDeps = defaultAccountDeps(),
): Promise<Response> {
  if (!isSameOriginMutation(request)) {
    return jsonResponse(403, {
      ok: false,
      error: "forbidden_origin",
      message: "This request did not come from DesignProof. Refresh and try again.",
    });
  }

  const session = await deps.getSession(request);
  if (!session) {
    return jsonResponse(401, {
      ok: false,
      error: "unauthenticated",
      message: "Your session has expired. Sign in again.",
    });
  }

  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;

  const body = parsed.value;
  const unknownKeys = Object.keys(body).filter((key) => key !== "name");
  if (unknownKeys.length > 0) {
    return jsonResponse(400, {
      ok: false,
      error: "unsupported_fields",
      message: "Only your display name can be updated here.",
    });
  }
  if (typeof body.name !== "string") {
    return jsonResponse(400, {
      ok: false,
      error: "invalid_name",
      message: `Enter a name between 1 and ${NAME_MAX_LENGTH} characters.`,
      fieldErrors: { name: "Enter your name." },
    });
  }
  const nameError = validateName(body.name);
  if (nameError) {
    return jsonResponse(400, {
      ok: false,
      error: "invalid_name",
      message: nameError,
      fieldErrors: { name: nameError },
    });
  }
  const name = body.name.trim();

  const config = deps.neonAuthConfig();
  if (!config) {
    return jsonResponse(503, {
      ok: false,
      error: "auth_not_configured",
      message: "Account updates are not available right now.",
    });
  }

  const upstream = await callNeonAccountEndpoint(deps, config, request, "update-user", { name });
  if (!upstream.response) return upstream.error;
  const response = upstream.response;

  if (!response.ok) {
    const bodyJson = await readJsonSafe(response);
    const plan = friendlyAuthError(
      { status: response.status, code: readUpstreamCode(bodyJson) },
      { flow: "account", fallback: "Could not update your account. Try again." },
    );
    const status = response.status === 401 ? 401 : response.status === 429 ? 429 : response.status >= 500 ? 503 : 400;
    return jsonResponse(status, {
      ok: false,
      error: status === 401 ? "unauthenticated" : status === 429 ? "rate_limited" : "account_update_failed",
      message: plan,
    });
  }

  const headers = new Headers();
  copySetCookies(response, headers);
  return jsonResponse(200, { ok: true, user: { name, email: session.email ?? null } }, headers);
}

// ---------------------------------------------------------------------------
// DELETE /api/account  { confirm: "DELETE", password }
// ---------------------------------------------------------------------------

export async function handleAccountDelete(
  request: Request,
  deps: AccountServiceDeps = defaultAccountDeps(),
): Promise<Response> {
  if (!isSameOriginMutation(request)) {
    return jsonResponse(403, {
      ok: false,
      error: "forbidden_origin",
      message: "This request did not come from DesignProof. Refresh and try again.",
    });
  }

  const session = await deps.getSession(request);
  if (!session) {
    return jsonResponse(401, {
      ok: false,
      error: "unauthenticated",
      message: "Your session has expired. Sign in again.",
    });
  }

  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.value;

  const unknownKeys = Object.keys(body).filter((key) => key !== "confirm" && key !== "password");
  if (unknownKeys.length > 0) {
    return jsonResponse(400, {
      ok: false,
      error: "unsupported_fields",
      message: "Unsupported confirmation fields.",
    });
  }
  if (body.confirm !== "DELETE") {
    return jsonResponse(400, {
      ok: false,
      error: "confirmation_required",
      message: "Type DELETE exactly to confirm account deletion.",
    });
  }
  if (typeof body.password !== "string" || !body.password) {
    return jsonResponse(400, {
      ok: false,
      error: "password_required",
      message: "Enter your current password to delete your account.",
    });
  }
  if (body.password.length > PASSWORD_MAX_LENGTH) {
    return jsonResponse(400, {
      ok: false,
      error: "invalid_password",
      message: "Current password is incorrect.",
    });
  }

  const config = deps.neonAuthConfig();
  if (!config) {
    return jsonResponse(503, {
      ok: false,
      error: "auth_not_configured",
      message: "Account deletion is not available right now.",
    });
  }

  const upstream = await callNeonAccountEndpoint(deps, config, request, "delete-user", {
    password: body.password,
  });
  if (!upstream.response) return upstream.error;
  const response = upstream.response;

  if (!response.ok) {
    const bodyJson = await readJsonSafe(response);
    const code = readUpstreamCode(bodyJson)?.toUpperCase();
    if (response.status === 401) {
      return jsonResponse(401, {
        ok: false,
        error: "unauthenticated",
        message: "Your session has expired. Sign in again.",
      });
    }
    if (response.status === 429) {
      return jsonResponse(429, {
        ok: false,
        error: "rate_limited",
        message: "Too many attempts. Wait a minute and try again.",
      });
    }
    if (response.status === 404) {
      return jsonResponse(503, {
        ok: false,
        error: "delete_unavailable",
        message: "Account deletion is not enabled on this deployment yet.",
      });
    }
    if (code === "INVALID_PASSWORD" || code === "PASSWORD_MISMATCH" || code === "INVALID_CURRENT_PASSWORD") {
      return jsonResponse(400, {
        ok: false,
        error: "invalid_password",
        message: "Current password is incorrect.",
      });
    }
    if (code === "SESSION_EXPIRED") {
      return jsonResponse(401, {
        ok: false,
        error: "unauthenticated",
        message: "Your session is too old to delete the account. Sign out, sign back in and try again.",
      });
    }
    if (code === "CREDENTIAL_ACCOUNT_NOT_FOUND") {
      return jsonResponse(400, {
        ok: false,
        error: "password_unavailable",
        message: "Password confirmation is not available for this account. Contact support.",
      });
    }
    return jsonResponse(response.status >= 500 ? 503 : 400, {
      ok: false,
      error: "delete_failed",
      message: "Could not delete your account. Try again in a moment.",
    });
  }

  const headers = new Headers();
  copySetCookies(response, headers);
  appendClearedSessionCookies(headers);
  return jsonResponse(200, { ok: true, deleted: true }, headers);
}
