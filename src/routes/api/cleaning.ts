import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/cleaning")({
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
            { cleaningRecords },
            { getOrCreateUser },
            { getUserMaintenancePayload },
            { desc, eq },
          ] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("@/db/readings"),
            import("@/lib/maintenance-server"),
            import("drizzle-orm"),
          ]);
          const user = await getOrCreateUser(decoded.uid, decoded.email ?? "");
          const [records, maintenance] = await Promise.all([
            db
              .select()
              .from(cleaningRecords)
              .where(eq(cleaningRecords.userId, user.id))
              .orderBy(desc(cleaningRecords.confirmedAt))
              .limit(20),
            getUserMaintenancePayload(user.id),
          ]);

          return Response.json(
            {
              records,
              filterCleaningEvents: maintenance.filterCleaningEvents,
              chamberCleaningEvents: maintenance.chamberCleaningEvents,
              maintenance,
            },
            { status: 200 },
          );
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to load cleaning history";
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
            filterId?: number;
            filterDbId?: number;
            eventType?: "filter_cleaning" | "chamber_cleaning";
            eventSource?: string;
            idempotencyKey?: string;
            chamberEmptied?: boolean;
            chamberEmptiedConfirmed?: boolean;
            wasteWeightGrams?: number;
            reportedCollectedWeight?: number;
            photoReference?: string;
            emptiedChamberPhotoRef?: string;
            notes?: string;
          };
          const [
            { db },
            { cleaningRecords, userRewards },
            { getOrCreateUser },
            { ensureUserPrimaryFilter },
            { confirmChamberCleaningEvent, recordFilterCleaningEvent },
            { eq },
          ] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("@/db/readings"),
            import("@/lib/portal-data"),
            import("@/lib/maintenance-server"),
            import("drizzle-orm"),
          ]);
          const user = await getOrCreateUser(decoded.uid, decoded.email ?? "");

          let targetFilterDbId = body.filterDbId ?? body.filterId ?? null;
          if (!targetFilterDbId) {
            const primary = await ensureUserPrimaryFilter(user.id, user.accountCode);
            targetFilterDbId = primary[0]?.id ?? null;
          }

          const isExplicitChamber =
            body.eventType === "chamber_cleaning" && body.chamberEmptiedConfirmed === true;

          const wasteWeight =
            typeof body.wasteWeightGrams === "number" && Number.isFinite(body.wasteWeightGrams)
              ? body.wasteWeightGrams
              : typeof body.reportedCollectedWeight === "number" &&
                  Number.isFinite(body.reportedCollectedWeight)
                ? body.reportedCollectedWeight
                : 0;

          const insertedRecord = await db
            .insert(cleaningRecords)
            .values({
              userId: user.id,
              filterId: targetFilterDbId,
              chamberEmptied: isExplicitChamber,
              wasteWeightGrams: wasteWeight,
              notes:
                body.notes ||
                (isExplicitChamber
                  ? "Collection chamber emptied and confirmed by user."
                  : "Filter mesh cleaning recorded by user."),
            })
            .returning();

          let maintenanceResult: unknown = null;
          if (targetFilterDbId) {
            if (isExplicitChamber) {
              maintenanceResult = await confirmChamberCleaningEvent({
                userId: user.id,
                userEmail: user.email,
                filterDbId: targetFilterDbId,
                chamberEmptiedConfirmed: true,
                reportedCollectedWeight:
                  typeof body.reportedCollectedWeight === "number"
                    ? body.reportedCollectedWeight
                    : typeof body.wasteWeightGrams === "number" && body.wasteWeightGrams > 0
                      ? body.wasteWeightGrams
                      : null,
                photoReference: body.photoReference,
                emptiedChamberPhotoRef: body.emptiedChamberPhotoRef,
                notes: body.notes,
              });
            } else {
              maintenanceResult = await recordFilterCleaningEvent({
                userId: user.id,
                userEmail: user.email,
                filterDbId: targetFilterDbId,
                eventSource: body.eventSource ?? "cleaning_guide",
                idempotencyKey: body.idempotencyKey,
                notes: body.notes,
              });
            }
          }

          if (!isExplicitChamber) {
            const existingReward = await db
              .select()
              .from(userRewards)
              .where(eq(userRewards.userId, user.id))
              .limit(1);

            if (existingReward.length > 0) {
              const cur = existingReward[0]!;
              await db
                .update(userRewards)
                .set({
                  points: cur.points + 15,
                  maintenanceStreak: cur.maintenanceStreak + 1,
                  updatedAt: new Date(),
                })
                .where(eq(userRewards.userId, user.id));
            } else {
              await db.insert(userRewards).values({
                userId: user.id,
                points: 15,
                maintenanceStreak: 1,
              });
            }
          }

          const reportSummary =
            maintenanceResult &&
            typeof maintenanceResult === "object" &&
            "report" in maintenanceResult
              ? ((
                  maintenanceResult as {
                    report?: { id?: number; reportCode?: string; reportStatus?: string } | null;
                  }
                ).report ?? null)
              : null;

          return Response.json(
            {
              record: insertedRecord[0],
              success: true,
              maintenance: maintenanceResult,
              report: reportSummary,
            },
            { status: 201 },
          );
        } catch (error) {
          const msg =
            error instanceof Error ? error.message : "Failed to record cleaning confirmation";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
