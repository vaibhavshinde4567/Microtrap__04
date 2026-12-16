import type { Reading } from "./esp32.ts";

export type DataProvenance = "Measured" | "Estimated" | "User-entered";

export type AppScreenId =
  | "home"
  | "live"
  | "history"
  | "coach"
  | "alerts"
  | "cleaning"
  | "fibre_bank"
  | "trace"
  | "impact"
  | "manager";

export interface WashSessionSummary {
  id: number;
  filterId: number;
  deviceId: string;
  startedAt: string;
  endedAt: string | null;
  status: string;
  durationSec: number;
  avgFlow: number;
  minFlow: number;
  avgTurbidity: number;
  maxPressure: number;
  startLoad: number;
  endLoad: number;
  loadDelta: number;
  sampleCount: number;
  fabricType: string | null;
  cycleType: string | null;
  waterTemp: string | null;
  taggedAt: string | null;
}

export type FilterAlertType =
  "clean_soon" | "clogged" | "sudden_flow_drop" | "sensor_fault" | "device_offline";

export interface DetectedAlert {
  alertType: FilterAlertType;
  severity: "warning" | "critical";
  title: string;
  message: string;
}

export interface PlainHomeStatus {
  headline: string;
  explanation: string;
  tone: "leaf" | "warn" | "critical" | "ocean" | "muted";
  nextActionLabel: string;
  nextActionScreen: AppScreenId | "pair";
}

export interface CleaningTrendEstimate {
  washesRemaining: number;
  avgLoadPerWash: number;
  basisLabel: "Estimated";
  note: string;
}

export interface HabitLoadSummary {
  habitKey: string;
  fabricType: string;
  cycleType: string;
  waterTemp: string;
  washCount: number;
  avgLoadDelta: number;
}

export interface WashCoachAnalysis {
  hasEnoughData: boolean;
  taggedCount: number;
  distinctHabitsCount: number;
  habits: HabitLoadSummary[];
  fastestHabit: HabitLoadSummary | null;
  lightestHabit: HabitLoadSummary | null;
  tips: string[];
}

export function isFilterOnline(
  lastSeenAt: string | Date | null | undefined,
  nowMs = Date.now(),
  thresholdMs = 120_000,
): boolean {
  if (!lastSeenAt) return false;
  const ts = typeof lastSeenAt === "string" ? Date.parse(lastSeenAt) : lastSeenAt.getTime();
  if (!Number.isFinite(ts) || ts <= 0) return false;
  return nowMs - ts <= thresholdMs;
}

/**
 * Simple linear trend estimate for remaining washes until 75% cleaning threshold.
 * Uses only completed wash loadDelta values — never uses or claims AI/ML.
 */
export function estimateWashesUntilCleaning(
  currentLoad: number,
  sessions: Array<Pick<WashSessionSummary, "loadDelta" | "status">>,
): CleaningTrendEstimate | null {
  const valid = sessions.filter(
    (s) => s.status === "completed" && Number.isFinite(s.loadDelta) && s.loadDelta > 0.2,
  );
  if (valid.length < 2) return null;

  const avgDelta = valid.reduce((sum, s) => sum + s.loadDelta, 0) / valid.length;
  if (avgDelta <= 0.2) return null;

  const targetThreshold = 75;
  const remainingLoad = Math.max(0, targetThreshold - Math.max(0, currentLoad));
  const washesRemaining = Math.max(0, Math.floor(remainingLoad / avgDelta));

  return {
    washesRemaining,
    avgLoadPerWash: Number(avgDelta.toFixed(1)),
    basisLabel: "Estimated",
    note: `Linear average across ${valid.length} completed wash(es): +${avgDelta.toFixed(1)}% load per wash.`,
  };
}

