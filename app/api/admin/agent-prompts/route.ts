import { requireAuthorizedAdmin } from "@/lib/admin-auth";
import { proxyDocumentRequest } from "@/lib/python-backend-proxy";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireAuthorizedAdmin();
    return await proxyDocumentRequest(request, "/admin/agent-prompts");
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
}
