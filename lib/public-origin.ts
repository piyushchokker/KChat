import "server-only";

/** Resolve the canonical app origin for redirects without trusting request Host headers. */
export function getPublicAppOrigin(request: Request): string | null {
  const configured =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    process.env.APP_URL?.trim();

  if (configured) {
    try {
      const url = new URL(configured);
      if (
        !["https:", "http:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        (process.env.NODE_ENV === "production" && url.protocol !== "https:")
      ) {
        return null;
      }
      return url.origin;
    } catch {
      return null;
    }
  }

  // A request-derived origin is useful locally, but Host can be caller controlled
  // in production when reverse proxy configuration is incomplete.
  if (process.env.NODE_ENV === "production") return null;
  try {
    const url = new URL(request.url);
    return ["http:", "https:"].includes(url.protocol) ? url.origin : null;
  } catch {
    return null;
  }
}