export function describeFilterStatusPlainWords(params: {
  hasLinkedFilter: boolean;
  isOnline: boolean;
  hasReadings: boolean;
  reading: Reading;
  unacknowledgedCriticalAlerts: number;
}): PlainHomeStatus {
  const { hasLinkedFilter, isOnline, hasReadings, reading, unacknowledgedCriticalAlerts } = params;

  if (!hasLinkedFilter) {
    return {
      headline: "Pair your Micro Trap filter to begin",
      explanation:
        "Scan the QR code on your filter housing or enter the 8-character claim code so washes and alerts appear here.",
      tone: "ocean",
      nextActionLabel: "Pair filter now",
      nextActionScreen: "pair",
    };
  }

  if (
    unacknowledgedCriticalAlerts > 0 ||
    reading.filterLoad > 75 ||
    reading.state === "FILTER FULL"
  ) {
    return {
      headline: "Clean your filter before the next wash",
      explanation:
        "Water flow is restricted and the mesh is near capacity. Follow the 5-step cleaning guide and dry the collected fibre.",
      tone: "critical",
      nextActionLabel: "Open cleaning guide",
      nextActionScreen: "cleaning",
    };
  }

  if (reading.brushActive || reading.state === "CLEANING") {
    return {
      headline: "Filter brush cycle is running",
      explanation:
        "The internal brush is sweeping trapped fibres into the collection chamber. Let the cycle finish before opening the trap.",
      tone: "ocean",
      nextActionLabel: "Watch live wash",
      nextActionScreen: "live",
    };
  }

  if (reading.filterLoad >= 40 || reading.state === "CLEAN SOON") {
    return {
      headline: "Rinse and empty the trap soon",
      explanation:
        "Trapped microfibres are building up on the screen. You can run 1–2 light loads, then empty and dry the pouch.",
      tone: "warn",
      nextActionLabel: "View cleaning steps",
      nextActionScreen: "cleaning",
    };
  }

  if (!isOnline && !hasReadings) {
    return {
      headline: "Filter is waiting for its first Wi-Fi packet",
      explanation:
        "Connect the filter to home Wi-Fi via its setup hotspot, then start a wash to check water flow and turbidity.",
      tone: "muted",
      nextActionLabel: "Wi-Fi setup steps",
      nextActionScreen: "pair",
    };
  }

  if (!isOnline) {
    return {
      headline: "Filter is offline right now",
      explanation:
        "No packet has arrived in the last 2 minutes. That is normal between washes if the machine is powered off.",
      tone: "muted",
      nextActionLabel: "View wash history",
      nextActionScreen: "history",
    };
  }

  if (reading.flow > 0.2) {
    return {
      headline: "Wash in progress — water is flowing smoothly",
      explanation:
        "Flow rate and back-pressure are within the normal operating band for your Micro Trap screen.",
      tone: "leaf",
      nextActionLabel: "Watch live wash",
      nextActionScreen: "live",
    };
  }

  return {
    headline: "Filter is clear and ready for the next wash",
    explanation:
      "Your last telemetry check shows low mesh resistance. Tag recent washes in Wash Coach to track fabric shedding.",
    tone: "leaf",
    nextActionLabel: "Log dried fibre",
    nextActionScreen: "fibre_bank",
  };
}

/**
 * Simple comparative load breakdown for Wash Coach.
 * Only produces tips when >= 3 tagged washes span >= 2 distinct fabric/cycle/temp habits.
 */
