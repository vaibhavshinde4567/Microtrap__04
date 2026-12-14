import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/esp32/telemetry")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const [
            { db },
            { filterAlerts, filters, flowReadings, washSessions },
            { classify, computeFilterLoad },
            { detectTelemetryAlerts },
            { hashSecretToken },
            { and, desc, eq, gte },
          ] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("@/lib/esp32"),
            import("@/lib/microtrap-logic"),
            import("@/lib/security"),
            import("drizzle-orm"),
          ]);

          const body = (await request.json()) as {
            deviceId?: string;
            deviceKey?: string;
            flowRate?: unknown;
            flow?: unknown;
            turbidity?: unknown;
            pressure?: unknown;
            filterLoad?: unknown;
            chamberLevel?: unknown;
            collectionLevel?: unknown;
            washEvent?: unknown;
            brushActive?: unknown;
            cleaningDone?: unknown;
            timestamp?: unknown;
          };

          const rawDeviceKey =
            request.headers.get("x-device-key")?.trim() ||
            (typeof body.deviceKey === "string" ? body.deviceKey.trim() : "");
          const deviceId =
            typeof body.deviceId === "string" ? body.deviceId.trim().toUpperCase() : "";

          if (!deviceId || !rawDeviceKey) {
            return Response.json(
              { error: "Missing deviceId or secret device key (x-device-key header)." },
              { status: 401 },
            );
          }

          const [unit] = await db
            .select()
            .from(filters)
            .where(eq(filters.filterId, deviceId))
            .limit(1);

          if (!unit) {
            return Response.json({ error: `Filter unit ${deviceId} not found.` }, { status: 404 });
          }

          if (!unit.deviceKeyHash || hashSecretToken(rawDeviceKey) !== unit.deviceKeyHash) {
            return Response.json({ error: "Invalid device key." }, { status: 401 });
          }

          if (!unit.userId) {
            return Response.json(
              {
                error:
                  "Filter is currently unpaired. Pair it to an account before sending telemetry.",
              },
              { status: 403 },
            );
          }

          const flowRate =
            typeof body.flowRate === "number"
              ? body.flowRate
              : typeof body.flow === "number"
                ? body.flow
                : NaN;
          const turbidity = typeof body.turbidity === "number" ? body.turbidity : 0;
          const pressure = typeof body.pressure === "number" ? body.pressure : 0;

          if (!Number.isFinite(flowRate)) {
            return Response.json({ error: "Numeric flowRate is required." }, { status: 400 });
          }

          const hasFault =
            flowRate < 0 ||
            flowRate > 60 ||
            !Number.isFinite(turbidity) ||
            turbidity < 0 ||
            turbidity > 2000 ||
            !Number.isFinite(pressure) ||
            pressure < 0 ||
            pressure > 150;

          const computedLoad = hasFault
            ? 0
            : typeof body.filterLoad === "number" && Number.isFinite(body.filterLoad)
              ? Math.max(0, Math.min(100, body.filterLoad))
              : computeFilterLoad(flowRate, turbidity, pressure);

          const chamberLevelRaw =
            typeof body.chamberLevel === "number"
              ? body.chamberLevel
              : typeof body.collectionLevel === "number"
                ? body.collectionLevel
                : 0;
          const chamberLevel = Number.isFinite(chamberLevelRaw)
            ? Math.max(0, Math.min(100, chamberLevelRaw))
            : 0;

          const brushActive = Boolean(body.brushActive);
          const cleaningDone =
            typeof body.cleaningDone === "boolean" ? body.cleaningDone : undefined;
          const washEvent =
            body.washEvent === "start" || body.washEvent === "end" ? body.washEvent : "sample";

          const state = brushActive
            ? "CLEANING"
            : flowRate <= 0.1 && computedLoad < 40
              ? "IDLE"
              : classify(computedLoad);

          const now = new Date();
          const recordedAt =
            typeof body.timestamp === "number" &&
            Number.isFinite(body.timestamp) &&
            body.timestamp > 1e9
              ? new Date(body.timestamp > 1e12 ? body.timestamp : body.timestamp * 1000)
              : now;

          // Fetch prior reading for sudden-flow-drop detection
          const prevRows = await db
            .select({ flow: flowReadings.flow })
            .from(flowReadings)
            .where(eq(flowReadings.filterId, unit.id))
            .orderBy(desc(flowReadings.recordedAt))
            .limit(1);
          const prevFlowRate = prevRows[0]?.flow ?? null;

          // 1. Insert real flow reading
          const [savedReading] = await db
            .insert(flowReadings)
            .values({
              userId: unit.userId,
              filterId: unit.id,
              deviceId: unit.filterId,
              flow: Math.max(0, Number.isFinite(flowRate) ? flowRate : 0),
              turbidity: Math.max(0, Number.isFinite(turbidity) ? turbidity : 0),
              pressure: Math.max(0, Number.isFinite(pressure) ? pressure : 0),
              filterLoad: computedLoad,
              collectionLevel: chamberLevel,
              brushActive,
              ...(cleaningDone !== undefined ? { cleaningDone } : {}),
              state,
              recordedAt,
            })
            .returning();

          // 2. Manage wash session lifecycle
          const activeSessions = await db
            .select()
            .from(washSessions)
            .where(and(eq(washSessions.filterId, unit.id), eq(washSessions.status, "active")))
            .orderBy(desc(washSessions.startedAt))
            .limit(1);
          const openSession = activeSessions[0];
          let sessionId: number | null = openSession?.id ?? null;
          let sessionCompleted = false;

          if (!hasFault) {
            if (washEvent === "start" || (!openSession && washEvent !== "end" && flowRate > 0.4)) {
              const [createdSession] = await db
                .insert(washSessions)
                .values({
                  userId: unit.userId,
                  filterId: unit.id,
                  deviceId: unit.filterId,
                  startedAt: recordedAt,
                  status: "active",
                  durationSec: 0,
                  avgFlow: flowRate,
                  minFlow: flowRate,
                  avgTurbidity: turbidity,
                  maxPressure: pressure,
                  startLoad: computedLoad,
                  endLoad: computedLoad,
                  loadDelta: 0,
                  sampleCount: 1,
                })
                .returning();
              sessionId = createdSession?.id ?? null;
            } else if (openSession) {
              const n = openSession.sampleCount + 1;
              const nextAvgFlow = (openSession.avgFlow * openSession.sampleCount + flowRate) / n;
              const nextMinFlow = Math.min(openSession.minFlow, flowRate);
              const nextAvgTurb =
                (openSession.avgTurbidity * openSession.sampleCount + turbidity) / n;
              const nextMaxPress = Math.max(openSession.maxPressure, pressure);
              const durationSec = Math.max(
                0,
                Math.round((recordedAt.getTime() - openSession.startedAt.getTime()) / 1000),
              );
              const loadDelta = Math.max(
                0,
                Number((computedLoad - openSession.startLoad).toFixed(2)),
              );

              if (washEvent === "end") {
                await db
                  .update(washSessions)
                  .set({
                    endedAt: recordedAt,
                    status: "completed",
                    durationSec,
                    avgFlow: Number(nextAvgFlow.toFixed(2)),
                    minFlow: Number(nextMinFlow.toFixed(2)),
                    avgTurbidity: Number(nextAvgTurb.toFixed(1)),
                    maxPressure: Number(nextMaxPress.toFixed(1)),
                    endLoad: computedLoad,
                    loadDelta,
                    sampleCount: n,
                  })
                  .where(eq(washSessions.id, openSession.id));
                sessionCompleted = true;
              } else {
                await db
                  .update(washSessions)
                  .set({
                    durationSec,
                    avgFlow: Number(nextAvgFlow.toFixed(2)),
                    minFlow: Number(nextMinFlow.toFixed(2)),
                    avgTurbidity: Number(nextAvgTurb.toFixed(1)),
                    maxPressure: Number(nextMaxPress.toFixed(1)),
                    endLoad: computedLoad,
                    loadDelta,
                    sampleCount: n,
                  })
                  .where(eq(washSessions.id, openSession.id));
              }
            }
          }

          // 3. Update filter lastSeenAt + wash count
          await db
            .update(filters)
            .set({
              lastSeenAt: now,
              ...(sessionCompleted ? { washCyclesCount: unit.washCyclesCount + 1 } : {}),
            })
            .where(eq(filters.id, unit.id));

          // 4. Resolve any open device_offline alert + record any newly triggered alerts
          await db
            .update(filterAlerts)
            .set({ resolved: true, resolvedAt: now })
            .where(
              and(
                eq(filterAlerts.filterId, unit.id),
                eq(filterAlerts.alertType, "device_offline"),
                eq(filterAlerts.resolved, false),
              ),
            );

          const detected = detectTelemetryAlerts({
            flowRate,
            turbidity,
            pressure,
            filterLoad: computedLoad,
            prevFlowRate,
          });

          const fiveMinutesAgo = new Date(now.getTime() - 5 * 60_000);
          const createdAlerts: string[] = [];
          for (const alert of detected) {
            const recentSame = await db
              .select({ id: filterAlerts.id })
              .from(filterAlerts)
              .where(
                and(
                  eq(filterAlerts.filterId, unit.id),
                  eq(filterAlerts.alertType, alert.alertType),
                  eq(filterAlerts.resolved, false),
                  gte(filterAlerts.createdAt, fiveMinutesAgo),
                ),
              )
              .limit(1);
            if (recentSame.length === 0) {
              await db.insert(filterAlerts).values({
                userId: unit.userId,
                filterId: unit.id,
                alertType: alert.alertType,
                severity: alert.severity,
                title: alert.title,
                message: alert.message,
              });
              createdAlerts.push(alert.alertType);
            }
          }

          return Response.json(
            {
              ok: true,
              deviceId: unit.filterId,
              readingId: savedReading?.id ?? null,
              sessionId,
              sessionCompleted,
              alertsTriggered: createdAlerts,
              receivedAt: now.toISOString(),
            },
            { status: 201 },
          );
        } catch (error) {
          const msg = error instanceof Error ? error.message : "ESP32 telemetry ingest failed";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
