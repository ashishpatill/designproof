import { describe, expect, it } from "vitest";
import {
  DEFAULT_AUTH_DESTINATION,
  authHref,
  isAuthView,
  safeNextPath,
} from "@/lib/auth-redirect";
import {
  NAME_MAX_LENGTH,
  normalizeEmail,
  normalizeOtp,
  passwordStrength,
  validateEmail,
  validateName,
  validateOtp,
  validatePassword,
} from "@/lib/auth-validation";
import {
  friendlyAuthError,
  friendlyThrownError,
  isEmailNotVerifiedError,
  isUserNotFoundError,
} from "@/lib/auth-errors";
import {
  RESEND_COOLDOWN_SECONDS,
  authModeCopy,
  canResend,
  resendSecondsLeft,
  verificationOutcome,
} from "@/lib/auth-flow";

describe("auth redirects", () => {
  it("accepts only allow-listed local destinations", () => {
    expect(safeNextPath("/studio")).toBe("/studio");
    expect(safeNextPath("/pricing")).toBe("/pricing");
    expect(safeNextPath("/studio?step=capture")).toBe("/studio?step=capture");
    expect(safeNextPath("/pricing?plan=maker")).toBe("/pricing?plan=maker");
  });

  it("rejects open-redirect and malformed inputs", () => {
    for (const evil of [
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "///evil.example",
      "/studio@evil.example",
      "/studio\r\nSet-Cookie: x",
      "javascript:alert(1)",
      "/admin",
      "/studio/../../etc",
      "",
      "   ",
      null,
      undefined,
      42,
      "/" + "a".repeat(200),
    ]) {
      expect(safeNextPath(evil)).toBe(DEFAULT_AUTH_DESTINATION);
    }
  });

  it("drops fragments and normalizes", () => {
    expect(safeNextPath("/studio?x=1#frag")).toBe("/studio?x=1");
  });

  it("validates auth views and builds hrefs safely", () => {
    expect(isAuthView("sign-in")).toBe(true);
    expect(isAuthView("sign-up")).toBe(true);
    expect(isAuthView("admin")).toBe(false);
    expect(authHref("sign-in", "/pricing")).toBe("/auth/sign-in?next=%2Fpricing");
    expect(authHref("sign-up", "/studio")).toBe("/auth/sign-up");
    expect(authHref("sign-in", "https://evil.example")).toBe("/auth/sign-in");
  });
});

describe("auth validation", () => {
  it("normalizes emails", () => {
    expect(normalizeEmail("  Ada@Example.COM ")).toBe("ada@example.com");
  });

  it("validates email shapes", () => {
    expect(validateEmail("ada@example.com")).toBeNull();
    expect(validateEmail("")).toBe("Enter your email address.");
    expect(validateEmail("nope")).toBe("Enter a valid email address.");
    expect(validateEmail("a@b")).toBe("Enter a valid email address.");
    expect(validateEmail("a b@c.co")).toBe("Enter a valid email address.");
    expect(validateEmail(`${"a".repeat(250)}@b.co`)).toContain("too long");
  });

  it("validates names", () => {
    expect(validateName("Ada Lovelace")).toBeNull();
    expect(validateName("   ")).toBe("Enter your name.");
    expect(validateName("a".repeat(NAME_MAX_LENGTH + 1))).toContain("80 characters");
    expect(validateName("Ada\u0000")).toContain("unusual characters");
  });

  it("validates passwords by flow", () => {
    expect(validatePassword("", "sign-in")).toBe("Enter your password.");
    expect(validatePassword("short", "sign-in")).toBeNull();
    expect(validatePassword("short", "new")).toBe("Use at least 8 characters.");
    expect(validatePassword("longenough", "new")).toBeNull();
    expect(validatePassword("a".repeat(129), "new")).toBe("Use 128 characters or fewer.");
  });

  it("digit-only OTP handling", () => {
    expect(normalizeOtp("12a 34-5678")).toBe("123456");
    expect(validateOtp("123456")).toBeNull();
    expect(validateOtp("")).toBe("Enter the 6-digit code from your email.");
    expect(validateOtp("123")).toBe("Enter the full 6-digit code.");
  });

  it("scores password strength without overclaiming", () => {
    expect(passwordStrength("short")).toEqual({ score: 0, label: "Too short" });
    expect(passwordStrength("abcdefgh")).toEqual({ score: 1, label: "Fair" });
    expect(passwordStrength("abcdefghijkl")).toEqual({ score: 2, label: "Good" });
    expect(passwordStrength("CorrectHorse42!battery")).toEqual({ score: 3, label: "Strong" });
  });
});