export function analyzeWashCoach(sessions: WashSessionSummary[]): WashCoachAnalysis {
  const tagged = sessions.filter(
    (s) => Boolean(s.fabricType) && Boolean(s.cycleType) && Boolean(s.waterTemp),
  );

  const grouped = new Map<
    string,
    {
      fabricType: string;
      cycleType: string;
      waterTemp: string;
      totalDelta: number;
      count: number;
    }
  >();

  for (const s of tagged) {
    const fabricType = s.fabricType ?? "Mixed";
    const cycleType = s.cycleType ?? "Normal";
    const waterTemp = s.waterTemp ?? "Cold";
    const key = `${fabricType}|${cycleType}|${waterTemp}`;
    const prev = grouped.get(key);
    const delta = Math.max(0, Number.isFinite(s.loadDelta) ? s.loadDelta : 0);
    if (prev) {
      prev.totalDelta += delta;
      prev.count += 1;
    } else {
      grouped.set(key, {
        fabricType,
        cycleType,
        waterTemp,
        totalDelta: delta,
        count: 1,
      });
    }
  }

  const habits: HabitLoadSummary[] = Array.from(grouped.entries())
    .map(([habitKey, v]) => ({
      habitKey,
      fabricType: v.fabricType,
      cycleType: v.cycleType,
      waterTemp: v.waterTemp,
      washCount: v.count,
      avgLoadDelta: Number((v.totalDelta / v.count).toFixed(1)),
    }))
    .sort((a, b) => b.avgLoadDelta - a.avgLoadDelta);

  const hasEnoughData = tagged.length >= 3 && habits.length >= 2;

  if (!hasEnoughData) {
    return {
      hasEnoughData: false,
      taggedCount: tagged.length,
      distinctHabitsCount: habits.length,
      habits,
      fastestHabit: null,
      lightestHabit: null,
      tips: [],
    };
  }

  const fastestHabit = habits[0] ?? null;
  const lightestHabit = habits[habits.length - 1] ?? null;
  const tips: string[] = [];

  if (fastestHabit && lightestHabit && fastestHabit.habitKey !== lightestHabit.habitKey) {
    const diff = Number((fastestHabit.avgLoadDelta - lightestHabit.avgLoadDelta).toFixed(1));
    tips.push(
      `${fastestHabit.fabricType} (${fastestHabit.cycleType}, ${fastestHabit.waterTemp}) adds an estimated +${fastestHabit.avgLoadDelta}% filter load per wash — ${diff > 0 ? `+${diff}% higher than` : "higher than"} ${lightestHabit.fabricType} (${lightestHabit.cycleType}, ${lightestHabit.waterTemp}).`,
    );
  }

  const hotWashes = tagged.filter(
    (s) => s.waterTemp?.includes("Hot") || s.waterTemp?.includes("Warm"),
  );
  const coldWashes = tagged.filter((s) => s.waterTemp === "Cold");
  if (hotWashes.length >= 1 && coldWashes.length >= 1) {
    const hotAvg = hotWashes.reduce((a, b) => a + Math.max(0, b.loadDelta), 0) / hotWashes.length;
    const coldAvg =
      coldWashes.reduce((a, b) => a + Math.max(0, b.loadDelta), 0) / coldWashes.length;
    if (hotAvg > coldAvg + 1) {
      tips.push(
        `Warm/hot loads in your history averaged +${hotAvg.toFixed(1)}% estimated load vs +${coldAvg.toFixed(1)}% on cold washes. Switching synthetic loads to cold water reduces wear on the mesh.`,
      );
    }
  }

  if (tips.length === 0 && fastestHabit) {
    tips.push(
      `Check and rinse the filter promptly after ${fastestHabit.fabricType} (${fastestHabit.cycleType}) loads, which currently add the highest load per wash (+${fastestHabit.avgLoadDelta}% estimated).`,
    );
  }

  return {
    hasEnoughData: true,
    taggedCount: tagged.length,
    distinctHabitsCount: habits.length,
    habits,
    fastestHabit,
    lightestHabit,
    tips,
  };
}

