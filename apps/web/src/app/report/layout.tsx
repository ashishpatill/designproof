import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Shared report — DesignProof",
  description: "A shared DesignProof report: named tells, evidence and the verdict for a captured page.",
};

export default function ReportLayout({ children }: { children: ReactNode }) {
  return children;
}
