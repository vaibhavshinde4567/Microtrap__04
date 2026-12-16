import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AnimatePresence, motion } from "framer-motion";
import { useTelemetry } from "@/store/telemetry";
import { CreditsStrip } from "@/components/Layout";
import {
  FeatureContextBar,
  FeatureQuickSwitcher,
  WorkspaceSidebar,
} from "@/components/FeatureWorkspaceNav";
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
import { APP_FEATURES } from "@/lib/navigation";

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
  const [switcherOpen, setSwitcherOpen] = useState(false);

  // Global Cmd/Ctrl+K quick feature switcher + Alt+1..0 direct screen shortcuts
  useEffect(() => {
    if (!s.user && !s.demoMode) return;
    const effectiveRole = s.accountProfile?.role ?? s.user?.role;
    if (!s.demoMode && (effectiveRole === "manufacturer" || effectiveRole === "government")) {
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSwitcherOpen((v) => !v);
        return;
      }
      if (e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
        const match = APP_FEATURES.find((f) => f.shortcutNumber === e.key);
        if (match) {
          e.preventDefault();
          s.setActivePortal("user");
          s.setActiveScreen(match.id);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [s]);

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

  return (
    <div className="bg-hero">
      <FeatureQuickSwitcher open={switcherOpen} onClose={() => setSwitcherOpen(false)} />
      <div className="mx-auto max-w-7xl px-3 py-4 sm:px-4 sm:py-6">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          {/* Desktop Structured Sidebar Navigation */}
          <WorkspaceSidebar onOpenSwitcher={() => setSwitcherOpen(true)} />

          {/* Main Feature Viewport */}
          <div className="min-w-0 flex-1 space-y-5">
            <FeatureContextBar onOpenSwitcher={() => setSwitcherOpen(true)} />

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={s.activeScreen}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-6"
              >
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
              </motion.div>
            </AnimatePresence>

            <CreditsStrip />
          </div>
        </div>
      </div>
    </div>
  );
}
