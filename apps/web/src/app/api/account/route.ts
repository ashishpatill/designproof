import { handleAccountDelete, handleAccountGet, handleAccountPatch } from "@/lib/account-service";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handleAccountGet(request);
}

export function PATCH(request: Request) {
  return handleAccountPatch(request);
}

export function DELETE(request: Request) {
  return handleAccountDelete(request);
}
