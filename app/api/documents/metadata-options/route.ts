import { proxyDocumentRequest } from "@/lib/python-backend-proxy";

export async function GET(request: Request) {
  return proxyDocumentRequest(request, "/documents/metadata-options");
}
