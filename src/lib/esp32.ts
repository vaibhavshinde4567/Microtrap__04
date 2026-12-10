export type FilterState = "IDLE" | "NORMAL" | "CLEAN SOON" | "FILTER FULL" | "CLEANING";

export type DataSource = "cloudsql" | "live";

export interface Reading {
  flow: number;
  turbidity: number;
  pressure: number;
  filterLoad: number;
  state: FilterState;
  brushActive: boolean;
  cleaningDone?: boolean;
  collectionLevel: number;
  timestamp: number;
}

export interface EspFlowSample {
  flow: number;
  turbidity?: number;
  pressure?: number;
  filterLoad?: number;
  collectionLevel?: number;
  brushActive?: boolean;
  cleaningDone?: boolean;
  state?: FilterState;
  timestamp: number;
}

export interface FlowReadingsResponse {
  readings: EspFlowSample[];
  latest: EspFlowSample | null;
  error?: string;
}

export const BASE_FLOW = 12; // L/min clean mesh
export const BASE_TURB = 20; // NTU
export const MAX_TURB = 400;
export const BASE_PRESSURE = 5; // kPa
export const MAX_PRESSURE = 40;

export const clamp = (v: number, a = 0, b = 100) => Math.min(b, Math.max(a, v));

/** filterLoad% = 0.4*flowDrop + 0.3*pressureNorm + 0.3*turbidityNorm */
export function computeFilterLoad(flow: number, turbidity: number, pressure: number) {
  const flowDrop = clamp(((BASE_FLOW - flow) / BASE_FLOW) * 100);
  const pNorm = clamp(((pressure - BASE_PRESSURE) / (MAX_PRESSURE - BASE_PRESSURE)) * 100);
  const tNorm = clamp(((turbidity - BASE_TURB) / (MAX_TURB - BASE_TURB)) * 100);
  return clamp(0.4 * flowDrop + 0.3 * pNorm + 0.3 * tNorm);
}

export function classify(load: number): FilterState {
  if (load > 75) return "FILTER FULL";
  if (load >= 40) return "CLEAN SOON";
  return "NORMAL";
}

export const stateMeta: Record<
  FilterState,
  {
    label: string;
    tone: "leaf" | "warn" | "critical" | "ocean" | "muted";
    led: "green" | "yellow" | "red" | "none";
    oled: string;
  }
> = {
  IDLE: { label: "IDLE", tone: "muted", led: "none", oled: "STANDBY" },
  NORMAL: { label: "NORMAL", tone: "leaf", led: "green", oled: "NORMAL" },
  "CLEAN SOON": { label: "CLEAN SOON", tone: "warn", led: "yellow", oled: "CLEAN SOON" },
  "FILTER FULL": { label: "FILTER FULL", tone: "critical", led: "red", oled: "FILTER FULL!" },
  CLEANING: { label: "CLEANING", tone: "ocean", led: "yellow", oled: "CLEANING..." },
};

export const EXAMPLE_JSON = `{"flow":8.4,"turbidity":120,"pressure":14.2,"filterLoad":38,"state":"NORMAL","brushActive":false,"collectionLevel":22,"timestamp":1710000000}`;

export const ARDUINO_SKETCH = `#include <WiFi.h>
#include <WebServer.h>

const char* SSID = "YOUR_WIFI";
const char* PASS = "YOUR_PASSWORD";
WebServer server(80);

float flow = 0, turbidity = 0, pressure = 0;
int filterLoad = 0, collectionLevel = 0;
bool brushActive = false;

String stateName(int load) {
  if (load > 75) return "FILTER FULL";
  if (load >= 40) return "CLEAN SOON";
  return "NORMAL";
}

void handleData() {
  String json = "{\\"flow\\":" + String(flow, 1) +
    ",\\"turbidity\\":" + String(turbidity, 0) +
    ",\\"pressure\\":" + String(pressure, 1) +
    ",\\"filterLoad\\":" + String(filterLoad) +
    ",\\"state\\":\\"" + stateName(filterLoad) + "\\"" +
    ",\\"brushActive\\":" + (brushActive ? "true" : "false") +
    ",\\"collectionLevel\\":" + String(collectionLevel) +
    ",\\"timestamp\\":" + String(millis() / 1000) + "}";
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.send(200, "application/json", json);
}

void setup() {
  Serial.begin(115200);
  WiFi.begin(SSID, PASS);
  while (WiFi.status() != WL_CONNECTED) delay(300);
  Serial.println(WiFi.localIP());
  server.on("/data", handleData);
  server.begin();
}

void loop() {
  server.handleClient();
  // read sensors here: flow (hall pulses), turbidity (ADC), pressure (ADC)
  // filterLoad = 0.4*flowDrop + 0.3*pressureNorm + 0.3*turbidityNorm
}`;

export function parseReading(raw: unknown): Reading | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const n = (k: string) => (typeof r[k] === "number" ? (r[k] as number) : NaN);
  const flow = n("flow"),
    turbidity = n("turbidity"),
    pressure = n("pressure");
  if ([flow, turbidity, pressure].some(Number.isNaN)) return null;
  const filterLoad = Number.isNaN(n("filterLoad"))
    ? computeFilterLoad(flow, turbidity, pressure)
    : n("filterLoad");
  const st = typeof r["state"] === "string" ? (r["state"] as FilterState) : classify(filterLoad);
  const cleaningDone = typeof r["cleaningDone"] === "boolean" ? r["cleaningDone"] : undefined;
  return {
    flow,
    turbidity,
    pressure,
    filterLoad,
    state: r["brushActive"] ? "CLEANING" : st,
    brushActive: !!r["brushActive"],
    ...(cleaningDone !== undefined ? { cleaningDone } : {}),
    collectionLevel: Number.isNaN(n("collectionLevel")) ? 0 : n("collectionLevel"),
    timestamp: Number.isNaN(n("timestamp")) ? Date.now() / 1000 : n("timestamp"),
  };
}

export async function fetchReading(url: string, signal?: AbortSignal): Promise<Reading> {
  const res = await fetch(url, { signal: signal ?? null, cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const parsed = parseReading(await res.json());
  if (!parsed) throw new Error("Invalid JSON schema");
  return parsed;
}
