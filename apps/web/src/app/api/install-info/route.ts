import { NextResponse } from "next/server";
import { buildInstallInfo } from "@designproof/schema";

/** Single source of truth for MCP/CLI install snippets (docs/11). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const launch = url.searchParams.get("launch") === "designproof-mcp" ? "designproof-mcp" : "pnpm";
  const info = buildInstallInfo({
    launch,
    fixtureUrl: process.env.DESIGNPROOF_FIXTURE_URL?.trim() || undefined,
    webUrl: process.env.DESIGNPROOF_WEB_URL?.trim() || undefined,
    offlineReportPath: process.env.DESIGNPROOF_REPORT_ARTIFACT?.trim() || undefined,
  });
  return NextResponse.json(info);
}
