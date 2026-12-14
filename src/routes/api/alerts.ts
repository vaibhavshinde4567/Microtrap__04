import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/alerts")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        try {
          const [{ db }, { filterAlerts, filters }, { isFilterOnline }, { and, desc, eq }] =
            await Promise.all([
              import("@/db"),
              import("@/db/schema"),
              import("@/lib/microtrap-logic"),
              import("drizzle-orm"),
            ]);

          const url = new URL(request.url);
          const filterIdParam = url.searchParams.get("filterId");
          const filterDbId = filterIdParam ? Number.parseInt(filterIdParam, 10) : null;

          // Evaluate device_offline for user filters that have previously reported telemetry
          const userFilters = await db
            .select()
            .from(filters)
            .where(eq(filters.userId, decoded.userId));

          const nowMs = Date.now();
          for (const unit of userFilters) {
            if (unit.lastSeenAt && !isFilterOnline(unit.lastSeenAt, nowMs, 120_000)) {
              const existingOffline = await db
                .select({ id: filterAlerts.id })
                .from(filterAlerts)
                .where(
                  and(
                    eq(filterAlerts.filterId, unit.id),
                    eq(filterAlerts.alertType, "device_offline"),
                    eq(filterAlerts.resolved, false),
                  ),
                )
                .limit(1);
              if (existingOffline.length === 0) {
                await db.insert(filterAlerts).values({
                  userId: decoded.userId,
                  filterId: unit.id,
                  alertType: "device_offline",
                  severity: "warning",
                  title: `${unit.filterId} is offline`,
                  message: `No ESP32 packet has arrived from ${unit.filterId} in over 2 minutes. Check home Wi-Fi or power if a wash is running.`,
                });
              }
            }
          }

          const whereClause =
            filterDbId && Number.isFinite(filterDbId)
              ? and(eq(filterAlerts.userId, decoded.userId), eq(filterAlerts.filterId, filterDbId))
              : eq(filterAlerts.userId, decoded.userId);

          const rows = await db
            .select()
            .from(filterAlerts)
            .where(whereClause)
            .orderBy(desc(filterAlerts.createdAt))
            .limit(40);

          return Response.json(
            {
              alerts: rows.map((r) => ({
                ...r,
                createdAt: r.createdAt.toISOString(),
                resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
              })),
            },
            { status: 200, headers: { "Cache-Control": "no-store" } },
          );
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to load alerts";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
      PATCH: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        try {
          const body = (await request.json()) as {
            alertId?: number;
            action?: "acknowledge" | "resolve";
          };
          if (typeof body.alertId !== "number" || !Number.isFinite(body.alertId)) {
            return Response.json({ error: "Valid alertId is required." }, { status: 400 });
          }

          const [{ db }, { filterAlerts }, { and, eq }] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("drizzle-orm"),
          ]);

          const isResolve = body.action === "resolve";
          const [updated] = await db
            .update(filterAlerts)
            .set({
              acknowledged: true,
              ...(isResolve ? { resolved: true, resolvedAt: new Date() } : {}),
            })
            .where(and(eq(filterAlerts.id, body.alertId), eq(filterAlerts.userId, decoded.userId)))
            .returning();

          if (!updated) {
            return Response.json({ error: "Alert not found." }, { status: 404 });
          }

          return Response.json({ ok: true, alert: updated }, { status: 200 });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to update alert";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
