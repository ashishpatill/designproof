import { createNeonAuth } from "@neondatabase/auth/next/server";
import { handleAuthProxy } from "@/lib/auth-proxy";
import { neonAuthConfig } from "@/lib/neon-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Neon Managed Auth catch-all (Better Auth pattern): GET/POST `/api/auth/*`
 * is proxied to the Neon Auth backend. Unconfigured deployments answer 503
 * with a generic message; upstream failures never leak provider internals.
 */
const deps = {
  config: neonAuthConfig,
  createHandler: (config: NonNullable<ReturnType<typeof neonAuthConfig>>) =>
    createNeonAuth({
      baseUrl: config.baseUrl,
      cookies: config.cookies,
    }).handler(),
};

export function GET(request: Request, ctx: { params: { all: string[] } }) {
  return handleAuthProxy(request, ctx.params.all, "GET", deps);
}

export function POST(request: Request, ctx: { params: { all: string[] } }) {
  return handleAuthProxy(request, ctx.params.all, "POST", deps);
}
