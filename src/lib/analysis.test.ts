import { describe, expect, it } from "vitest";
import { analyzeRealTimeTelemetry } from "./analysis";
import type { Reading } from "./esp32";

const baseReading: Reading = {
  flow: 0,
  turbidity: 0,
  pressure: 0,
  filterLoad: 0,
  state: "IDLE",
  brushActive: false,
  collectionLevel: 0,
  timestamp: 0,
};

describe("real-time telemetry analysis", () => {
  it("reports waiting state when no real sensor readings have arrived", () => {
    const res = analyzeRealTimeTelemetry({ reading: baseReading, history: [] });
    expect(res.cleaningDone).toBeNull();
    expect(res.cleaningStatus).toBe("Waiting for Data");
    expect(res.sampleCount).toBe(0);
    expect(res.insights).toHaveLength(0);
  });

  it("reports Cleaning Needed when real flow drops and filter load rises", () => {
    const clogged: Reading = {
      flow: 5.4,
      turbidity: 220,
      pressure: 24.5,
      filterLoad: 58,
      state: "CLEAN SOON",
      brushActive: false,
      collectionLevel: 30,
      timestamp: 1710000100,
    };
    const res = analyzeRealTimeTelemetry({
      reading: clogged,
      history: [
        { t: 1710000090000, label: "10:00:00", flow: 11.2, turbidity: 30, pressure: 6.1, load: 8 },
        {
          t: 1710000100000,
          label: "10:00:10",
          flow: 5.4,
          turbidity: 220,
          pressure: 24.5,
          load: 58,
        },
      ],
    });
    expect(res.cleaningDone).toBe(false);
    expect(res.cleaningStatus).toBe("Cleaning Needed");
    expect(res.insights.some((i) => i.id === "flow-low")).toBe(true);
    expect(res.insights.some((i) => i.id === "load-soon")).toBe(true);
  });

  it("reports Cleaning Done when flow recovers after prior clogging/cleaning", () => {
    const clean: Reading = {
      flow: 11.4,
      turbidity: 28,
      pressure: 6.2,
      filterLoad: 6,
      state: "NORMAL",
      brushActive: false,
      collectionLevel: 35,
      timestamp: 1710000200,
    };
    const res = analyzeRealTimeTelemetry({
      reading: clean,
      history: [
        {
          t: 1710000150000,
          label: "10:01:00",
          flow: 5.8,
          turbidity: 190,
          pressure: 21,
          load: 52,
          brushActive: true,
        },
        { t: 1710000200000, label: "10:01:50", flow: 11.4, turbidity: 28, pressure: 6.2, load: 6 },
      ],
    });
    expect(res.cleaningDone).toBe(true);
    expect(res.cleaningStatus).toBe("Cleaning Done");
    expect(res.insights.some((i) => i.id === "flow-recovered")).toBe(true);
  });

  it("omits peakTurbidity and peakPressure in flow_only sensor mode", () => {
    const flowOnlyReading: Reading = {
      flow: 6.4,
      turbidity: 0,
      pressure: 0,
      filterLoad: 47,
      state: "CLEAN SOON",
      brushActive: false,
      collectionLevel: 28,
      timestamp: 1710000300,
      sensorMode: "flow_only",
      hasTurbiditySensor: false,
      hasPressureSensor: false,
    };

    const res = analyzeRealTimeTelemetry({
      reading: flowOnlyReading,
      sensorMode: "flow_only",
      history: [
        { t: 1710000290000, label: "10:02:00", flow: 8.8, turbidity: 0, pressure: 0, load: 27 },
        { t: 1710000300000, label: "10:02:10", flow: 6.4, turbidity: 0, pressure: 0, load: 47 },
      ],
    });

    expect(res.sensorMode).toBe("flow_only");
    expect(res.peakTurbidity).toBeNull();
    expect(res.peakPressure).toBeNull();
    expect(res.insights.some((i) => i.id === "turb-high" || i.id === "press-high")).toBe(false);
    expect(res.insights.some((i) => i.id === "load-soon")).toBe(true);
  });
});
