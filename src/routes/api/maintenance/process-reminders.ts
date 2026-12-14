import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/maintenance/process-reminders")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const [
            { verifyAdminKeyHeader },
            { verifyBearerRequest },
            { processScheduledMaintenanceReminders },
          ] = await Promise.all([
            import("@/lib/security"),
            import("@/lib/auth-server"),
            import("@/lib/maintenance-server"),
          ]);

          const isAdmin = verifyAdminKeyHeader(request);
          if (isAdmin) {
            const result = await processScheduledMaintenanceReminders();
            return Response.json({ ok: true, scope: "global", ...result }, { status: 200 });
          }

          const decoded = await verifyBearerRequest(request);
          if (!decoded) {
            return Response.json({ error: "Unauthorized" }, { status: 401 });
          }

          const { getUserLinkedFilters } = await import("@/lib/portal-data");
          const linked = await getUserLinkedFilters(decoded.userId);
          const filterIds = linked.map((f) => f.id);
          const result =
            filterIds.length > 0
              ? await processScheduledMaintenanceReminders({ filterIds })
              : { processedCount: 0, escalatedCount: 0, overdueCount: 0 };

          return Response.json({ ok: true, scope: "user_filters", ...result }, { status: 200 });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to process reminders.";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
