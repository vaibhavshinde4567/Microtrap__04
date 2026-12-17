import { BASE_FLOW, type Reading, type SensorMode } from "./esp32.ts";

export type Severity = "info" | "warning" | "critical";

export type CleaningStatusLabel =
  | "Waiting for Data"
  | "Cleaning Done"
  | "Cleaning In Progress"
  | "Cleaning Needed"
  | "Standby / No Flow";

export interface TelemetryPoint {
  t: number;
  label: string;
  flow: number;
  turbidity: number;
  pressure: number;
  load: number;
  brushActive?: boolean;
  cleaningDone?: boolean;
  hasTurbidity?: boolean;
  hasPressure?: boolean;
}

export interface RealTimeInsight {
  id: string;
  message: string;
  severity: Severity;
}

export interface RealTimeAnalysis {
  cleaningDone: boolean | null;
  cleaningStatus: CleaningStatusLabel;
  summary: string;
  insights: RealTimeInsight[];
  sampleCount: number;
  latestFlow: number | null;
  avgFlow: number | null;
  flowDelta: number | null;
  peakTurbidity: number | null;
  peakPressure: number | null;
  sensorMode: SensorMode;
  analyzedAt: number | null;
}

export function analyzeRealTimeTelemetry(input: {
  reading: Reading;
  history: TelemetryPoint[];
  disconnectedError?: string | null;
  sensorMode?: SensorMode;
}): RealTimeAnalysis {
  const { reading, history, disconnectedError } = input;
  const isFlowOnly =
    input.sensorMode === "flow_only" ||
    reading.sensorMode === "flow_only" ||
    (reading.hasTurbiditySensor === false && reading.hasPressureSensor === false);
  const resolvedSensorMode: SensorMode = isFlowOnly ? "flow_only" : "multi_sensor";
  const hasRealData = history.length > 0 || reading.timestamp > 0;

  if (!hasRealData) {
    return {
      cleaningDone: null,
      cleaningStatus: "Waiting for Data",
      summary:
        "No real-time ESP8266 / ESP32 or cloud flow-sensor readings received yet. Pair via QR or connect Cloud Sync.",
      insights: disconnectedError
        ? [{ id: "conn-err", message: disconnectedError, severity: "warning" }]
        : [],
      sampleCount: 0,
      latestFlow: null,
      avgFlow: null,
      flowDelta: null,
      peakTurbidity: null,
      peakPressure: null,
      sensorMode: resolvedSensorMode,
      analyzedAt: null,
    };
  }

  const window = history.slice(-24);
  const count = window.length || 1;
  const avgFlow =
    window.length > 0
      ? Number((window.reduce((sum, p) => sum + p.flow, 0) / window.length).toFixed(2))
      : Number(reading.flow.toFixed(2));
  const prevSample = window.length >= 2 ? window[window.length - 2] : undefined;
  const flowDelta = prevSample ? Number((reading.flow - prevSample.flow).toFixed(2)) : null;

  const peakTurbidity = isFlowOnly
    ? null
    : window.length > 0
      ? Math.round(Math.max(...window.map((p) => p.turbidity), reading.turbidity))
      : Math.round(reading.turbidity);
  const peakPressure = isFlowOnly
    ? null
    : window.length > 0
      ? Number(Math.max(...window.map((p) => p.pressure), reading.pressure).toFixed(1))
      : Number(reading.pressure.toFixed(1));

  const sawPriorClogOrClean = window
    .slice(0, -1)
    .some((p) => p.load >= 40 || p.brushActive === true || (p.flow > 0.1 && p.flow < 7.2));

  let cleaningDone: boolean;
  let cleaningStatus: CleaningStatusLabel;
  let summary: string;

  if (reading.brushActive || reading.state === "CLEANING") {
    cleaningDone = false;
    cleaningStatus = "Cleaning In Progress";
    summary = `Brush cleaning active — flow ${reading.flow.toFixed(1)} L/min, filter load ${reading.filterLoad.toFixed(0)}%.`;
  } else if (reading.filterLoad > 75) {
    cleaningDone = false;
    cleaningStatus = "Cleaning Needed";
    summary = `Filter load is critical at ${reading.filterLoad.toFixed(0)}% with flow at ${reading.flow.toFixed(1)} L/min — cleaning required.`;
  } else if (reading.filterLoad >= 40 || (reading.flow > 0.1 && reading.flow < 7.2)) {
    cleaningDone = false;
    cleaningStatus = "Cleaning Needed";
    summary = `Flow dropped to ${reading.flow.toFixed(1)} L/min (${reading.filterLoad.toFixed(0)}% load) — mesh cleaning needed.`;
  } else if (reading.flow > 0.1) {
    cleaningDone = reading.cleaningDone ?? true;
    cleaningStatus = cleaningDone ? "Cleaning Done" : "Cleaning Needed";
    summary = cleaningDone
      ? `Filter mesh is clear at ${reading.flow.toFixed(1)} L/min (${reading.filterLoad.toFixed(0)}% load).`
      : `Flow at ${reading.flow.toFixed(1)} L/min — waiting for cleaning completion signal.`;
  } else {
    cleaningDone = reading.cleaningDone ?? reading.filterLoad < 40;
    cleaningStatus = "Standby / No Flow";
    summary = `Standby mode (0.0 L/min) with ${reading.filterLoad.toFixed(0)}% residual filter load.`;
  }

  const insights: RealTimeInsight[] = [];

  if (disconnectedError) {
    insights.push({
      id: "conn-err",
      message: disconnectedError,
      severity: "warning",
    });
  }

  if (reading.filterLoad > 75) {
    insights.push({
      id: "load-full",
      message: `Filter load reached ${reading.filterLoad.toFixed(0)}% (>75% threshold) — activate brush cleaning.`,
      severity: "critical",
    });
  } else if (reading.filterLoad >= 40) {
    insights.push({
      id: "load-soon",
      message: `Filter load is ${reading.filterLoad.toFixed(0)}% (40–75% band) — schedule mesh cleaning soon.`,
      severity: "warning",
    });
  }

  if (reading.flow > 0.1 && reading.flow < 7.2) {
    insights.push({
      id: "flow-low",
      message: `Flow rate (${reading.flow.toFixed(1)} L/min) is below the 7.2 L/min threshold vs ${BASE_FLOW} L/min clean baseline.`,
      severity: reading.flow < 4.5 ? "critical" : "warning",
    });
  } else if (flowDelta !== null && flowDelta <= -1.5) {
    insights.push({
      id: "flow-drop",
      message: `Sudden flow drop of ${Math.abs(flowDelta).toFixed(1)} L/min detected between consecutive readings.`,
      severity: "warning",
    });
  } else if (cleaningDone && sawPriorClogOrClean && reading.flow >= 9.0) {
    insights.push({
      id: "flow-recovered",
      message: `Flow recovered to ${reading.flow.toFixed(1)} L/min after cleaning.`,
      severity: "info",
    });
  }

  if (!isFlowOnly && reading.turbidity >= 170) {
    insights.push({
      id: "turb-high",
      message: `High turbidity reading (${reading.turbidity.toFixed(0)} NTU >= 170 NTU threshold).`,
      severity: reading.turbidity >= 280 ? "critical" : "warning",
    });
  }

  if (!isFlowOnly && reading.pressure >= 19) {
    insights.push({
      id: "press-high",
      message: `Elevated back-pressure (${reading.pressure.toFixed(1)} kPa >= 19 kPa threshold).`,
      severity: reading.pressure >= 30 ? "critical" : "warning",
    });
  }

  if (reading.collectionLevel >= 80) {
    insights.push({
      id: "chamber-full",
      message: `Collection chamber is at ${reading.collectionLevel.toFixed(0)}% capacity — empty chamber.`,
      severity: "critical",
    });
  }

  if (insights.length === 0 && reading.flow > 0.1) {
    insights.push({
      id: "healthy",
      message: `All real-time parameters nominal (avg flow ${avgFlow.toFixed(1)} L/min across ${count} samples).`,
      severity: "info",
    });
  }

  const latestTs =
    reading.timestamp > 1e12
      ? reading.timestamp
      : reading.timestamp > 0
        ? reading.timestamp * 1000
        : Date.now();

  return {
    cleaningDone,
    cleaningStatus,
    summary,
    insights,
    sampleCount: count,
    latestFlow: Number(reading.flow.toFixed(2)),
    avgFlow,
    flowDelta,
    peakTurbidity,
    peakPressure,
    sensorMode: resolvedSensorMode,
    analyzedAt: latestTs,
  };
}
