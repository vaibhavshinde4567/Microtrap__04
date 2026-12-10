import { describe, expect, it } from "vitest";
import { classify, computeFilterLoad } from "./esp32";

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
});
