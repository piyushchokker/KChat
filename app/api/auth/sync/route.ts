import { NextResponse } from "next/server";
import { createServerClient, createAdminClient } from "@/lib/supabase-server";
import { exactEmailPattern } from "@/lib/db-user";
import {
  extractRollNumberFromEmail,
  resolveStudentDetailsByEmail,
  upsertStudentProfileCache,
} from "@/lib/student-details-sync";
import { getPublicAppOrigin } from "@/lib/public-origin";

const DEFAULT_TRUSTED_DOMAINS = ["krmangalam.edu.in", "krmu.edu.in"];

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

type ExistingUser = {
  id: string;
  auth_id: string | null;
  role: string | null;
  is_allowed: boolean | null;
  roll_number: string | null;
  course_code: string | null;
  school_code: string | null;
};

function isSameOriginMutation(req: Request): boolean {
  const expectedOrigin = getPublicAppOrigin(req);
  if (!expectedOrigin) return false;

  const origin = req.headers.get("origin");
  if (origin) {
    try {
      return new URL(origin).origin === expectedOrigin;
    } catch {
      return false;
    }
  }

  const referer = req.headers.get("referer");
  if (referer) {
    try {
      return new URL(referer).origin === expectedOrigin;
    } catch {
      return false;
    }
  }

  // Same-origin browser requests may omit Origin and Referer in some navigation flows.
  return req.headers.get("sec-fetch-site") === "same-origin";
}

/**
 * POST /api/auth/sync
 *
 * Ensures the current Supabase user exists in the users table.
 * Called on first login or when user data needs refreshing.
 */
export async function POST(req: Request) {
  if (!isSameOriginMutation(req)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
  }

  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const email = (user.email ?? "").trim().toLowerCase();
  if (!email) {
    return NextResponse.json({ error: "Email is required" }, { status: 400 });
  }

  const trustedDomains = parseCsvEnv(process.env.TRUSTED_EMAIL_DOMAINS);
  const allowedDomains =
    trustedDomains.length > 0 ? trustedDomains : DEFAULT_TRUSTED_DOMAINS;
  const emailDomain = getEmailDomain(email);

  if (!allowedDomains.includes(emailDomain)) {
    return NextResponse.json({ error: "Email domain is not allowed" }, { status: 403 });
  }

  const meta = user.user_metadata ?? {};

  // Microsoft Azure: extract actual name (strip roll number from full_name)
  const rawName = meta.given_name || meta.name || meta.full_name || email;
  const name = rawName.replace(/\d+/g, "").trim();
  // Roll number = part before "@" in the email (e.g. 2501940081@krmu.edu.in)
  const rollNumber = extractRollNumberFromEmail(email);

  // Server-side mapping from users table: preserve existing approved role and access.
  // Check auth_id first so a synced registrar cannot be downgraded by email mismatch/casing issues.
  const { data: existingByAuth, error: authLookupError } = await admin
    .from("users")
    .select("id, auth_id, role, is_allowed, roll_number, course_code, school_code")
    .eq("auth_id", user.id)
    .maybeSingle();

  if (authLookupError) {
    console.error("Failed to verify existing application account", authLookupError);
    return NextResponse.json({ error: "Unable to verify application account" }, { status: 503 });
  }

  let existingUser: ExistingUser | null = existingByAuth;
  if (!existingUser) {
    const { data: existingByEmail, error: emailLookupError } = await admin
      .from("users")
      .select("id, auth_id, role, is_allowed, roll_number, course_code, school_code")
      .ilike("email", exactEmailPattern(email))
      .maybeSingle();
    if (emailLookupError) {
      console.error("Failed to verify application account by email", emailLookupError);
      return NextResponse.json({ error: "Unable to verify application account" }, { status: 503 });
    }
    existingUser = existingByEmail;
  }

  // Do not let an authenticated identity with a matching email take over a
  // profile that is already linked to another Supabase auth account.
  if (existingUser?.auth_id && existingUser.auth_id !== user.id) {
    return NextResponse.json({ error: "This account is already linked" }, { status: 409 });
  }

  const emailIsVerified = Boolean(user.email_confirmed_at);
  if (!emailIsVerified) {
    return NextResponse.json({ error: "Verify your email before continuing" }, { status: 403 });
  }

  if (existingUser && existingUser.is_allowed !== true) {
    return NextResponse.json(
      { error: "Your account is not approved" },
      { status: 403 }
    );
  }

  const role = existingUser ? existingUser.role : "student";
  if (!role || !["student", "registrar", "admin"].includes(role)) {
    return NextResponse.json({ error: "Application account has an invalid role" }, { status: 403 });
  }
  const isAllowed = existingUser ? existingUser.is_allowed === true : true;
  const isStudent = role === "student";

  const studentDetails = isStudent
    ? await resolveStudentDetailsByEmail(admin, email, rollNumber)
    : null;

  const resolvedRollNumber = isStudent
    ? studentDetails?.rollNumber ?? rollNumber ?? existingUser?.roll_number ?? null
    : existingUser?.roll_number ?? null;
  const resolvedCourse = isStudent
    ? studentDetails?.course ?? existingUser?.course_code ?? null
    : existingUser?.course_code ?? null;
  const resolvedSchool = isStudent
    ? studentDetails?.school ?? existingUser?.school_code ?? null
    : existingUser?.school_code ?? null;
  const resolvedDepartment = isStudent
    ? studentDetails?.department ?? resolvedSchool ?? null
    : null;
  const resolvedProgram = isStudent
    ? studentDetails?.course ?? null
    : null;

  const userPayload = {
    auth_id: user.id,
    email,
    name: studentDetails?.studentName ?? name,
    role,
    is_allowed: isAllowed,
    roll_number: resolvedRollNumber,
    course_code: resolvedCourse,
    school_code: resolvedSchool,
    
    
    image_url: meta.avatar_url ?? null,
  };

  let query = existingUser
    ? admin.from("users").update(userPayload).eq("id", existingUser.id)
    : admin.from("users").insert(userPayload);
  if (existingUser?.auth_id === null) {
    query = query.is("auth_id", null);
  }

  const { data, error } = await query.select().maybeSingle();

  if (error) {
    console.error("Failed to sync user:", error);
    return NextResponse.json(
      { error: "Failed to sync user" },
      { status: 500 }
    );
  }
  if (!data) {
    return NextResponse.json({ error: "This account is already linked" }, { status: 409 });
  }

  if (isStudent) {
    await upsertStudentProfileCache(admin, {
      userId: data.id,
      authId: user.id,
      fallbackEmail: email,
      fallbackName: userPayload.name,
      details: studentDetails,
      fallbackRollNumber: resolvedRollNumber,
    });
  }

  return NextResponse.json(data);
}
