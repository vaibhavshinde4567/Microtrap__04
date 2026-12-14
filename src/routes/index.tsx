import { createFileRoute } from "@tanstack/react-router";
import { useTelemetry } from "@/store/telemetry";
import { useAppLocale } from "@/lib/i18n";
import { CreditsStrip, SCREEN_NAV_ITEMS } from "@/components/Layout";
import { ManufacturerPortal } from "@/components/ManufacturerPortal";
import { GovernmentPortal } from "@/components/GovernmentPortal";
import { AccountPanel } from "@/components/AccountPanel";
import { UnifiedAuthPortal } from "@/components/UnifiedAuthPortal";
import { HomeScreen } from "@/components/screens/HomeScreen";
import { LiveWashScreen, HistoryScreen } from "@/components/screens/LiveAndHistoryScreens";
import { WashCoachScreen, AlertsScreen } from "@/components/screens/CoachAndAlertsScreens";
import { CleaningGuideScreen } from "@/components/screens/CleaningGuideScreen";
import { FibreBankScreen, TraceScreen } from "@/components/screens/FibreBankAndTraceScreens";
import { ImpactScreen, ManagerScreen } from "@/components/screens/ImpactAndManagerScreens";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Micro Trap — Catch it. Track it. Reuse it." },
      {
        name: "description",
        content:
          "Micro Trap unified authentication and smart microfibre filtration portal for users, manufacturers, and government environmental authorities.",
      },
      { property: "og:title", content: "Micro Trap — Catch it. Track it. Reuse it." },
      {
        property: "og:description",
        content: "Catch it. Track it. Reuse it. Smart washing machine microfibre filter companion.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const s = useTelemetry();
  const { t } = useAppLocale();

  // Unauthenticated visitors (not in Demo Mode) land on the dedicated MicroTrap Unified Access Portal
  if (!s.user && !s.demoMode) {
    if (!s.authReady) {
      return (
        <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center bg-[#040b18] text-cyan-200">
          <div className="text-center space-y-2">
            <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
            <p className="text-xs font-medium tracking-wider uppercase text-cyan-300/80">
              Verifying MicroTrap Session…
            </p>
          </div>
        </div>
      );
    }
    return <UnifiedAuthPortal variant="page" />;
  }

  // Strict backend-verified role routing
  const effectiveRole = s.accountProfile?.role ?? s.user?.role;

  if (!s.demoMode && effectiveRole === "manufacturer") {
    return (
      <div className="bg-hero">
        <div className="mx-auto max-w-7xl px-4 py-6 space-y-6">
          <ManufacturerPortal />
          <CreditsStrip />
        </div>
      </div>
    );
  }

  if (!s.demoMode && effectiveRole === "government") {
    return (
      <div className="bg-hero">
        <div className="mx-auto max-w-7xl px-4 py-6 space-y-6">
          <GovernmentPortal />
          <CreditsStrip />
        </div>
      </div>
    );
  }

  // Demo mode or authenticated User / Manager / Partner portals
  if (s.demoMode && s.activePortal === "manufacturer") {
    return (
      <div className="bg-hero">
        <div className="mx-auto max-w-7xl px-4 py-6 space-y-4">
          <button
            type="button"
            onClick={() => s.setActivePortal("user")}
            className="min-h-[40px] rounded-xl border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted"
          >
            ← Back to User App
          </button>
          <ManufacturerPortal />
        </div>
      </div>
    );
  }

  const openAlertsCount = s.alerts.filter((a) => !a.resolved).length;

  return (
    <div className="bg-hero">
      <div className="mx-auto max-w-7xl space-y-5 px-3 py-4 sm:px-4 sm:py-6">
        {/* Desktop 10-Screen Navigation Rail */}
        <nav
          aria-label="Screens"
          className="hidden lg:flex flex-wrap items-center gap-1.5 rounded-2xl border bg-card p-2 shadow-soft"
        >
          {SCREEN_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = s.activeScreen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => s.setActiveScreen(item.id)}
                className={cn(
                  "relative flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition",
                  active
                    ? "bg-primary text-primary-foreground shadow-soft"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{t(item.labelKey)}</span>
                {item.id === "alerts" && openAlertsCount > 0 && (
                  <span
                    className={cn(
                      "ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold",
                      active ? "bg-white text-primary" : "bg-critical text-white",
                    )}
                  >
                    {openAlertsCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Active Screen */}
        {s.activeScreen === "home" && <HomeScreen />}
        {s.activeScreen === "live" && <LiveWashScreen />}
        {s.activeScreen === "history" && <HistoryScreen />}
        {s.activeScreen === "coach" && <WashCoachScreen />}
        {s.activeScreen === "alerts" && <AlertsScreen />}
        {s.activeScreen === "cleaning" && <CleaningGuideScreen />}
        {s.activeScreen === "fibre_bank" && <FibreBankScreen />}
        {s.activeScreen === "trace" && <TraceScreen />}
        {s.activeScreen === "impact" && <ImpactScreen />}
        {s.activeScreen === "manager" && <ManagerScreen />}

        {/* Account Identity & Session Controls when signed in on Home */}
        {s.activeScreen === "home" && s.user && <AccountPanel />}

        <CreditsStrip />
      </div>
    </div>
  );
}
