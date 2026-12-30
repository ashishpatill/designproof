import { NextResponse, type NextRequest } from "next/server";
import { createNeonAuth } from "@neondatabase/auth/next/server";
import { neonAuthConfig } from "@/lib/neon-auth";

/**
 * Neon Auth middleware for Next.js 14. Hosted generation endpoints themselves
 * gate hard in-route (see lib/hosted-access.ts); this only refreshes sessions
 * on protected paths. We deliberately do NOT redirect the whole app behind
 * sign-in: BYOK capture flows must stay usable signed-out.
 */
export function middleware(request: NextRequest) {
  const config = neonAuthConfig();
  if (!config) return NextResponse.next();
  try {
    return createNeonAuth({
      baseUrl: config.baseUrl,
      cookies: config.cookies,
    }).middleware({})(request);
  } catch (error) {
    // Session refresh failure must not brick studio/showcase; in-route gates
    // still enforce auth on every hosted operation.
    console.error("[auth] middleware session refresh failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return NextResponse.next();
  }
}

export const config = {
  matcher: ["/studio/:path*", "/showcase/:path*"],
};
