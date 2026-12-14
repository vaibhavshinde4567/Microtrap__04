import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/flow-readings")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        try {
          const { getOrCreateUser, getRecentFlowReadingsForUser } = await import("@/db/readings");
          await getOrCreateUser(decoded.uid, decoded.email ?? "");
          const url = new URL(request.url);
          const filterIdParam = url.searchParams.get("filterId");
          const filterDbId = filterIdParam ? Number.parseInt(filterIdParam, 10) : null;
          const readings = await getRecentFlowReadingsForUser(
            decoded.uid,
            60,
            filterDbId && Number.isFinite(filterDbId) ? filterDbId : null,
          );
          return Response.json(
            { readings, latest: readings.at(-1) ?? null },
            { status: 200, headers: { "Cache-Control": "no-store" } },
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : "Failed to load flow readings";
          return Response.json({ readings: [], latest: null, error: message }, { status: 500 });
        }
      },
      POST: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        try {
          const body = (await request.json()) as {
            deviceId?: string;
            filterDbId?: number;
            flow?: unknown;
            turbidity?: unknown;
            pressure?: unknown;
            filterLoad?: unknown;
            collectionLevel?: unknown;
            brushActive?: unknown;
            cleaningDone?: unknown;
            state?: unknown;
          };
          if (typeof body.flow !== "number" || !Number.isFinite(body.flow) || body.flow < 0) {
            return Response.json(
              { error: "Invalid flow reading: numeric flow >= 0 is required." },
              { status: 400 },
            );
          }

          let verifiedFilterDbId: number | undefined;
          if (typeof body.filterDbId === "number" && Number.isFinite(body.filterDbId)) {
            const [{ db }, { accountFilters }, { and, eq }] = await Promise.all([
              import("@/db"),
              import("@/db/schema"),
              import("drizzle-orm"),
            ]);
            const [owned] = await db
              .select()
              .from(accountFilters)
              .where(
                and(
                  eq(accountFilters.userId, decoded.userId),
                  eq(accountFilters.filterId, body.filterDbId),
                  eq(accountFilters.ownershipStatus, "active"),
                ),
              )
              .limit(1);
            if (owned) {
              verifiedFilterDbId = body.filterDbId;
            }
          }

          const { insertFlowReadingForUser } = await import("@/db/readings");
          const inserted = await insertFlowReadingForUser(decoded.uid, decoded.email ?? "", {
            ...(typeof body.deviceId === "string" ? { deviceId: body.deviceId.slice(0, 64) } : {}),
            ...(verifiedFilterDbId !== undefined ? { filterDbId: verifiedFilterDbId } : {}),
            flow: body.flow,
            ...(typeof body.turbidity === "number" && Number.isFinite(body.turbidity)
              ? { turbidity: body.turbidity }
              : {}),
            ...(typeof body.pressure === "number" && Number.isFinite(body.pressure)
              ? { pressure: body.pressure }
              : {}),
            ...(typeof body.filterLoad === "number" && Number.isFinite(body.filterLoad)
              ? { filterLoad: body.filterLoad }
              : {}),
            ...(typeof body.collectionLevel === "number" && Number.isFinite(body.collectionLevel)
              ? { collectionLevel: body.collectionLevel }
              : {}),
            ...(typeof body.brushActive === "boolean" ? { brushActive: body.brushActive } : {}),
            ...(typeof body.cleaningDone === "boolean" ? { cleaningDone: body.cleaningDone } : {}),
            ...(typeof body.state === "string" ? { state: body.state } : {}),
          });

          return Response.json({ reading: inserted }, { status: 201 });
        } catch (error) {
          const message = error instanceof Error ? error.message : "Failed to save flow reading";
          return Response.json({ error: message }, { status: 500 });
        }
      },
    },
  },
});
