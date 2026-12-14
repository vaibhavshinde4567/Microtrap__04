import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/manager")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        if (decoded.role !== "manager" && decoded.role !== "manufacturer") {
          return Response.json(
            { error: "Manager or Manufacturer account required." },
            { status: 403 },
          );
        }
        try {
          const [
            { db },
            { fibrePouches, filterAlerts, flowReadings, washSessions },
            { getUserLinkedFilters },
            { isFilterOnline },
            { and, desc, eq },
          ] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("@/lib/portal-data"),
            import("@/lib/microtrap-logic"),
            import("drizzle-orm"),
          ]);

          const linked = await getUserLinkedFilters(decoded.userId);
          const nowMs = Date.now();

          const enriched = await Promise.all(
            linked.map(async (f) => {
              const [latestRows, openAlertRows, washRows, pouchRows] = await Promise.all([
                db
                  .select()
                  .from(flowReadings)
                  .where(eq(flowReadings.filterId, f.id))
                  .orderBy(desc(flowReadings.recordedAt))
                  .limit(1),
                db
                  .select()
                  .from(filterAlerts)
                  .where(and(eq(filterAlerts.filterId, f.id), eq(filterAlerts.resolved, false)))
                  .orderBy(desc(filterAlerts.createdAt)),
                db
                  .select({ id: washSessions.id })
                  .from(washSessions)
                  .where(eq(washSessions.filterId, f.id)),
                db
                  .select({
                    userWeightGrams: fibrePouches.userWeightGrams,
                    partnerWeightGrams: fibrePouches.partnerWeightGrams,
                  })
                  .from(fibrePouches)
                  .where(eq(fibrePouches.filterId, f.id)),
              ]);

              const latest = latestRows[0] ?? null;
              const isOnline = isFilterOnline(f.lastSeenAt, nowMs);
              const filterLoad = latest?.filterLoad ?? 0;
              const openAlertsCount = openAlertRows.length;
              const needsAttention =
                filterLoad >= 40 || openAlertsCount > 0 || (Boolean(f.lastSeenAt) && !isOnline);

              const recoveredGrams = pouchRows.reduce(
                (sum, p) => sum + (p.partnerWeightGrams ?? p.userWeightGrams),
                0,
              );

              return {
                id: f.id,
                filterId: f.filterId,
                location: f.location,
                modelName: f.modelName,
                isOnline,
                lastSeenAt: f.lastSeenAt ? f.lastSeenAt.toISOString() : null,
                flowRate: latest?.flow ?? 0,
                filterLoad,
                openAlertsCount,
                needsAttention,
                washCount: Math.max(f.washCyclesCount, washRows.length),
                recoveredGrams: Number(recoveredGrams.toFixed(1)),
              };
            }),
          );

          const leaderboardMap = new Map<
            string,
            { location: string; units: number; recoveredGrams: number; washes: number }
          >();
          for (const unit of enriched) {
            const existing = leaderboardMap.get(unit.location);
            if (existing) {
              existing.units += 1;
              existing.recoveredGrams += unit.recoveredGrams;
              existing.washes += unit.washCount;
            } else {
              leaderboardMap.set(unit.location, {
                location: unit.location,
                units: 1,
                recoveredGrams: unit.recoveredGrams,
                washes: unit.washCount,
              });
            }
          }

          const leaderboard = Array.from(leaderboardMap.values())
            .map((row) => ({
              ...row,
              recoveredGrams: Number(row.recoveredGrams.toFixed(1)),
            }))
            .sort((a, b) => b.recoveredGrams - a.recoveredGrams || b.washes - a.washes);

          return Response.json(
            {
              filters: enriched,
              summary: {
                totalFilters: enriched.length,
                onlineFilters: enriched.filter((f) => f.isOnline).length,
                needsAttentionCount: enriched.filter((f) => f.needsAttention).length,
                totalOpenAlerts: enriched.reduce((s, f) => s + f.openAlertsCount, 0),
              },
              leaderboard,
            },
            { status: 200, headers: { "Cache-Control": "no-store" } },
          );
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to load manager fleet";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
