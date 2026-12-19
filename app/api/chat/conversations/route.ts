import { NextResponse } from "next/server";
import { createServerClient, createAdminClient } from "@/lib/supabase-server";
import { resolveAppUser } from "@/lib/db-user";

/**
 * GET /api/chat/conversations
 *
 * List all conversations for the current user.
 */
export async function GET() {
  const supabase = await createServerClient();
  const { data: { user: authUser } } = await supabase.auth.getUser();
  if (!authUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const user = await resolveAppUser(admin, authUser);
  if (!user || user.role !== "student" || user.is_allowed !== true) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const { data, error } = await admin
    .from("conversations")
    .select("id, title, is_active, ret_session_id, created_at, updated_at")
    .eq("user_id", user.id)
    .eq("is_active", true)
    .order("updated_at", { ascending: false });

  if (error) {
    return NextResponse.json(
      { error: "Failed to fetch conversations" },
      { status: 500 }
    );
  }

  return NextResponse.json(data);
}
