import crypto from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";

function verifyN8nSecret(
  req: Request,
): { ok: true } | { ok: false; status: number; error: string } {
  const expected = process.env["N8N_SHARED_SECRET"]?.trim() ?? "";
  if (!expected) {
    return {
      ok: false,
      status: 503,
      error: "N8N_SHARED_SECRET is not configured on the server.",
    };
  }
  const provided = req.headers.get("x-n8n-shared-secret")?.trim() ?? "";
  if (!provided) {
    return { ok: false, status: 401, error: "Missing x-n8n-shared-secret header." };
  }
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 401, error: "Invalid webhook shared secret." };
  }
  return { ok: true };
}

export const Route = createFileRoute("/api/webhooks/n8n")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }

        try {
          const [
            { getN8nStatus, listRecentAutomationEvents },
            { getSupabasePublicConfig, getSupabaseStatus },
            { AI_MODEL_NAME },
            { getGovernmentMembershipForUser, getManufacturerMembershipForUser },
          ] = await Promise.all([
            import("@/lib/automation"),
            import("@/lib/supabase-sync"),
            import("@/lib/ai-server"),
            import("@/lib/portal-data"),
          ]);

          let events;
          if (decoded.role === "manufacturer") {
            const mfg = await getManufacturerMembershipForUser(decoded.userId);
            events = mfg
              ? await listRecentAutomationEvents({ organisationId: mfg.organisation.id, limit: 20 })
              : [];
          } else if (decoded.role === "government") {
            const gov = await getGovernmentMembershipForUser(decoded.userId);
            events =
              gov && gov.organisation.verificationStatus === "verified"
                ? await listRecentAutomationEvents({ limit: 20 })
                : [];
          } else {
            events = await listRecentAutomationEvents({ accountId: decoded.userId, limit: 20 });
          }

          return Response.json(
            {
              n8n: getN8nStatus(),
              supabase: getSupabaseStatus(),
              supabasePublic: getSupabasePublicConfig(),
              gemini: {
                configured: Boolean(process.env["GEMINI_API_KEY"]?.trim()),
                model: AI_MODEL_NAME,
              },
              inAppNotificationsOnly: true,
              recentEvents: events,
            },
            { status: 200, headers: { "Cache-Control": "no-store" } },
          );
        } catch (error) {
          const msg =
            error instanceof Error ? error.message : "Failed to inspect integration status.";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
      POST: async ({ request }) => {
        try {
          const rawBody = (await request.json().catch(() => null)) as {
            action?: string;
            eventId?: number;
            eventType?: string;
            deviceId?: string;
            status?: string;
            payload?: Record<string, unknown>;
          } | null;

          if (!rawBody || typeof rawBody !== "object") {
            return Response.json({ error: "Invalid JSON payload." }, { status: 400 });
          }

          // Authenticated UI retry flow
          if (rawBody.action === "retry_event") {
            const { verifyBearerRequest } = await import("@/lib/auth-server");
            const decoded = await verifyBearerRequest(request);
            if (!decoded) {
              return Response.json({ error: "Unauthorized" }, { status: 401 });
            }
            const { isAllowedMutationOrigin } = await import("@/lib/security");
            if (!isAllowedMutationOrigin(request)) {
              return Response.json({ error: "Invalid request origin." }, { status: 403 });
            }
            if (!rawBody.eventId || !Number.isFinite(rawBody.eventId)) {
              return Response.json({ error: "Numeric eventId is required." }, { status: 400 });
            }
            const { retryAutomationEvent } = await import("@/lib/automation");
            const updated = await retryAutomationEvent(rawBody.eventId);
            if (!updated) {
              return Response.json({ error: "Automation event not found." }, { status: 404 });
            }
            return Response.json({ ok: true, event: updated }, { status: 200 });
          }

          // Inbound n8n callback verification
          const authCheck = verifyN8nSecret(request);
          if (!authCheck.ok) {
            return Response.json({ error: authCheck.error }, { status: authCheck.status });
          }

          const eventType = rawBody.eventType?.trim();
          if (!eventType) {
            return Response.json({ error: "eventType is required." }, { status: 400 });
          }

          const [{ db }, { aiAnalyses, automationEvents, filters }, { eq }] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("drizzle-orm"),
          ]);

          let filterRow: typeof filters.$inferSelect | undefined;
          if (rawBody.deviceId?.trim()) {
            const rows = await db
              .select()
              .from(filters)
              .where(eq(filters.filterId, rawBody.deviceId.trim().toUpperCase()))
              .limit(1);
            filterRow = rows[0];
          }

          const payloadObj = rawBody.payload ?? {};

          // Reject unsupported external notification channels in n8n callbacks
          const requestedChannel =
            typeof payloadObj["channel"] === "string"
              ? payloadObj["channel"].toLowerCase().trim()
              : "";
          if (
            requestedChannel &&
            ["email", "smtp", "brevo", "whatsapp", "sms"].includes(requestedChannel)
          ) {
            return Response.json(
              {
                error:
                  "Only in-app notifications are supported; external messaging channels are disabled.",
              },
              { status: 400 },
            );
          }

          // Persist background n8n AI clogging prediction when supplied
          let createdAiId: number | null = null;
          if (
            eventType === "ai_analysis_completed" ||
            (payloadObj["aiAnalysis"] && typeof payloadObj["aiAnalysis"] === "object")
          ) {
            const aiData = (
              payloadObj["aiAnalysis"] && typeof payloadObj["aiAnalysis"] === "object"
                ? payloadObj["aiAnalysis"]
                : payloadObj
            ) as Record<string, unknown>;
            const summaryText =
              typeof aiData["summary"] === "string" && aiData["summary"].trim()
                ? aiData["summary"].trim()
                : "Background AI clogging prediction received from n8n automation.";
            const confRaw = aiData["confidenceScore"];
            const confidenceScore =
              typeof confRaw === "number" &&
              Number.isFinite(confRaw) &&
              confRaw >= 0 &&
              confRaw <= 100
                ? Number(confRaw.toFixed(1))
                : null;
            const deltaRaw = aiData["flowRateDelta"];
            const flowRateDelta =
              typeof deltaRaw === "number" && Number.isFinite(deltaRaw)
                ? Number(deltaRaw.toFixed(2))
                : null;

            const [savedAi] = await db
              .insert(aiAnalyses)
              .values({
                analysisCode: `AI-N8N-${Date.now() % 1000000}`,
                scope: filterRow?.organisationId && !filterRow.userId ? "manufacturer" : "user",
                accountId: filterRow?.userId ?? null,
                organisationId: filterRow?.organisationId ?? null,
                filterId: filterRow?.id ?? null,
                status:
                  aiData["status"] === "insufficient_data" ? "insufficient_data" : "completed",
                modelName:
                  typeof aiData["modelName"] === "string" && aiData["modelName"].trim()
                    ? aiData["modelName"].trim()
                    : "gemini-4-hydrogen",
                modelVersion: "n8n-automated-v1",
                filterHealthStatus:
                  typeof aiData["filterHealthStatus"] === "string"
                    ? aiData["filterHealthStatus"]
                    : null,
                cloggingCondition:
                  typeof aiData["cloggingCondition"] === "string"
                    ? aiData["cloggingCondition"]
                    : null,
                flowRateDelta,
                confidenceScore,
                observations: Array.isArray(aiData["observations"])
                  ? aiData["observations"].map(String)
                  : [],
                recommendations: Array.isArray(aiData["recommendations"])
                  ? aiData["recommendations"].map(String)
                  : [],
                predictions: Array.isArray(aiData["predictions"])
                  ? aiData["predictions"].map(String)
                  : [],
                summary: summaryText,
                dataQualityNotes:
                  typeof aiData["dataQualityNotes"] === "string"
                    ? aiData["dataQualityNotes"]
                    : "Synchronised via n8n background automation.",
              })
              .returning();
            createdAiId = savedAi?.id ?? null;
          }

          // Persist in-app notification callback when supplied
          let createdNotifId: number | null = null;
          if (
            [
              "in_app_notification",
              "filter_clogging_warning",
              "cleaning_reminder",
              "collection_reminder",
            ].includes(eventType) &&
            filterRow?.userId
          ) {
            const rawCat = String(payloadObj["category"] ?? eventType);
            const category =
              rawCat === "filter_clogging_warning"
                ? "filter_clogging_warning"
                : rawCat === "collection_reminder" || rawCat === "microfibre_collection_reminder"
                  ? "microfibre_collection_reminder"
                  : "chamber_cleaning_reminder";
            const { createInAppNotification } = await import("@/lib/maintenance-server");
            const notif = await createInAppNotification({
              accountId: filterRow.userId,
              filterId: filterRow.id,
              category,
              notificationType: String(payloadObj["notificationType"] ?? eventType),
              title:
                typeof payloadObj["title"] === "string" && payloadObj["title"].trim()
                  ? payloadObj["title"].trim()
                  : "MicroTrap Notification",
              message:
                typeof payloadObj["message"] === "string" && payloadObj["message"].trim()
                  ? payloadObj["message"].trim()
                  : "Maintenance attention required for your MicroTrap unit.",
              reminderStage: category === "filter_clogging_warning" ? 2 : 1,
              reminderStatus: "pending",
              deduplicateOpenType: true,
            });
            createdNotifId = notif?.id ?? null;
          }

          const [saved] = await db
            .insert(automationEvents)
            .values({
              eventCode: `N8N-${Date.now() % 1000000}`,
              eventType: `n8n_callback:${eventType}`,
              accountId: filterRow?.userId ?? null,
              organisationId: filterRow?.organisationId ?? null,
              filterId: filterRow?.id ?? null,
              payload: {
                source: "n8n_inbound",
                deviceId: rawBody.deviceId ?? null,
                status: rawBody.status ?? "received",
                createdAiId,
                createdNotifId,
                ...payloadObj,
              },
              processingStatus: rawBody.status === "failed" ? "failed" : "received",
              httpStatus: 200,
              processedAt: new Date(),
            })
            .returning();

          return Response.json(
            { ok: true, event: saved, createdAiId, createdNotifId },
            { status: 200 },
          );
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Webhook processing failed.";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
