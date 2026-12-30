import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Create — DesignProof",
  description:
    "Start a site from a brief, diagnose a live URL or open the offline proof report. DesignProof captures, names and repairs what makes a page feel generic.",
};

export default function CreateLayout({ children }: { children: ReactNode }) {
  return children;
}
