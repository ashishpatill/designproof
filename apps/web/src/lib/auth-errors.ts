/**
 * Auth error normalization.
 *
 * Never surface raw provider messages to users: upstream errors can mention
 * internal endpoints, stack details or account-existence hints. Only known
 * codes are mapped to honest, actionable copy; everything else gets generic
 * wording plus a safe fallback for network/timeouts.
 *
 * Two code vocabularies arrive from Neon Auth:
 *  - raw Better Auth codes (UPPER_SNAKE, e.g. INVALID_EMAIL_OR_PASSWORD), and
 *  - the Neon client adapter's normalized codes (lower_snake, e.g.
 *    invalid_credentials, email_not_confirmed) which it throws as AuthApiError.
 * Both are canonicalized here.
 */

export interface AuthErrorLike {
  code?: string | null;
  status?: number | null;
  message?: string | null;
  /** BetterFetchError/AuthApiError wrappers occasionally nest the payload. */
  error?: AuthErrorLike | null;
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
const OTP_INVALID = "That code is incorrect or has expired. Request a new code and try again.";

function rawCode(error: AuthErrorLike | null | undefined): string {
  const value = error?.code ?? error?.error?.code;
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

function readStatus(error: AuthErrorLike | null | undefined): number | null {
  const value = error?.status ?? error?.error?.status;
  return typeof value === "number" ? value : null;
}

/** Map the Neon adapter's normalized codes onto our canonical set. */
function canonicalCode(code: string): string {
  switch (code) {
    case "INVALID_CREDENTIALS":
      return "INVALID_EMAIL_OR_PASSWORD";
    case "EMAIL_NOT_CONFIRMED":
      return "EMAIL_NOT_VERIFIED";
    case "EMAIL_EXISTS":
      return "USER_ALREADY_EXISTS";
    case "EMAIL_ADDRESS_INVALID":
      return "INVALID_EMAIL";
    case "WEAK_PASSWORD":
      return "PASSWORD_TOO_SHORT";
    case "OVER_REQUEST_RATE_LIMIT":
    case "OVER_EMAIL_SEND_RATE_LIMIT":
    case "OVER_SMS_SEND_RATE_LIMIT":
      return "RATE_LIMITED";
    case "SESSION_NOT_FOUND":
    case "BAD_JWT":
    case "INVALID_GRANT":
      return "SESSION_EXPIRED";
    case "IDENTITY_NOT_FOUND":
      return "USER_NOT_FOUND";
    case "INTERNAL_ERROR":
    case "UNEXPECTED_FAILURE":
    case "UNKNOWN_ERROR":
    case "NOT_IMPLEMENTED":
      return "INTERNAL_ERROR";
    default:
      return code;
  }
}

export function isEmailNotVerifiedError(error: unknown): boolean {
  return canonicalCode(rawCode(error as AuthErrorLike | null | undefined)) === "EMAIL_NOT_VERIFIED";
}

export function isUserNotFoundError(error: unknown): boolean {
  return canonicalCode(rawCode(error as AuthErrorLike | null | undefined)) === "USER_NOT_FOUND";
}

export function friendlyAuthError(
  error: AuthErrorLike | null | undefined,
  context: AuthErrorContext = {},
): string {
  const code = canonicalCode(rawCode(error));
  const status = readStatus(error);
  const flow = context.flow;
  const fallback = context.fallback ?? GENERIC;

  if (status === 429 || code === "RATE_LIMITED" || code === "TOO_MANY_ATTEMPTS" || code === "OTP_TOO_MANY_ATTEMPTS") {
    return code === "OTP_TOO_MANY_ATTEMPTS"
      ? "Too many code attempts. Request a new code and try again."
      : RATE_LIMIT;
  }

  switch (code) {
    case "INVALID_EMAIL_OR_PASSWORD":
    case "INVALID_PASSWORD":
      if (flow === "sign-in") return "Email or password is incorrect.";
      if (flow === "account") return "Current password is incorrect.";
      return "Check your password and try again.";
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
      return OTP_INVALID;
    case "OTP_EXPIRED":
      return "That code has expired. Request a new code.";
    case "VALIDATION_FAILED":
      if (flow === "verify" || flow === "reset") return OTP_INVALID;
      if (flow === "sign-up") return "Check your details and try again.";
      if (flow === "account") {
        return "Check your current password and use a new password with at least 8 characters.";
      }
      return fallback;
    case "INVALID_TOKEN":
      return "That code is no longer valid. Request a new one.";
    case "SESSION_EXPIRED":
    case "UNAUTHORIZED":
      return "Your session has expired. Sign in again.";
    case "USER_NOT_FOUND":
      return flow === "recover" ? GENERIC : "We could not find an account for that email.";
    case "FEATURE_NOT_SUPPORTED":
      return status !== null && status >= 500 ? UNAVAILABLE : "This sign-in method is not available.";
    case "INTERNAL_ERROR":
      return UNAVAILABLE;
    default:
      break;
  }

  if (status === 401) {
    return flow === "sign-in" ? "Email or password is incorrect." : "Your session has expired. Sign in again.";
  }
  if (status === 403) return "You do not have permission to do that.";
  if (status === 404) return fallback;
  if (status === 408 || status === 504) return TIMEOUT;
  if (status !== null && status >= 500) return UNAVAILABLE;
  return fallback;
}

function extractThrownAuthError(cause: unknown): AuthErrorLike | null {
  if (!cause || typeof cause !== "object") return null;
  const record = cause as Record<string, unknown>;
  const nested = record.error && typeof record.error === "object" ? (record.error as Record<string, unknown>) : null;
  const status =
    typeof record.status === "number"
      ? record.status
      : typeof nested?.status === "number"
        ? nested.status
        : null;
  const code =
    typeof record.code === "string"
      ? record.code
      : typeof nested?.code === "string"
        ? nested.code
        : null;
  if (status === null && code === null) return null;
  return { status, code };
}

/**
 * Map thrown client errors (fetch rejects, aborts, Neon Auth normalized
 * AuthApiError objects) without echoing arbitrary exception messages.
 */
export function friendlyThrownError(cause: unknown, context: AuthErrorContext = {}): string {
  const providerError = extractThrownAuthError(cause);
  if (providerError) {
    const mapped = friendlyAuthError(providerError, { ...context, fallback: "" });
    if (mapped) return mapped;
  }
  if (cause instanceof Error) {
    if (cause.name === "TimeoutError" || cause.name === "AbortError") return TIMEOUT;
    if (cause instanceof TypeError) return NETWORK;
    if (/failed to fetch|networkerror|fetch failed|load failed/i.test(cause.message)) return NETWORK;
  }
  return context.fallback ?? GENERIC;
}
