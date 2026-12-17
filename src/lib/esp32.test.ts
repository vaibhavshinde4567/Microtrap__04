import { describe, expect, it } from "vitest";
import {
  classify,
  computeFilterLoad,
  computeFlowOnlyFilterLoad,
  EXAMPLE_FLOW_ONLY_JSON,
  parseReading,
} from "./esp32";

describe("filter state logic", () => {
  it("below 40 is NORMAL", () => expect(classify(39.9)).toBe("NORMAL"));
  it("40 to 75 is CLEAN SOON", () => {
    expect(classify(40)).toBe("CLEAN SOON");
    expect(classify(75)).toBe("CLEAN SOON");
  });
  it("above 75 is FILTER FULL", () => expect(classify(75.1)).toBe("FILTER FULL"));
  it("clean readings give 0% load", () => expect(computeFilterLoad(12, 20, 5)).toBe(0));
  it("fully clogged readings give 100% load", () =>
    expect(computeFilterLoad(0, 400, 40)).toBe(100));
  it("weights are 0.4 flow, 0.3 pressure, 0.3 turbidity", () =>
    expect(computeFilterLoad(6, 20, 5)).toBeCloseTo(20));

  it("computes deterministic flow-only filter load across standby, partial, and clean flows", () => {
    expect(computeFlowOnlyFilterLoad(0)).toBe(0);
    expect(computeFlowOnlyFilterLoad(0.2)).toBe(0);
    expect(computeFlowOnlyFilterLoad(6.0)).toBe(50);
    expect(computeFlowOnlyFilterLoad(12.0)).toBe(0);
  });

  it("parses flow-only ESP8266 JSON payloads without turbidity or pressure probes", () => {
    const sample = parseReading(JSON.parse(EXAMPLE_FLOW_ONLY_JSON));
    expect(sample).not.toBeNull();
    expect(sample?.sensorMode).toBe("flow_only");
    expect(sample?.hasTurbiditySensor).toBe(false);
    expect(sample?.hasPressureSensor).toBe(false);
    expect(sample?.flow).toBe(8.4);
    expect(sample?.filterLoad).toBe(30);

    const derived = parseReading({ flowRate: 6.0, chamberLevel: 25, timestamp: 1710000100 });
    expect(derived?.sensorMode).toBe("flow_only");
    expect(derived?.filterLoad).toBe(50);
    expect(derived?.collectionLevel).toBe(25);
  });
});
