"use client";

import { useEffect, useState } from "react";

type AgentPrompt = {
  id: string;
  name: string;
  description: string;
  prompt: string;
  default_prompt?: string;
  editable: boolean;
};

type AgentPromptsResponse = { agents?: AgentPrompt[]; error?: string };

export default function AgentPromptsManagement() {
  const [agents, setAgents] = useState<AgentPrompt[]>([]);
  const [originalPrompts, setOriginalPrompts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await fetch("/api/admin/agent-prompts", { cache: "no-store" });
        const payload = await response.json().catch(() => ({})) as AgentPromptsResponse;
        if (!response.ok) throw new Error(payload.error || "Could not load agent prompts.");
        if (!Array.isArray(payload.agents)) throw new Error("The backend returned an invalid agent list.");
        if (active) {
          setAgents(payload.agents);
          setOriginalPrompts(Object.fromEntries(payload.agents.map((agent) => [agent.id, agent.prompt])));
        }
      } catch (error) {
        if (active) setLoadError(error instanceof Error ? error.message : "Could not load agent prompts.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const hasUnsavedChanges = agents.some((agent) => agent.prompt !== originalPrompts[agent.id]);
    if (!hasUnsavedChanges) return;
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [agents, originalPrompts]);

  function updatePrompt(id: string, prompt: string) {
    setAgents((current) => current.map((agent) => agent.id === id ? { ...agent, prompt } : agent));
    setSavedId((current) => current === id ? null : current);
    setSaveError((current) => ({ ...current, [id]: "" }));
  }

  async function savePrompt(agent: AgentPrompt) {
    setSavingId(agent.id);
    setSavedId(null);
    setSaveError((current) => ({ ...current, [agent.id]: "" }));
    try {
      const response = await fetch(`/api/admin/agent-prompts/${encodeURIComponent(agent.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: agent.prompt }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(payload.error || "Could not save this prompt.");
      setOriginalPrompts((current) => ({ ...current, [agent.id]: agent.prompt }));
      setSavedId(agent.id);
    } catch (error) {
      setSaveError((current) => ({
        ...current,
        [agent.id]: error instanceof Error ? error.message : "Could not save this prompt.",
      }));
    } finally {
      setSavingId(null);
    }
  }

  function discardChanges(agent: AgentPrompt) {
    const original = originalPrompts[agent.id];
    if (original === undefined || original === agent.prompt) return;
    if (window.confirm(`Discard unsaved changes to ${agent.name}?`)) updatePrompt(agent.id, original);
  }

  function resetToDefault(agent: AgentPrompt) {
    if (typeof agent.default_prompt !== "string") return;
    if (agent.prompt !== originalPrompts[agent.id] && !window.confirm(`Discard your unsaved changes and restore the default prompt for ${agent.name}?`)) return;
    if (agent.prompt === originalPrompts[agent.id] && !window.confirm(`Restore the default prompt for ${agent.name}?`)) return;
    updatePrompt(agent.id, agent.default_prompt);
  }

  if (loading) return <section className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-600 shadow-sm" aria-live="polite">Loading agent prompts…</section>;
  if (loadError) return <section className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-800" role="alert">{loadError}</section>;
  if (!agents.length) return <section className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-600 shadow-sm">No agents are available.</section>;

  return (
    <div className="space-y-4">
      {agents.map((agent) => (
        <section key={agent.id} className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-gray-900">{agent.name}</h2>
              <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Purpose</p>
              <p className="mt-1 text-sm text-gray-600">{agent.description}</p>
              <p className="mt-2 font-mono text-xs text-gray-400">System ID: {agent.id}</p>
            </div>
            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${agent.editable ? "bg-blue-50 text-blue-700" : "bg-gray-100 text-gray-600"}`}>
              {agent.editable ? "Editable" : "Read only"}
            </span>
          </div>
          <label className="mt-5 block text-sm font-medium text-gray-700" htmlFor={`prompt-${agent.id}`}>Prompt</label>
          <textarea
            id={`prompt-${agent.id}`}
            value={agent.prompt}
            onChange={(event) => updatePrompt(agent.id, event.target.value)}
            readOnly={!agent.editable}
            rows={Math.min(18, Math.max(6, agent.prompt.split("\n").length + 2))}
            className="mt-2 w-full resize-y rounded-xl border border-gray-300 bg-white px-3 py-2 font-mono text-sm leading-6 text-gray-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 read-only:bg-gray-50"
          />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {agent.editable && <button
              type="button"
              onClick={() => void savePrompt(agent)}
              disabled={savingId !== null}
              className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
            >{savingId === agent.id ? "Saving…" : "Save prompt"}</button>}
            {agent.editable && agent.prompt !== originalPrompts[agent.id] && <button
              type="button"
              onClick={() => discardChanges(agent)}
              disabled={savingId !== null}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
            >Discard changes</button>}
            {agent.editable && typeof agent.default_prompt === "string" && <button
              type="button"
              onClick={() => resetToDefault(agent)}
              disabled={savingId !== null}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
            >Reset to default</button>}
            {savedId === agent.id && <span className="text-sm text-green-700" role="status">Prompt saved.</span>}
            {saveError[agent.id] && <span className="text-sm text-red-700" role="alert">{saveError[agent.id]}</span>}
          </div>
        </section>
      ))}
    </div>
  );
}
