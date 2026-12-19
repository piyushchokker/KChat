import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

type AuthUserIdentity = {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
  app_metadata?: { provider?: string | null; providers?: string[] };
  user_metadata?: { email_verified?: boolean };
};

export function hasVerifiedEmail(authUser: AuthUserIdentity): boolean {
  // Authorization must use Supabase's verified-email state, never editable
  // user_metadata or an assumed provider trust signal.
  return Boolean(authUser.email_confirmed_at);
}

/** Case-insensitive equality for PostgREST LIKE filters (escape wildcards). */
export function exactEmailPattern(email: string): string {
  return email.replace(/[\\%_]/g, "\\$&");
}

/**
 * Resolves the application user record for a given auth user.
 * It first attempts to look up by auth_id. If that fails, it falls back
 * to looking up by email (case-insensitive). If an email match is found
 * without a matching auth_id, it updates the record to link them.
 */
export async function resolveAppUser(
  adminClient: SupabaseClient<Database>,
  authUser: AuthUserIdentity
) {
  if (!hasVerifiedEmail(authUser)) return null;
  const normalizedEmail = (authUser.email ?? "").trim().toLowerCase();

  const { data: byAuthId, error: authLookupError } = await adminClient
    .from("users")
    .select("*")
    .eq("auth_id", authUser.id)
    .maybeSingle();
  if (authLookupError) throw authLookupError;

  let profile = byAuthId;

  if (!profile && normalizedEmail) {
    const { data: byEmail, error: emailLookupError } = await adminClient
      .from("users")
      .select("*")
      .ilike("email", exactEmailPattern(normalizedEmail))
      .maybeSingle();
    if (emailLookupError) throw emailLookupError;

    if (byEmail) {
      // Never let a second Supabase identity claim a profile already linked
      // to a different auth user, even if the email lookup matches.
      if (byEmail.auth_id && byEmail.auth_id !== authUser.id) return null;
      if (!byEmail.auth_id) {
        const { data: linkedProfile, error } = await adminClient
          .from("users")
          .update({ auth_id: authUser.id })
          .eq("id", byEmail.id)
          .is("auth_id", null)
          .select("*")
          .maybeSingle();
        if (error || linkedProfile?.auth_id !== authUser.id) return null;
        profile = linkedProfile;
      } else {
        profile = byEmail;
      }
    }
  }

  return profile;
}
