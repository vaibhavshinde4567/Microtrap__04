import { desc, eq } from "drizzle-orm";
import { db } from "./index.ts";
import { flowReadings, users } from "./schema.ts";
import {
  BASE_FLOW,
  clamp,
  classify,
  computeFilterLoad,
  type EspFlowSample,
  type FilterState,
} from "../lib/esp32.ts";

export async function getOrCreateUser(uid: string, email: string) {
  try {
    const result = await db
      .insert(users)
      .values({ uid, email })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email },
      })
      .returning();
    return result[0]!;
  } catch (error) {
    console.error("Database user upsert failed:", error);
    throw new Error("Database operation failed. Please try again later.", { cause: error });
  }
}

export async function getRecentFlowReadingsForUser(
  uid: string,
  limit = 60,
): Promise<EspFlowSample[]> {
  try {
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
      .where(eq(users.uid, uid))
      .orderBy(desc(flowReadings.recordedAt), desc(flowReadings.id))
      .limit(limit);

    return rows.reverse().map((row) => {
      const flow = Math.max(0, row.flow);
      const load =
        row.filterLoad ??
        (row.turbidity != null && row.pressure != null
          ? computeFilterLoad(flow, row.turbidity, row.pressure)
          : flow > 0.1
            ? clamp(((BASE_FLOW - flow) / BASE_FLOW) * 100)
            : 0);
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
          : classify(load);

      return {
        flow,
        ...(row.turbidity != null ? { turbidity: row.turbidity } : {}),
        ...(row.pressure != null ? { pressure: row.pressure } : {}),
        filterLoad: load,
        ...(row.collectionLevel != null ? { collectionLevel: row.collectionLevel } : {}),
        brushActive: row.brushActive,
        ...(row.cleaningDone != null ? { cleaningDone: row.cleaningDone } : {}),
        state,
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
    const load =
      sample.filterLoad ??
      (sample.turbidity !== undefined && sample.pressure !== undefined
        ? computeFilterLoad(sample.flow, sample.turbidity, sample.pressure)
        : sample.flow > 0.1
          ? clamp(((BASE_FLOW - sample.flow) / BASE_FLOW) * 100)
          : 0);
    const state =
      sample.state ??
      (sample.brushActive ? "CLEANING" : sample.flow <= 0.1 && load < 40 ? "IDLE" : classify(load));

    const inserted = await db
      .insert(flowReadings)
      .values({
        userId: user.id,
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
