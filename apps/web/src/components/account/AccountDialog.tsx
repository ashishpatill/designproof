"use client";

import { useEffect, useRef } from "react";
import { AccountForm } from "./AccountForm";

export function AccountDialog({ onClose, onSignedIn }: { onClose: () => void; onSignedIn: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="dp-account-dialog" aria-labelledby="dp-account-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <button type="button" className="dp-account-close" aria-label="Close sign-in" onClick={onClose}>×</button>
      <AccountForm onSignedIn={onSignedIn} />
    </dialog>
  );
}
