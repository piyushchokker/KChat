import { NextResponse } from "next/server";
import { createAdminClient, createServerClient } from "@/lib/supabase-server";
import { z } from "zod";
import { exactEmailPattern, hasVerifiedEmail } from "@/lib/db-user";

async function resolveAuthorizedRegistrar(authId: string, email: string, emailVerified: boolean) {
  const admin = createAdminClient();
  if (!emailVerified) return { admin, registrar: null as null };

  const { data: byAuthId } = await admin
    .from("users")
    .select("id, auth_id, role, is_allowed")
    .eq("auth_id", authId)
    .maybeSingle();

  let registrar = byAuthId;

  // Recover auth_id drift for existing approved registrar accounts.
  if (!registrar && email && emailVerified) {
    const { data: byEmail } = await admin
      .from("users")
      .select("id, auth_id, role, is_allowed")
      .ilike("email", exactEmailPattern(email))
      .maybeSingle();

    if (byEmail) {
      if (byEmail.auth_id && byEmail.auth_id !== authId) {
        return { admin, registrar: null as null };
      }
      registrar = byEmail;

      if (!byEmail.auth_id) {
        const { data: linked, error } = await admin.from("users").update({ auth_id: authId })
          .eq("id", byEmail.id).is("auth_id", null).select("auth_id").maybeSingle();
        if (error || linked?.auth_id !== authId) return { admin, registrar: null as null };
      }
    }
  }

  if (!registrar || registrar.role !== "registrar" || registrar.is_allowed !== true) {
    return { admin, registrar: null as null };
  }

  return { admin, registrar };
}

function normalizeQuery(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * POST /api/registrar/cached-queries
 *
 * Registrar-only endpoint to add a new cached query into `cached_quries`.
 */
export async function POST(request: Request) {
  const supabase = await createServerClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();

  if (!authUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const normalizedEmail = (authUser.email ?? "").trim().toLowerCase();
  const { admin, registrar } = await resolveAuthorizedRegistrar(
    authUser.id, normalizedEmail, hasVerifiedEmail(authUser));

  if (!registrar) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = z
    .object({
      query: z.string(),
      answer: z
        .string()
        .trim()
        .min(21, "Answer must be more than 20 characters.")
        .min(1, "Answer is required."),
    })
    .safeParse(payload);

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json(
      { error: issue?.message || "Invalid request body" },
      { status: 400 }
    );
  }

  if (!parsed.data.query.trim()) {
    return NextResponse.json({ error: "Query is required" }, { status: 400 });
  }

  const query = parsed.data.query;
  const answer = parsed.data.answer.trim();

  const insertRow = {
    query: query.trim(),
    answer,
    created_by: registrar.id,
    normalized_query: normalizeQuery(query),
    source_type: "manual",
  };

  const { data, error } = await admin
    .from("cached_quries")
    .insert(insertRow)
    .select(
      "id, query, answer, created_at"
    )
    .single();

  if (error) {
    console.error("Failed to insert cached query:", error);
    return NextResponse.json({ error: "Failed to create cached query" }, { status: 500 });
  }

  return NextResponse.json({ cachedQuery: data });
}
