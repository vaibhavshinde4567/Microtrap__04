import type { Reading } from "./esp32.ts";
import type { WashSessionSummary } from "./microtrap-logic.ts";
import type { TelemetryPoint } from "./analysis.ts";

export interface AlertItem {
  id: number;
  filterId: number;
  alertType: string;
  severity: string;
  title: string;
  message: string;
  acknowledged: boolean;
  resolved: boolean;
  createdAt: string;
  resolvedAt: string | null;
}

export interface FibrePouchItem {
  id: number;
  pouchCode: string;
  pouchQrToken: string;
  userId: number;
  filterId: number | null;
  collectionPoint: string;
  userWeightGrams: number;
  partnerWeightGrams: number | null;
  traceStage: "collected" | "received" | "batched" | "tile_made" | string;
  tileReference: string | null;
  pointsAwarded: number;
  notes: string | null;
  createdAt: string;
  receivedAt: string | null;
  batchedAt: string | null;
  tileMadeAt: string | null;
}

export interface ManagerFleetFilter {
  id: number;
  filterId: string;
  location: string;
  modelName: string;
  isOnline: boolean;
  lastSeenAt: string | null;
  flowRate: number;
  filterLoad: number;
  openAlertsCount: number;
  needsAttention: boolean;
  washCount: number;
  recoveredGrams: number;
}

export interface ManagerLeaderboardRow {
  location: string;
  units: number;
  recoveredGrams: number;
  washes: number;
}

