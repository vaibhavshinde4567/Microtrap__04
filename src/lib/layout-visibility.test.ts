import { describe, expect, it } from "vitest";
import { shouldShowMainDashboardFooter, shouldShowMobileBottomNav } from "./layout-visibility";

describe("layout visibility helpers", () => {
  it("hides the footer on non-root routes and unauthenticated portal pages", () => {
    expect(
      shouldShowMainDashboardFooter({
        pathname: "/not-found",
        authReady: true,
        hasUser: true,
        demoMode: false,
        effectiveRole: "user",
        activePortal: "user",
        activeScreen: "home",
      }),
    ).toBe(false);

    expect(
      shouldShowMainDashboardFooter({
        pathname: "/",
        authReady: false,
        hasUser: false,
        demoMode: false,
        effectiveRole: null,
        activePortal: "user",
        activeScreen: "home",
      }),
    ).toBe(false);

    expect(
      shouldShowMainDashboardFooter({
        pathname: "/",
        authReady: true,
        hasUser: false,
        demoMode: false,
        effectiveRole: null,
        activePortal: "user",
        activeScreen: "home",
      }),
    ).toBe(false);
  });

  it("hides the footer on manufacturer, government, and secondary user screens", () => {
    expect(
      shouldShowMainDashboardFooter({
        pathname: "/",
        authReady: true,
        hasUser: true,
        demoMode: false,
        effectiveRole: "manufacturer",
        activePortal: "manufacturer",
        activeScreen: "home",
      }),
    ).toBe(false);

    expect(
      shouldShowMainDashboardFooter({
        pathname: "/",
        authReady: true,
        hasUser: true,
        demoMode: false,
        effectiveRole: "government",
        activePortal: "government",
        activeScreen: "home",
      }),
    ).toBe(false);

    expect(
      shouldShowMainDashboardFooter({
        pathname: "/",
        authReady: true,
        hasUser: false,
        demoMode: true,
        effectiveRole: null,
        activePortal: "manufacturer",
        activeScreen: "home",
      }),
    ).toBe(false);

    for (const screen of [
      "live",
      "history",
      "coach",
      "alerts",
      "cleaning",
      "fibre_bank",
      "trace",
      "impact",
      "manager",
    ] as const) {
      expect(
        shouldShowMainDashboardFooter({
          pathname: "/",
          authReady: true,
          hasUser: true,
          demoMode: false,
          effectiveRole: "user",
          activePortal: "user",
          activeScreen: screen,
        }),
      ).toBe(false);
    }
  });

  it("shows the footer on the main home dashboard for authenticated users and demo mode", () => {
    expect(
      shouldShowMainDashboardFooter({
        pathname: "/",
        authReady: true,
        hasUser: true,
        demoMode: false,
        effectiveRole: "user",
        activePortal: "user",
        activeScreen: "home",
      }),
    ).toBe(true);

    expect(
      shouldShowMainDashboardFooter({
        pathname: "/",
        authReady: true,
        hasUser: true,
        demoMode: false,
        effectiveRole: "manager",
        activePortal: "manager",
        activeScreen: "home",
      }),
    ).toBe(true);

    expect(
      shouldShowMainDashboardFooter({
        pathname: "/",
        authReady: true,
        hasUser: false,
        demoMode: true,
        effectiveRole: null,
        activePortal: "user",
        activeScreen: "home",
      }),
    ).toBe(true);
  });

  it("matches mobile bottom nav visibility with user/demo roles", () => {
    expect(shouldShowMobileBottomNav({ demoMode: false, hasUser: false, role: null })).toBe(false);
    expect(
      shouldShowMobileBottomNav({ demoMode: false, hasUser: true, role: "manufacturer" }),
    ).toBe(false);
    expect(shouldShowMobileBottomNav({ demoMode: false, hasUser: true, role: "government" })).toBe(
      false,
    );
    expect(shouldShowMobileBottomNav({ demoMode: false, hasUser: true, role: "user" })).toBe(true);
    expect(shouldShowMobileBottomNav({ demoMode: true, hasUser: false, role: null })).toBe(true);
  });
});
