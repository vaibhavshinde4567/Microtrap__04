import { describe, expect, it } from "vitest";
import {
  CLOGGING_BRUSH_THRESHOLD,
  computeFilterLoad,
  computeFlowOnlyCloggingPercent,
  computeFlowRateFromPulses,
} from "./esp32";
import { detectTelemetryAlerts } from "./microtrap-logic";
import { generateCleaningPdfReport } from "./pdf";
import { getN8nStatus } from "./automation";
import { getSupabaseStatus } from "./supabase-sync";

describe("MicroTrap ESP8266 + YF-S201 hardware math", () => {
  it("calculates YF-S201 flow rate from pulses and interval", () => {
    // 7.5 pulses/sec * 5 sec = 37.5 pulses => 1.0 L/min
    expect(computeFlowRateFromPulses(37.5, 5)).toBeCloseTo(1.0, 2);
    // 450 pulses in 5s = 90 Hz => 12.0 L/min
    expect(computeFlowRateFromPulses(450, 5)).toBeCloseTo(12.0, 2);
  });

  it("computes flow-only clogging % when turbidity and pressure are absent", () => {
    expect(computeFilterLoad(12, null, null)).toBe(0);
    expect(computeFilterLoad(2.4, null, null)).toBe(80);
    expect(computeFlowOnlyCloggingPercent(2.4)).toBe(80);
    expect(computeFlowOnlyCloggingPercent(2.4)).toBeGreaterThanOrEqual(CLOGGING_BRUSH_THRESHOLD);
  });

  it("does not emit sensor_fault when turbidity and pressure are null", () => {
    const alerts = detectTelemetryAlerts({
      flowRate: 2.0,
      turbidity: null,
      pressure: null,
      filterLoad: 83,
    });
    expect(alerts.some((a) => a.alertType === "sensor_fault")).toBe(false);
    expect(alerts.some((a) => a.alertType === "clogged")).toBe(true);
  });
});

describe("MicroTrap non-PII PDF cleaning report generator", () => {
  it("generates a valid PDF 1.4 buffer and SHA-256 without inventing unmeasured weights", () => {
    const out = generateCleaningPdfReport({
      reportCode: "REP-2026-0001",
      deviceId: "DEV-001",
      cleaningEventId: "CLN-0001",
      eventType: "filter_cleaning",
      cleaningTimestampIso: "2026-12-16T06:00:00.000Z",
      cleaningCycleCount: 4,
      cyclesSinceChamberCleaning: 4,
      chamberThreshold: 5,
      cleaningOutcome: "completed",
      sensorReadings: {
        beforeFlowLpm: 2.2,
        afterFlowLpm: 11.4,
        latestFlowLpm: 11.4,
        filterLoadPercent: 5,
        readingCount: 12,
        lastReadingAtIso: "2026-12-16T06:05:00.000Z",
      },
      microfiberCollection: {
        measuredWeightGrams: null,
        chamberEmptied: false,
        notes: "Brush cycle verified.",
      },
      aiObservation: null,
      dataAvailabilityNotes: [
        "Collected microfiber mass not measured or entered for this event; excluded rather than estimated.",
      ],
      generatedAtIso: "2026-12-16T06:05:05.000Z",
    });

    const text = out.pdfBuffer.toString("latin1");
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.includes("%%EOF")).toBe(true);
    expect(text).toContain("REP-2026-0001");
    expect(text).toContain("DEV-001");
    expect(text).toContain("Not measured / not entered");
    expect(out.checksumSha256).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe("Integration configuration reporting", () => {
  it("honestly reports pending_configuration when external URLs are not set", () => {
    const n8n = getN8nStatus();
    const supa = getSupabaseStatus();
    if (!process.env["N8N_WEBHOOK_URL"]) {
      expect(n8n.status).toBe("pending_configuration");
      expect(n8n.configured).toBe(false);
    }
    if (!process.env["SUPABASE_URL"]) {
      expect(supa.status).toBe("pending_configuration");
      expect(supa.configured).toBe(false);
    }
  });
});
