"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { AccountForm } from "./AccountForm";

export function AccountDialog({
  onClose,
  onSignedIn,
}: {
  onClose: () => void;
  onSignedIn?: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
    // Start at the first form field, not the close button native dialog picks.
    const frame = window.requestAnimationFrame(() => {
      dialog.querySelector<HTMLInputElement>("input")?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
      if (dialog.open) dialog.close();
      if (opener && document.contains(opener)) opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="dp-account-dialog"
      aria-labelledby="dp-account-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="dp-account-dialog__panel">
        <button
          type="button"
          className="dp-account-close"
          aria-label="Close sign-in"
          onClick={onClose}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
        <AccountForm variant="dialog" onSignedIn={onSignedIn} headingId="dp-account-title" />
      </div>
    </dialog>
  );
}
