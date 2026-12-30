import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AuthScreen } from "@/components/account/AuthScreen";
import { isAuthView, safeNextPath } from "@/lib/auth-redirect";
import { getSessionFromRequest, neonAuthConfigured } from "@/lib/neon-auth";

export const dynamic = "force-dynamic";

export function generateMetadata({ params }: { params: { view: string } }): Metadata {
  const title =
    params.view === "sign-up"
      ? "Create account — DesignProof"
      : "Sign in — DesignProof";
  return {
    title,
    description:
      "Sign in or create a DesignProof account to run hosted generation and manage your plan.",
    robots: { index: false, follow: false },
  };
}

export default async function AuthPage({
  params,
  searchParams,
}: {
  params: { view: string };
  searchParams?: { next?: string | string[] };
}) {
  if (!isAuthView(params.view)) notFound();

  const destination = safeNextPath(
    typeof searchParams?.next === "string" ? searchParams.next : undefined,
  );

  // If the visitor already has a valid session, skip the form. Session
  // resolution fails closed: a provider outage shows the form, never a redirect
  // into a protected destination.
  if (neonAuthConfigured()) {
    const cookieHeader = cookies()
      .getAll()
      .map((cookie) => `${cookie.name}=${cookie.value}`)
      .join("; ");
    if (cookieHeader) {
      const session = await getSessionFromRequest(
        new Request("https://designproof.local/auth", {
          headers: { cookie: cookieHeader },
        }),
      );
      if (session) redirect(destination);
    }
  }

  return <AuthScreen view={params.view} destination={destination} />;
}
