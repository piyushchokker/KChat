import "server-only";
import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase-server";
import { getPythonBackendBaseUrl } from "@/lib/python-backend-url";

function apiBase(): string | null {
  const configured = getPythonBackendBaseUrl();
  if (!configured) return null;
  const base = configured.replace(/\/+$/, "");
  return base.endsWith("/api") ? base : `${base}/api`;
}

export async function proxyDocumentRequest(request: Request, endpoint: string): Promise<Response> {
  const supabase = await createServerClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const base = apiBase();
  if (!base) {
    return NextResponse.json({ error: "Unified backend is not configured" }, { status: 503 });
  }

  const target = new URL(`${base}${endpoint}`);
  const incoming = new URL(request.url);
  target.search = incoming.search;
  const headers = new Headers({ Authorization: `Bearer ${session.access_token}` });
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("Content-Type", contentType);

  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer(),
      redirect: "manual",
      cache: "no-store",
    });
    const responseHeaders = new Headers({ "Cache-Control": "no-store" });
    for (const name of ["content-type", "content-disposition", "location"]) {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    let responseBody: BodyInit | null = upstream.body;
    if (!upstream.ok && upstream.headers.get("content-type")?.includes("application/json")) {
      const payload = await upstream.clone().json().catch(() => null) as
        | { detail?: unknown; error?: unknown; [key: string]: unknown }
        | null;
      if (payload && typeof payload === "object" && typeof payload.error !== "string") {
        const detail = payload.detail;
        const message = typeof detail === "string"
          ? detail
          : detail == null
            ? "Backend request failed"
            : JSON.stringify(detail);
        responseBody = JSON.stringify({ ...payload, error: message });
        responseHeaders.set("Content-Type", "application/json; charset=utf-8");
      }
    }
    return new Response(responseBody, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    return NextResponse.json({ error: "Unified backend is unavailable" }, { status: 502 });
  }
}
