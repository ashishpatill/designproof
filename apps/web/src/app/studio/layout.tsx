import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Studio — DesignProof",
  description:
    "Describe the product and the taste you want. DesignProof returns a rendered page you can review and approve stage by stage.",
};

export default function StudioLayout({ children }: { children: ReactNode }) {
  return children;
}
