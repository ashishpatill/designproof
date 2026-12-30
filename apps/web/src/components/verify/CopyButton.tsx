"use client";

import { useState } from "react";

type Props = {
  value: string;
  label: string;
  className?: string;
};

/** Small copy-to-clipboard control for receipt identifiers, hashes and commands. */
export default function CopyButton({ value, label, className = "vf__copy" }: Props) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard can be unavailable on insecure origins; leave state unchanged.
    }
  }

  return (
    <button
      type="button"
      className={className}
      onClick={copy}
      aria-label={`Copy ${label}`}
      data-copied={copied ? "true" : "false"}
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
