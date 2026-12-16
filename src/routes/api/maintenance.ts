import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/maintenance")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        try {
          const url = new URL(request.url);
          const filterParam = url.searchParams.get("filterId");
          const filterDbId =
            filterParam && Number.isFinite(Number(filterParam)) ? Number(filterParam) : null;

          const { getUserMaintenancePayload } = await import("@/lib/maintenance-server");
          const payload = await getUserMaintenancePayload(decoded.userId, filterDbId);
          return Response.json(payload, {
            status: 200,
            headers: { "Cache-Control": "no-store" },
          });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to load maintenance status.";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
      POST: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        try {
          const [
            { isAllowedMutationOrigin },
            { db },
            { notificationDeliveries, notificationPreferences },
            { and, eq, isNull },
          ] = await Promise.all([
            import("@/lib/security"),
            import("@/db"),
            import("@/db/schema"),
            import("drizzle-orm"),
          ]);

          if (!isAllowedMutationOrigin(request)) {
            return Response.json({ error: "Invalid request origin." }, { status: 403 });
          }

          const body = (await request.json()) as Record<string, unknown>;
          const action = String(body["action"] ?? "");

          const {
            confirmChamberCleaningEvent,
            dismissCleaningReminder,
            ensureUserNotificationPreferences,
            getUserMaintenancePayload,
            postponeCleaningReminder,
            processScheduledMaintenanceReminders,
            recordFilterCleaningEvent,
            updateMaintenanceConfig,
          } = await import("@/lib/maintenance-server");

          const parseFilterDbId = async (): Promise<number> => {
            const rawId = Number(body["filterDbId"] ?? body["filterId"]);
            if (Number.isFinite(rawId) && rawId > 0) return Math.round(rawId);
            const { getUserLinkedFilters } = await import("@/lib/portal-data");
            const linked = await getUserLinkedFilters(decoded.userId);
            if (!linked[0]) {
              throw new Error("No registered MicroTrap filter found on your account.");
            }
            return linked[0].id;
          };

          if (action === "record_filter_cleaning") {
            const filterDbId = await parseFilterDbId();
            const tsRaw = body["cleaningTimestamp"];
            const cleaningTimestamp =
              typeof tsRaw === "string" && tsRaw.trim() && !Number.isNaN(Date.parse(tsRaw))
                ? new Date(tsRaw)
                : undefined;

            const result = await recordFilterCleaningEvent({
              userId: decoded.userId,
              userEmail: decoded.email,
              filterDbId,
              eventSource: body["eventSource"] ?? "user_manual_confirmation",
              idempotencyKey:
                typeof body["idempotencyKey"] === "string" ? body["idempotencyKey"] : undefined,
              notes: typeof body["notes"] === "string" ? body["notes"] : undefined,
              cleaningTimestamp,
            });
            const payload = await getUserMaintenancePayload(decoded.userId, filterDbId);
            return Response.json(
              { ok: true, ...result, maintenance: payload },
              { status: result.deduplicated ? 200 : 201 },
            );
          }

          if (action === "confirm_chamber_cleaning") {
            const filterDbId = await parseFilterDbId();
            const tsRaw = body["cleaningTimestamp"];
            const cleaningTimestamp =
              typeof tsRaw === "string" && tsRaw.trim() && !Number.isNaN(Date.parse(tsRaw))
                ? new Date(tsRaw)
                : undefined;

            const weightRaw = body["reportedCollectedWeight"];
            const reportedCollectedWeight =
              typeof weightRaw === "number" && Number.isFinite(weightRaw)
                ? weightRaw
                : typeof weightRaw === "string" && weightRaw.trim() !== ""
                  ? Number(weightRaw)
                  : null;

            const result = await confirmChamberCleaningEvent({
              userId: decoded.userId,
              userEmail: decoded.email,
              filterDbId,
              cleaningTimestamp,
              chamberEmptiedConfirmed: Boolean(body["chamberEmptiedConfirmed"]),
              reportedCollectedWeight,
              photoReference: body["photoReference"],
              emptiedChamberPhotoRef: body["emptiedChamberPhotoRef"],
              notes: typeof body["notes"] === "string" ? body["notes"] : undefined,
            });
            const payload = await getUserMaintenancePayload(decoded.userId, filterDbId);
            return Response.json({ ok: true, ...result, maintenance: payload }, { status: 201 });
          }

          if (action === "postpone_reminder") {
            const filterDbId = await parseFilterDbId();
            const hours =
              typeof body["hours"] === "number"
                ? body["hours"]
                : typeof body["hours"] === "string"
                  ? Number(body["hours"])
                  : 24;
            const result = await postponeCleaningReminder({
              userId: decoded.userId,
              filterDbId,
              hours,
            });
            const payload = await getUserMaintenancePayload(decoded.userId, filterDbId);
            return Response.json({ ok: true, ...result, maintenance: payload }, { status: 200 });
          }

          if (action === "dismiss_reminder") {
            const filterDbId = await parseFilterDbId();
            const result = await dismissCleaningReminder({
              userId: decoded.userId,
              filterDbId,
            });
            const payload = await getUserMaintenancePayload(decoded.userId, filterDbId);
            return Response.json({ ok: true, ...result, maintenance: payload }, { status: 200 });
          }

          if (action === "update_config") {
            const filterDbId = await parseFilterDbId();
            const threshold =
              typeof body["chamberCleaningThreshold"] === "number"
                ? body["chamberCleaningThreshold"]
                : typeof body["chamberCleaningThreshold"] === "string"
                  ? Number(body["chamberCleaningThreshold"])
                  : undefined;
            const maxSafe =
              body["maxSafeOperatingCapacity"] === null || body["maxSafeOperatingCapacity"] === ""
                ? null
                : typeof body["maxSafeOperatingCapacity"] === "number"
                  ? body["maxSafeOperatingCapacity"]
                  : typeof body["maxSafeOperatingCapacity"] === "string"
                    ? Number(body["maxSafeOperatingCapacity"])
                    : undefined;

            const result = await updateMaintenanceConfig({
              userId: decoded.userId,
              userEmail: decoded.email,
              filterDbId,
              chamberCleaningThreshold: threshold,
              maxSafeOperatingCapacity: maxSafe,
              thresholdCalibratedFromTesting:
                typeof body["thresholdCalibratedFromTesting"] === "boolean"
                  ? body["thresholdCalibratedFromTesting"]
                  : undefined,
              reminderIntervalsHours:
                body["reminderIntervalsHours"] && typeof body["reminderIntervalsHours"] === "object"
                  ? (body["reminderIntervalsHours"] as Record<string, number>)
                  : undefined,
            });
            const payload = await getUserMaintenancePayload(decoded.userId, filterDbId);
            return Response.json({ ok: true, ...result, maintenance: payload }, { status: 200 });
          }

          if (action === "update_preferences") {
            const current = await ensureUserNotificationPreferences(decoded.userId);
            const reminderPrefInput =
              body["reminderPreferences"] && typeof body["reminderPreferences"] === "object"
                ? (body["reminderPreferences"] as Record<string, unknown>)
                : null;
            const nextReminderPrefs = {
              defaultPostponeHours:
                typeof reminderPrefInput?.["defaultPostponeHours"] === "number"
                  ? Math.max(1, Math.min(72, Math.round(reminderPrefInput["defaultPostponeHours"])))
                  : current.reminderPreferences.defaultPostponeHours,
              quietHoursEnabled:
                typeof reminderPrefInput?.["quietHoursEnabled"] === "boolean"
                  ? reminderPrefInput["quietHoursEnabled"]
                  : current.reminderPreferences.quietHoursEnabled,
            };

            await db
              .update(notificationPreferences)
              .set({
                emailNotifications: false,
                ...(typeof body["pushNotifications"] === "boolean"
                  ? { pushNotifications: body["pushNotifications"] }
                  : {}),
                ...(typeof body["inDashboardNotifications"] === "boolean"
                  ? { inDashboardNotifications: body["inDashboardNotifications"] }
                  : {}),
                ...(body["pushSubscription"] !== undefined
                  ? {
                      pushSubscription:
                        body["pushSubscription"] && typeof body["pushSubscription"] === "object"
                          ? (body["pushSubscription"] as Record<string, unknown>)
                          : null,
                    }
                  : {}),
                reminderPreferences: nextReminderPrefs,
                updatedAt: new Date(),
              })
              .where(eq(notificationPreferences.accountId, decoded.userId));

            const payload = await getUserMaintenancePayload(decoded.userId);
            return Response.json({ ok: true, maintenance: payload }, { status: 200 });
          }

          if (action === "mark_notification_read") {
            const deliveryId = Number(body["deliveryId"]);
            const now = new Date();
            if (Number.isFinite(deliveryId) && deliveryId > 0) {
              await db
                .update(notificationDeliveries)
                .set({ readAt: now, deliveryStatus: "read" })
                .where(
                  and(
                    eq(notificationDeliveries.id, deliveryId),
                    eq(notificationDeliveries.accountId, decoded.userId),
                  ),
                );
            } else {
              await db
                .update(notificationDeliveries)
                .set({ readAt: now })
                .where(
                  and(
                    eq(notificationDeliveries.accountId, decoded.userId),
                    isNull(notificationDeliveries.readAt),
                  ),
                );
            }
            const payload = await getUserMaintenancePayload(decoded.userId);
            return Response.json({ ok: true, maintenance: payload }, { status: 200 });
          }

          if (action === "resolve_notification") {
            const deliveryId = Number(body["deliveryId"]);
            if (!Number.isFinite(deliveryId) || deliveryId <= 0) {
              return Response.json({ error: "Valid deliveryId is required." }, { status: 400 });
            }
            const now = new Date();
            await db
              .update(notificationDeliveries)
              .set({
                readAt: now,
                resolvedAt: now,
                reminderStatus: "completed",
                deliveryStatus: "resolved",
              })
              .where(
                and(
                  eq(notificationDeliveries.id, deliveryId),
                  eq(notificationDeliveries.accountId, decoded.userId),
                ),
              );
            const payload = await getUserMaintenancePayload(decoded.userId);
            return Response.json({ ok: true, maintenance: payload }, { status: 200 });
          }

          if (action === "process_reminders") {
            const { getUserLinkedFilters } = await import("@/lib/portal-data");
            const linked = await getUserLinkedFilters(decoded.userId);
            const result = await processScheduledMaintenanceReminders({
              filterIds: linked.map((f) => f.id),
            });
            const payload = await getUserMaintenancePayload(decoded.userId);
            return Response.json({ ok: true, ...result, maintenance: payload }, { status: 200 });
          }

          return Response.json({ error: "Unsupported maintenance action." }, { status: 400 });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Maintenance operation failed.";
          const status =
            msg.includes("not found") || msg.includes("access denied")
              ? 403
              : msg.includes("confirm") ||
                  msg.includes("Photo") ||
                  msg.includes("photo") ||
                  msg.includes("weight")
                ? 400
                : 500;
          return Response.json({ error: msg }, { status });
        }
      },
    },
  },
});