export function detectTelemetryAlerts(params: {
  flowRate: number;
  turbidity?: number | null;
  pressure?: number | null;
  filterLoad: number;
  prevFlowRate?: number | null;
}): DetectedAlert[] {
  const { flowRate, turbidity, pressure, filterLoad, prevFlowRate } = params;
  const alerts: DetectedAlert[] = [];

  const badTurbidity =
    turbidity !== null &&
    turbidity !== undefined &&
    (!Number.isFinite(turbidity) || turbidity < 0 || turbidity > 2000);
  const badPressure =
    pressure !== null &&
    pressure !== undefined &&
    (!Number.isFinite(pressure) || pressure < 0 || pressure > 150);

  // Sensor fault check (invalid / physically impossible readings)
  if (
    !Number.isFinite(flowRate) ||
    !Number.isFinite(filterLoad) ||
    flowRate < 0 ||
    flowRate > 60 ||
    badTurbidity ||
    badPressure
  ) {
    alerts.push({
      alertType: "sensor_fault",
      severity: "critical",
      title: "Sensor reading out of range",
      message: `Received abnormal sensor values (flow=${flowRate}, turbidity=${turbidity ?? "N/A"}, pressure=${pressure ?? "N/A"}). Inspect wiring on the ESP8266 YF-S201 sensor harness.`,
    });
    return alerts;
  }

  if (filterLoad > 75) {
    alerts.push({
      alertType: "clogged",
      severity: "critical",
      title: "Filter mesh clogged — clean before next wash",
      message: `Estimated filter load reached ${filterLoad.toFixed(0)}% (>75%). Empty and rinse the collection chamber before starting another wash.`,
    });
  } else if (filterLoad >= 40) {
    alerts.push({
      alertType: "clean_soon",
      severity: "warning",
      title: "Filter approaching clean threshold",
      message: `Estimated filter load is ${filterLoad.toFixed(0)}%. Plan a quick rinse after 1–2 more loads.`,
    });
  }

  if (
    typeof prevFlowRate === "number" &&
    Number.isFinite(prevFlowRate) &&
    prevFlowRate >= 5 &&
    flowRate > 0.1 &&
    prevFlowRate - flowRate >= 3.5
  ) {
    alerts.push({
      alertType: "sudden_flow_drop",
      severity: "critical",
      title: "Sudden water flow drop detected",
      message: `Measured flow dropped from ${prevFlowRate.toFixed(1)} to ${flowRate.toFixed(1)} L/min. Check the drain hose for kinks or a heavy lint mat.`,
    });
  }

  return alerts;
}

export const COLLECTION_POINTS = [
  "Koramangala Eco Drop-Off · Bengaluru",
  "SKSJTI Innovation Lab · KR Circle",
  "Indiranagar Material Recovery Kiosk",
  "Peenya Textile Reuse Hub",
] as const;

