import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase-server";
import { getPythonBackendBaseUrl } from "@/lib/python-backend-url";

function backendDocumentsBase(): string | null {
  const configured = getPythonBackendBaseUrl();
  if (!configured) return null;
  const base = configured.replace(/\/+$/, "");
  return base.endsWith("/api") ? base : `${base}/api`;
}

/** Keep the browser download same-origin while the backend authorizes and signs storage access. */
export async function GET(request: Request) {
  const supabase = await createServerClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(request.url);
  const path = url.searchParams.get("path")?.trim();
  if (!path) return NextResponse.json({ error: "Missing storage path" }, { status: 400 });
  const base = backendDocumentsBase();
  if (!base) return NextResponse.json({ error: "Unified backend is not configured" }, { status: 503 });

  const backendUrl = new URL(`${base}/documents/download`);
  backendUrl.searchParams.set("path", path);
  const filename = url.searchParams.get("filename")?.trim();
  if (filename) backendUrl.searchParams.set("filename", filename);

  try {
    const response = await fetch(backendUrl, {
      headers: { Authorization: `Bearer ${session.access_token}` },
      redirect: "manual",
      cache: "no-store",
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (location) {
        const redirect = NextResponse.redirect(location, 307);
        redirect.headers.set("Cache-Control", "private, no-store");
        return redirect;
      }
    }
    const payload = await response.json().catch(() => null) as { detail?: string; error?: string } | null;
    return NextResponse.json(
      { error: payload?.detail ?? payload?.error ?? "Document download failed" },
      { status: response.status || 502 },
    );
  } catch {
    return NextResponse.json({ error: "Unified backend is unavailable" }, { status: 502 });
  }
}
