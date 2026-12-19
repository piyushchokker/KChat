import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-server";
import { requireAuthorizedAdmin } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireAuthorizedAdmin();
    const url = new URL(request.url);
    const requestedLimit = Number(url.searchParams.get("limit") ?? 50);
    const limit = Number.isFinite(requestedLimit) ? Math.min(250, Math.max(1, requestedLimit)) : 50;
    const pageNumber = (key: string) => {
      const parsed = Number.parseInt(url.searchParams.get(key) ?? "1", 10);
      return Number.isFinite(parsed) ? Math.max(1, parsed) : 1;
    };
    const eventsPage = pageNumber("eventsPage");
    const queryPage = pageNumber("queryPage");
    const conversationPage = pageNumber("conversationPage");
    const userPage = pageNumber("userPage");
    const admin: any = createAdminClient();
    const [{ data, error }, { data: totals }, { data: queryCosts },
      { data: conversationCosts }, { data: userCosts }] = await Promise.all([
      admin.from("observability_events")
      .select("*").order("occurred_at", { ascending: false })
      .range((eventsPage - 1) * limit, eventsPage * limit - 1),
      admin.from("observability_totals").select("*").limit(1),
      admin.from("observability_query_costs").select("*").order("known_cost_usd", { ascending: false, nullsFirst: false }).range((queryPage - 1) * limit, queryPage * limit - 1),
      admin.from("observability_conversation_costs").select("*").order("known_cost_usd", { ascending: false, nullsFirst: false }).range((conversationPage - 1) * limit, conversationPage * limit - 1),
      admin.from("observability_user_costs").select("*").order("known_cost_usd", { ascending: false, nullsFirst: false }).range((userPage - 1) * limit, userPage * limit - 1),
    ]);
    if (error) throw error;
    const summaries = [...(queryCosts ?? []), ...(conversationCosts ?? []), ...(userCosts ?? [])];
    const authIds = [...new Set([...(data ?? []), ...summaries].map((row: any) => row.auth_user_id).filter(Boolean))];
    const appIds = [...new Set([...(data ?? []), ...summaries].map((row: any) => row.app_user_id).filter(Boolean))];
    const [authUsers, appUsers] = await Promise.all([
      authIds.length ? admin.from("users").select("id, auth_id, name, email").in("auth_id", authIds) : { data: [] },
      appIds.length ? admin.from("users").select("id, auth_id, name, email").in("id", appIds) : { data: [] },
    ]);
    const userByAuth = new Map((authUsers.data ?? []).map((user: any) => [user.auth_id, user]));
    const userById = new Map((appUsers.data ?? []).map((user: any) => [user.id, user]));
    const events = (data ?? []).map((row: any) => ({
      ...row,
      user: userById.get(row.app_user_id) ?? userByAuth.get(row.auth_user_id) ?? null,
    }));
    const addUser = (row: any) => ({
      ...row,
      user: userById.get(row.app_user_id) ?? userByAuth.get(row.auth_user_id) ?? null,
    });
    return NextResponse.json({ events, totals: totals?.[0] ?? null,
      queryCosts: (queryCosts ?? []).map(addUser),
      conversationCosts: (conversationCosts ?? []).map(addUser),
      userCosts: (userCosts ?? []).map(addUser),
      pages: { eventsPage, queryPage, conversationPage, userPage, limit } });
  } catch {
    return NextResponse.json({ error: "Unable to load observability data" }, { status: 403 });
  }
}
