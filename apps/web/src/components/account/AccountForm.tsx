"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import "./account.css";

type Mode = "sign-in" | "sign-up" | "verify" | "recover" | "reset";

export function AccountForm({ initialMode = "sign-in", destination = "/studio", onSignedIn }: {
  initialMode?: "sign-in" | "sign-up";
  destination?: string;
  onSignedIn?: () => void;
}) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const title = { "sign-in": "Sign in", "sign-up": "Create your account", verify: "Verify your email", recover: "Reset your password", reset: "Choose a new password" }[mode];
  const needsPassword = mode === "sign-in" || mode === "sign-up" || mode === "reset";
  const needsCode = mode === "verify" || mode === "reset";

  function changeMode(next: Mode) {
    setMode(next);
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const address = email.trim().toLowerCase();
    const password = String(form.get("password") ?? "");
    const otp = String(form.get("code") ?? "").trim();
    setBusy(true);
    setError("");
    try {
      if (mode === "sign-up") {
        const result = await authClient.signUp.email({ email: address, password, name: String(form.get("name") ?? "").trim() });
        if (result.error) throw new Error(result.error.message || "Could not create an account.");
        if (result.data?.token) return finish();
        changeMode("verify");
      } else if (mode === "verify") {
        const result = await authClient.emailOtp.verifyEmail({ email: address, otp });
        if (result.error) throw new Error(result.error.message || "Check the code and try again.");
        const session = await authClient.getSession();
        if (session.data?.user) return finish();
        changeMode("sign-in");
      } else if (mode === "recover") {
        const result = await authClient.emailOtp.requestPasswordReset({ email: address });
        if (result.error) throw new Error(result.error.message || "Could not request a reset.");
        changeMode("reset");
      } else if (mode === "reset") {
        const result = await authClient.emailOtp.resetPassword({ email: address, otp, password });
        if (result.error) throw new Error(result.error.message || "Could not reset your password.");
        changeMode("sign-in");
      } else {
        const result = await authClient.signIn.email({ email: address, password });
        if (result.error?.code === "EMAIL_NOT_VERIFIED") {
          const sent = await authClient.emailOtp.sendVerificationOtp({ email: address, type: "email-verification" });
          if (sent.error) throw new Error(sent.error.message || "Could not send a verification code.");
          changeMode("verify");
        } else if (result.error) {
          throw new Error(result.error.message || "Could not sign in.");
        } else {
          finish();
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function finish() {
    if (onSignedIn) onSignedIn();
    else window.location.assign(destination);
  }

  return (
    <section className="dp-account-card">
      <Link className="dp-account-brand" href="/">DesignProof</Link>
      <h1 id="dp-account-title">{title}</h1>
      <p>{needsCode ? `Enter the code sent to ${email}.` : "Open your studio and manage your plan."}</p>
      <form onSubmit={submit} key={mode}>
        {mode === "sign-up" && <label>Name<input name="name" autoComplete="name" required /></label>}
        {!needsCode && <label>Email<input name="email" type="email" autoComplete="email" value={email}
          onChange={(event) => setEmail(event.target.value)} required /></label>}
        {needsCode && <label>Verification code<input name="code" autoComplete="one-time-code" inputMode="numeric" required /></label>}
        {needsPassword && <label>Password<input name="password" type="password"
          minLength={mode === "sign-in" ? undefined : 8}
          autoComplete={mode === "sign-in" ? "current-password" : "new-password"} required /></label>}
        {error && <p role="alert">{error}</p>}
        <button className="dp-account-submit" disabled={busy}>{busy ? "Please wait…" : title}</button>
      </form>
      <div className="dp-account-actions">
        <button type="button" disabled={busy} onClick={() => changeMode(mode === "sign-in" ? "sign-up" : "sign-in")}>
          {mode === "sign-in" ? "Create an account" : "Back to sign in"}
        </button>
        {mode === "sign-in" && <button type="button" disabled={busy} onClick={() => changeMode("recover")}>Forgot password?</button>}
      </div>
    </section>
  );
}
