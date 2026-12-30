/**
 * Safe auth destination helpers.
 *
 * Auth pages accept a `next` query parameter so sign-in from pricing can return
 * to pricing. Never echo an arbitrary value into a redirect: only explicitly
 * allow-listed local paths survive. Anything else falls back to /studio.
 */

export const AUTH_VIEWS = ["sign-in", "sign-up"] as const;
export type AuthView = (typeof AUTH_VIEWS)[number];

export const DEFAULT_AUTH_DESTINATION = "/studio";

/** Exact pathnames (optionally with a query string) that may follow sign-in. */
const ALLOWED_DESTINATIONS = new Set(["/studio", "/pricing"]);

export function isAuthView(value: unknown): value is AuthView {
  return value === "sign-in" || value === "sign-up";
}

/**
 * Reduce untrusted input to a safe, same-origin, allow-listed destination.
 * Query strings are preserved (e.g. `/studio?step=capture`) but fragments are
 * dropped. Backslashes, control characters, protocol-relative values and
 * credentials are rejected before URL parsing.
 */
export function safeNextPath(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_AUTH_DESTINATION;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 128) return DEFAULT_AUTH_DESTINATION;
  if (/[\u0000-\u001f\u007f\\]/.test(trimmed)) return DEFAULT_AUTH_DESTINATION;
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return DEFAULT_AUTH_DESTINATION;
  if (trimmed.includes("@")) return DEFAULT_AUTH_DESTINATION;

  try {
    const parsed = new URL(trimmed, "https://designproof.invalid");
    if (parsed.origin !== "https://designproof.invalid") return DEFAULT_AUTH_DESTINATION;
    if (parsed.username || parsed.password) return DEFAULT_AUTH_DESTINATION;
    if (!ALLOWED_DESTINATIONS.has(parsed.pathname)) return DEFAULT_AUTH_DESTINATION;
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return DEFAULT_AUTH_DESTINATION;
  }
}

/** Build an auth page href while preserving a safe `next` destination. */
export function authHref(view: AuthView, next?: unknown): string {
  const destination = safeNextPath(next);
  if (destination === DEFAULT_AUTH_DESTINATION) return `/auth/${view}`;
  const params = new URLSearchParams({ next: destination });
  return `/auth/${view}?${params.toString()}`;
}
