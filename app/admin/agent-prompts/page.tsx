import { requireAuthorizedAdmin } from "@/lib/admin-auth";
import AgentPromptsManagement from "@/components/forms/agent-prompts-management";

export const dynamic = "force-dynamic";

export default async function AgentPromptsPage() {
  await requireAuthorizedAdmin();

  return (
    <main className="min-h-screen bg-gradient-to-b from-blue-50 via-white to-gray-50 p-6 sm:p-8">
      <div className="mx-auto max-w-6xl">
        <a href="/admin/dashboard" className="text-sm font-medium text-blue-700 hover:underline">
          ← Admin dashboard
        </a>
        <header className="mb-6 mt-4 rounded-2xl border border-blue-100 bg-white p-6 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-blue-700">Agent Configuration</p>
          <h1 className="mt-2 text-2xl font-bold text-gray-900 sm:text-3xl">Agent prompts</h1>
          <p className="mt-2 text-sm text-gray-600">Review and update backend agent instructions. Jev makes the typed retrieval-routing decision; LangGraph executes document search when selected, with OpenAI as the fallback.</p>
        </header>
        <AgentPromptsManagement />
      </div>
    </main>
  );
}
