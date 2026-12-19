import { NextResponse } from "next/server";
import { createServerClient, createAdminClient } from "@/lib/supabase-server";
import { verifyStudentAccess } from "@/lib/student-auth";

export async function POST(req: Request) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();

    if (!authUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const studentAccess = await verifyStudentAccess(authUser);
    if (!studentAccess.ok) {
      return NextResponse.json({ error: "Student access is not enabled" }, { status: 403 });
    }

    const body: unknown = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const { schoolCode, courseCode } = body as Record<string, unknown>;

    if (typeof schoolCode !== "string" || typeof courseCode !== "string" ||
        !schoolCode.trim() || !courseCode.trim() || schoolCode.length > 64 || courseCode.length > 64) {
      return NextResponse.json({ error: "Missing school or course code" }, { status: 400 });
    }

    const admin = createAdminClient();

    // Verify user exists and is a student
    const { data: existingUser } = await admin
      .from("users")
      .select("id, role, is_allowed")
      .eq("auth_id", authUser.id)
      .maybeSingle();

    if (!existingUser || existingUser.role !== "student" || existingUser.is_allowed !== true) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { data: course } = await admin.from("courses").select("code")
      .eq("code", courseCode.trim()).eq("school_code", schoolCode.trim()).maybeSingle();
    if (!course) return NextResponse.json({ error: "Invalid course for selected school" }, { status: 400 });

    // Update user in DB
    const { error: updateError } = await admin
      .from("users")
      .update({
        school_code: schoolCode.trim(),
        course_code: courseCode.trim(),
      })
      .eq("id", existingUser.id).eq("is_allowed", true);

    if (updateError) {
      console.error("[Student Onboarding API]", updateError);
      return NextResponse.json({ error: "Failed to update details" }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("[Student Onboarding API Error]", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 }
    );
  }
}
