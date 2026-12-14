import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/washes")({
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
            { db },
            { flowReadings, washSessions },
            { analyzeWashCoach, estimateWashesUntilCleaning },
            { and, desc, eq },
          ] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("@/lib/microtrap-logic"),
            import("drizzle-orm"),
          ]);

          const url = new URL(request.url);
          const filterIdParam = url.searchParams.get("filterId");
          const filterDbId = filterIdParam ? Number.parseInt(filterIdParam, 10) : null;

          const whereClause =
            filterDbId && Number.isFinite(filterDbId)
              ? and(eq(washSessions.userId, decoded.userId), eq(washSessions.filterId, filterDbId))
              : eq(washSessions.userId, decoded.userId);

          const rows = await db
            .select()
            .from(washSessions)
            .where(whereClause)
            .orderBy(desc(washSessions.startedAt))
            .limit(40);

          const latestReadingRows = await db
            .select({ filterLoad: flowReadings.filterLoad })
            .from(flowReadings)
            .where(
              filterDbId && Number.isFinite(filterDbId)
                ? and(
                    eq(flowReadings.userId, decoded.userId),
                    eq(flowReadings.filterId, filterDbId),
                  )
                : eq(flowReadings.userId, decoded.userId),
            )
            .orderBy(desc(flowReadings.recordedAt))
            .limit(1);

          const currentLoad = latestReadingRows[0]?.filterLoad ?? 0;

          const sessions = rows.map((r) => ({
            ...r,
            startedAt: r.startedAt.toISOString(),
            endedAt: r.endedAt ? r.endedAt.toISOString() : null,
            taggedAt: r.taggedAt ? r.taggedAt.toISOString() : null,
          }));

          return Response.json(
            {
              washes: sessions,
              washCoach: analyzeWashCoach(sessions),
              rinseEstimate: estimateWashesUntilCleaning(currentLoad, sessions),
            },
            { status: 200, headers: { "Cache-Control": "no-store" } },
          );
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to load wash history";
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
            sessionId?: number;
            fabricType?: string;
            cycleType?: string;
            waterTemp?: string;
          };

          if (typeof body.sessionId !== "number" || !Number.isFinite(body.sessionId)) {
            return Response.json({ error: "Valid sessionId is required." }, { status: 400 });
          }

          const [{ db }, { washSessions }, { and, eq }] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("drizzle-orm"),
          ]);

          const fabric = body.fabricType?.trim();
          const cycle = body.cycleType?.trim();
          const temp = body.waterTemp?.trim();

          if (!fabric || !cycle || !temp) {
            return Response.json(
              { error: "Select fabric type, cycle, and water temperature." },
              { status: 400 },
            );
          }

          const [updated] = await db
            .update(washSessions)
            .set({
              fabricType: fabric.slice(0, 60),
              cycleType: cycle.slice(0, 40),
              waterTemp: temp.slice(0, 40),
              taggedAt: new Date(),
            })
            .where(
              and(eq(washSessions.id, body.sessionId), eq(washSessions.userId, decoded.userId)),
            )
            .returning();

          if (!updated) {
            return Response.json({ error: "Wash session not found." }, { status: 404 });
          }

          return Response.json({ ok: true, wash: updated }, { status: 200 });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to tag wash";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
