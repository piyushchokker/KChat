"use client";

import { createBrowserClient } from "@/lib/supabase";
import { API_BASE_URL } from "@/utils/constants";

export async function backendFetch(endpoint: string, options: RequestInit = {}): Promise<Response> {
  const supabase = createBrowserClient();
  const { data: { session } } = await supabase.auth.getSession();
  const headers = new Headers(options.headers);
  if (session?.access_token) headers.set("Authorization", `Bearer ${session.access_token}`);
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return fetch(`${API_BASE_URL}${endpoint}`, { ...options, headers });
}

export async function backendJson<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const response = await backendFetch(endpoint, options);
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as
      | { detail?: unknown; error?: unknown; message?: unknown } | null;
    const message = payload?.detail ?? payload?.error ?? payload?.message;
    throw new Error(typeof message === "string" ? message : `Backend request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}
