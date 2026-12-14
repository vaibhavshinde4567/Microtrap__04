import { useState, type ComponentType, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  AlertTriangle,
  Award,
  Building2,
  Droplets,
  GitBranch,
  History,
  Home,
  LayoutGrid,
  LogIn,
  LogOut,
  Menu,
  PackageCheck,
  Play,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { Logo } from "./common";
import { QrFilterManager } from "./QrFilterModal";
import { AuthPortalModal } from "./AuthPortalModal";
import { LanguageSelector, OfflineBanner, PWAInstallButton, ThemeToggle } from "./PwaControls";
import { Button } from "@/components/ui/button";
import { useTelemetry } from "@/store/telemetry";
import { useAppLocale } from "@/lib/i18n";
import type { AppScreenId } from "@/lib/microtrap-logic";
import { shouldShowMainDashboardFooter, shouldShowMobileBottomNav } from "@/lib/layout-visibility";

export interface ScreenNavItem {
  id: AppScreenId;
  labelKey: string;
  icon: ComponentType<{ className?: string }>;
  managerOnly?: boolean;
}

export const SCREEN_NAV_ITEMS: ScreenNavItem[] = [
  { id: "home", labelKey: "navHome", icon: Home },
  { id: "live", labelKey: "navLive", icon: Activity },
  { id: "history", labelKey: "navHistory", icon: History },
  { id: "coach", labelKey: "navCoach", icon: Sparkles },
  { id: "alerts", labelKey: "navAlerts", icon: AlertTriangle },
  { id: "cleaning", labelKey: "navCleaning", icon: Wrench },
  { id: "fibre_bank", labelKey: "navFibreBank", icon: PackageCheck },
  { id: "trace", labelKey: "navTrace", icon: GitBranch },
  { id: "impact", labelKey: "navImpact", icon: Award },
  { id: "manager", labelKey: "navManager", icon: Building2 },
];

export function Nav() {
  const [moreOpen, setMoreOpen] = useState(false);
  const {
    user,
    accountProfile,
    signIn,
    signOutUser,
    activePortal,
    setActivePortal,
    activeScreen,
    setActiveScreen,
    demoMode,
    setDemoMode,
    alerts,
    lastSavedAt,
  } = useTelemetry();
  const { t } = useAppLocale();

  const openAlertsCount = alerts.filter((a) => !a.resolved).length;

  return (
    <>
      <header className="sticky top-0 z-40 glass">
        <AuthPortalModal />
        <OfflineBanner lastSavedAt={lastSavedAt} />
        <nav
          className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-3 sm:gap-3 sm:px-4"
          aria-label="Main"
        >
          <Link
            to="/"
            className="flex shrink-0 items-center gap-2"
            onClick={() => {
              setMoreOpen(false);
              if (user?.role === "manufacturer") {
                setActivePortal("manufacturer");
              } else if (user?.role === "government") {
                setActivePortal("government");
              } else {
                setActivePortal("user");
                setActiveScreen("home");
              }
            }}
          >
            <Logo />
            <span className="leading-tight">
              <span className="block whitespace-nowrap font-display text-sm font-bold sm:text-base">
                {t("brandName")}
              </span>
              <span className="hidden text-[10px] tracking-wide text-muted-foreground sm:block">
                {t("tagline")}
              </span>
            </span>
          </Link>

          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              variant={demoMode ? "default" : "outline"}
              size="sm"
              onClick={() => setDemoMode(!demoMode)}
              className={`min-h-[44px] gap-1.5 whitespace-nowrap px-2.5 sm:min-h-[36px] sm:px-3 ${
                demoMode ? "bg-warn text-black hover:bg-warn/90" : ""
              }`}
              title={t("demoBanner")}
            >
              <Play className="h-3.5 w-3.5 shrink-0" />
              <span className="text-xs font-semibold sm:hidden">
                {demoMode ? "Demo On" : "Demo"}
              </span>
              <span className="hidden text-xs font-semibold sm:inline">
                {demoMode ? t("demoModeOn") : t("demoModeOff")}
              </span>
            </Button>

            <div className="hidden sm:flex items-center gap-1.5">
              <QrFilterManager />
              <PWAInstallButton />
              <LanguageSelector />
              <ThemeToggle />
            </div>

            {user ? (
              <Button
                variant="outline"
                size="sm"
                aria-label={t("signOut")}
                className="min-h-[44px] min-w-[44px] whitespace-nowrap px-2.5 sm:min-h-[36px] sm:min-w-0 sm:px-3"
                onClick={() => void signOutUser()}
                title={user.email ?? "Signed in"}
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden md:inline">{t("signOut")}</span>
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                aria-label={t("signIn")}
                className="min-h-[44px] min-w-[44px] whitespace-nowrap px-2.5 sm:min-h-[36px] sm:min-w-0 sm:px-3"
                onClick={() => void signIn()}
              >
                <LogIn className="h-4 w-4" />
                <span className="hidden sm:inline">{t("signIn")}</span>
              </Button>
            )}

            <Button
              variant="ghost"
              size="icon"
              className="min-h-[44px] min-w-[44px] lg:hidden"
              aria-label={moreOpen ? "Close menu" : "Open menu"}
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen(!moreOpen)}
            >
              {moreOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </Button>
          </div>
        </nav>

        {/* Demo Mode separation banner */}
        {demoMode && (
          <div className="border-t border-warn/40 bg-warn/15 px-3 py-1.5 text-center text-xs font-medium text-foreground">
            <span className="font-bold">DEMO MODE:</span> {t("demoBanner")}
          </div>
        )}

        {/* Mobile Drawer */}
        <AnimatePresence>
          {moreOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden border-t bg-card lg:hidden"
            >
              <div className="space-y-3 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 sm:hidden">
                  <div className="flex items-center gap-1.5">
                    <QrFilterManager />
                    <PWAInstallButton />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <LanguageSelector />
                    <ThemeToggle />
                  </div>
                </div>
                {(user || demoMode) &&
                  accountProfile?.role !== "manufacturer" &&
                  accountProfile?.role !== "government" && (
                    <div className="grid grid-cols-2 gap-1.5">
                      {SCREEN_NAV_ITEMS.map((item) => {
                        const Icon = item.icon;
                        const active = activePortal === "user" && activeScreen === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setActivePortal("user");
                              setActiveScreen(item.id);
                              setMoreOpen(false);
                            }}
                            className={`flex min-h-[44px] items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold transition ${
                              active
                                ? "bg-primary text-primary-foreground"
                                : "bg-muted/50 text-foreground"
                            }`}
                          >
                            <Icon className="h-4 w-4 shrink-0" />
                            <span className="truncate">{t(item.labelKey)}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                {accountProfile?.accountCode && (
                  <div className="flex items-center justify-between border-t pt-2 text-xs text-muted-foreground">
                    <span>Verified ID: {accountProfile.accountCode}</span>
                    <span className="font-semibold uppercase">{accountProfile.role}</span>
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* Mobile Bottom Navigation Bar (only for User App or Demo Mode) */}
      {shouldShowMobileBottomNav({
        demoMode,
        hasUser: Boolean(user),
        role: accountProfile?.role ?? user?.role,
      }) && (
        <nav
          aria-label="Mobile screens"
          className="fixed inset-x-0 bottom-0 z-40 grid h-16 grid-cols-5 border-t bg-card/95 backdrop-blur-md lg:hidden"
        >
          {(
            [
              { id: "home", label: t("navHome"), icon: Home },
              { id: "live", label: t("navLive"), icon: Droplets },
              { id: "coach", label: t("navCoach"), icon: Sparkles },
              { id: "fibre_bank", label: t("navFibreBank"), icon: PackageCheck },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activePortal === "user" && activeScreen === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActivePortal("user");
                  setActiveScreen(tab.id);
                  setMoreOpen(false);
                }}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
                  active ? "text-primary" : "text-muted-foreground"
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="truncate max-w-[68px]">{tab.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            className={`relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
              moreOpen ? "text-primary" : "text-muted-foreground"
            }`}
          >
            <LayoutGrid className="h-5 w-5" />
            <span>More</span>
            {openAlertsCount > 0 && (
              <span className="absolute right-4 top-2 h-2 w-2 rounded-full bg-critical" />
            )}
          </button>
        </nav>
      )}
    </>
  );
}

export const TEAM = ["Noor Afshar", "Vaibhav Vijaykumar Shinde", "Madeeha Yamen"];

export function CreditsStrip() {
  return (
    <div className="rounded-2xl border bg-card p-5 shadow-soft">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-deep">
        Micro Trap Engineering Team
      </p>
      <p className="mt-2 text-sm font-semibold text-foreground">{TEAM.join(" · ")}</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Electronics & Communication Engineering · Government SKSJTI, Bengaluru
      </p>
    </div>
  );
}

export function AppFrame({ children }: { children: ReactNode }) {
  const { user, accountProfile, demoMode } = useTelemetry();
  const hasBottomNav = shouldShowMobileBottomNav({
    demoMode,
    hasUser: Boolean(user),
    role: accountProfile?.role ?? user?.role,
  });

  return (
    <div
      className={
        hasBottomNav ? "flex min-h-screen flex-col pb-16 lg:pb-0" : "flex min-h-screen flex-col"
      }
    >
      {children}
    </div>
  );
}

export function Footer() {
  const { t } = useAppLocale();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { user, accountProfile, authReady, demoMode, activePortal, activeScreen } = useTelemetry();

  const shouldShow = shouldShowMainDashboardFooter({
    pathname,
    authReady,
    hasUser: Boolean(user),
    demoMode,
    effectiveRole: accountProfile?.role ?? user?.role ?? null,
    activePortal,
    activeScreen,
  });

  if (!shouldShow) {
    return null;
  }

  return (
    <footer className="mt-12 border-t bg-mint pb-20 lg:pb-8">
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-8 md:grid-cols-3">
        <div>
          <div className="flex items-center gap-2">
            <Logo />
            <span className="font-display font-bold">{t("brandName")}</span>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">{t("tagline")}</p>
        </div>
        <div>
          <h3 className="text-sm font-semibold">Built By Team Aqua Nova</h3>
          <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
            {TEAM.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
        <div className="text-sm text-muted-foreground">
          <h3 className="text-sm font-semibold text-foreground">Hardware & Open Data Notice</h3>
          <p className="mt-2 text-xs leading-relaxed">{t("noEfficiencyClaim")}</p>
        </div>
      </div>
    </footer>
  );
}