describe("auth error mapping", () => {
  it("never echoes raw provider messages", () => {
    const raw = "Internal upstream stack /secret endpoint";
    expect(friendlyAuthError({ code: "SOMETHING_NEW", message: raw })).toBe(
      "Something went wrong. Try again.",
    );
    expect(friendlyAuthError({ code: "INVALID_EMAIL_OR_PASSWORD", message: raw }, { flow: "sign-in" })).toBe(
      "Email or password is incorrect.",
    );
  });

  it("maps common codes and statuses", () => {
    expect(friendlyAuthError({ status: 429 })).toContain("Too many attempts");
    expect(friendlyAuthError({ code: "EMAIL_NOT_VERIFIED" })).toContain("Verify your email");
    expect(friendlyAuthError({ code: "USER_ALREADY_EXISTS" })).toContain("already exists");
    expect(friendlyAuthError({ code: "OTP_EXPIRED" })).toContain("expired");
    expect(friendlyAuthError({ code: "INVALID_OTP" })).toContain("incorrect or has expired");
    expect(friendlyAuthError({ code: "INVALID_CURRENT_PASSWORD" })).toBe("Current password is incorrect.");
    expect(friendlyAuthError({ status: 503 })).toContain("temporarily unavailable");
    expect(friendlyAuthError({ status: 401 }, { flow: "sign-in" })).toBe("Email or password is incorrect.");
    expect(friendlyAuthError({ status: 401 }, { flow: "verify" })).toContain("session has expired");
  });

  it("classifies verification and user-not-found codes across both vocabularies", () => {
    expect(isEmailNotVerifiedError({ code: "EMAIL_NOT_VERIFIED" })).toBe(true);
    expect(isEmailNotVerifiedError({ code: "email_not_verified" })).toBe(true);
    // Neon Auth client adapter normalizes EMAIL_NOT_VERIFIED -> email_not_confirmed
    expect(isEmailNotVerifiedError({ code: "email_not_confirmed" })).toBe(true);
    expect(isEmailNotVerifiedError({ error: { code: "email_not_confirmed" } })).toBe(true);
    expect(isEmailNotVerifiedError({ code: "INVALID_EMAIL_OR_PASSWORD" })).toBe(false);
    expect(isUserNotFoundError({ code: "USER_NOT_FOUND" })).toBe(true);
    expect(isUserNotFoundError({ code: "user_not_found" })).toBe(true);
    expect(isUserNotFoundError({ error: { code: "identity_not_found" } })).toBe(true);
    expect(isUserNotFoundError(null)).toBe(false);
    expect(isEmailNotVerifiedError("weird")).toBe(false);
  });

  it("maps Neon Auth normalized snake_case codes", () => {
    expect(friendlyAuthError({ code: "invalid_credentials" }, { flow: "sign-in" })).toBe(
      "Email or password is incorrect.",
    );
    expect(friendlyAuthError({ code: "email_not_confirmed" })).toContain("Verify your email");
    expect(friendlyAuthError({ code: "user_already_exists" })).toContain("already exists");
    expect(friendlyAuthError({ code: "email_exists" })).toContain("already exists");
    expect(friendlyAuthError({ code: "email_address_invalid" })).toBe("Enter a valid email address.");
    expect(friendlyAuthError({ code: "weak_password" })).toContain("at least 8 characters");
    expect(friendlyAuthError({ code: "over_request_rate_limit" })).toContain("Too many attempts");
    expect(friendlyAuthError({ code: "session_not_found" })).toContain("session has expired");
    expect(friendlyAuthError({ code: "bad_jwt" })).toContain("session has expired");
    expect(friendlyAuthError({ code: "validation_failed" }, { flow: "verify" })).toContain(
      "incorrect or has expired",
    );
    expect(friendlyAuthError({ code: "validation_failed" }, { flow: "reset" })).toContain(
      "incorrect or has expired",
    );
    expect(friendlyAuthError({ code: "validation_failed" }, { flow: "sign-up" })).toBe(
      "Check your details and try again.",
    );
    expect(friendlyAuthError({ code: "feature_not_supported", status: 503 })).toContain(
      "temporarily unavailable",
    );
    expect(friendlyAuthError({ code: "internal_error" })).toContain("temporarily unavailable");
    expect(friendlyAuthError({ code: "invalid_credentials" }, { flow: "account" })).toBe(
      "Current password is incorrect.",
    );
    expect(friendlyAuthError({ code: "validation_failed" }, { flow: "account" })).toBe(
      "Check your current password and use a new password with at least 8 characters.",
    );
  });

  it("maps thrown network/timeout exceptions safely", () => {
    expect(friendlyThrownError(new TypeError("Failed to fetch"))).toContain("Could not reach the server");
    const timeout = new Error("boom");
    timeout.name = "TimeoutError";
    expect(friendlyThrownError(timeout)).toContain("took too long");
    expect(friendlyThrownError(new Error("stack details"))).toBe("Something went wrong. Try again.");
    expect(friendlyThrownError("weird")).toBe("Something went wrong. Try again.");
    expect(friendlyThrownError({ status: 503, message: "raw upstream" })).toContain("temporarily unavailable");
    expect(friendlyThrownError({ status: 400, error: { code: "INVALID_EMAIL_OR_PASSWORD", message: "raw" } })).toBe(
      "Check your password and try again.",
    );
    expect(friendlyThrownError({ status: 400, error: { code: "UNKNOWN" } })).toBe("Something went wrong. Try again.");
    expect(friendlyThrownError({ status: 403, code: "email_not_confirmed" })).toContain("Verify your email");
    expect(friendlyThrownError({ status: 401, code: "invalid_credentials" }, { flow: "sign-in" })).toBe(
      "Email or password is incorrect.",
    );
    expect(friendlyThrownError({ status: 400, error: { code: "validation_failed" } }, { flow: "verify" })).toContain(
      "incorrect or has expired",
    );
  });
});

describe("auth flow helpers", () => {
  it("describes each mode honestly", () => {
    expect(authModeCopy("sign-in").submit).toBe("Sign in");
    expect(authModeCopy("sign-up").busy).toBe("Creating account…");
    expect(authModeCopy("verify").title).toBe("Verify your email");
    expect(authModeCopy("recover").subtitle).toContain("if an account exists");
    expect(authModeCopy("reset").submit).toBe("Update password");
  });

  it("computes resend cooldown", () => {
    const now = 1_000_000;
    const until = now + RESEND_COOLDOWN_SECONDS * 1000;
    expect(resendSecondsLeft(until, now)).toBe(RESEND_COOLDOWN_SECONDS);
    expect(resendSecondsLeft(until, now + 29_200)).toBe(1);
    expect(resendSecondsLeft(until, until)).toBe(0);
    expect(canResend(until, now)).toBe(false);
    expect(canResend(until, until)).toBe(true);
    expect(canResend(until, until, true)).toBe(false);
  });

  it("decides verification outcome from session presence", () => {
    expect(verificationOutcome(true)).toBe("continue");
    expect(verificationOutcome(false)).toBe("sign-in");
  });
});
