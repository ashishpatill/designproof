"use client";

import type { ReactNode } from "react";
import "./shell.css";

export function AppShell({
  rail,
  children,
}: {
  rail: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="designproof-shell">
      {rail}
      <div className="designproof-shell__main">
        <div className="designproof-shell__body">{children}</div>
      </div>
    </div>
  );
}
