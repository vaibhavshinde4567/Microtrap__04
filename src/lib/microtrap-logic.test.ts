import { describe, expect, it } from "vitest";
import {
  analyzeWashCoach,
  describeFilterStatusPlainWords,
  detectTelemetryAlerts,
  estimateWashesUntilCleaning,
  isFilterOnline,
  SAMPLE_ESP32_ARDUINO_SKETCH,
  type WashSessionSummary,
} from "./microtrap-logic.ts";

function makeWash(overrides: Partial<WashSessionSummary>): WashSessionSummary {
  return {
    id: 1,
    filterId: 1,
    deviceId: "DEV-001",
    startedAt: "2026-04-01T10:00:00Z",
    endedAt: "2026-04-01T10:40:00Z",
    status: "completed",
    durationSec: 2400,
    avgFlow: 9.2,
    minFlow: 7.8,
    avgTurbidity: 110,
    maxPressure: 14,
    startLoad: 10,
    endLoad: 18,
    loadDelta: 8,
    sampleCount: 12,
    fabricType: "Cotton",
    cycleType: "Normal",
    waterTemp: "Cold",
    taggedAt: "2026-04-01T10:45:00Z",
    ...overrides,
  };
}

describe("microtrap-logic", () => {
  it("evaluates filter online status within 120s window", () => {
    const now = 1_700_000_000_000;
    expect(isFilterOnline(new Date(now - 30_000), now)).toBe(true);
    expect(isFilterOnline(new Date(now - 180_000), now)).toBe(false);
    expect(isFilterOnline(null, now)).toBe(false);
  });

  it("estimates washes until cleaning via simple linear average only when >= 2 completed washes exist", () => {
    expect(estimateWashesUntilCleaning(25, [makeWash({ loadDelta: 10 })])).toBeNull();

    const est = estimateWashesUntilCleaning(25, [
      makeWash({ id: 1, loadDelta: 10 }),
      makeWash({ id: 2, loadDelta: 10 }),
    ]);
    expect(est).not.toBeNull();
    expect(est?.basisLabel).toBe("Estimated");
    expect(est?.washesRemaining).toBe(5); // (75 - 25) / 10 = 5
  });

  it("gates Wash Coach insights until >= 3 tagged washes across >= 2 distinct habits", () => {
    const insufficient = analyzeWashCoach([
      makeWash({
        id: 1,
        fabricType: "Cotton",
        cycleType: "Normal",
        waterTemp: "Cold",
        loadDelta: 6,
      }),
      makeWash({
        id: 2,
        fabricType: "Cotton",
        cycleType: "Normal",
        waterTemp: "Cold",
        loadDelta: 7,
      }),
      makeWash({
        id: 3,
        fabricType: "Cotton",
        cycleType: "Normal",
        waterTemp: "Cold",
        loadDelta: 5,
      }),
    ]);
    expect(insufficient.hasEnoughData).toBe(false);
    expect(insufficient.tips).toEqual([]);

    const enough = analyzeWashCoach([
      makeWash({
        id: 1,
        fabricType: "Cotton",
        cycleType: "Normal",
        waterTemp: "Cold",
        loadDelta: 5,
      }),
      makeWash({
        id: 2,
        fabricType: "Polyester / Fleece",
        cycleType: "Heavy",
        waterTemp: "Warm 40°C",
        loadDelta: 18,
      }),
      makeWash({
        id: 3,
        fabricType: "Polyester / Fleece",
        cycleType: "Heavy",
        waterTemp: "Warm 40°C",
        loadDelta: 16,
      }),
    ]);
    expect(enough.hasEnoughData).toBe(true);
    expect(enough.fastestHabit?.fabricType).toBe("Polyester / Fleece");
    expect(enough.tips.length).toBeGreaterThan(0);
    expect(enough.tips.join(" ")).not.toMatch(/\bAI\b/);
  });

  it("detects clean_soon, clogged, sudden_flow_drop, and sensor_fault alerts accurately", () => {
    const clogged = detectTelemetryAlerts({
      flowRate: 3.8,
      turbidity: 220,
      pressure: 29,
      filterLoad: 82,
      prevFlowRate: 8.5,
    });
    expect(clogged.map((a) => a.alertType)).toContain("clogged");
    expect(clogged.map((a) => a.alertType)).toContain("sudden_flow_drop");

    const fault = detectTelemetryAlerts({
      flowRate: -4,
      turbidity: 100,
      pressure: 10,
      filterLoad: 20,
    });
    expect(fault.map((a) => a.alertType)).toEqual(["sensor_fault"]);

    const flowOnlyNormal = detectTelemetryAlerts({
      flowRate: 6.2,
      turbidity: null,
      pressure: null,
      filterLoad: 48,
      sensorMode: "flow_only",
    });
    expect(flowOnlyNormal.map((a) => a.alertType)).toEqual(["clean_soon"]);
    expect(flowOnlyNormal.some((a) => a.alertType === "sensor_fault")).toBe(false);
  });

  it("generates plain-words home status without AI buzzwords or capture % claims", () => {
    const status = describeFilterStatusPlainWords({
      hasLinkedFilter: true,
      isOnline: true,
      hasReadings: true,
      unacknowledgedCriticalAlerts: 0,
      reading: {
        flow: 9.5,
        turbidity: 95,
        pressure: 11,
        filterLoad: 22,
        state: "NORMAL",
        brushActive: false,
        collectionLevel: 15,
        timestamp: Date.now(),
      },
    });
    expect(status.headline.toLowerCase()).toContain("wash in progress");
    expect(status.explanation).not.toMatch(/% capture|AI/i);

    const standby = describeFilterStatusPlainWords({
      hasLinkedFilter: true,
      isOnline: true,
      hasReadings: true,
      unacknowledgedCriticalAlerts: 0,
      reading: {
        flow: 0,
        turbidity: 20,
        pressure: 5,
        filterLoad: 12,
        state: "IDLE",
        brushActive: false,
        collectionLevel: 15,
        timestamp: Date.now(),
      },
    });
    expect(standby.headline.toLowerCase()).toContain("ready");
    expect(SAMPLE_ESP32_ARDUINO_SKETCH).toContain("/api/esp32/telemetry");
    expect(SAMPLE_ESP32_ARDUINO_SKETCH).toContain("x-device-key");
  });
});
