/**
 * Pure field validation shared by the auth and account forms. Kept framework
 * free so every rule is unit-tested without a DOM.
 */

export type AuthFieldName = "name" | "email" | "password" | "code";

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const NAME_MAX_LENGTH = 80;
export const OTP_LENGTH = 6;

// Deliberately pragmatic: one @, no whitespace, a dot in the domain. The auth
// provider remains the final authority; this only catches obvious typos early.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function validateEmail(value: string): string | null {
  const email = normalizeEmail(value);
  if (!email) return "Enter your email address.";
  if (email.length > 254) return "That email address is too long.";
  if (!EMAIL_RE.test(email)) return "Enter a valid email address.";
  return null;
}

export function validateName(value: string): string | null {
  const name = value.trim();
  if (!name) return "Enter your name.";
  if (name.length > NAME_MAX_LENGTH) return `Keep your name to ${NAME_MAX_LENGTH} characters or fewer.`;
  if (/[\u0000-\u001f\u007f]/.test(name)) return "Remove unusual characters from your name.";
  return null;
}

export function validatePassword(value: string, mode: "sign-in" | "new"): string | null {
  if (!value) return "Enter your password.";
  if (mode === "sign-in") return null;
  if (value.length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (value.length > PASSWORD_MAX_LENGTH) {
    return `Use ${PASSWORD_MAX_LENGTH} characters or fewer.`;
  }
  return null;
}

/** Keep only digits, capped at the OTP length. */
export function normalizeOtp(value: string): string {
  return value.replace(/\D/g, "").slice(0, OTP_LENGTH);
}

export function validateOtp(value: string): string | null {
  const otp = normalizeOtp(value);
  if (!otp) return "Enter the 6-digit code from your email.";
  if (otp.length !== OTP_LENGTH) return "Enter the full 6-digit code.";
  return null;
}

export type PasswordStrength = {
  /** 0 = too short, 1 = fair, 2 = good, 3 = strong */
  score: 0 | 1 | 2 | 3;
  label: "Too short" | "Fair" | "Good" | "Strong";
};

/**
 * Lightweight, transparent strength signal for the sign-up/reset form. Not a
 * security guarantee — the only hard rule is the length floor.
 */
export function passwordStrength(value: string): PasswordStrength {
  if (value.length < PASSWORD_MIN_LENGTH) return { score: 0, label: "Too short" };
  let variety = 0;
  if (/[a-z]/.test(value)) variety += 1;
  if (/[A-Z]/.test(value)) variety += 1;
  if (/\d/.test(value)) variety += 1;
  if (/[^A-Za-z0-9]/.test(value)) variety += 1;

  if (value.length >= 16 && variety >= 3) return { score: 3, label: "Strong" };
  if (value.length >= 12 || (value.length >= 10 && variety >= 3)) return { score: 2, label: "Good" };
  return { score: 1, label: "Fair" };
}
