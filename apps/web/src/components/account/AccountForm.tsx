"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertCircle, ArrowLeft, ArrowRight, Check, Eye, EyeOff } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import {
  friendlyAuthError,
  friendlyThrownError,
  isEmailNotVerifiedError,
  isUserNotFoundError,
  type AuthErrorLike,
} from "@/lib/auth-errors";
import {
  authModeCopy,
  canResend,
  resendSecondsLeft,
  RESEND_COOLDOWN_SECONDS,
  verificationOutcome,
  type AuthMode,
} from "@/lib/auth-flow";
import { safeNextPath } from "@/lib/auth-redirect";
import {
  normalizeEmail,
  normalizeOtp,
  passwordStrength,
  validateEmail,
  validateName,
  validateOtp,
  validatePassword,
} from "@/lib/auth-validation";
import "./account.css";

type FieldName = "name" | "email" | "password" | "code";
type FieldErrors = Partial<Record<FieldName, string>>;
type BusyState = "submit" | "resend" | null;

export interface AccountFormProps {
  initialMode?: "sign-in" | "sign-up";
  destination?: string;
  variant?: "page" | "dialog";
  onSignedIn?: () => void;
  headingId?: string;
}

export function AccountForm({
  initialMode = "sign-in",
  destination = "/studio",
  variant = "page",
  onSignedIn,
  headingId = "dp-account-title",
}: AccountFormProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<BusyState>(null);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(0);

  const formRef = useRef<HTMLFormElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const previousMode = useRef<AuthMode>(initialMode);

  const isCodeMode = mode === "verify" || mode === "reset";
  const needsName = mode === "sign-up";
  const needsEmail = mode === "sign-in" || mode === "sign-up" || mode === "recover";
  const needsPassword = mode === "sign-in" || mode === "sign-up" || mode === "reset";

  const copy = authModeCopy(mode);
  const strength = passwordStrength(password);
  const secondsLeft = resendAt ? Math.min(RESEND_COOLDOWN_SECONDS, resendSecondsLeft(resendAt, now)) : 0;
  const resendReady = canResend(resendAt, now, busy !== null);

  useEffect(() => {
    if (!resendAt) return;
    const tick = () => {
      const current = Date.now();
      setNow(current);
      if (current >= resendAt) setResendAt(0);
    };
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [resendAt]);

  // Focus the first field after a user-driven mode change (not on mount, which
  // would pop the mobile keyboard; also safe under StrictMode double effects).
  useEffect(() => {
    if (previousMode.current === mode) return;
    previousMode.current = mode;
    const first = formRef.current?.querySelector<HTMLInputElement>("input");
    first?.focus();
  }, [mode]);

  // Move focus to the first invalid field when client validation fails.
  useEffect(() => {
    const firstInvalid = (Object.keys(errors) as FieldName[]).find((field) => errors[field]);
    if (!firstInvalid) return;
    const control = formRef.current?.querySelector<HTMLElement>(`[name="${firstInvalid}"]`);
    control?.focus();
  }, [errors]);

  // Announce server/form errors and place keyboard focus on the alert.
  useEffect(() => {
    if (formError) alertRef.current?.focus();
  }, [formError]);

  function clearError(field: FieldName) {
    setErrors((previous) => {
      if (!previous[field]) return previous;
      const next = { ...previous };
      delete next[field];
      return next;
    });
    if (formError) setFormError("");
  }

  function startCooldown() {
    const current = Date.now();
    setNow(current);
    setResendAt(current + RESEND_COOLDOWN_SECONDS * 1000);
  }

  function goTo(
    next: AuthMode,
    options: { notice?: string; clearEmail?: boolean } = {},
  ) {
    setMode(next);
    setPassword("");
    setCode("");
    setShowPassword(false);
    setErrors({});
    setFormError("");
    setNotice(options.notice ?? "");
    setResendAt(0);
    if (options.clearEmail) setEmail("");
  }

  function finish() {
    if (onSignedIn) {
      onSignedIn();
      return;
    }
    window.location.assign(safeNextPath(destination));
  }

  type SendVerificationResult =
    | { ok: true }
    | { ok: false; source: "result"; error: AuthErrorLike | null }
    | { ok: false; source: "throw"; cause: unknown };

  async function sendVerificationCode(address: string): Promise<SendVerificationResult> {
    try {
      const result = await authClient.emailOtp.sendVerificationOtp({
        email: address,
        type: "email-verification",
      });
      if (result.error) return { ok: false, source: "result", error: result.error };
      return { ok: true };
    } catch (cause) {
      return { ok: false, source: "throw", cause };
    }
  }

  async function requireVerification(
    address: string,
    options: { failureNotice: string; successNotice?: string },
  ) {
    const sent = await sendVerificationCode(address);
    if (!sent.ok) {
      goTo("verify", { notice: options.failureNotice });
      setFormError(
        sent.source === "throw"
          ? friendlyThrownError(sent.cause, {
              flow: "verify",
              fallback: "Could not send a verification code. Request a new code.",
            })
          : friendlyAuthError(sent.error, {
              flow: "verify",
              fallback: "Could not send a verification code. Request a new code.",
            }),
      );
      return;
    }
    goTo("verify", { notice: options.successNotice ?? `We sent a 6-digit code to ${address}.` });
    startCooldown();
  }

  async function resendCode() {
    if (busy || !resendReady) return;
    if (mode !== "verify" && mode !== "reset") return;
    const address = normalizeEmail(email);
    const emailError = validateEmail(address);
    if (emailError) {
      setErrors({ email: emailError });
      return;
    }
    setBusy("resend");
    setFormError("");
    try {
      if (mode === "verify") {
        const sent = await sendVerificationCode(address);
        if (!sent.ok) {
          setFormError(
            sent.source === "throw"
              ? friendlyThrownError(sent.cause, {
                  flow: "verify",
                  fallback: "Could not send a new code. Try again.",
                })
              : friendlyAuthError(sent.error, {
                  flow: "verify",
                  fallback: "Could not send a new code. Try again.",
                }),
          );
          return;
        }
        startCooldown();
        setNotice("A new code is on its way. Check your inbox.");
        return;
      }

      const genericNotice = "If an account exists for that email, a new code is on its way.";
      try {
        const result = await authClient.emailOtp.requestPasswordReset({ email: address });
        if (result.error) {
          if (isUserNotFoundError(result.error)) {
            startCooldown();
            setNotice(genericNotice);
            return;
          }
          setFormError(
            friendlyAuthError(result.error, {
              flow: "reset",
              fallback: "Could not send a new code. Try again.",
            }),
          );
          return;
        }
      } catch (cause) {
        if (isUserNotFoundError(cause)) {
          startCooldown();
          setNotice(genericNotice);
          return;
        }
        setFormError(
          friendlyThrownError(cause, {
            flow: "reset",
            fallback: "Could not send a new code. Try again.",
          }),
        );
        return;
      }
      startCooldown();
      setNotice(genericNotice);
    } finally {
      setBusy(null);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const nextErrors: FieldErrors = {};
    if (needsName) {
      const nameError = validateName(name);
      if (nameError) nextErrors.name = nameError;
    }
    if (needsEmail) {
      const emailError = validateEmail(email);
      if (emailError) nextErrors.email = emailError;
    }
    if (mode === "sign-in") {
      const passwordError = validatePassword(password, "sign-in");
      if (passwordError) nextErrors.password = passwordError;
    }
    if (mode === "sign-up" || mode === "reset") {
      const passwordError = validatePassword(password, "new");
      if (passwordError) nextErrors.password = passwordError;
    }
    if (isCodeMode) {
      const codeError = validateOtp(code);
      if (codeError) nextErrors.code = codeError;
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      setFormError("");
      return;
    }

    const address = normalizeEmail(email);
    const otp = normalizeOtp(code);
    const displayName = name.trim();

    setBusy("submit");
    setFormError("");
    setErrors({});

    try {
      if (mode === "sign-up") {
        const result = await authClient.signUp.email({ email: address, password, name: displayName });
        if (result.error) {
          setFormError(
            friendlyAuthError(result.error, {
              flow: "sign-up",
              fallback: "Could not create your account. Try again.",
            }),
          );
          return;
        }
        if (result.data?.token) {
          finish();
          return;
        }
        await requireVerification(address, {
          failureNotice:
            "Account created. We couldn't send a code automatically — request a new code below.",
        });
        return;
      }

      if (mode === "verify") {
        const result = await authClient.emailOtp.verifyEmail({ email: address, otp });
        if (result.error) {
          setFormError(
            friendlyAuthError(result.error, {
              flow: "verify",
              fallback: "Could not verify that code. Try again.",
            }),
          );
          return;
        }
        const session = await authClient.getSession();
        if (verificationOutcome(Boolean(session.data?.user)) === "continue") {
          finish();
          return;
        }
        goTo("sign-in", { notice: "Email verified. Sign in to continue." });
        return;
      }

      if (mode === "recover") {
        const genericNotice =
          "If an account exists for that email, we sent a 6-digit code. Enter it below with a new password.";
        const advance = () => {
          goTo("reset", { notice: genericNotice });
          startCooldown();
        };
        let result: Awaited<ReturnType<typeof authClient.emailOtp.requestPasswordReset>>;
        try {
          result = await authClient.emailOtp.requestPasswordReset({ email: address });
        } catch (cause) {
          if (isUserNotFoundError(cause)) {
            advance();
            return;
          }
          setFormError(
            friendlyThrownError(cause, {
              flow: "recover",
              fallback: "Could not send a reset code. Try again.",
            }),
          );
          return;
        }
        if (result.error) {
          if (isUserNotFoundError(result.error)) {
            advance();
            return;
          }
          setFormError(
            friendlyAuthError(result.error, {
              flow: "recover",
              fallback: "Could not send a reset code. Try again.",
            }),
          );
          return;
        }
        goTo("reset", {
          notice: `If an account exists for ${address}, we sent a 6-digit code. Enter it below with a new password.`,
        });
        startCooldown();
        return;
      }

      if (mode === "reset") {
        const result = await authClient.emailOtp.resetPassword({ email: address, otp, password });
        if (result.error) {
          setFormError(
            friendlyAuthError(result.error, {
              flow: "reset",
              fallback: "Could not reset your password. Request a new code if this one expired.",
            }),
          );
          return;
        }
        goTo("sign-in", { notice: "Password updated. Sign in with your new password." });
        return;
      }

      // sign-in
      let result: Awaited<ReturnType<typeof authClient.signIn.email>>;
      try {
        result = await authClient.signIn.email({ email: address, password });
      } catch (cause) {
        if (isEmailNotVerifiedError(cause)) {
          await requireVerification(address, {
            failureNotice: `Verify ${address} to continue.`,
            successNotice: `We sent a new 6-digit code to ${address}.`,
          });
          return;
        }
        setFormError(friendlyThrownError(cause, { flow: "sign-in" }));
        return;
      }
      if (isEmailNotVerifiedError(result.error)) {
        await requireVerification(address, {
          failureNotice: `Verify ${address} to continue.`,
          successNotice: `We sent a new 6-digit code to ${address}.`,
        });
        return;
      }
      if (result.error) {
        setFormError(friendlyAuthError(result.error, { flow: "sign-in" }));
        return;
      }
      finish();
    } catch (cause) {
      setFormError(friendlyThrownError(cause, { flow: mode }));
    } finally {
      setBusy(null);
    }
  }

  const emailDescribedBy = errors.email
    ? "dp-auth-email-error"
    : undefined;
  const passwordDescribedBy = errors.password
    ? "dp-auth-password-error"
    : mode !== "sign-in"
      ? "dp-auth-password-hint"
      : undefined;
  const codeDescribedBy = errors.code ? "dp-auth-code-error" : "dp-auth-code-hint";

  return (
    <section
      className={`dp-account-card${variant === "dialog" ? " dp-account-card--dialog" : ""}`}
      data-mode={mode}
      aria-labelledby={headingId}
    >
      <header className="dp-auth-head">
        {variant === "dialog" ? (
          <Link className="dp-auth-brand dp-auth-brand--compact" href="/">
            DesignProof<span className="dp-auth-brand__dot" aria-hidden="true">.</span>
          </Link>
        ) : (
          <Link
            className="dp-auth-brand dp-auth-brand--compact dp-auth-brand--mobile"
            href="/"
            aria-label="DesignProof home"
          >
            DesignProof<span className="dp-auth-brand__dot" aria-hidden="true">.</span>
          </Link>
        )}
        <p className="dp-auth-eyebrow">{copy.eyebrow}</p>
        <h1 id={headingId} className="dp-auth-title">
          {copy.title}
        </h1>
        <p className="dp-auth-subtitle">{copy.subtitle}</p>
      </header>

      {!isCodeMode ? (
        <div className="dp-auth-tabs" role="group" aria-label="Account access">
          <button
            type="button"
            className="dp-auth-tab"
            aria-pressed={mode === "sign-in"}
            disabled={busy !== null}
            onClick={() => {
              if (mode !== "sign-in") goTo("sign-in");
            }}
          >
            Sign in
          </button>
          <button
            type="button"
            className="dp-auth-tab"
            aria-pressed={mode === "sign-up"}
            disabled={busy !== null}
            onClick={() => {
              if (mode !== "sign-up") goTo("sign-up");
            }}
          >
            Create account
          </button>
        </div>
      ) : null}

      {notice ? (
        <div className="dp-auth-notice" role="status" aria-live="polite">
          <Check className="dp-auth-notice__icon" aria-hidden="true" />
          <p>{notice}</p>
        </div>
      ) : null}

      {formError ? (
        <div className="dp-auth-alert" role="alert" tabIndex={-1} ref={alertRef}>
          <AlertCircle className="dp-auth-alert__icon" aria-hidden="true" />
          <p>{formError}</p>
        </div>
      ) : null}

      <form
        ref={formRef}
        className="dp-auth-form"
        onSubmit={submit}
        noValidate
        aria-busy={busy === "submit"}
      >
        {isCodeMode && !notice ? (
          <div className="dp-auth-recipient">
            <span className="dp-auth-recipient__label">Code sent to</span>
            <strong className="dp-auth-recipient__email">{email || "your email"}</strong>
          </div>
        ) : null}

        {needsName ? (
          <div className="dp-auth-field">
            <label htmlFor="dp-auth-name" className="dp-auth-label">
              Name
            </label>
            <input
              id="dp-auth-name"
              name="name"
              type="text"
              className="dp-auth-input"
              autoComplete="name"
              placeholder="Ada Lovelace"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                clearError("name");
              }}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? "dp-auth-name-error" : undefined}
              disabled={busy !== null}
              required
            />
            {errors.name ? (
              <p id="dp-auth-name-error" className="dp-auth-error">
                {errors.name}
              </p>
            ) : null}
          </div>
        ) : null}

        {needsEmail ? (
          <div className="dp-auth-field">
            <label htmlFor="dp-auth-email" className="dp-auth-label">
              Email
            </label>
            <input
              id="dp-auth-email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              className="dp-auth-input"
              placeholder="you@studio.com"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                clearError("email");
              }}
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={emailDescribedBy}
              disabled={busy !== null}
              required
            />
            {errors.email ? (
              <p id="dp-auth-email-error" className="dp-auth-error">
                {errors.email}
              </p>
            ) : null}
          </div>
        ) : null}

        {isCodeMode ? (
          <div className="dp-auth-field">
            <label htmlFor="dp-auth-code" className="dp-auth-label">
              Verification code
            </label>
            <input
              id="dp-auth-code"
              name="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              spellCheck={false}
              className="dp-auth-input dp-auth-input--code"
              placeholder="000000"
              value={code}
              onChange={(event) => {
                setCode(normalizeOtp(event.target.value));
                clearError("code");
              }}
              aria-invalid={errors.code ? true : undefined}
              aria-describedby={codeDescribedBy}
              disabled={busy !== null}
              required
            />
            {errors.code ? (
              <p id="dp-auth-code-error" className="dp-auth-error">
                {errors.code}
              </p>
            ) : (
              <p id="dp-auth-code-hint" className="dp-auth-hint">
                Six digits, no spaces.
              </p>
            )}
          </div>
        ) : null}

        {needsPassword ? (
          <div className="dp-auth-field">
            <div className="dp-auth-label-row">
              <label htmlFor="dp-auth-password" className="dp-auth-label">
                Password
              </label>
              {mode === "sign-in" ? (
                <button
                  type="button"
                  className="dp-auth-textlink dp-auth-textlink--small"
                  disabled={busy !== null}
                  onClick={() => goTo("recover")}
                >
                  Forgot password?
                </button>
              ) : null}
            </div>
            <div className="dp-auth-password-wrap">
              <input
                id="dp-auth-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
                className="dp-auth-input dp-auth-input--password"
                placeholder={mode === "sign-in" ? "Your password" : "At least 8 characters"}
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  clearError("password");
                }}
                aria-invalid={errors.password ? true : undefined}
                aria-describedby={passwordDescribedBy}
                disabled={busy !== null}
                required
              />
              <button
                type="button"
                className="dp-auth-reveal"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                disabled={busy !== null}
                onClick={() => setShowPassword((previous) => !previous)}
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
            {errors.password ? (
              <p id="dp-auth-password-error" className="dp-auth-error">
                {errors.password}
              </p>
            ) : mode !== "sign-in" ? (
              <div id="dp-auth-password-hint" className="dp-auth-strength">
                <p className="dp-auth-hint">Use at least 8 characters. Longer is stronger.</p>
                {password ? (
                  <div className="dp-auth-strength__meter" data-score={strength.score}>
                    <span className="dp-auth-strength__bar" aria-hidden="true" />
                    <span className="dp-auth-strength__bar" aria-hidden="true" />
                    <span className="dp-auth-strength__bar" aria-hidden="true" />
                    <span className="dp-auth-strength__label" aria-live="polite">
                      Strength: {strength.label}
                    </span>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {isCodeMode ? (
          <div className="dp-auth-resend">
            <span className="dp-auth-resend__text">Didn&apos;t get the email?</span>
            {resendReady ? (
              <button
                type="button"
                className="dp-auth-textlink"
                disabled={busy !== null}
                onClick={() => {
                  void resendCode();
                }}
              >
                {busy === "resend" ? "Sending…" : "Resend code"}
              </button>
            ) : (
              <span className="dp-auth-resend__wait" role="status" aria-live="polite">
                Resend in {secondsLeft}s
              </span>
            )}
          </div>
        ) : null}

        <button type="submit" className="dp-auth-submit" disabled={busy !== null}>
          {busy === "submit" ? (
            <>
              <span className="dp-auth-spinner" aria-hidden="true" />
              {copy.busy}
            </>
          ) : (
            <>
              {copy.submit}
              <ArrowRight className="dp-auth-submit__icon" aria-hidden="true" />
            </>
          )}
        </button>
      </form>

      {mode !== "sign-in" && mode !== "sign-up" ? (
      <footer className="dp-auth-footer">
        {mode === "recover" ? (
          <p>
            <button
              type="button"
              className="dp-auth-textlink dp-auth-textlink--back"
              disabled={busy !== null}
              onClick={() => goTo("sign-in")}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to sign in
            </button>
          </p>
        ) : null}
        {mode === "verify" ? (
          <p>
            <button
              type="button"
              className="dp-auth-textlink"
              disabled={busy !== null}
              onClick={() => goTo("sign-in", { clearEmail: true })}
            >
              Use a different email
            </button>
          </p>
        ) : null}
        {mode === "reset" ? (
          <p className="dp-auth-footer__split">
            <button
              type="button"
              className="dp-auth-textlink"
              disabled={busy !== null}
              onClick={() => goTo("recover", { clearEmail: true })}
            >
              Use a different email
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              className="dp-auth-textlink"
              disabled={busy !== null}
              onClick={() => goTo("sign-in")}
            >
              Back to sign in
            </button>
          </p>
        ) : null}
      </footer>
      ) : null}
    </section>
  );
}