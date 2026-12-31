import { NextResponse } from "next/server";
import { renderBadgeSvg } from "@designproof/trust";

export const dynamic = "force-dynamic";

const STATUSES = new Set(["verified", "self-attested", "failed", "stale"]);

export async function GET(_request: Request, context: { params: { status: string } }) {
  const status = context.params.status.replace(/\.svg$/, "");
  if (!STATUSES.has(status)) {
    return NextResponse.json({ error: "unknown_badge_status" }, { status: 404 });
  }
  const svg = renderBadgeSvg(status as "verified" | "self-attested" | "failed" | "stale");
  return new NextResponse(svg, {
    status: 200,
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
}
