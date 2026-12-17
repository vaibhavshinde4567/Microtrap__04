// @vitest-environment node
import { describe, expect, it } from "vitest";
import { FEATURE_REPORT_META, FEATURE_REPORT_SECTIONS } from "./feature-report-data";

describe("feature-report-data", () => {
  it("contains complete executive metadata and Team Aqua Nova credits", () => {
    expect(FEATURE_REPORT_META.title).toContain("MicroTrap");
    expect(FEATURE_REPORT_META.documentCode).toBe("MT-EXEC-REP-v1.0");
    expect(FEATURE_REPORT_META.authors).toContain("Noor Afshar");
    expect(FEATURE_REPORT_META.hardwareProfile).toContain("ESP8266");
    expect(FEATURE_REPORT_META.hardwareProfile).toContain("YF-S201");
  });

  it("includes all 6 implemented feature sections with structured items", () => {
    expect(FEATURE_REPORT_SECTIONS).toHaveLength(6);
    expect(FEATURE_REPORT_SECTIONS.map((s) => s.number)).toEqual([
      "01",
      "02",
      "03",
      "04",
      "05",
      "06",
    ]);
    for (const section of FEATURE_REPORT_SECTIONS) {
      expect(section.items.length).toBeGreaterThanOrEqual(3);
      for (const item of section.items) {
        expect(item.name.trim().length).toBeGreaterThan(0);
        expect(item.details.trim().length).toBeGreaterThan(0);
        expect(item.scope.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("does not fabricate capture efficiency percentages", () => {
    const serialized = JSON.stringify(FEATURE_REPORT_SECTIONS);
    expect(serialized).not.toMatch(/capture efficiency|\d+%\s*capture/i);
  });
});
