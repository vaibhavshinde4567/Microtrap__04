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
export const BASE_TURB = 20; // NTU (optional when turbidity sensor is absent)
export const MAX_TURB = 400;
export const BASE_PRESSURE = 5; // kPa (optional when pressure sensor is absent)
export const MAX_PRESSURE = 40;
export const YFS201_PULSES_PER_LPM = 7.5; // YF-S201 Hall-effect calibration: F (Hz) = 7.5 * Q (L/min)
export const CLOGGING_BRUSH_THRESHOLD = 80; // % clogging triggers stepper-driven brush cleaning

export const clamp = (v: number, a = 0, b = 100) => Math.min(b, Math.max(a, v));

export function computeFlowRateFromPulses(pulses: number, intervalSec = 5): number {
  if (
    !Number.isFinite(pulses) ||
    pulses <= 0 ||
    !Number.isFinite(intervalSec) ||
    intervalSec <= 0
  ) {
    return 0;
  }
  const hz = pulses / intervalSec;
  return Number((hz / YFS201_PULSES_PER_LPM).toFixed(2));
}

export function computeFlowOnlyCloggingPercent(flow: number, baselineFlow = BASE_FLOW): number {
  if (!Number.isFinite(flow) || baselineFlow <= 0) return 0;
  return Math.round(clamp(((baselineFlow - flow) / baselineFlow) * 100));
}

/**
 * Uses 0.4*flowDrop + 0.3*pressureNorm + 0.3*turbidityNorm when all three sensors exist;
 * falls back to pure YF-S201 flow-drop clogging % when turbidity & pressure are absent (ESP8266 prototype).
 */
export function computeFilterLoad(
  flow: number,
  turbidity?: number | null,
  pressure?: number | null,
) {
  const flowDrop = clamp(((BASE_FLOW - flow) / BASE_FLOW) * 100);
  const hasTurb = typeof turbidity === "number" && Number.isFinite(turbidity);
  const hasPress = typeof pressure === "number" && Number.isFinite(pressure);
  if (!hasTurb && !hasPress) {
    return clamp(flowDrop);
  }
  const pNorm = hasPress
    ? clamp((((pressure as number) - BASE_PRESSURE) / (MAX_PRESSURE - BASE_PRESSURE)) * 100)
    : flowDrop;
  const tNorm = hasTurb
    ? clamp((((turbidity as number) - BASE_TURB) / (MAX_TURB - BASE_TURB)) * 100)
    : flowDrop;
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

export const EXAMPLE_JSON = `{"deviceId":"DEV-001","pulses":315,"readingIntervalSec":5,"flowRate":8.4,"cloggingPercent":30,"brushActive":false}`;

export const ESP8266_YFS201_SKETCH = `#include <ESP8266WiFi.h>
#include <ESP8266HTTPClient.h>
#include <WiFiClientSecure.h>

// MicroTrap Prototype Hardware Firmware (ESP8266 + YF-S201 + Geared Stepper Brush)
// NOTE: No turbidity sensor or solenoid valve is present on this hardware build.
const char* SSID       = "YOUR_WIFI";
const char* PASS       = "YOUR_PASSWORD";
const char* SERVER_URL = "https://YOUR_MICROTRAP_DOMAIN/api/esp32/telemetry";
const char* DEVICE_ID  = "DEV-001";
const char* DEVICE_KEY = "mt_dev_REPLACE_WITH_SECRET_KEY";

const uint8_t PIN_FLOW_SENSOR = 4; // D2 / GPIO4 (YF-S201 Hall flow sensor)
const uint8_t PIN_STEP = 14;       // D5 stepper step pin
const uint8_t PIN_DIR  = 12;       // D6 stepper dir pin
const float PULSES_PER_LPM = 7.5;
const unsigned long SAMPLE_INTERVAL_MS = 5000;

volatile uint32_t pulseCount = 0;
unsigned long lastSampleMs = 0;

void ICACHE_RAM_ATTR onFlowPulse() { pulseCount++; }

void runBrushCleaningCycle() {
  digitalWrite(PIN_DIR, HIGH);
  for (int i = 0; i < 400; i++) {
    digitalWrite(PIN_STEP, HIGH); delayMicroseconds(1200);
    digitalWrite(PIN_STEP, LOW);  delayMicroseconds(1200);
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_FLOW_SENSOR, INPUT_PULLUP);
  pinMode(PIN_STEP, OUTPUT);
  pinMode(PIN_DIR, OUTPUT);
  attachInterrupt(digitalPinToInterrupt(PIN_FLOW_SENSOR), onFlowPulse, FALLING);
  WiFi.begin(SSID, PASS);
  while (WiFi.status() != WL_CONNECTED) delay(300);
}

void loop() {
  unsigned long now = millis();
  if (now - lastSampleMs < SAMPLE_INTERVAL_MS) return;
  float intervalSec = (now - lastSampleMs) / 1000.0;
  lastSampleMs = now;

  noInterrupts();
  uint32_t pulses = pulseCount;
  pulseCount = 0;
  interrupts();

  float flowRate = (pulses / intervalSec) / PULSES_PER_LPM;
  int cloggingPct = constrain((int)round(((12.0 - flowRate) / 12.0) * 100.0), 0, 100);
  bool brushActive = false;
  if (cloggingPct >= 80 && flowRate > 0.05) {
    brushActive = true;
    runBrushCleaningCycle();
  }

  if (WiFi.status() == WL_CONNECTED) {
    WiFiClientSecure client;
    client.setInsecure();
    HTTPClient http;
    http.begin(client, SERVER_URL);
    http.addHeader("Content-Type", "application/json");
    http.addHeader("x-device-key", DEVICE_KEY);
    String body = "{\\"deviceId\\":\\"" + String(DEVICE_ID) +
      "\\",\\"pulses\\":" + String(pulses) +
      ",\\"readingIntervalSec\\":" + String(intervalSec, 1) +
      ",\\"flowRate\\":" + String(flowRate, 2) +
      ",\\"cloggingPercent\\":" + String(cloggingPct) +
      ",\\"brushActive\\":" + String(brushActive ? "true" : "false") +
      ",\\"cleaningDone\\":" + String(brushActive ? "true" : "false") + "}";
    http.POST(body);
    http.end();
  }
}`;

export const ARDUINO_SKETCH = ESP8266_YFS201_SKETCH;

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
