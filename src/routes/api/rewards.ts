import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/rewards")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        try {
          const [{ db }, { userRewards }, { getOrCreateUser }, { eq }] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("@/db/readings"),
            import("drizzle-orm"),
          ]);
          const user = await getOrCreateUser(decoded.uid, decoded.email ?? "");
          let rewardRows = await db
            .select()
            .from(userRewards)
            .where(eq(userRewards.userId, user.id))
            .limit(1);

          if (rewardRows.length === 0) {
            const inserted = await db
              .insert(userRewards)
              .values({
                userId: user.id,
                points: 0,
                maintenanceStreak: 0,
                badges: ["Eco Pioneer"],
              })
              .returning();
            rewardRows = inserted;
          }

          return Response.json({ rewards: rewardRows[0] }, { status: 200 });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to load rewards";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
