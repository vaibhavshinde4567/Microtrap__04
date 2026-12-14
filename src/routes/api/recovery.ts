import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/recovery")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        try {
          const [{ db }, { recoveryRecords }, { getOrCreateUser }, { desc, eq }] =
            await Promise.all([
              import("@/db"),
              import("@/db/schema"),
              import("@/db/readings"),
              import("drizzle-orm"),
            ]);
          const user = await getOrCreateUser(decoded.uid, decoded.email ?? "");
          const records = await db
            .select()
            .from(recoveryRecords)
            .where(eq(recoveryRecords.userId, user.id))
            .orderBy(desc(recoveryRecords.updatedAt));

          return Response.json({ records }, { status: 200 });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to load recovery records";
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
          const body = (await request.json()) as {
            weightGrams?: number;
            status?: string;
            partnerName?: string;
            filterId?: number;
          };
          const [{ db }, { recoveryRecords }, { getOrCreateUser }] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("@/db/readings"),
          ]);
          const user = await getOrCreateUser(decoded.uid, decoded.email ?? "");

          const weightGrams =
            typeof body.weightGrams === "number" && Number.isFinite(body.weightGrams)
              ? body.weightGrams
              : 5.0;

          const inserted = await db
            .insert(recoveryRecords)
            .values({
              userId: user.id,
              filterId: body.filterId ?? null,
              weightGrams,
              status: body.status || "Collected",
              partnerName: body.partnerName || "AquaRecycle Hub Bengaluru",
            })
            .returning();

          return Response.json({ record: inserted[0] }, { status: 201 });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to save recovery record";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
