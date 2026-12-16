import { describe, expect, it } from "vitest";
import {
  APP_FEATURES,
  filterAppFeatures,
  getAdjacentScreens,
  isValidAppScreenId,
  parseScreenFromSearch,
} from "./navigation";

const MOCK_LABELS: Record<string, string> = {
  navHome: "Home",
  navLive: "Live Wash",
  navHistory: "History",
  navCoach: "Wash Coach",
  navAlerts: "Alerts",
  navCleaning: "Cleaning",
  navFibreBank: "Fibre Bank",
  navTrace: "Trace",
  navImpact: "Impact",
  navManager: "Manager",
};

const translate = (key: string) => MOCK_LABELS[key] ?? key;

describe("MicroTrap feature switching & navigation helpers", () => {
  it("parses valid ?screen= query params and rejects unknown screen names", () => {
    expect(isValidAppScreenId("live")).toBe(true);
    expect(isValidAppScreenId("fibre_bank")).toBe(true);
    expect(isValidAppScreenId("unknown_tab")).toBe(false);

    expect(parseScreenFromSearch("?screen=alerts")).toBe("alerts");
    expect(parseScreenFromSearch("screen=coach&foo=1")).toBe("coach");
    expect(parseScreenFromSearch("?screen=invalid")).toBeNull();
    expect(parseScreenFromSearch("")).toBeNull();
  });

  it("wraps adjacent previous and next features cleanly around all 10 screens", () => {
    const first = getAdjacentScreens("home");
    expect(first.index).toBe(0);
    expect(first.total).toBe(APP_FEATURES.length);
    expect(first.prev.id).toBe("manager");
    expect(first.next.id).toBe("live");

    const last = getAdjacentScreens("manager");
    expect(last.prev.id).toBe("impact");
    expect(last.next.id).toBe("home");
  });

  it("filters features by label, group, or domain keyword for the quick switcher", () => {
    expect(filterAppFeatures("", translate)).toHaveLength(APP_FEATURES.length);
    expect(filterAppFeatures("gemini", translate).map((f) => f.id)).toContain("coach");
    expect(filterAppFeatures("esp8266", translate).map((f) => f.id)).toContain("live");
    expect(filterAppFeatures("qr", translate).map((f) => f.id)).toContain("fibre_bank");
    expect(filterAppFeatures("nonexistentxyz", translate)).toHaveLength(0);
  });
});
