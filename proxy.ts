import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

function parseCsvEnv(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function getEmailDomain(email: string): string {
  const at = email.lastIndexOf("@");
  if (at === -1) return "";
  return email.slice(at + 1).toLowerCase();
}

function getExpectedOrigin(request: NextRequest): string {
  const configured =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    process.env.APP_URL?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      return "";
    }
  }
  return request.nextUrl.origin;
}

export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });
  const { pathname } = request.nextUrl;
  const isApiRoute = pathname.startsWith("/api/");
  const isAdminPath = pathname === "/admin" || pathname.startsWith("/admin/");
  const isAdminApiPath = pathname === "/api/admin" || pathname.startsWith("/api/admin/");

  // Cookie-authenticated API mutations must originate from this application.
  // This complements role checks and prevents cross-site request forgery.
  if (isApiRoute && ["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
    const origin = request.headers.get("origin");
    const referer = request.headers.get("referer");
    let sourceOrigin = "";
    try {
      sourceOrigin = origin ? new URL(origin).origin : referer ? new URL(referer).origin : "";
    } catch {
      sourceOrigin = "";
    }
    const sameOriginNavigation =
      !sourceOrigin && request.headers.get("sec-fetch-site") === "same-origin";
    if (sourceOrigin ? sourceOrigin !== getExpectedOrigin(request) : !sameOriginNavigation) {
      return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
    }
  }

  const needsPageAuth =
    pathname.startsWith("/student/chat") ||
    pathname.startsWith("/student/dashboard") ||
    pathname.startsWith("/student/profile") ||
    pathname.startsWith("/student/history") ||
    pathname.startsWith("/registrar/dashboard") ||
    (isAdminPath && !pathname.startsWith("/admin/login"));
  if (!isApiRoute && !needsPageAuth) return supabaseResponse;

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Refresh the session (important for SSR)
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Every API route in this app is private. Keep this outer gate in addition
  // to the per-route role and resource ownership checks.
  if (isApiRoute && !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (isApiRoute && user && !user.email_confirmed_at) {
    return NextResponse.json({ error: "Verify your email before continuing" }, { status: 403 });
  }

  if (user?.email && !isAdminApiPath) {
    // Admin area has its own server-side role checks; keep domain filtering for the rest.
    if (!isAdminPath) {
      const normalizedEmail = user.email.trim().toLowerCase();
      const trustedDomains = parseCsvEnv(process.env.TRUSTED_EMAIL_DOMAINS);

      if (trustedDomains.length === 0) {
        if (request.nextUrl.pathname.startsWith("/api/")) {
          return NextResponse.json(
            { error: "Server misconfiguration: TRUSTED_EMAIL_DOMAINS is missing" },
            { status: 500 }
          );
        }

        const url = request.nextUrl.clone();
        url.pathname = "/sign-in";
        url.searchParams.set("error", "server_config_missing");
        return NextResponse.redirect(url);
      }

      const emailDomain = getEmailDomain(normalizedEmail);

      if (!trustedDomains.includes(emailDomain)) {
        // Clear the session cookie so stale sessions cannot bypass allowlist checks.
        await supabase.auth.signOut();

        if (request.nextUrl.pathname.startsWith("/api/")) {
          return NextResponse.json(
            { error: "Email domain is not allowed" },
            { status: 403 }
          );
        }

        const url = request.nextUrl.clone();
        url.pathname = "/sign-in";
        url.searchParams.set("error", "domain_not_allowed");
        return NextResponse.redirect(url);
      }
    }
  }

  const isAdminProtectedRoute =
    (pathname === "/admin" || pathname.startsWith("/admin/")) &&
    !pathname.startsWith("/admin/login");

  // Protected routes — redirect to sign-in if not authenticated
  const isProtected =
    pathname.startsWith("/student/chat") ||
    pathname.startsWith("/student/dashboard") ||
    pathname.startsWith("/student/profile") ||
    pathname.startsWith("/student/history") ||
    pathname.startsWith("/registrar/dashboard") ||
    isAdminProtectedRoute ||
    pathname.startsWith("/api/auth/sync") ||
    pathname.startsWith("/api/user") ||
    pathname.startsWith("/api/chat") ||
    pathname.startsWith("/api/documents");

  if (!user && isProtected) {
    // For API routes return 401, for pages redirect
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const url = request.nextUrl.clone();
    url.pathname = isAdminProtectedRoute ? "/admin/login" : "/sign-in";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    // Skip Next.js internals and all static files
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes
    "/(api|trpc)(.*)",
  ],
};