export const SAMPLE_ESP32_ARDUINO_SKETCH = `#include <WiFi.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <Preferences.h>

// ============================================================
// Micro Trap ESP32 Firmware — "Catch it. Track it. Reuse it."
// Sends telemetry to POST /api/esp32/telemetry with x-device-key
// and provides first-time Wi-Fi AP setup at http://192.168.4.1
// ============================================================

const char* SERVER_URL   = "https://YOUR_MICROTRAP_DOMAIN/api/esp32/telemetry";
const char* DEVICE_ID    = "DEV-001";
const char* DEVICE_KEY   = "mt_dev_REPLACE_WITH_SECRET_KEY"; // generated in Micro Trap app

// Hardware pins
const int PIN_FLOW_SENSOR = 27; // YF-S201 Hall flow sensor (interrupt)
const int PIN_TURBIDITY   = 34; // Analog turbidity sensor (ADC1)
const int PIN_PRESSURE    = 35; // Analog differential pressure transducer (ADC1)
const int PIN_BRUSH_RELAY = 26; // Optional brush motor relay

Preferences prefs;
WebServer setupServer(80);
volatile uint32_t flowPulses = 0;
unsigned long lastSampleMs = 0;
bool washActive = false;
float chamberLevel = 10.0;

void IRAM_ATTR onFlowPulse() {
  flowPulses++;
}

void handleWifiPortalRoot() {
  setupServer.send(200, "text/html",
    "<h2>Micro Trap Wi-Fi Setup</h2>"
    "<form method='POST' action='/save'>"
    "Wi-Fi Name (SSID): <input name='ssid'/><br/>"
    "Password: <input name='pass' type='password'/><br/>"
    "<button type='submit'>Save & Connect</button></form>");
}

void handleWifiPortalSave() {
  prefs.begin("microtrap", false);
  prefs.putString("ssid", setupServer.arg("ssid"));
  prefs.putString("pass", setupServer.arg("pass"));
  prefs.end();
  setupServer.send(200, "text/plain", "Saved! Rebooting to connect to home Wi-Fi...");
  delay(1000);
  ESP.restart();
}

void startHotspotSetup() {
  WiFi.mode(WIFI_AP);
  WiFi.softAP("MicroTrap-Setup"); // Open local setup AP at 192.168.4.1
  setupServer.on("/", handleWifiPortalRoot);
  setupServer.on("/save", HTTP_POST, handleWifiPortalSave);
  setupServer.begin();
  Serial.println("AP active: MicroTrap-Setup -> http://192.168.4.1");
}

float computeEstimatedFilterLoad(float flowLpm, float turbNtu, float pressKpa) {
  float flowDrop = constrain(((12.0 - flowLpm) / 12.0) * 100.0, 0.0, 100.0);
  float pressNorm = constrain(((pressKpa - 5.0) / 35.0) * 100.0, 0.0, 100.0);
  float turbNorm = constrain(((turbNtu - 20.0) / 380.0) * 100.0, 0.0, 100.0);
  return constrain(0.4 * flowDrop + 0.3 * pressNorm + 0.3 * turbNorm, 0.0, 100.0);
}

void postTelemetry(float flowRate, float turbidity, float pressure, float filterLoad, float chamber, const char* washEvent) {
  if (WiFi.status() != WL_CONNECTED) return;
  HTTPClient http;
  http.begin(SERVER_URL);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-device-key", DEVICE_KEY);

  String payload = "{";
  payload += "\\"deviceId\\":\\"" + String(DEVICE_ID) + "\\",";
  payload += "\\"flowRate\\":" + String(flowRate, 2) + ",";
  payload += "\\"turbidity\\":" + String(turbidity, 1) + ",";
  payload += "\\"pressure\\":" + String(pressure, 2) + ",";
  payload += "\\"filterLoad\\":" + String(filterLoad, 1) + ",";
  payload += "\\"chamberLevel\\":" + String(chamber, 1) + ",";
  payload += "\\"washEvent\\":\\"" + String(washEvent) + "\\",";
  payload += "\\"timestamp\\":" + String((unsigned long)(millis() / 1000));
  payload += "}";

  int code = http.POST(payload);
  Serial.printf("POST /api/esp32/telemetry -> %d (%s)\\n", code, washEvent);
  http.end();
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_FLOW_SENSOR, INPUT_PULLUP);
  pinMode(PIN_BRUSH_RELAY, OUTPUT);
  attachInterrupt(digitalPinToInterrupt(PIN_FLOW_SENSOR), onFlowPulse, FALLING);

  prefs.begin("microtrap", true);
  String ssid = prefs.getString("ssid", "");
  String pass = prefs.getString("pass", "");
  prefs.end();

  if (ssid.length() == 0) {
    startHotspotSetup();
    return;
  }

  WiFi.mode(WIFI_STA);
  WiFi.begin(ssid.c_str(), pass.c_str());
  unsigned long startAttempt = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startAttempt < 15000) {
    delay(250);
  }
  if (WiFi.status() != WL_CONNECTED) {
    startHotspotSetup();
  }
}

void loop() {
  if (WiFi.getMode() == WIFI_AP) {
    setupServer.handleClient();
    return;
  }

  unsigned long now = millis();
  if (now - lastSampleMs < 5000) return; // Send every 5s
  float elapsedSec = (now - lastSampleMs) / 1000.0;
  lastSampleMs = now;

  noInterrupts();
  uint32_t pulses = flowPulses;
  flowPulses = 0;
  interrupts();

  float flowRate = (pulses / 7.5) / (elapsedSec / 60.0); // L/min for YF-S201
  int turbRaw = analogRead(PIN_TURBIDITY);
  int pressRaw = analogRead(PIN_PRESSURE);

  float turbidity = map(turbRaw, 0, 4095, 400, 10);
  float pressure  = (pressRaw / 4095.0) * 40.0;
  float filterLoad = computeEstimatedFilterLoad(flowRate, turbidity, pressure);

  const char* eventName = "sample";
  if (!washActive && flowRate > 1.0) {
    washActive = true;
    eventName = "start";
  } else if (washActive && flowRate <= 0.3) {
    washActive = false;
    chamberLevel = min(100.0f, chamberLevel + 6.0f);
    eventName = "end";
  }

  postTelemetry(flowRate, turbidity, pressure, filterLoad, chamberLevel, eventName);
}
`;
