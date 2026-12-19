import { requireAuthorizedAdmin } from "@/lib/admin-auth";
import { proxyDocumentRequest } from "@/lib/python-backend-proxy";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireAuthorizedAdmin();
    const { id } = await context.params;
    if (!id || id.length > 200) {
      return NextResponse.json({ error: "Invalid agent ID" }, { status: 400 });
    }
    return await proxyDocumentRequest(request, `/admin/agent-prompts/${encodeURIComponent(id)}`);
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
}
