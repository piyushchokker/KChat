import { proxyDocumentRequest } from "@/lib/python-backend-proxy";

export async function GET(request: Request) {
  return proxyDocumentRequest(request, "/documents/upload");
}

export async function POST(request: Request) {
  return proxyDocumentRequest(request, "/documents/upload");
}
