import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/fibre-bank")({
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
            { fibrePouches, userRewards, washSessions },
            { COLLECTION_POINTS },
            { desc, eq },
          ] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("@/lib/microtrap-logic"),
            import("drizzle-orm"),
          ]);

          const isPartner = decoded.role === "partner";

          const [ownPouches, partnerQueue, rewardRows, washRows] = await Promise.all([
            db
              .select()
              .from(fibrePouches)
              .where(eq(fibrePouches.userId, decoded.userId))
              .orderBy(desc(fibrePouches.createdAt))
              .limit(50),
            isPartner
              ? db.select().from(fibrePouches).orderBy(desc(fibrePouches.createdAt)).limit(80)
              : Promise.resolve([]),
            db.select().from(userRewards).where(eq(userRewards.userId, decoded.userId)).limit(1),
            db
              .select({ id: washSessions.id })
              .from(washSessions)
              .where(eq(washSessions.userId, decoded.userId)),
          ]);

          const serialize = (p: typeof fibrePouches.$inferSelect) => ({
            ...p,
            createdAt: p.createdAt.toISOString(),
            receivedAt: p.receivedAt ? p.receivedAt.toISOString() : null,
            batchedAt: p.batchedAt ? p.batchedAt.toISOString() : null,
            tileMadeAt: p.tileMadeAt ? p.tileMadeAt.toISOString() : null,
          });

          const totalUserGrams = ownPouches.reduce((sum, p) => sum + p.userWeightGrams, 0);
          const totalConfirmedGrams = ownPouches.reduce(
            (sum, p) => sum + (p.partnerWeightGrams ?? 0),
            0,
          );

          return Response.json(
            {
              role: decoded.role,
              pouches: ownPouches.map(serialize),
              partnerQueue: partnerQueue.map(serialize),
              points: rewardRows[0]?.points ?? 0,
              maintenanceStreak: rewardRows[0]?.maintenanceStreak ?? 0,
              collectionPoints: [...COLLECTION_POINTS],
              impact: {
                totalUserGrams: Number(totalUserGrams.toFixed(1)),
                totalConfirmedGrams: Number(totalConfirmedGrams.toFixed(1)),
                pouchesLogged: ownPouches.length,
                pouchesVerified: ownPouches.filter((p) => p.traceStage !== "collected").length,
                tilesProducedCount: ownPouches.filter((p) => p.traceStage === "tile_made").length,
                washesMonitored: washRows.length,
              },
            },
            { status: 200, headers: { "Cache-Control": "no-store" } },
          );
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to load Fibre Bank";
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
            action?: "create_pouch" | "confirm_receipt" | "advance_stage";
            filterId?: number;
            userWeightGrams?: number;
            collectionPoint?: string;
            notes?: string;
            // Partner fields
            pouchId?: number;
            pouchCode?: string;
            pouchQrToken?: string;
            partnerWeightGrams?: number;
            nextStage?: "batched" | "tile_made";
            tileReference?: string;
          };

          const [
            { db },
            { collectionBatches, fibrePouches, userRewards },
            { generateNextBatchCode, generateNextPouchCode },
            { generatePouchQrToken, generateQrDeviceToken, isAllowedMutationOrigin },
            { eq },
          ] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("@/lib/portal-data"),
            import("@/lib/security"),
            import("drizzle-orm"),
          ]);

          if (!isAllowedMutationOrigin(request)) {
            return Response.json({ error: "Invalid request origin." }, { status: 403 });
          }

          const action = body.action || "create_pouch";

          if (action === "create_pouch") {
            if (
              typeof body.userWeightGrams !== "number" ||
              !Number.isFinite(body.userWeightGrams) ||
              body.userWeightGrams <= 0 ||
              body.userWeightGrams > 5000
            ) {
              return Response.json(
                { error: "Enter dried fibre weight in grams (between 0.1 and 5000 g)." },
                { status: 400 },
              );
            }

            const pouchCode = await generateNextPouchCode();
            const pouchQrToken = generatePouchQrToken();
            const [created] = await db
              .insert(fibrePouches)
              .values({
                pouchCode,
                pouchQrToken,
                userId: decoded.userId,
                filterId: body.filterId ?? null,
                collectionPoint:
                  body.collectionPoint?.trim() || "Koramangala Eco Drop-Off · Bengaluru",
                userWeightGrams: Number(body.userWeightGrams.toFixed(1)),
                traceStage: "collected",
                pointsAwarded: 0,
                notes: body.notes?.trim() || null,
              })
              .returning();

            // Resolve any open microfibre collection reminder notifications for this account
            try {
              const { notificationDeliveries } = await import("@/db/schema");
              const { and } = await import("drizzle-orm");
              await db
                .update(notificationDeliveries)
                .set({
                  resolvedAt: new Date(),
                  deliveryStatus: "resolved",
                  reminderStatus: "completed",
                })
                .where(
                  and(
                    eq(notificationDeliveries.accountId, decoded.userId),
                    eq(
                      notificationDeliveries.notificationCategory,
                      "microfibre_collection_reminder",
                    ),
                  ),
                );
            } catch {
              // ignore non-critical notification update
            }

            return Response.json(
              {
                ok: true,
                pouch: created,
                message: `Pouch ${pouchCode} created. Show this QR at your selected drop-off point to earn points after partner weighing.`,
              },
              { status: 201 },
            );
          }

          if (action === "confirm_receipt") {
            if (decoded.role !== "partner") {
              return Response.json(
                { error: "Only verified Collection Partner accounts can confirm pouch receipt." },
                { status: 403 },
              );
            }

            if (
              typeof body.partnerWeightGrams !== "number" ||
              !Number.isFinite(body.partnerWeightGrams) ||
              body.partnerWeightGrams <= 0
            ) {
              return Response.json(
                { error: "Measured scale weight in grams (> 0) is required." },
                { status: 400 },
              );
            }

            let target: typeof fibrePouches.$inferSelect | undefined;
            if (body.pouchQrToken?.trim()) {
              const rows = await db
                .select()
                .from(fibrePouches)
                .where(eq(fibrePouches.pouchQrToken, body.pouchQrToken.trim()))
                .limit(1);
              target = rows[0];
            } else if (body.pouchCode?.trim()) {
              const rows = await db
                .select()
                .from(fibrePouches)
                .where(eq(fibrePouches.pouchCode, body.pouchCode.trim().toUpperCase()))
                .limit(1);
              target = rows[0];
            } else if (typeof body.pouchId === "number") {
              const rows = await db
                .select()
                .from(fibrePouches)
                .where(eq(fibrePouches.id, body.pouchId))
                .limit(1);
              target = rows[0];
            }

            if (!target) {
              return Response.json({ error: "Pouch QR or code not found." }, { status: 404 });
            }

            if (target.traceStage !== "collected") {
              return Response.json(
                {
                  error: `Pouch ${target.pouchCode} has already been confirmed (${target.traceStage}).`,
                },
                { status: 409 },
              );
            }

            const earnedPoints = Math.max(10, Math.round(body.partnerWeightGrams * 5));
            const now = new Date();

            const [updated] = await db
              .update(fibrePouches)
              .set({
                partnerWeightGrams: Number(body.partnerWeightGrams.toFixed(1)),
                partnerUserId: decoded.userId,
                traceStage: "received",
                receivedAt: now,
                pointsAwarded: earnedPoints,
              })
              .where(eq(fibrePouches.id, target.id))
              .returning();

            // Credit points to pouch owner ONLY after partner confirmation
            const rewardRows = await db
              .select()
              .from(userRewards)
              .where(eq(userRewards.userId, target.userId))
              .limit(1);

            if (rewardRows[0]) {
              await db
                .update(userRewards)
                .set({
                  points: rewardRows[0].points + earnedPoints,
                  updatedAt: now,
                })
                .where(eq(userRewards.userId, target.userId));
            } else {
              await db.insert(userRewards).values({
                userId: target.userId,
                points: earnedPoints,
                maintenanceStreak: 1,
                badges: ["Eco Pioneer", "Fibre Contributor"],
              });
            }

            return Response.json(
              {
                ok: true,
                pouch: updated,
                pointsAwarded: earnedPoints,
                message: `Confirmed ${target.pouchCode} (${body.partnerWeightGrams.toFixed(1)} g measured). Awarded ${earnedPoints} points to contributor.`,
              },
              { status: 200 },
            );
          }

          if (action === "advance_stage") {
            if (decoded.role !== "partner") {
              return Response.json(
                { error: "Only verified Collection Partner accounts can advance trace stages." },
                { status: 403 },
              );
            }
            if (typeof body.pouchId !== "number" || !body.nextStage) {
              return Response.json(
                { error: "pouchId and nextStage ('batched' | 'tile_made') are required." },
                { status: 400 },
              );
            }

            const [target] = await db
              .select()
              .from(fibrePouches)
              .where(eq(fibrePouches.id, body.pouchId))
              .limit(1);

            if (!target) {
              return Response.json({ error: "Pouch not found." }, { status: 404 });
            }

            const now = new Date();
            if (body.nextStage === "batched") {
              if (target.traceStage !== "received") {
                return Response.json(
                  { error: "Pouch must be received before batching." },
                  { status: 400 },
                );
              }
              const batchCode = await generateNextBatchCode();
              const [batch] = await db
                .insert(collectionBatches)
                .values({
                  batchCode,
                  filterId: target.filterId,
                  userId: target.userId,
                  measuredWeightGrams: target.partnerWeightGrams ?? target.userWeightGrams,
                  collectionAgent: decoded.fullName || decoded.email,
                  verificationStatus: "Verified by Partner",
                  transportStatus: "Batched",
                  receivingFacility: target.collectionPoint,
                  treatmentStatus: "Queued for Tile Press",
                  containerQrToken: generateQrDeviceToken(),
                })
                .returning();

              const [updated] = await db
                .update(fibrePouches)
                .set({
                  traceStage: "batched",
                  batchId: batch?.id ?? null,
                  batchedAt: now,
                })
                .where(eq(fibrePouches.id, target.id))
                .returning();

              return Response.json({ ok: true, pouch: updated, batch }, { status: 200 });
            }

            if (body.nextStage === "tile_made") {
              if (target.traceStage !== "batched" && target.traceStage !== "received") {
                return Response.json(
                  { error: "Pouch must be received or batched before marking tile made." },
                  { status: 400 },
                );
              }
              const tileRef =
                body.tileReference?.trim() || `TILE-${target.pouchCode.replace("POUCH-", "")}`;
              const [updated] = await db
                .update(fibrePouches)
                .set({
                  traceStage: "tile_made",
                  tileReference: tileRef,
                  batchedAt: target.batchedAt ?? now,
                  tileMadeAt: now,
                })
                .where(eq(fibrePouches.id, target.id))
                .returning();

              return Response.json({ ok: true, pouch: updated }, { status: 200 });
            }
          }

          return Response.json({ error: "Unsupported Fibre Bank action." }, { status: 400 });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Fibre Bank operation failed";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
