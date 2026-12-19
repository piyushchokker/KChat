import { requireAuthorizedAdmin } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

type EventRow = Record<string, any>;
const money = (value: number) => `$${value.toFixed(9)}`;
const PAGE_SIZE = 50;
const resolvePage = (value?: string) => {
  const page = Number.parseInt(value ?? "1", 10);
  return Number.isFinite(page) ? Math.max(1, page) : 1;
};
function PageLinks({ kind, page, total, email }: { kind: string; page: number; total: number; email?: string }) {
  const pageCount = Math.max(1, Math.ceil(Number(total || 0) / PAGE_SIZE));
  const emailQuery = email ? `&email=${encodeURIComponent(email)}` : "";
  return <nav className="flex items-center justify-between border-t px-5 py-3 text-sm" aria-label={`${kind} pagination`}>
    <span className="text-gray-500">Page {page} of {pageCount}</span>
    <div className="flex gap-3">
      {page > 1 ? <a className="font-medium text-blue-700 hover:underline" href={`/admin/observability?${kind}Page=${page - 1}${emailQuery}`}>Previous</a> : <span className="text-gray-400">Previous</span>}
      {page < pageCount ? <a className="font-medium text-blue-700 hover:underline" href={`/admin/observability?${kind}Page=${page + 1}${emailQuery}`}>Next</a> : <span className="text-gray-400">Next</span>}
    </div>
  </nav>;
}

