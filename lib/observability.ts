import "server-only";

import type { createAdminClient } from "@/lib/supabase-server";

export type FrontendTraceContext = {
  traceId: string;
  queryId: string;
  authUserId: string;
  appUserId: string | null;
  conversationId: string | null;
  sessionId: string | null;
  rootEventId: string;
};

type EventStatus = "ok" | "error" | "fallback" | "skipped";
type EventAttributes = Record<string, string | number | boolean | null>;

export class FrontendEventFactory {
  static create(context: FrontendTraceContext, name: string, options?: {
    status?: EventStatus;
    durationMs?: number;
    attributes?: EventAttributes;
    provider?: string;
    model?: string;
    inputTokens?: number;
    outputTokens?: number;
    units?: number;
    unitType?: string;
    costUsd?: number;
    costStatus?: "measured" | "estimated" | "unknown";
    rateCardVersion?: string;
  }) {
    const isRoot = name.endsWith(".accepted");
    return {
      id: isRoot ? context.rootEventId : crypto.randomUUID(),
      parent_event_id: isRoot ? null : context.rootEventId,
      trace_id: context.traceId,
      query_id: context.queryId,
      auth_user_id: context.authUserId,
      app_user_id: context.appUserId,
      conversation_id: context.conversationId,
      session_id: context.sessionId,
      event_name: name,
      status: options?.status ?? "ok",
      occurred_at: new Date().toISOString(),
      duration_ms: options?.durationMs ?? null,
      attributes: options?.attributes ?? {},
      provider: options?.provider ?? null,
      model: options?.model ?? null,
      input_tokens: options?.inputTokens ?? null,
      output_tokens: options?.outputTokens ?? null,
      units: options?.units ?? null,
      unit_type: options?.unitType ?? null,
      cost_usd: options?.costUsd ?? null,
      cost_status: options?.costStatus ?? null,
      rate_card_version: options?.rateCardVersion ?? null,
    };
  }
}

export async function persistFrontendEvents(
  admin: ReturnType<typeof createAdminClient>,
  rows: ReturnType<typeof FrontendEventFactory.create>[]
): Promise<void> {
  if (!rows.length) return;
  try {
    const { error } = await (admin as any).from("observability_events")
      .upsert(rows, { onConflict: "id", ignoreDuplicates: true });
    if (error) throw error;
  } catch (error) {
    // Observability outages must not fail a chat turn or ticket operation.
    console.error("[observability] frontend event write failed",
      error instanceof Error ? error.message : "unknown error");
  }
}
