import { proxyDocumentRequest } from "@/lib/python-backend-proxy";

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function forward(request: Request, context: RouteContext) {
  const { id } = await context.params;
  return proxyDocumentRequest(request, `/documents/${encodeURIComponent(id)}`);
}

export async function GET(request: Request, context: RouteContext) {
  return forward(request, context);
}

export async function PATCH(request: Request, context: RouteContext) {
  return forward(request, context);
}

export async function DELETE(request: Request, context: RouteContext) {
  return forward(request, context);
}
