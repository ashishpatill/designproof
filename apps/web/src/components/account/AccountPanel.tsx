"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { AlertCircle, Check } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { friendlyAuthError, friendlyThrownError } from "@/lib/auth-errors";
import { validateName } from "@/lib/auth-validation";
import { SettingsPlanSection, type PlanChipState } from "@/components/billing";
import "./account.css";

export interface AccountUser {
  email?: string | null;
  name?: string | null;
}

export interface AccountApiResponse {
  signedIn?: boolean;
  plan?: PlanChipState["plan"];
  user?: AccountUser | null;
  message?: string;
}

type LoadState = "loading" | "ready" | "unavailable";

/**
 * Account section for Settings: live plan + profile + password change + sign
 * out + account deletion. Reads/writes `/api/account`; every mutation re-checks
 * the session and origin server-side. No optimistic claims: if the plan cannot
 * be resolved we say so instead of rendering "Free".
 */
export function AccountPanel({ children }: { children?: ReactNode } = {}) {
  const titleId = useId();
  const deleteErrorId = useId();
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState<LoadState>("loading");
  const [account, setAccount] = useState<AccountApiResponse | null>(null);
  const [actionError, setActionError] = useState("");
  const [signingOut, setSigningOut] = useState(false);

  // Display-name editing
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [nameError, setNameError] = useState("");
  const [nameNotice, setNameNotice] = useState("");
  const [savingName, setSavingName] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const editNameRef = useRef<HTMLButtonElement>(null);

  // Password change
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [passwordNotice, setPasswordNotice] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const passwordToggleRef = useRef<HTMLButtonElement>(null);
  const currentPasswordRef = useRef<HTMLInputElement>(null);
  const deleteSubmitRef = useRef<HTMLButtonElement>(null);
  const deleteToggleRef = useRef<HTMLButtonElement>(null);

  // Deletion
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);

  // After an inline form closes (or a submit button re-enables), return focus
  // to the control that opened it so keyboard users are not dropped on <body>.
  const restoreFocusRef = useRef<"editName" | "password" | "delete" | "deleteToggle" | null>(null);
  useEffect(() => {
    const target = restoreFocusRef.current;
    if (target === "editName" && !editingName) {
      editNameRef.current?.focus();
      restoreFocusRef.current = null;
    } else if (target === "password" && !passwordOpen) {
      passwordToggleRef.current?.focus();
      restoreFocusRef.current = null;
    } else if (target === "deleteToggle" && !deleteOpen) {
      deleteToggleRef.current?.focus();
      restoreFocusRef.current = null;
    } else if (target === "delete" && !deleting) {
      deleteSubmitRef.current?.focus();
      restoreFocusRef.current = null;
    }
  }, [editingName, passwordOpen, deleteOpen, deleting]);

  useEffect(() => {
    if (passwordOpen) currentPasswordRef.current?.focus();
  }, [passwordOpen]);

  useEffect(() => {
    const controller = new AbortController();
    setState("loading");
    setActionError("");
    setDeleteOpen(false);
    setDeletePassword("");
    setDeleteConfirm("");
    setDeleteError("");
    setPasswordOpen(false);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPasswordError("");
    setPasswordNotice("");

    void fetch("/api/account", {
      signal: controller.signal,
      cache: "no-store",
      credentials: "same-origin",
    })
      .then(async (response) => {
        const data = (await response.json().catch(() => null)) as AccountApiResponse | null;
        if (controller.signal.aborted) return;
        if (response.status === 401 || data?.signedIn === false) {
          setAccount({ signedIn: false, plan: null });
          setState("ready");
          return;
        }
        if (data?.signedIn === true) {
          setAccount(data);
          setNameDraft(data.user?.name ?? "");
          setState("ready");
          return;
        }
        setAccount(null);
        setState("unavailable");
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof DOMException && error.name === "AbortError") return;
        setAccount(null);
        setState("unavailable");
      });

    return () => controller.abort();
  }, [reloadKey]);

  useEffect(() => {
    if (editingName) nameInputRef.current?.focus();
  }, [editingName]);

  const signedIn = account?.signedIn === true;
  const planState: PlanChipState | null = signedIn && account?.plan ? { plan: account.plan } : null;
  const displayName = account?.user?.name?.trim() || "";
  const email = account?.user?.email?.trim() || "";

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingName) return;
    const validation = validateName(nameDraft);
    if (validation) {
      setNameError(validation);
      return;
    }
    setSavingName(true);
    setNameError("");
    setNameNotice("");
    try {
      const response = await fetch("/api/account", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: nameDraft.trim() }),
      });
      const data = (await response.json().catch(() => null)) as
        | (AccountApiResponse & { ok?: boolean; user?: AccountUser | null })
        | null;
      if (!response.ok || !data?.ok) {
        if (response.status === 401) {
          setAccount({ signedIn: false, plan: null });
          setEditingName(false);
          setActionError("Your session has expired. Sign in again.");
          return;
        }
        setNameError(data?.message || "Could not update your name. Try again.");
        return;
      }
      const savedName = data.user?.name?.trim() || nameDraft.trim();
      setAccount((previous) =>
        previous
          ? { ...previous, user: { email: previous.user?.email ?? null, name: savedName } }
          : previous,
      );
      setNameDraft(savedName);
      restoreFocusRef.current = "editName";
      setEditingName(false);
      setNameNotice("Display name updated.");
    } catch {
      setNameError("Could not reach the server. Check your connection and try again.");
    } finally {
      setSavingName(false);
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingPassword) return;
    setPasswordError("");
    setPasswordNotice("");
    if (!currentPassword) {
      setPasswordError("Enter your current password.");
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError("Use at least 8 characters for your new password.");
      return;
    }
    if (newPassword.length > 128) {
      setPasswordError("Use 128 characters or fewer for your new password.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New passwords do not match.");
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError("Choose a password that differs from your current one.");
      return;
    }
    setSavingPassword(true);
    try {
      const result = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      });
      if (result.error) {
        setPasswordError(
          friendlyAuthError(result.error, {
            flow: "account",
            fallback: "Could not update your password. Try again.",
          }),
        );
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      restoreFocusRef.current = "password";
      setPasswordOpen(false);
      setPasswordNotice("Password updated. Other sessions have been signed out.");
    } catch (cause) {
      setPasswordError(
        friendlyThrownError(cause, {
          flow: "account",
          fallback: "Could not update your password. Try again.",
        }),
      );
    } finally {
      setSavingPassword(false);
    }
  }

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    setActionError("");
    try {
      const result = await authClient.signOut();
      if (result.error) {
        setActionError("Could not sign out. Try again.");
        return;
      }
      // Full navigation guarantees server components re-render signed out.
      window.location.assign("/");
    } catch {
      setActionError("Could not sign out. Try again.");
    } finally {
      setSigningOut(false);
    }
  }

  async function deleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (deleting) return;
    setDeleteError("");
    if (!deletePassword) {
      setDeleteError("Enter your current password to delete your account.");
      return;
    }
    if (deletePassword.length > 128) {
      setDeleteError("Current password is incorrect.");
      return;
    }
    if (deleteConfirm !== "DELETE") {
      setDeleteError("Type DELETE exactly to confirm account deletion.");
      return;
    }
    restoreFocusRef.current = "delete";
    setDeleting(true);
    try {
      const response = await fetch("/api/account", {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirm: "DELETE", password: deletePassword }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; message?: string; deleted?: boolean }
        | null;
      if (!response.ok || !data?.ok) {
        setDeleteError(data?.message || "Could not delete your account. Try again.");
        return;
      }
      window.location.assign("/");
    } catch {
      setDeleteError("Could not reach the server. Check your connection and try again.");
    } finally {
      setDeleting(false);
    }
  }

  if (state === "loading") {
    return (
      <div className="dp-account-panel" aria-live="polite" aria-busy="true">
        <div className="dp-account-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <p className="dp-account-sr-only" role="status">
          Loading account…
        </p>
      </div>
    );
  }

  if (state === "unavailable") {
    return (
      <div className="dp-account-panel">
        <div role="alert">
          <p className="dp-account-panel__copy">Account information is unavailable right now. Try again.</p>
        </div>
        <div className="dp-account-actions">
          <button
            type="button"
            className="dp-account-btn dp-account-btn--ghost"
            onClick={() => setReloadKey((value) => value + 1)}
          >
            Try again
          </button>
        </div>
        {children}
      </div>
    );
  }

  if (!signedIn) {
    return (
      <div className="dp-account-panel">
        <p className="dp-account-panel__copy">
          Sign in to see your plan, update your profile and manage your sessions.
        </p>
        <div className="dp-account-actions">
          <Link href="/auth/sign-in" className="dp-account-btn dp-account-btn--primary">
            Sign in or create an account
          </Link>
        </div>
        {children}
      </div>
    );
  }

  return (
    <div className="dp-account-panel" aria-labelledby={titleId}>
      <div className="dp-account-head">
      <h3 id={titleId} className="dp-account-section__title">
        Account
      </h3>
      <div className="dp-account-identity">
        <div className="dp-account-identity__text">
          <p className="dp-account-identity__name">
            {displayName || email || "Signed in"}
          </p>
          {email ? <p className="dp-account-identity__email">{email}</p> : null}
        </div>
        <div className="dp-account-identity__actions">
          {!editingName ? (
            <button
              ref={editNameRef}
              type="button"
              className="dp-account-btn dp-account-btn--ghost"
              disabled={deleting}
              onClick={() => {
                restoreFocusRef.current = null;
                setEditingName(true);
                setNameDraft(displayName);
                setNameError("");
                setNameNotice("");
              }}
            >
              Edit name
            </button>
          ) : null}
          <button
            type="button"
            className="dp-account-btn dp-account-btn--ghost"
            disabled={signingOut || deleting}
            onClick={() => {
              void signOut();
            }}
          >
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </div>
      </div>

      {editingName ? (
        <form className="dp-account-form" onSubmit={saveName} noValidate>
          <label htmlFor="dp-account-name" className="dp-account-field-label">
            Display name
          </label>
          <div className="dp-account-inline-form">
            <input
              ref={nameInputRef}
              id="dp-account-name"
              name="name"
              type="text"
              className="dp-account-input"
              autoComplete="name"
              value={nameDraft}
              disabled={savingName}
              onChange={(event) => {
                setNameDraft(event.target.value);
                if (nameError) setNameError("");
              }}
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? "dp-account-name-error" : undefined}
            />
            <button type="submit" className="dp-account-btn dp-account-btn--primary" disabled={savingName}>
              {savingName ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              className="dp-account-btn dp-account-btn--ghost"
              disabled={savingName}
              onClick={() => {
                restoreFocusRef.current = "editName";
                setEditingName(false);
                setNameDraft(displayName);
                setNameError("");
              }}
            >
              Cancel
            </button>
          </div>
          {nameError ? (
            <p id="dp-account-name-error" className="dp-account-error" role="alert">
              {nameError}
            </p>
          ) : null}
        </form>
      ) : null}

      {nameNotice ? (
        <p className="dp-account-success" role="status">
          <Check className="h-4 w-4" aria-hidden="true" />
          {nameNotice}
        </p>
      ) : null}

      {actionError ? (
        <p className="dp-account-inline-error" role="alert">
          <AlertCircle className="h-4 w-4" aria-hidden="true" />
          {actionError}
        </p>
      ) : null}

      {planState ? (
        <SettingsPlanSection planState={planState} />
      ) : (
        <section className="billing-plan" aria-labelledby="dp-account-plan-unavailable">
          <div className="billing-plan__head">
            <h3 id="dp-account-plan-unavailable" className="billing-plan__title">
              Plan
            </h3>
          </div>
          <p className="billing-plan__body" role="status">
            Your plan is temporarily unavailable. We won&apos;t display Free while your plan is unknown.
          </p>
          <div className="billing-plan__actions">
            <Link className="billing-btn billing-btn--ghost" href="/pricing">
              Compare plans
            </Link>
          </div>
        </section>
      )}

      <section className="dp-account-section" aria-labelledby="dp-account-password-title">
        <div className="dp-account-section__head">
          <div>
            <h3 id="dp-account-password-title" className="dp-account-section__title">
              Password
            </h3>
            <p className="dp-account-section__copy">
              Changing your password signs out every other browser session.
            </p>
          </div>
          {!passwordOpen ? (
            <button
              ref={passwordToggleRef}
              type="button"
              className="dp-account-btn dp-account-btn--ghost"
              disabled={deleting}
              onClick={() => {
                restoreFocusRef.current = null;
                setPasswordOpen(true);
                setPasswordNotice("");
                setPasswordError("");
              }}
            >
              Change password
            </button>
          ) : null}
        </div>

        {passwordOpen ? (
          <form className="dp-account-form" onSubmit={changePassword} noValidate>
            <label htmlFor="dp-account-current-password" className="dp-account-field-label">
              Current password
            </label>
            <input
              ref={currentPasswordRef}
              id="dp-account-current-password"
              type="password"
              autoComplete="current-password"
              className="dp-account-input"
              value={currentPassword}
              disabled={savingPassword}
              onChange={(event) => {
                setCurrentPassword(event.target.value);
                if (passwordError) setPasswordError("");
              }}
              aria-invalid={passwordError ? true : undefined}
              aria-describedby={passwordError ? "dp-account-password-error" : undefined}
            />
            <label htmlFor="dp-account-new-password" className="dp-account-field-label">
              New password
            </label>
            <input
              id="dp-account-new-password"
              type="password"
              autoComplete="new-password"
              className="dp-account-input"
              value={newPassword}
              disabled={savingPassword}
              onChange={(event) => {
                setNewPassword(event.target.value);
                if (passwordError) setPasswordError("");
              }}
              aria-describedby={passwordError ? "dp-account-password-error" : undefined}
            />
            <label htmlFor="dp-account-confirm-password" className="dp-account-field-label">
              Confirm new password
            </label>
            <input
              id="dp-account-confirm-password"
              type="password"
              autoComplete="new-password"
              className="dp-account-input"
              value={confirmPassword}
              disabled={savingPassword}
              onChange={(event) => {
                setConfirmPassword(event.target.value);
                if (passwordError) setPasswordError("");
              }}
              aria-describedby={passwordError ? "dp-account-password-error" : undefined}
            />
            {passwordError ? (
              <p id="dp-account-password-error" className="dp-account-error" role="alert">
                {passwordError}
              </p>
            ) : null}
            <div className="dp-account-inline-form">
              <button type="submit" className="dp-account-btn dp-account-btn--primary" disabled={savingPassword}>
                {savingPassword ? "Updating…" : "Update password"}
              </button>
              <button
                type="button"
                className="dp-account-btn dp-account-btn--ghost"
                disabled={savingPassword}
                onClick={() => {
                  restoreFocusRef.current = "password";
                  setPasswordOpen(false);
                  setCurrentPassword("");
                  setNewPassword("");
                  setConfirmPassword("");
                  setPasswordError("");
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : null}

        {passwordNotice ? (
          <p className="dp-account-success" role="status">
            <Check className="h-4 w-4" aria-hidden="true" />
            {passwordNotice}
          </p>
        ) : null}
      </section>

{children}

      <section className="dp-account-danger" aria-labelledby="dp-account-danger-title">
        <div className="dp-account-danger__head">
          <div>
            <h3 id="dp-account-danger-title" className="dp-account-danger__title">
              Delete account
            </h3>
            <p className="dp-account-danger__copy">
              Permanently removes your account and sign-in. This cannot be undone.
            </p>
          </div>
          <button
            ref={deleteToggleRef}
            type="button"
            className="dp-account-btn dp-account-btn--danger-ghost"
            aria-expanded={deleteOpen}
            disabled={deleting}
            onClick={() => {
              restoreFocusRef.current = null;
              setDeleteOpen((open) => !open);
              setDeletePassword("");
              setDeleteConfirm("");
              setDeleteError("");
            }}
          >
            {deleteOpen ? "Cancel" : "Delete account…"}
          </button>
        </div>

        {deleteOpen ? (
          <form className="dp-account-form" onSubmit={deleteAccount} noValidate>
            <p className="dp-account-danger__warn">
              Type <strong>DELETE</strong> and enter your current password to confirm. This action is
              immediate.
            </p>
            <label htmlFor="dp-account-delete-password" className="dp-account-field-label">
              Current password
            </label>
            <input
              id="dp-account-delete-password"
              type="password"
              autoComplete="current-password"
              className="dp-account-input"
              value={deletePassword}
              disabled={deleting}
              onChange={(event) => {
                setDeletePassword(event.target.value);
                if (deleteError) setDeleteError("");
              }}
              aria-invalid={deleteError ? true : undefined}
              aria-describedby={deleteError ? deleteErrorId : undefined}
            />
            <label htmlFor="dp-account-delete-confirm" className="dp-account-field-label">
              Type DELETE to confirm
            </label>
            <input
              id="dp-account-delete-confirm"
              type="text"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              className="dp-account-input"
              value={deleteConfirm}
              disabled={deleting}
              onChange={(event) => {
                setDeleteConfirm(event.target.value);
                if (deleteError) setDeleteError("");
              }}
              aria-invalid={deleteError ? true : undefined}
              aria-describedby={deleteError ? deleteErrorId : undefined}
            />
            {deleteError ? (
              <p id={deleteErrorId} className="dp-account-error" role="alert">
                {deleteError}
              </p>
            ) : null}
            <div className="dp-account-inline-form">
              <button ref={deleteSubmitRef} type="submit" className="dp-account-btn dp-account-btn--danger" disabled={deleting}>
                {deleting ? "Deleting…" : "Delete my account"}
              </button>
              <button
                type="button"
                className="dp-account-btn dp-account-btn--ghost"
                disabled={deleting}
                onClick={() => {
                  restoreFocusRef.current = "deleteToggle";
                  setDeleteOpen(false);
                  setDeletePassword("");
                  setDeleteConfirm("");
                  setDeleteError("");
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : null}
      </section>
    </div>
  );
}

