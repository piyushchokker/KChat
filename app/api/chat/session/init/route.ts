import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase-server";
import { getPublicAppOrigin } from "@/lib/public-origin";
import { verifyStudentAccess } from "@/lib/student-auth";
import { getPythonBackendSessionUrl } from "@/lib/python-backend-url";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type SessionInitFailure = "auth_failed" | "not_allowed" | "session_init_failed";

type SessionInitResult =
  | { ok: true; sessionId: string }
  | { ok: false; reason: SessionInitFailure };

function redirectTo(origin: string, path: string): NextResponse {
  return NextResponse.redirect(new URL(path, origin));
}

function getFailureRedirectPath(reason: SessionInitFailure): string {
  if (reason === "not_allowed") {
    return "/student/banned";
  }

  if (reason === "auth_failed") {
    return "/student/login?error=auth_failed";
  }

  return "/student/login?error=session_init_failed";
}

function getFailureStatus(reason: SessionInitFailure): number {
  if (reason === "auth_failed") {
    return 401;
  }

  if (reason === "not_allowed") {
    return 403;
  }

  return 502;
}

function getFailureMessage(reason: SessionInitFailure): string {
  if (reason === "auth_failed") {
    return "Authentication failed";
  }

  if (reason === "not_allowed") {
    return "Access denied";
  }

  return "Failed to initialize chat session";
}

async function initializeSession(): Promise<SessionInitResult> {
  const supabase = await createServerClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();

  if (!authUser) {
    return { ok: false, reason: "auth_failed" };
  }

  const access = await verifyStudentAccess(authUser);
  if (!access.ok) {
    return {
      ok: false,
      reason: access.reason === "not_allowed" ? "not_allowed" : "auth_failed",
    };
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const accessToken = session?.access_token;
  const sessionUrl = getPythonBackendSessionUrl();

  if (!accessToken || !sessionUrl) {
    return { ok: false, reason: "session_init_failed" };
  }

  try {
    const response = await fetch(sessionUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "New chat" }),
      cache: "no-store",
    });

    if (!response.ok) {
      console.error("Python session initialization failed", response.status);
      return { ok: false, reason: "session_init_failed" };
    }

    const payload = (await response.json()) as {
      session_id?: unknown;
      sessionId?: unknown;
    };
    const candidate = payload.sessionId ?? payload.session_id;
    if (typeof candidate !== "string" || !UUID_PATTERN.test(candidate)) {
      console.error("Python session initialization returned an invalid session id");
      return { ok: false, reason: "session_init_failed" };
    }

    return { ok: true, sessionId: candidate.toLowerCase() };
  } catch (error) {
    console.error(
      "Python session initialization request failed",
      error instanceof Error ? error.message : String(error)
    );
    return { ok: false, reason: "session_init_failed" };
  }
}

/**
 * GET /api/chat/session/init
 *
 * Creates a session through the authenticated Python backend and redirects to
 * /student/chat/[sessionId]. The frontend never mints chat session IDs.
 */
export async function GET(req: Request) {
  // This legacy navigation endpoint creates a session despite using GET.
  // Require an application-origin navigation to prevent cross-site session
  // creation; the browser flow redirects here from /student/chat.
  const appOrigin = getPublicAppOrigin(req);
  if (!appOrigin) {
    return NextResponse.json(
      { error: "The canonical application URL is not configured" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  const originHeader = req.headers.get("origin");
  const refererHeader = req.headers.get("referer");
  let sourceOrigin = "";
  try {
    sourceOrigin = originHeader
      ? new URL(originHeader).origin
      : refererHeader
        ? new URL(refererHeader).origin
        : "";
  } catch {
    sourceOrigin = "";
  }
  // A server-rendered redirect can omit Origin and Referer. Browsers still
  // mark the resulting navigation as same-origin via Fetch Metadata.
  const sameOriginNavigation =
    !sourceOrigin && req.headers.get("sec-fetch-site") === "same-origin";
  if (sourceOrigin ? sourceOrigin !== appOrigin : !sameOriginNavigation) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
  }

  const result = await initializeSession();

  if (!result.ok) {
    return redirectTo(appOrigin, getFailureRedirectPath(result.reason));
  }

  return redirectTo(appOrigin, `/student/chat/${encodeURIComponent(result.sessionId)}`);
}

/**
 * POST /api/chat/session/init
 *
 * Creates a new backend-owned session and returns its ID to the frontend.
 */
export async function POST() {
  const result = await initializeSession();

  if (!result.ok) {
    return NextResponse.json(
      { error: getFailureMessage(result.reason) },
      { status: getFailureStatus(result.reason) }
    );
  }

  return NextResponse.json({
    sessionId: result.sessionId,
    session_id: result.sessionId,
  });
}
