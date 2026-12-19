import { proxyDocumentRequest } from "@/lib/python-backend-proxy";

export async function GET(request: Request) {
  return proxyDocumentRequest(request, "/admin/metadata-options");
}

export async function PUT(request: Request) {
  return proxyDocumentRequest(request, "/admin/metadata-options");
}