export default async function ObservabilityPage({
  searchParams,
}: {
  searchParams: Promise<{ eventPage?: string; queryPage?: string; userPage?: string; conversationPage?: string; email?: string }>;
}) {
  await requireAuthorizedAdmin();
  const params = await searchParams;
  const eventPage = resolvePage(params.eventPage);
  const queryPage = resolvePage(params.queryPage);
  const userPage = resolvePage(params.userPage);
  const conversationPage = resolvePage(params.conversationPage);
  const emailSearch = (params.email ?? "").trim().slice(0, 254);
  const admin: any = createAdminClient();
  const userSearchResult = emailSearch
    ? await admin.from("users").select("id, auth_id, name, email")
      .ilike("email", `%${emailSearch}%`).limit(50)
    : { data: [], error: null };
  const matchingUsers = userSearchResult.data ?? [];
  const userSearchError = userSearchResult.error;
  const scoped = Boolean(emailSearch);
  const appIds = matchingUsers.map((user: any) => user.id).filter((id: string) => /^[0-9a-f-]{36}$/i.test(id));
  const authIds = matchingUsers.map((user: any) => user.auth_id).filter((id: string | null) => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id));
  const applyUserFilter = (builder: any) => {
    if (!scoped) return builder;
    if (appIds.length && authIds.length) {
      return builder.or(`app_user_id.in.(${appIds.join(",")}),auth_user_id.in.(${authIds.join(",")})`);
    }
    if (appIds.length) return builder.in("app_user_id", appIds);
    if (authIds.length) return builder.in("auth_user_id", authIds);
    return null;
  };
  const fetchPage = async (table: string, page: number, orderColumn: string) => {
    let builder = admin.from(table).select("*", { count: "exact" })
      .order(orderColumn, { ascending: false, nullsFirst: false });
    builder = applyUserFilter(builder);
    if (!builder) return { data: [], count: 0, error: null };
    return builder.range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  };
  const [eventResult, { data: totalsRows }, queryResult,
    conversationResult, userResult] = await Promise.all([
    fetchPage("observability_events", eventPage, "occurred_at"),
    admin.from("observability_totals").select("*").limit(1),
    fetchPage("observability_query_costs", queryPage, "known_cost_usd"),
    fetchPage("observability_conversation_costs", conversationPage, "known_cost_usd"),
    fetchPage("observability_user_costs", userPage, "known_cost_usd"),
  ]);
  const rows = eventResult.data;
  const error = eventResult.error ?? userSearchError ?? queryResult.error ?? conversationResult.error ?? userResult.error;
  const queryRows = queryResult.data;
  const conversationRows = conversationResult.data;
  const userRows = userResult.data;
  const events: EventRow[] = error ? [] : (rows ?? []);
  const summaryRows = [...(userRows ?? []), ...(queryRows ?? []), ...(conversationRows ?? [])];
  const userIds = [...new Set([...matchingUsers.map((user: any) => user.id), ...events.map((row: any) => row.app_user_id), ...summaryRows.map((row: any) => row.app_user_id)].filter(Boolean))];
  const eventAuthIds = [...new Set([...events, ...summaryRows].map((row: any) => row.auth_user_id).filter(Boolean))];
  const [usersById, usersByAuth] = await Promise.all([
    userIds.length ? admin.from("users").select("id, auth_id, name, email").in("id", userIds) : { data: [] },
    eventAuthIds.length ? admin.from("users").select("id, auth_id, name, email").in("auth_id", eventAuthIds) : { data: [] },
  ]);
  const userMap = new Map<string, { name?: string | null; email?: string | null }>(
    [...(usersById.data ?? []), ...(usersByAuth.data ?? [])].flatMap((user: any) =>
      [[user.id, user] as const, ...(user.auth_id ? [[user.auth_id, user] as const] : [])]
    )
  );
  const totals = totalsRows?.[0] ?? {};
  const eventCount = scoped ? eventResult.count ?? 0 : Number(totals.event_count ?? events.length);
  const queryCount = scoped ? queryResult.count ?? 0 : Number(totals.query_count ?? queryRows?.length ?? 0);
  const conversationCount = scoped ? conversationResult.count ?? 0 : Number(totals.conversation_count ?? conversationRows?.length ?? 0);
  const userCount = scoped ? userResult.count ?? 0 : Number(totals.user_count ?? userRows?.length ?? 0);
  const total = Number(totals.known_cost_usd ?? 0);

  return <main className="min-h-screen bg-gray-50 p-6 sm:p-8">
    <div className="mx-auto max-w-7xl space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-widest text-blue-700">Admin</p>
        <h1 className="mt-2 text-3xl font-bold text-gray-900">Observability &amp; Costs</h1>
        <p className="mt-2 text-sm text-gray-600">Request traces, agent and RAG activity, provider metadata, and recorded cost estimates.</p>
      </header>
      <form action="/admin/observability" method="get" className="flex flex-col gap-3 rounded-xl border bg-white p-5 shadow-sm sm:flex-row sm:items-end">
        <div className="flex-1">
          <label htmlFor="email-search" className="mb-1 block text-sm font-medium text-gray-700">Search user by email</label>
          <input id="email-search" name="email" type="search" defaultValue={emailSearch} maxLength={254}
            placeholder="name@example.com" className="w-full rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500" />
        </div>
        <button type="submit" className="rounded-lg bg-blue-700 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-800">Search costs</button>
        {emailSearch && <a href="/admin/observability" className="px-2 py-2 text-sm font-medium text-blue-700 hover:underline">Clear</a>}
      </form>
      {emailSearch && <p className="text-sm text-gray-600">Showing cost records for {matchingUsers.length} matching user{matchingUsers.length === 1 ? "" : "s"} ({emailSearch}).</p>}
      {error && <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Could not load the observability records. Check the admin Supabase credentials and database access.</p>}
      {emailSearch && <p className="text-xs text-gray-500">The summary cards above show all users. The user, query, conversation, and event tables below are filtered by this email search.</p>}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
        {[["Chat queries", totals.query_count ?? 0], ["Full conversations", totals.conversation_count ?? 0], ["API requests", totals.request_count ?? 0], ["List-price estimate", totals.known_cost_usd == null ? "No priced events" : money(total)], ["Events (all time)", totals.event_count ?? events.length], ["Unpriced vendor events", totals.unknown_cost_events ?? 0]].map(([label, value]) =>
          <div key={String(label)} className="rounded-xl border bg-white p-5 shadow-sm"><p className="text-sm text-gray-500">{label}</p><p className="mt-2 text-2xl font-bold text-gray-900">{value}</p></div>)}
      </section>
      <aside className="rounded-xl border border-blue-100 bg-blue-50 p-5 text-sm text-blue-950">
        <h2 className="font-semibold">What this first ledger covers</h2>
        <p className="mt-2">Token charges: Jev query routing with OpenAI fallback, OpenAI answer and live-evaluation generation and embeddings, and Voyage reranking. Ragas evaluation calls are tracked as unknown because Ragas does not expose normalized token usage here. Provider usage is recorded when returned; text-length estimates are labeled in event metadata. List rates are not invoice totals or free-credit adjustments.</p>
        <p className="mt-2">Qdrant, Redis, Supabase database/storage/egress, hosting, and any configured malware-scanning service are additional cost centers. Request and operation timing is tracked where instrumented; billed charges require vendor billing exports. An unpriced event is different from a zero-cost event.</p>
      </aside>
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
        <div className="border-b p-5"><h2 className="font-semibold text-gray-900">Cost by user</h2><p className="mt-1 text-xs text-gray-500">All-time totals, ordered by known cost.</p></div>
          <div className="divide-y">{(userRows ?? []).map((row: any) => {
            const id = row.app_user_id ?? row.auth_user_id;
            const user = userMap.get(id);
            return <div key={id} className="flex justify-between gap-4 px-5 py-3 text-sm"><div><p className="font-medium text-gray-900">{user?.name ?? "Unknown user"}</p><p className="text-xs text-gray-500">{user?.email ?? id}</p><p className="mt-1 text-xs text-gray-500">{row.query_count} chat queries · {row.request_count} requests · {row.conversation_count} conversations · {row.unknown_cost_events} unpriced events</p></div><strong className="whitespace-nowrap text-gray-900">{row.known_cost_usd == null ? "No priced events" : money(Number(row.known_cost_usd))}</strong></div>;
          })}{!userRows?.length && <p className="p-5 text-sm text-gray-500">No user totals yet.</p>}</div>
          <PageLinks kind="user" page={userPage} total={userCount} email={emailSearch} />
        </div>
        <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
          <div className="border-b p-5"><h2 className="font-semibold text-gray-900">Cost by conversation</h2><p className="mt-1 text-xs text-gray-500">Highest all-time conversation totals (known costs).</p></div>
          <div className="divide-y">{(conversationRows ?? []).map((row: any) =>
            <div key={row.conversation_id} className="flex justify-between gap-4 px-5 py-3 text-sm"><div><span className="truncate font-mono text-xs text-gray-500" title={row.conversation_id}>{row.conversation_id}</span><p className="mt-1 text-xs text-gray-500">{row.query_count} queries · {row.unknown_cost_events} unpriced events</p></div><strong className="whitespace-nowrap text-gray-900">{row.known_cost_usd == null ? "No priced events" : money(Number(row.known_cost_usd))}</strong></div>
          )}{!conversationRows?.length && <p className="p-5 text-sm text-gray-500">No conversation totals recorded yet.</p>}</div>
          <PageLinks kind="conversation" page={conversationPage} total={conversationCount} email={emailSearch} />
        </div>
      </section>
      <section className="overflow-hidden rounded-xl border bg-white shadow-sm">
        <div className="border-b p-5"><h2 className="font-semibold text-gray-900">Cost by query</h2><p className="mt-1 text-xs text-gray-500">Highest all-time query totals, summed across model, embedding, and reranker events.</p></div>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-gray-50 text-xs uppercase text-gray-500"><tr>{["User", "Query ID", "Conversation", "Model(s)", "Known cost", "Unknown cost events", "Events"].map((h) => <th key={h} className="px-4 py-3">{h}</th>)}</tr></thead><tbody className="divide-y">
          {(queryRows ?? []).map((row: any) => <tr key={row.query_id}><td className="px-4 py-3">{userMap.get(row.app_user_id ?? row.auth_user_id)?.name ?? row.auth_user_id ?? "Unauthenticated"}</td><td className="px-4 py-3 font-mono text-xs">{row.query_id}</td><td className="px-4 py-3 font-mono text-xs">{row.conversation_id ?? "—"}</td><td className="px-4 py-3 text-xs">{row.models_used?.join(", ") || "—"}</td><td className="px-4 py-3">{row.known_cost_usd == null ? "No priced events" : money(Number(row.known_cost_usd))}</td><td className="px-4 py-3">{row.unknown_cost_events}</td><td className="px-4 py-3">{row.event_count}</td></tr>)}
          {!queryRows?.length && <tr><td colSpan={7} className="p-6 text-center text-gray-500">No query costs recorded.</td></tr>}
        </tbody></table></div>
        <PageLinks kind="query" page={queryPage} total={queryCount} email={emailSearch} />
      </section>
      <section className="overflow-hidden rounded-xl border bg-white shadow-sm">
        <div className="border-b p-5"><h2 className="font-semibold text-gray-900">Request and event ledger</h2><p className="mt-1 text-xs text-gray-500">All events in time order. All-time per-query, per-conversation, and per-user costs use database rollups; unknown costs are excluded from known-cost totals.</p></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[1350px] text-left text-sm">
          <thead className="bg-gray-50 text-xs uppercase text-gray-500"><tr>{["Time", "User", "Event", "Trace", "Parent span", "Provider / model", "Query", "Conversation", "Duration", "Cost", "Cost quality", "Status"].map((h) => <th key={h} className="px-4 py-3">{h}</th>)}</tr></thead>
          <tbody className="divide-y">
            {events.map((event) => {
              const user = userMap.get(event.app_user_id ?? event.auth_user_id);
              return <tr key={event.id} className="align-top hover:bg-gray-50">
                <td className="whitespace-nowrap px-4 py-3 text-gray-600">{new Date(event.occurred_at).toLocaleString()}</td>
                <td className="px-4 py-3"><div className="font-medium text-gray-900">{user?.name ?? "Unknown user"}</div><div className="text-xs text-gray-500">{user?.email ?? event.auth_user_id}</div></td>
                <td className="px-4 py-3 font-medium text-gray-800">{event.event_name}</td>
                <td className="px-4 py-3 font-mono text-xs text-gray-500" title={event.trace_id}>{event.trace_id?.slice(0, 8)}</td>
                <td className="px-4 py-3 font-mono text-xs text-gray-500" title={event.parent_event_id}>{event.parent_event_id?.slice(0, 8) ?? "root"}</td>
                <td className="px-4 py-3 text-gray-700">{event.provider ?? "—"}{event.model ? <div className="text-xs text-gray-500">{event.model}</div> : null}</td>
                <td className="max-w-36 truncate px-4 py-3 font-mono text-xs text-gray-500" title={event.query_id}>{event.query_id?.slice(0, 8)}</td>
                <td className="max-w-36 truncate px-4 py-3 font-mono text-xs text-gray-500" title={event.conversation_id}>{event.conversation_id?.slice(0, 8) ?? "—"}</td>
                <td className="whitespace-nowrap px-4 py-3">{event.duration_ms == null ? "—" : `${Number(event.duration_ms).toFixed(0)} ms`}</td>
                <td className="whitespace-nowrap px-4 py-3">{event.cost_usd == null ? "—" : money(Number(event.cost_usd))}</td>
                <td className="px-4 py-3 text-xs">{event.cost_status ?? "n/a"}{event.rate_card_version ? <div className="text-gray-400">{event.rate_card_version}</div> : null}</td>
                <td className="px-4 py-3"><span className="rounded-full bg-gray-100 px-2 py-1 text-xs">{event.status}</span></td>
              </tr>;
            })}
            {!events.length && !error && <tr><td colSpan={12} className="p-10 text-center text-gray-500">No events recorded yet.</td></tr>}
          </tbody>
        </table></div>
        <PageLinks kind="event" page={eventPage} total={eventCount} email={emailSearch} />
      </section>
    </div>
  </main>;
}
