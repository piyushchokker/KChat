import "server-only";

function validateBackendUrl(raw: string | undefined): URL | null {
  if (!raw?.trim()) return null;
  try {
    const url = new URL(raw.trim());
    const hostname = url.hostname.toLowerCase();
    const isLoopback = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname);
    const allowedHttpHosts = (process.env.PYTHON_BACKEND_HTTP_ALLOWED_HOSTS ?? "")
      .split(",")
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean);
    const isHttpHostAllowed = allowedHttpHosts.includes(hostname);
    if (url.username || url.password || url.search || url.hash) return null;
    if (
      url.protocol !== "https:" &&
      !(url.protocol === "http:" && (isHttpHostAllowed || (isLoopback && process.env.NODE_ENV !== "production")))
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

/** Validated server-to-server origin; HTTP is allowed only for explicitly approved hosts or local development. */
export function getPythonBackendBaseUrl(): string | null {
  const url = validateBackendUrl(process.env.PYTHON_BACKEND_URL);
  return url ? url.toString().replace(/\/+$/, "") : null;
}

/** Optional session URL override is subject to the same transport checks. */
export function getPythonBackendSessionUrl(): string | null {
  const override = process.env.PYTHON_BACKEND_SESSION_URL?.trim();
  if (override) {
    const url = validateBackendUrl(override);
    return url?.toString() ?? null;
  }
  const base = getPythonBackendBaseUrl();
  return base ? `${base}/session` : null;
}
