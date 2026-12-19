import { NextResponse } from "next/server";
import { createServerClient, createAdminClient } from "@/lib/supabase-server";

/**
 * GET /api/user/profile
 *
 * Returns the current user's profile from Supabase.
 */
export async function GET() {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();

  const { data, error } = await admin
    .from("users")
    .select("id, name, email, role, is_allowed, roll_number, course_code, school_code, image_url, schools(name), courses(name)")
    .eq("auth_id", user.id)
    .single();

  if (error || !data || data.is_allowed !== true ||
      !["student", "registrar", "admin"].includes(data.role)) {
    return NextResponse.json(
      { error: "Application access is not enabled" },
      { status: data ? 403 : 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
}

/**
 * PATCH /api/user/profile
 *
 * Update user profile fields (program, department, designation).
 */
export async function PATCH(req: Request) {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid profile data" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: current } = await admin.from("users")
    .select("id, role, is_allowed, school_code, course_code")
    .eq("auth_id", user.id).maybeSingle();
  if (!current || current.is_allowed !== true) {
    return NextResponse.json({ error: "Application access is not enabled" }, { status: 403 });
  }
  if (current.role !== "student") {
    return NextResponse.json({ error: "Only students can update this profile" }, { status: 403 });
  }

  const allowedFields = ["course_code", "school_code", "name"];
  const updates: Record<string, string | null> = {};

  for (const field of allowedFields) {
    const value = (body as Record<string, unknown>)[field];
    if (value !== undefined) {
      if (typeof value !== "string" || value.length > (field === "name" ? 120 : 64)) {
        return NextResponse.json({ error: `Invalid ${field}` }, { status: 400 });
      }
      updates[field] = value.trim() || null;
    }
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "No valid fields to update" }, { status: 400 });
  }

  const nextSchool = updates.school_code === undefined ? current.school_code : updates.school_code;
  const nextCourse = updates.course_code === undefined ? current.course_code : updates.course_code;
  if (nextCourse && !nextSchool) {
    return NextResponse.json({ error: "Select a school before a course" }, { status: 400 });
  }
  if (nextSchool) {
    const { data: school } = await admin.from("schools").select("code")
      .eq("code", nextSchool).maybeSingle();
    if (!school) return NextResponse.json({ error: "Invalid school" }, { status: 400 });
  }
  if (nextCourse && nextSchool) {
    const { data: course } = await admin.from("courses").select("code")
      .eq("code", nextCourse).eq("school_code", nextSchool).maybeSingle();
    if (!course) return NextResponse.json({ error: "Invalid course for selected school" }, { status: 400 });
  }

  const { data, error } = await admin
    .from("users")
    .update(updates)
    .eq("auth_id", user.id).eq("role", "student").eq("is_allowed", true)
    .select("id, name, email, role, is_allowed, roll_number, course_code, school_code, image_url, schools(name), courses(name)")
    .single();

  if (error) {
    console.error("Failed to update user:", error);
    return NextResponse.json({ error: "Update failed" }, { status: 500 });
  }

  // Audit log
  await admin.from("audit_logs").insert({
    user_id: data.id,
    action: "profile_updated",
    entity_type: "user",
    entity_id: data.id,
    metadata: updates,
  });

  return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
}
