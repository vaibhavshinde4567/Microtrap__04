import { useEffect, useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  Droplets,
  Home,
  LayoutGrid,
  LogIn,
  LogOut,
  Menu,
  PackageCheck,
  Play,
  Sparkles,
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
import { APP_FEATURES, FEATURE_GROUPS } from "@/lib/navigation";
import { shouldShowMainDashboardFooter, shouldShowMobileBottomNav } from "@/lib/layout-visibility";

const TEAM_MEMBERS = ["Noor Afshar", "Vaibhav Vijaykumar Shinde", "Madeeha Yamen"];
const PRIMARY_MOBILE_TABS = new Set(["home", "live", "coach", "fibre_bank"]);

export function Nav() {
  const [utilityMenuOpen, setUtilityMenuOpen] = useState(false);
  const [featureSheetOpen, setFeatureSheetOpen] = useState(false);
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
    maintenance,
    lastSavedAt,
  } = useTelemetry();
  const { t } = useAppLocale();

  const openAlertsCount =
    alerts.filter((a) => !a.resolved).length +
    maintenance.notifications.filter((n) => !n.isResolved).length;

  const isSecondaryScreenActive = activePortal === "user" && !PRIMARY_MOBILE_TABS.has(activeScreen);

  // Close drawers cleanly on Escape
  useEffect(() => {
    if (!featureSheetOpen && !utilityMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFeatureSheetOpen(false);
        setUtilityMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [featureSheetOpen, utilityMenuOpen]);

  const showMobileNav = shouldShowMobileBottomNav({
    demoMode,
    hasUser: Boolean(user),
    role: accountProfile?.role ?? user?.role,
  });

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
              setUtilityMenuOpen(false);
              setFeatureSheetOpen(false);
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
              className="min-h-[44px] min-w-[44px] sm:hidden"
              aria-label={utilityMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={utilityMenuOpen}
              onClick={() => {
                setFeatureSheetOpen(false);
                setUtilityMenuOpen((v) => !v);
              }}
            >
              {utilityMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </Button>
          </div>
        </nav>

        {/* Demo Mode separation banner */}
        {demoMode && (
          <div className="border-t border-warn/40 bg-warn/15 px-3 py-1.5 text-center text-xs font-medium text-foreground">
            <span className="font-bold">DEMO MODE:</span> {t("demoBanner")}
          </div>
        )}

        {/* Mobile Utility Settings Dropdown (QR, Install, Language, Theme) */}
        <AnimatePresence>
          {utilityMenuOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="overflow-hidden border-t bg-card sm:hidden"
            >
              <div className="space-y-3 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <QrFilterManager />
                    <PWAInstallButton />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <LanguageSelector />
                    <ThemeToggle />
                  </div>
                </div>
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

      {/* Thumb-Reachable Bottom Feature Sheet on Mobile */}
      <AnimatePresence>
        {showMobileNav && featureSheetOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
              className="fixed inset-0 z-30 bg-black/40 backdrop-blur-[2px] lg:hidden"
              onClick={() => setFeatureSheetOpen(false)}
              aria-hidden="true"
            />
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              role="dialog"
              aria-label="All MicroTrap features"
              className="fixed inset-x-0 bottom-16 z-40 max-h-[72vh] overflow-y-auto rounded-t-3xl border-t bg-card p-4 shadow-soft lg:hidden"
            >
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <p className="font-display text-sm font-bold text-foreground">
                    Switch App Feature
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Jump directly to any MicroTrap workspace tool
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setFeatureSheetOpen(false)}
                  aria-label="Close features drawer"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border bg-muted/40 text-muted-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-4 pb-2">
                {FEATURE_GROUPS.map((group) => {
                  const items = APP_FEATURES.filter((f) => f.group === group.id);
                  return (
                    <div key={group.id} className="space-y-1.5">
                      <p className="px-1 text-[11px] font-semibold tracking-wide text-muted-foreground">
                        {group.label}
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        {items.map((item) => {
                          const Icon = item.icon;
                          const active = activePortal === "user" && activeScreen === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => {
                                setActivePortal("user");
                                setActiveScreen(item.id);
                                setFeatureSheetOpen(false);
                              }}
                              className={`flex min-h-[48px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
                                active
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "bg-muted/30 text-foreground hover:bg-muted/60"
                              }`}
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <Icon className="h-4 w-4 shrink-0" />
                                <span className="truncate">{t(item.labelKey)}</span>
                              </span>
                              {item.id === "alerts" && openAlertsCount > 0 && (
                                <span
                                  className={`shrink-0 font-mono text-[11px] font-bold tabular-nums ${
                                    active ? "text-primary-foreground" : "text-critical"
                                  }`}
                                >
                                  {openAlertsCount}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Mobile Bottom Navigation Bar (only for User App or Demo Mode) */}
      {showMobileNav && (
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
                  setFeatureSheetOpen(false);
                }}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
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
            onClick={() => {
              setUtilityMenuOpen(false);
              setFeatureSheetOpen((v) => !v);
            }}
            aria-expanded={featureSheetOpen}
            className={`relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
              featureSheetOpen || isSecondaryScreenActive ? "text-primary" : "text-muted-foreground"
            }`}
          >
            <LayoutGrid className="h-5 w-5" />
            <span className="truncate max-w-[68px]">
              {isSecondaryScreenActive
                ? t(APP_FEATURES.find((f) => f.id === activeScreen)?.labelKey ?? "navHome")
                : "All Tools"}
            </span>
            {openAlertsCount > 0 && (
              <span className="absolute right-3 top-1.5 font-mono text-[10px] font-bold text-critical tabular-nums">
                {openAlertsCount}
              </span>
            )}
          </button>
        </nav>
      )}
    </>
  );
}

export function CreditsStrip() {
  return (
    <div className="rounded-2xl border bg-card p-5 shadow-soft">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-deep">
        Micro Trap Engineering Team
      </p>
      <p className="mt-2 text-sm font-semibold text-foreground">{TEAM_MEMBERS.join(" · ")}</p>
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
            {TEAM_MEMBERS.map((n) => (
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
