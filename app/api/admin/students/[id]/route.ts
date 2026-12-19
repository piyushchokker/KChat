import { NextResponse } from "next/server";
import { createAdminClient, createServerClient } from "@/lib/supabase-server";

interface RouteContext {
  params: Promise<{ id: string }>;
}

type StudentUpdatePayload = {
  name?: string;
  email?: string;
  roll_number?: string | null;
  department?: string | null;
  
  program?: string | null;
  is_allowed?: boolean;
};

function normalizeNullableText(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") return undefined;

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * PATCH /api/admin/students/[id]
 *
 * Admin-only endpoint to update student details.
 */
export async function PATCH(req: Request, context: RouteContext) {
  const supabase = await createServerClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();

  if (!authUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json({ error: "Missing student id" }, { status: 400 });
  }

  const admin = createAdminClient();

  const { data: actor } = await admin
    .from("users")
    .select("id, role, is_allowed")
    .eq("auth_id", authUser.id)
    .maybeSingle();

  if (!actor || actor.role !== "admin" || actor.is_allowed !== true) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: existingStudent } = await admin
    .from("users")
    .select("id, role")
    .eq("id", id)
    .maybeSingle();

  if (!existingStudent || existingStudent.role !== "student") {
    return NextResponse.json({ error: "Student not found" }, { status: 404 });
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const updates: StudentUpdatePayload = {};

  const name = normalizeNullableText(body.name);
  if (name !== undefined) {
    if (!name) {
      return NextResponse.json({ error: "Name cannot be empty" }, { status: 400 });
    }
    updates.name = name;
  }

  const email = normalizeNullableText(body.email);
  if (email !== undefined) {
    if (!email) {
      return NextResponse.json({ error: "Email cannot be empty" }, { status: 400 });
    }
    updates.email = email.toLowerCase();
  }

  const rollNumber = normalizeNullableText(body.roll_number);
  if (rollNumber !== undefined) {
    updates.roll_number = rollNumber;
  }

  const department = normalizeNullableText(body.department);
  if (department !== undefined) {
    updates.department = department;
  }

  

  const program = normalizeNullableText(body.program);
  if (program !== undefined) {
    updates.program = program;
  }

  if (typeof body.is_allowed === "boolean") {
    updates.is_allowed = body.is_allowed;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "No valid fields to update" }, { status: 400 });
  }

  const { data: updatedStudent, error: updateError } = await admin
    .from("users")
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select(
      "id, auth_id, email, name, role, roll_number, department, program, created_at, updated_at, is_allowed"
    )
    .single();

  if (updateError) {
    if (updateError.code === "23505") {
      return NextResponse.json(
        { error: "Email or roll number already exists" },
        { status: 409 }
      );
    }

    console.error("Failed to update student:", updateError);
    return NextResponse.json({ error: "Failed to update student" }, { status: 500 });
  }

  await admin.from("audit_logs").insert({
    user_id: actor.id,
    action: "student_updated_by_admin",
    entity_type: "user",
    entity_id: id,
    metadata: updates as Record<string, string>,
  });

  return NextResponse.json(updatedStudent);
}

/** Permanently remove an application user and their Supabase Auth identity. */
export async function DELETE(_req: Request, context: RouteContext) {
  const supabase = await createServerClient();
  const { data: { user: authUser } } = await supabase.auth.getUser();
  if (!authUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const admin = createAdminClient();
  const { data: actor } = await admin.from("users")
    .select("id, role, is_allowed").eq("auth_id", authUser.id).maybeSingle();
  if (!actor || actor.role !== "admin" || actor.is_allowed !== true) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (actor.id === id) {
    return NextResponse.json({ error: "You cannot delete your own admin account" }, { status: 409 });
  }

  const { data: target, error: targetError } = await admin.from("users")
    .select("id, auth_id, name, email, role, is_allowed").eq("id", id).maybeSingle();
  if (targetError) return NextResponse.json({ error: "Unable to load user" }, { status: 500 });
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });
  if (target.auth_id === authUser.id) {
    return NextResponse.json({ error: "You cannot delete your own admin account" }, { status: 409 });
  }

  if (target.role === "admin" && target.is_allowed) {
    const { count, error: countError } = await admin.from("users")
      .select("id", { count: "exact", head: true }).eq("role", "admin").eq("is_allowed", true);
    if (countError) return NextResponse.json({ error: "Unable to verify remaining admins" }, { status: 500 });
    if ((count ?? 0) <= 1) {
      return NextResponse.json({ error: "The last active admin cannot be deleted" }, { status: 409 });
    }
  }

  if (target.auth_id) {
    const { error: authDeleteError } = await admin.auth.admin.deleteUser(target.auth_id);
    if (authDeleteError) {
      console.error("Failed to delete Supabase Auth user", authDeleteError);
      return NextResponse.json({ error: "Failed to delete the user's sign-in account" }, { status: 502 });
    }
  }

  // Keep prior audit entries while the user's conversations and tickets cascade away.
  const { error: auditDetachError } = await admin.from("audit_logs")
    .update({ user_id: null }).eq("user_id", target.id);
  if (auditDetachError) {
    console.error("Failed to preserve user audit history", auditDetachError);
    return NextResponse.json({ error: "Auth account deleted, but user data cleanup needs retry" }, { status: 500 });
  }

  // Explicitly remove every conversation first; messages cascade from each conversation.
  const { error: conversationDeleteError } = await admin.from("conversations")
    .delete().eq("user_id", target.id);
  if (conversationDeleteError) {
    console.error("Failed to delete user conversations", conversationDeleteError);
    return NextResponse.json({ error: "Auth account deleted, but conversation cleanup needs retry" }, { status: 500 });
  }

  const { error: profileDeleteError } = await admin.from("users").delete().eq("id", target.id);
  if (profileDeleteError) {
    console.error("Failed to delete application user", profileDeleteError);
    return NextResponse.json({ error: "Auth account deleted, but user data cleanup needs retry" }, { status: 500 });
  }

  const { error: auditWriteError } = await admin.from("audit_logs").insert({
    user_id: actor.id,
    action: "user_deleted_by_admin",
    entity_type: "user",
    entity_id: target.id,
    metadata: { name: target.name, email: target.email, role: target.role },
  });
  if (auditWriteError) console.error("Failed to write user deletion audit event", auditWriteError);
  return NextResponse.json({ success: true, id: target.id });
}
