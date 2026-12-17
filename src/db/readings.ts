import { and, count, desc, eq } from "drizzle-orm";
import { db } from "./index.ts";
import { flowReadings, users } from "./schema.ts";
import {
  classify,
  computeFilterLoad,
  computeFlowOnlyFilterLoad,
  type EspFlowSample,
  type FilterState,
  type SensorMode,
} from "../lib/esp32.ts";
import { formatAccountCode, normalizeEmail } from "../lib/security.ts";

export async function generateNextAccountCode(): Promise<string> {
  const existing = await db.select({ total: count() }).from(users);
  let seq = (existing[0]?.total ?? 0) + 1;
  while (seq < 100000) {
    const candidate = formatAccountCode(seq);
    const clash = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.accountCode, candidate))
      .limit(1);
    if (clash.length === 0) return candidate;
    seq += 1;
  }
  return formatAccountCode(Date.now() % 100000);
}

export async function getOrCreateUser(uid: string, email: string, markVerified = false) {
  try {
    const normEmail = normalizeEmail(email);
    const existingByUid = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existingByUid[0]) {
      const u = existingByUid[0];
      if (!u.accountCode || (markVerified && !u.emailVerified)) {
        const accountCode = u.accountCode ?? (await generateNextAccountCode());
        const updated = await db
          .update(users)
          .set({
            email: normEmail || u.email,
            accountCode,
            ...(markVerified ? { emailVerified: true } : {}),
          })
          .where(eq(users.id, u.id))
          .returning();
        return updated[0]!;
      }
      return u;
    }

    // Check if an existing verified email account exists (Scenario A/C: link Firebase UID to existing email account without creating duplicate)
    if (normEmail) {
      const existingByEmail = await db
        .select()
        .from(users)
        .where(eq(users.email, normEmail))
        .limit(1);
      if (existingByEmail[0]) {
        const u = existingByEmail[0];
        const accountCode = u.accountCode ?? (await generateNextAccountCode());
        const updated = await db
          .update(users)
          .set({
            uid,
            accountCode,
            ...(markVerified ? { emailVerified: true } : {}),
          })
          .where(eq(users.id, u.id))
          .returning();
        return updated[0]!;
      }
    }

    const accountCode = await generateNextAccountCode();
    const inserted = await db
      .insert(users)
      .values({
        uid,
        email: normEmail,
        accountCode,
        emailVerified: markVerified,
      })
      .returning();
    return inserted[0]!;
  } catch (error) {
    console.error("Database user upsert failed:", error);
    throw new Error("Database operation failed. Please try again later.", { cause: error });
  }
}

export async function getRecentFlowReadingsForUser(
  uid: string,
  limit = 60,
  filterDbId?: number | null,
): Promise<EspFlowSample[]> {
  try {
    const condition = filterDbId
      ? and(eq(users.uid, uid), eq(flowReadings.filterId, filterDbId))
      : eq(users.uid, uid);

    const rows = await db
      .select({
        flow: flowReadings.flow,
        turbidity: flowReadings.turbidity,
        pressure: flowReadings.pressure,
        filterLoad: flowReadings.filterLoad,
        collectionLevel: flowReadings.collectionLevel,
        brushActive: flowReadings.brushActive,
        cleaningDone: flowReadings.cleaningDone,
        state: flowReadings.state,
        recordedAt: flowReadings.recordedAt,
      })
      .from(flowReadings)
      .innerJoin(users, eq(flowReadings.userId, users.id))
      .where(condition)
      .orderBy(desc(flowReadings.recordedAt), desc(flowReadings.id))
      .limit(limit);

    return rows.reverse().map((row) => {
      const flow = Math.max(0, row.flow);
      const hasTurbidity = row.turbidity != null;
      const hasPressure = row.pressure != null;
      const sensorMode: SensorMode = hasTurbidity && hasPressure ? "multi_sensor" : "flow_only";
      const load =
        row.filterLoad ??
        (hasTurbidity && hasPressure
          ? computeFilterLoad(flow, row.turbidity!, row.pressure!)
          : computeFlowOnlyFilterLoad(flow));
      const validStates: FilterState[] = [
        "IDLE",
        "NORMAL",
        "CLEAN SOON",
        "FILTER FULL",
        "CLEANING",
      ];
      const state: FilterState = validStates.includes(row.state as FilterState)
        ? (row.state as FilterState)
        : row.brushActive
          ? "CLEANING"
          : flow <= 0.25 && load < 40
            ? "IDLE"
            : classify(load);

      return {
        flow,
        ...(hasTurbidity ? { turbidity: row.turbidity! } : {}),
        ...(hasPressure ? { pressure: row.pressure! } : {}),
        filterLoad: load,
        ...(row.collectionLevel != null ? { collectionLevel: row.collectionLevel } : {}),
        brushActive: row.brushActive,
        ...(row.cleaningDone != null ? { cleaningDone: row.cleaningDone } : {}),
        state,
        sensorMode,
        timestamp: Math.floor(row.recordedAt.getTime() / 1000),
      };
    });
  } catch (error) {
    console.error("Failed to query flow readings:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function insertFlowReadingForUser(
  uid: string,
  email: string,
  sample: {
    deviceId?: string;
    filterDbId?: number;
    sensorMode?: SensorMode;
    flow: number;
    turbidity?: number;
    pressure?: number;
    filterLoad?: number;
    collectionLevel?: number;
    brushActive?: boolean;
    cleaningDone?: boolean;
    state?: string;
  },
) {
  try {
    const user = await getOrCreateUser(uid, email);
    const hasMulti =
      sample.sensorMode !== "flow_only" &&
      sample.turbidity !== undefined &&
      sample.pressure !== undefined;
    const load =
      sample.filterLoad ??
      (hasMulti
        ? computeFilterLoad(sample.flow, sample.turbidity!, sample.pressure!)
        : computeFlowOnlyFilterLoad(sample.flow));
    const state =
      sample.state ??
      (sample.brushActive
        ? "CLEANING"
        : sample.flow <= 0.25 && load < 40
          ? "IDLE"
          : classify(load));

    const inserted = await db
      .insert(flowReadings)
      .values({
        userId: user.id,
        filterId: sample.filterDbId ?? null,
        deviceId: sample.deviceId ?? "esp32-01",
        flow: sample.flow,
        turbidity: sample.turbidity ?? null,
        pressure: sample.pressure ?? null,
        filterLoad: load,
        collectionLevel: sample.collectionLevel ?? null,
        brushActive: Boolean(sample.brushActive),
        cleaningDone: sample.cleaningDone ?? null,
        state,
      })
      .returning();

    return inserted[0]!;
  } catch (error) {
    console.error("Failed to insert flow reading:", error);
    throw new Error("Database write failed. Please try again later.", { cause: error });
  }
}
