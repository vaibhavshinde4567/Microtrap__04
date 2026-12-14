import type { AppScreenId } from "./microtrap-logic";

export interface FooterVisibilityInput {
  pathname: string;
  authReady: boolean;
  hasUser: boolean;
  demoMode: boolean;
  effectiveRole: string | null | undefined;
  activePortal: "user" | "manager" | "partner" | "manufacturer" | "government";
  activeScreen: AppScreenId;
}

export function shouldShowMainDashboardFooter(input: FooterVisibilityInput): boolean {
  if (input.pathname !== "/") return false;
  if (!input.demoMode) {
    if (!input.authReady || !input.hasUser) return false;
    if (input.effectiveRole === "manufacturer" || input.effectiveRole === "government") {
      return false;
    }
  }
  if (input.activePortal === "manufacturer" || input.activePortal === "government") {
    return false;
  }
  return input.activeScreen === "home";
}

export interface MobileNavVisibilityInput {
  demoMode: boolean;
  hasUser: boolean;
  role: string | null | undefined;
}

export function shouldShowMobileBottomNav(input: MobileNavVisibilityInput): boolean {
  if (input.demoMode) return true;
  if (!input.hasUser) return false;
  return input.role !== "manufacturer" && input.role !== "government";
}
