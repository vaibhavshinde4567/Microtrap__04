import { count, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { automationEvents } from "@/db/schema";
import { pushAutomationEventToSupabase } from "@/lib/supabase-sync";

export interface N8nIntegrationStatus {
  configured: boolean;
  status: "connected" | "pending_configuration";
  missingEnvVars: string[];
  webhookTargetHost: string | null;
  sharedSecretConfigured: boolean;
}

export function getN8nStatus(): N8nIntegrationStatus {
  const webhookUrl = process.env["N8N_WEBHOOK_URL"]?.trim() ?? "";
  const sharedSecret = process.env["N8N_SHARED_SECRET"]?.trim() ?? "";

  const missingEnvVars: string[] = [];
  if (!webhookUrl) missingEnvVars.push("N8N_WEBHOOK_URL");
  if (!sharedSecret) missingEnvVars.push("N8N_SHARED_SECRET");

  let webhookTargetHost: string | null = null;
  if (webhookUrl) {
    try {
      webhookTargetHost = new URL(webhookUrl).host;
    } catch {
      webhookTargetHost = null;
    }
  }

  return {
    configured: Boolean(webhookUrl),
    status: webhookUrl ? "connected" : "pending_configuration",
    missingEnvVars,
    webhookTargetHost,
    sharedSecretConfigured: Boolean(sharedSecret),
  };
}

async function generateNextEventCode(): Promise<string> {
  const rows = await db.select({ total: count() }).from(automationEvents);
  let seq = (rows[0]?.total ?? 0) + 1;
  while (seq < 100000) {
    const code = `EVT-${String(seq).padStart(4, "0")}`;
    const clash = await db
      .select({ id: automationEvents.id })
      .from(automationEvents)
      .where(eq(automationEvents.eventCode, code))
      .limit(1);
    if (clash.length === 0) return code;
    seq += 1;
  }
  return `EVT-${Date.now() % 100000}`;
}

export async function dispatchAutomationEvent(params: {
  eventType: string;
  accountId?: number | null;
  organisationId?: number | null;
  filterId?: number | null;
  deviceId?: string | null;
  accountCode?: string | null;
  organisationCode?: string | null;
  payload: Record<string, unknown>;
}) {
  const eventCode = await generateNextEventCode();
  const webhookUrl = process.env["N8N_WEBHOOK_URL"]?.trim();
  const sharedSecret = process.env["N8N_SHARED_SECRET"]?.trim();
  const now = new Date();

  const fullPayload: Record<string, unknown> = {
    eventCode,
    eventType: params.eventType,
    deviceId: params.deviceId ?? null,
    accountCode: params.accountCode ?? null,
    organisationCode: params.organisationCode ?? null,
    timestamp: now.toISOString(),
    data: params.payload,
  };

  let processingStatus = "pending_config";
  let httpStatus: number | null = null;
  let errorMessage: string | null = null;

  if (!webhookUrl) {
    processingStatus = "pending_config";
    errorMessage = "N8N_WEBHOOK_URL is not configured; event queued in automation_events.";
  } else {
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (sharedSecret) {
        headers["x-n8n-shared-secret"] = sharedSecret;
      }
      const res = await fetch(webhookUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(fullPayload),
      });
      httpStatus = res.status;
      if (res.ok) {
        processingStatus = "sent";
      } else {
        processingStatus = "failed";
        errorMessage = `n8n webhook returned HTTP ${res.status}`;
      }
    } catch (err) {
      processingStatus = "failed";
      errorMessage = err instanceof Error ? err.message : "Failed to reach n8n webhook URL.";
    }
  }

  const [saved] = await db
    .insert(automationEvents)
    .values({
      eventCode,
      eventType: params.eventType,
      accountId: params.accountId ?? null,
      organisationId: params.organisationId ?? null,
      filterId: params.filterId ?? null,
      payload: fullPayload,
      processingStatus,
      httpStatus,
      retryCount: 0,
      errorMessage,
      processedAt: processingStatus === "sent" ? now : null,
    })
    .returning();

  // Optional non-blocking mirror to Supabase process-event edge function when configured
  if (process.env["SUPABASE_URL"] && process.env["SUPABASE_SERVICE_ROLE_KEY"]) {
    void pushAutomationEventToSupabase({
      eventType: params.eventType,
      accountCode: params.accountCode ?? null,
      organisationCode: params.organisationCode ?? null,
      deviceId: params.deviceId ?? null,
      payload: fullPayload,
    }).catch(() => {});
  }

  return saved ?? null;
}

export async function retryAutomationEvent(eventId: number) {
  const [evt] = await db
    .select()
    .from(automationEvents)
    .where(eq(automationEvents.id, eventId))
    .limit(1);
  if (!evt) return null;

  const webhookUrl = process.env["N8N_WEBHOOK_URL"]?.trim();
  const sharedSecret = process.env["N8N_SHARED_SECRET"]?.trim();
  const now = new Date();

  if (!webhookUrl) {
    const [updated] = await db
      .update(automationEvents)
      .set({
        processingStatus: "pending_config",
        retryCount: evt.retryCount + 1,
        errorMessage: "N8N_WEBHOOK_URL is not configured.",
      })
      .where(eq(automationEvents.id, evt.id))
      .returning();
    return updated ?? null;
  }

  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (sharedSecret) headers["x-n8n-shared-secret"] = sharedSecret;
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(evt.payload),
    });
    const [updated] = await db
      .update(automationEvents)
      .set({
        processingStatus: res.ok ? "sent" : "failed",
        httpStatus: res.status,
        retryCount: evt.retryCount + 1,
        errorMessage: res.ok ? null : `n8n webhook returned HTTP ${res.status}`,
        processedAt: res.ok ? now : null,
      })
      .where(eq(automationEvents.id, evt.id))
      .returning();
    return updated ?? null;
  } catch (err) {
    const [updated] = await db
      .update(automationEvents)
      .set({
        processingStatus: "failed",
        retryCount: evt.retryCount + 1,
        errorMessage: err instanceof Error ? err.message : "Retry failed",
      })
      .where(eq(automationEvents.id, evt.id))
      .returning();
    return updated ?? null;
  }
}

export async function listRecentAutomationEvents(params?: {
  accountId?: number;
  organisationId?: number;
  limit?: number;
}) {
  const limit = params?.limit ?? 20;
  const baseQuery = db
    .select({
      id: automationEvents.id,
      eventCode: automationEvents.eventCode,
      eventType: automationEvents.eventType,
      accountId: automationEvents.accountId,
      organisationId: automationEvents.organisationId,
      filterId: automationEvents.filterId,
      processingStatus: automationEvents.processingStatus,
      httpStatus: automationEvents.httpStatus,
      retryCount: automationEvents.retryCount,
      errorMessage: automationEvents.errorMessage,
      processedAt: automationEvents.processedAt,
      createdAt: automationEvents.createdAt,
    })
    .from(automationEvents);

  if (typeof params?.accountId === "number") {
    return baseQuery
      .where(eq(automationEvents.accountId, params.accountId))
      .orderBy(desc(automationEvents.createdAt), desc(automationEvents.id))
      .limit(limit);
  }
  if (typeof params?.organisationId === "number") {
    return baseQuery
      .where(eq(automationEvents.organisationId, params.organisationId))
      .orderBy(desc(automationEvents.createdAt), desc(automationEvents.id))
      .limit(limit);
  }
  return baseQuery
    .orderBy(desc(automationEvents.createdAt), desc(automationEvents.id))
    .limit(limit);
}
