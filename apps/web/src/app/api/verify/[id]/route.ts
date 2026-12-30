import { NextResponse } from "next/server";
import { loadVerifyPageData } from "@/lib/verify-records";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: { id: string } }) {
  const id = context.params.id;
  const data = await loadVerifyPageData(id);
  if (!data) {
    return NextResponse.json(
      { schemaVersion: 1, verifyId: id, status: "missing", badge: "failed", error: "verify_record_not_found" },
      { status: 404 },
    );
  }
  return NextResponse.json(data, {
    status: 200,
    headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}
