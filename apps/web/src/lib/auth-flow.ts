/**
 * Auth flow constants + pure helpers shared by the client form and tests.
 */

export type AuthMode = "sign-in" | "sign-up" | "verify" | "recover" | "reset";

export const AUTH_MODES: readonly AuthMode[] = ["sign-in", "sign-up", "verify", "recover", "reset"];

export const RESEND_COOLDOWN_SECONDS = 30;

export interface AuthModeCopy {
  eyebrow: string;
  title: string;
  subtitle: string;
  submit: string;
  busy: string;
}

const COPY: Record<AuthMode, AuthModeCopy> = {
  "sign-in": {
    eyebrow: "Welcome back",
    title: "Sign in to your studio",
    subtitle: "Hosted generation, saved plans and billing in one place.",
    submit: "Sign in",
    busy: "Signing in…",
  },
  "sign-up": {
    eyebrow: "Create an account",
    title: "Start with DesignProof",
    subtitle: "No card required. Verify your email to unlock hosted generation.",
    submit: "Create account",
    busy: "Creating account…",
  },
  verify: {
    eyebrow: "Check your inbox",
    title: "Verify your email",
    subtitle: "Enter the 6-digit code we sent you. Codes are single-use and expire automatically.",
    submit: "Verify email",
    busy: "Verifying…",
  },
  recover: {
    eyebrow: "Account recovery",
    title: "Reset your password",
    subtitle: "Enter your email and we will send a 6-digit code if an account exists.",
    submit: "Send reset code",
    busy: "Sending code…",
  },
  reset: {
    eyebrow: "Choose a new password",
    title: "Set a new password",
    subtitle: "Enter the code from your email with a new password of at least 8 characters.",
    submit: "Update password",
    busy: "Updating password…",
  },
};

export function authModeCopy(mode: AuthMode): AuthModeCopy {
  return COPY[mode];
}

/** Whole seconds left before a new code may be requested (0 = allowed now). */
export function resendSecondsLeft(resendAt: number, now: number): number {
  if (!Number.isFinite(resendAt) || resendAt <= 0) return 0;
  if (now >= resendAt) return 0;
  return Math.max(1, Math.ceil((resendAt - now) / 1000));
}

export function canResend(resendAt: number, now: number, busy = false): boolean {
  return !busy && resendSecondsLeft(resendAt, now) === 0;
}

/** After email verification: a live session continues; otherwise return to sign-in. */
export function verificationOutcome(hasSession: boolean): "continue" | "sign-in" {
  return hasSession ? "continue" : "sign-in";
}
