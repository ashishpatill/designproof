/**
 * Auth error normalization.
 *
 * Never surface raw provider messages to users: upstream errors can mention
 * internal endpoints, stack details or account-existence hints. Only known
 * codes are mapped to honest, actionable copy; everything else gets generic
 * wording plus a safe fallback for network/timeouts.
 */

export interface AuthErrorLike {
  code?: string | null;
  status?: number | null;
  message?: string | null;
}

export interface AuthErrorContext {
  /** Sign-in uses one generic message for bad email/password to avoid enumeration. */
  flow?: "sign-in" | "sign-up" | "verify" | "recover" | "reset" | "account";
  fallback?: string;
}

const GENERIC = "Something went wrong. Try again.";
const RATE_LIMIT = "Too many attempts. Wait a minute and try again.";
const NETWORK = "Could not reach the server. Check your connection and try again.";
const TIMEOUT = "That took too long. Check your connection and try again.";
const UNAVAILABLE = "The auth service is temporarily unavailable. Try again in a moment.";

function normalizedCode(code?: string | null): string {
  return typeof code === "string" ? code.trim().toUpperCase() : "";
}

export function isEmailNotVerifiedError(error: AuthErrorLike | null | undefined): boolean {
  return normalizedCode(error?.code) === "EMAIL_NOT_VERIFIED";
}

export function isUserNotFoundError(error: AuthErrorLike | null | undefined): boolean {
  return normalizedCode(error?.code) === "USER_NOT_FOUND";
}

export function friendlyAuthError(
  error: AuthErrorLike | null | undefined,
  context: AuthErrorContext = {},
): string {
  const code = normalizedCode(error?.code);
  const status = typeof error?.status === "number" ? error.status : null;
  const flow = context.flow;
  const fallback = context.fallback ?? GENERIC;

  if (status === 429 || code === "TOO_MANY_ATTEMPTS" || code === "RATE_LIMITED" || code === "RATE_LIMIT_EXCEEDED") {
    return RATE_LIMIT;
  }

  switch (code) {
    case "INVALID_EMAIL_OR_PASSWORD":
    case "INVALID_PASSWORD":
    case "INVALID_CREDENTIALS":
      return flow === "sign-in" ? "Email or password is incorrect." : "Check your password and try again.";
    case "INVALID_EMAIL":
      return "Enter a valid email address.";
    case "EMAIL_NOT_VERIFIED":
      return "Verify your email before signing in.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "An account with this email already exists. Sign in instead.";
    case "PASSWORD_TOO_SHORT":
      return "Use at least 8 characters for your password.";
    case "PASSWORD_TOO_LONG":
      return "Use 128 characters or fewer for your password.";
    case "PASSWORD_MISMATCH":
    case "INVALID_CURRENT_PASSWORD":
      return "Current password is incorrect.";
    case "INVALID_OTP":
    case "INVALID_CODE":
    case "OTP_INVALID":
      return "That code is incorrect or has expired. Request a new code and try again.";
    case "OTP_EXPIRED":
      return "That code has expired. Request a new code.";
    case "OTP_TOO_MANY_ATTEMPTS":
      return "Too many code attempts. Request a new code and try again.";
    case "INVALID_TOKEN":
      return "That code is no longer valid. Request a new one.";
    case "SESSION_EXPIRED":
    case "UNAUTHORIZED":
      return "Your session has expired. Sign in again.";
    case "USER_NOT_FOUND":
      return flow === "recover" ? GENERIC : "We could not find an account for that email.";
    default:
      break;
  }

  if (status === 401) return flow === "sign-in" ? "Email or password is incorrect." : "Your session has expired. Sign in again.";
  if (status === 403) return "You do not have permission to do that.";
  if (status === 404) return fallback;
  if (status === 408 || status === 504) return TIMEOUT;
  if (status !== null && status >= 500) return UNAVAILABLE;
  return fallback;
}

/**
 * Map thrown client errors (fetch rejects, aborts) without echoing arbitrary
 * exception messages into the UI.
 */
export function friendlyThrownError(cause: unknown): string {
  if (cause instanceof Error) {
    if (cause.name === "TimeoutError" || cause.name === "AbortError") return TIMEOUT;
    if (cause instanceof TypeError) return NETWORK;
    if (/failed to fetch|networkerror|fetch failed|load failed/i.test(cause.message)) return NETWORK;
  }
  return GENERIC;
}