export function buildInitialDemoState() {
  const now = Date.now();
  const fmt = (ts: number) =>
    new Date(ts).toLocaleTimeString([], { hour12: false, minute: "2-digit", second: "2-digit" });

  const history: TelemetryPoint[] = Array.from({ length: 16 }, (_, idx) => {
    const t = now - (15 - idx) * 5000;
    const flow = Number((9.6 - idx * 0.14).toFixed(2));
    const turbidity = Math.round(85 + idx * 5.2);
    const pressure = Number((10.5 + idx * 0.38).toFixed(1));
    const load = Number((22 + idx * 1.4).toFixed(1));
    return {
      t,
      label: fmt(t),
      flow,
      turbidity,
      pressure,
      load,
      brushActive: false,
    };
  });

  const latest = history[history.length - 1]!;
  const reading: Reading = {
    flow: latest.flow,
    turbidity: latest.turbidity,
    pressure: latest.pressure,
    filterLoad: latest.load,
    state: latest.load >= 40 ? "CLEAN SOON" : "NORMAL",
    brushActive: false,
    collectionLevel: 34,
    timestamp: latest.t,
  };

  const washes: WashSessionSummary[] = [
    {
      id: 9001,
      filterId: 901,
      deviceId: "DEV-DEMO-01",
      startedAt: new Date(now - 3_600_000 * 4).toISOString(),
      endedAt: new Date(now - 3_600_000 * 3.3).toISOString(),
      status: "completed",
      durationSec: 2520,
      avgFlow: 8.6,
      minFlow: 7.4,
      avgTurbidity: 145,
      maxPressure: 17.8,
      startLoad: 27,
      endLoad: 44,
      loadDelta: 17,
      sampleCount: 18,
      fabricType: "Polyester / Fleece",
      cycleType: "Heavy",
      waterTemp: "Warm 40°C",
      taggedAt: new Date(now - 3_600_000 * 3).toISOString(),
    },
    {
      id: 9002,
      filterId: 901,
      deviceId: "DEV-DEMO-01",
      startedAt: new Date(now - 86_400_000).toISOString(),
      endedAt: new Date(now - 86_400_000 + 2100_000).toISOString(),
      status: "completed",
      durationSec: 2100,
      avgFlow: 9.8,
      minFlow: 8.9,
      avgTurbidity: 92,
      maxPressure: 12.1,
      startLoad: 20,
      endLoad: 27,
      loadDelta: 7,
      sampleCount: 14,
      fabricType: "Cotton",
      cycleType: "Normal",
      waterTemp: "Cold",
      taggedAt: new Date(now - 85_000_000).toISOString(),
    },
    {
      id: 9003,
      filterId: 901,
      deviceId: "DEV-DEMO-01",
      startedAt: new Date(now - 172_800_000).toISOString(),
      endedAt: new Date(now - 172_800_000 + 2400_000).toISOString(),
      status: "completed",
      durationSec: 2400,
      avgFlow: 8.9,
      minFlow: 7.7,
      avgTurbidity: 138,
      maxPressure: 16.4,
      startLoad: 4,
      endLoad: 20,
      loadDelta: 16,
      sampleCount: 16,
      fabricType: "Polyester / Fleece",
      cycleType: "Heavy",
      waterTemp: "Warm 40°C",
      taggedAt: new Date(now - 170_000_000).toISOString(),
    },
    {
      id: 9004,
      filterId: 901,
      deviceId: "DEV-DEMO-01",
      startedAt: new Date(now - 259_200_000).toISOString(),
      endedAt: new Date(now - 259_200_000 + 1800_000).toISOString(),
      status: "completed",
      durationSec: 1800,
      avgFlow: 10.4,
      minFlow: 9.6,
      avgTurbidity: 78,
      maxPressure: 10.2,
      startLoad: 0,
      endLoad: 4,
      loadDelta: 4,
      sampleCount: 11,
      fabricType: null,
      cycleType: null,
      waterTemp: null,
      taggedAt: null,
    },
  ];

  const alerts: AlertItem[] = [
    {
      id: 7001,
      filterId: 901,
      alertType: "clean_soon",
      severity: "warning",
      title: "Filter approaching clean threshold",
      message:
        "Estimated filter load reached 43% in the latest demo wash. Plan a quick rinse after 2 more loads.",
      acknowledged: false,
      resolved: false,
      createdAt: new Date(now - 1800_000).toISOString(),
      resolvedAt: null,
    },
  ];

  const pouches: FibrePouchItem[] = [
    {
      id: 8001,
      pouchCode: "POUCH-901",
      pouchQrToken: "pouch_demo_901",
      userId: 0,
      filterId: 901,
      collectionPoint: "Koramangala Eco Drop-Off · Bengaluru",
      userWeightGrams: 14.5,
      partnerWeightGrams: 14.2,
      traceStage: "tile_made",
      tileReference: "TILE-BENG-14",
      pointsAwarded: 71,
      notes: "Dried fleece + cotton blend",
      createdAt: new Date(now - 86_400_000 * 9).toISOString(),
      receivedAt: new Date(now - 86_400_000 * 7).toISOString(),
      batchedAt: new Date(now - 86_400_000 * 4).toISOString(),
      tileMadeAt: new Date(now - 86_400_000 * 1).toISOString(),
    },
    {
      id: 8002,
      pouchCode: "POUCH-902",
      pouchQrToken: "pouch_demo_902",
      userId: 0,
      filterId: 901,
      collectionPoint: "SKSJTI Innovation Lab · KR Circle",
      userWeightGrams: 9.8,
      partnerWeightGrams: null,
      traceStage: "collected",
      tileReference: null,
      pointsAwarded: 0,
      notes: "Ready for drop-off verification",
      createdAt: new Date(now - 3600_000 * 5).toISOString(),
      receivedAt: null,
      batchedAt: null,
      tileMadeAt: null,
    },
  ];

  const managerFilters: ManagerFleetFilter[] = [
    {
      id: 901,
      filterId: "DEV-DEMO-01",
      location: "Hostel Block A · Washer #1",
      modelName: "MicroTrap Pro v2",
      isOnline: true,
      lastSeenAt: new Date(now - 10_000).toISOString(),
      flowRate: latest.flow,
      filterLoad: latest.load,
      openAlertsCount: 1,
      needsAttention: true,
      washCount: 18,
      recoveredGrams: 48.2,
    },
    {
      id: 902,
      filterId: "DEV-DEMO-02",
      location: "Hostel Block A · Washer #2",
      modelName: "MicroTrap Pro v2",
      isOnline: true,
      lastSeenAt: new Date(now - 15_000).toISOString(),
      flowRate: 10.8,
      filterLoad: 19,
      openAlertsCount: 0,
      needsAttention: false,
      washCount: 14,
      recoveredGrams: 36.4,
    },
    {
      id: 903,
      filterId: "DEV-DEMO-03",
      location: "Hostel Block B · Washer #1",
      modelName: "MicroTrap Pro v2",
      isOnline: false,
      lastSeenAt: new Date(now - 420_000).toISOString(),
      flowRate: 0,
      filterLoad: 78,
      openAlertsCount: 2,
      needsAttention: true,
      washCount: 24,
      recoveredGrams: 61.5,
    },
  ];

  return { reading, history, washes, alerts, pouches, managerFilters };
}
