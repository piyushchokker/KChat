import { createAdminClient } from "@/lib/supabase-server";
import { exactEmailPattern, hasVerifiedEmail, resolveAppUser } from "@/lib/db-user";
const DEFAULT_TRUSTED_DOMAINS = ["krmangalam.edu.in", "krmu.edu.in"];

type AuthUserLike = {
  id: string;
  email?: string | null;
};

type StudentAccessFailureReason =
  | "missing_email"
  | "domain_not_allowed"
  | "not_student"
  | "not_allowed"
  | "lookup_failed";

type StudentAccessResult =
  | { ok: true; email: string }
  | { ok: false; reason: StudentAccessFailureReason };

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

export async function verifyStudentAccess(
  authUser: AuthUserLike & {
    email_confirmed_at?: string | null;
    app_metadata?: { provider?: string | null };
    user_metadata?: { email_verified?: boolean };
  }
): Promise<StudentAccessResult> {
  const normalizedEmail = (authUser.email ?? "").trim().toLowerCase();
  if (!normalizedEmail) {
    return { ok: false, reason: "missing_email" };
  }

  const trustedDomains = parseCsvEnv(process.env.TRUSTED_EMAIL_DOMAINS);
  const allowedDomains =
    trustedDomains.length > 0 ? trustedDomains : DEFAULT_TRUSTED_DOMAINS;

  if (!allowedDomains.includes(getEmailDomain(normalizedEmail))) {
    return { ok: false, reason: "domain_not_allowed" };
  }

  if (!hasVerifiedEmail(authUser)) return { ok: false, reason: "not_allowed" };

  try {
    const admin = createAdminClient();
    const { data: matchingEmail, error: matchingEmailError } = await admin.from("users")
      .select("auth_id").ilike("email", exactEmailPattern(normalizedEmail)).maybeSingle();
    if (matchingEmailError) return { ok: false, reason: "lookup_failed" };
    if (matchingEmail?.auth_id && matchingEmail.auth_id !== authUser.id) {
      return { ok: false, reason: "not_allowed" };
    }
    const profile = await resolveAppUser(admin, authUser);

    // Allow first-time students to proceed. The chat session page will upsert profile.
    if (!profile) {
      return { ok: true, email: normalizedEmail };
    }

    if (profile.is_allowed !== true) {
      return { ok: false, reason: "not_allowed" };
    }

    if (profile.role !== "student") {
      return { ok: false, reason: "not_student" };
    }

    return { ok: true, email: normalizedEmail };
  } catch {
    return { ok: false, reason: "lookup_failed" };
  }
}
