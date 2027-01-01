"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { ByokConfig, clearByok, loadByok, saveByok, byokHeaders } from "@/lib/byok";
import {
  formatCaptureHealth,
  type CaptureHealthPayload,
} from "@/lib/capture-honesty";
import { AccountPanel } from "@/components/account/AccountPanel";
import { reportBillingError } from "@/lib/billing/billing-events";

export function SettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const titleId = useId();
  const [config, setConfig] = useState<ByokConfig>({});
  const [saved, setSaved] = useState(false);
  const [testState, setTestState] = useState<"idle" | "testing" | "ok" | "error">("idle");
  const [testMessage, setTestMessage] = useState("");
  const [captureHealth, setCaptureHealth] = useState<CaptureHealthPayload | null>(null);
  const [captureHealthState, setCaptureHealthState] = useState<"idle" | "loading" | "error">("idle");
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [canScrollDown, setCanScrollDown] = useState(false);

  useEffect(() => {
    if (!open) return;
    const el = bodyRef.current;
    if (!el) return;
    const update = () => {
      setCanScrollDown(el.scrollHeight - el.scrollTop - el.clientHeight > 24);
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    const timer = window.setInterval(update, 400);
    return () => {
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.clearInterval(timer);
    };
  }, [open]);

  const scrollDown = () => {
    const el = bodyRef.current;
    if (!el) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ top: Math.round(el.clientHeight * 0.78), behavior: reduce ? "auto" : "smooth" });
  };

  useEffect(() => {
    if (!open) return;
    setConfig(loadByok());
    setSaved(false);
    setTestState("idle");
    setTestMessage("");
    setCaptureHealth(null);
    setCaptureHealthState("loading");
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/health/capture", { cache: "no-store" });
        const data = (await res.json().catch(() => ({}))) as CaptureHealthPayload;
        if (cancelled) return;
        setCaptureHealth(data);
        setCaptureHealthState("idle");
      } catch {
        if (cancelled) return;
        setCaptureHealth(null);
        setCaptureHealthState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (!active || active === first || !dialog.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !dialog.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    const first = dialog?.querySelector<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    (first ?? dialog)?.focus();
    return () => {
      if (opener && typeof opener.focus === "function" && document.contains(opener)) {
        opener.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  const save = () => {
    saveByok(config);
    setSaved(true);
  };

  const testVoice = async () => {
    setTestState("testing");
    setTestMessage("");
    try {
      saveByok(config);
      const res = await fetch("/api/voice", {
        method: "POST",
        headers: byokHeaders(),
        body: JSON.stringify({ transcript: "warmer, more editorial, less shadow" }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { code?: unknown; error?: unknown } | null;
        reportBillingError(res.status, errBody);
        throw new Error(
          typeof errBody?.error === "string" && errBody.error ? errBody.error : `Voice API ${res.status}`,
        );
      }
      const data = (await res.json()) as { source?: string; presetId?: string };
      setTestState("ok");
      setTestMessage(
        data.source === "gemini"
          ? `Gemini connected · preset ${data.presetId ?? "ok"}`
          : "Deterministic parse OK (no Gemini key — still works)",
      );
    } catch (error) {
      setTestState("error");
      setTestMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const captureLine = formatCaptureHealth(captureHealth, captureHealthState);
  const captureOk = captureHealthState === "idle" && captureHealth?.ok === true;

  return (
    <div className="designproof-dialog-backdrop" role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="designproof-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="designproof-dialog__head">
          <div>
            <h2 id={titleId} className="designproof-dialog__title">
              Settings
            </h2>
            <p className="designproof-dialog__sub">
              Account, plan, and API keys in one place.
            </p>
          </div>
          <button
            type="button"
            className="designproof-dialog__close"
            aria-label="Close settings"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="designproof-dialog__body" ref={bodyRef}>
          <AccountPanel>
            <section className="designproof-dialog__section" aria-labelledby="designproof-settings-keys-title">
            <div className="designproof-dialog__section-head">
              <h3 id="designproof-settings-keys-title" className="designproof-dialog__section-title">
                Keys &amp; integrations
              </h3>
              <p className="designproof-dialog__section-copy">
                Bring your own keys for richer taste verdicts and patch drafts. They stay in this
                browser; capture and diagnosis work without them.
              </p>
            </div>

            <label className="designproof-dialog__label" htmlFor="designproof-byok-gemini">
              <span className="designproof-dialog__label-row">
                Gemini API key
                <span className="designproof-dialog__optional">Optional</span>
              </span>
              <input
                id="designproof-byok-gemini"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={config.geminiApiKey ?? ""}
                onChange={(e) => setConfig((c) => ({ ...c, geminiApiKey: e.target.value }))}
                placeholder="Paste your Gemini key"
              />
            </label>

            <label className="designproof-dialog__label" htmlFor="designproof-byok-cursor">
              <span className="designproof-dialog__label-row">
                Cursor API key
                <span className="designproof-dialog__optional">Optional</span>
              </span>
              <input
                id="designproof-byok-cursor"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={config.cursorApiKey ?? ""}
                onChange={(e) => setConfig((c) => ({ ...c, cursorApiKey: e.target.value }))}
                placeholder="Paste your Cursor key"
              />
            </label>

            <div className="designproof-dialog__actions">
              <button
                type="button"
                onClick={save}
                className="designproof-dialog__btn designproof-dialog__btn--primary"
              >
                {saved ? "Saved" : "Save keys"}
              </button>
              <button
                type="button"
                onClick={() => {
                  void testVoice();
                }}
                disabled={testState === "testing"}
                className="designproof-dialog__btn"
              >
                {testState === "testing" ? "Testing…" : "Test voice"}
              </button>
              <button
                type="button"
                onClick={() => {
                  clearByok();
                  setConfig({});
                  setSaved(false);
                }}
                className="designproof-dialog__linkbtn"
              >
                Clear keys
              </button>
            </div>
            {testMessage ? (
              <p
                className="designproof-dialog__msg"
                data-error={testState === "error" ? "true" : "false"}
              >
                {testMessage}
              </p>
            ) : null}
            <p
              className="designproof-dialog__status"
              data-ok={captureOk ? "true" : "false"}
              data-loading={captureHealthState === "loading" ? "true" : "false"}
              role="status"
              aria-live="polite"
            >
              {captureLine}
            </p>
            <details className="designproof-dialog__notes">
              <summary>How keys are handled</summary>
              <p className="designproof-dialog__note">
              Live capture uses server Playwright (or <code>DESIGNPROOF_CAPTURE_API_URL</code>). Browser
              settings do not override that URL.
            </p>
            <p className="designproof-dialog__note designproof-dialog__note--boxed">
              Deterministic core (capture → fingerprint → detect → reconcile) makes zero LLM calls.
              Missing Gemini or Cursor keys fall back to local parsers — not a live-capture
              substitute. Offline fixture is opt-in only.
            </p>
            </details>
            </section>
          </AccountPanel>
        </div>
        {canScrollDown ? (
          <div className="designproof-dialog__morebar">
            <button
              type="button"
              className="designproof-dialog__more"
              onClick={scrollDown}
              aria-label="Scroll down to API keys & integrations"
            >
              API keys &amp; integrations
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
