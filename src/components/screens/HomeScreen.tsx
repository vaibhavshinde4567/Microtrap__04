import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Award,
  Clock,
  GitBranch,
  History,
  LogIn,
  PackageCheck,
  QrCode,
  Sparkles,
  Wifi,
  WifiOff,
  Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTelemetry } from "@/store/telemetry";
import { useAppLocale } from "@/lib/i18n";
import { describeFilterStatusPlainWords } from "@/lib/microtrap-logic";
import { WifiHotspotGuideModal } from "@/components/WifiHotspotGuideModal";
import { MaintenanceSection } from "@/components/maintenance/MaintenanceSection";
import { ProvenanceTag } from "./ProvenanceTag";
import { cn } from "@/lib/utils";

const TONE_ACCENT = {
  leaf: "border-leaf/40 bg-card",
  warn: "border-warn/50 bg-card",
  critical: "border-critical/60 bg-card",
  ocean: "border-ocean/40 bg-card",
  muted: "border-border bg-card",
};

export function HomeScreen() {
  const {
    user,
    demoMode,
    setDemoMode,
    activeFilter,
    filterOnline,
    reading,
    history,
    alerts,
    rinseEstimate,
    fibreBank,
    maintenance,
    aiState,
    syncState,
    setActiveScreen,
    setAuthModalOpen,
  } = useTelemetry();
  const { t } = useAppLocale();

  const hasLinkedFilter = Boolean(activeFilter) || demoMode;
  const hasReadings = history.length > 0 || reading.timestamp > 0;
  const unackCritical = alerts.filter((a) => !a.resolved && a.severity === "critical").length;

  const statusInfo = describeFilterStatusPlainWords({
    hasLinkedFilter,
    isOnline: filterOnline,
    hasReadings,
    reading,
    unacknowledgedCriticalAlerts: unackCritical,
  });

  const handlePrimaryCta = () => {
    if (statusInfo.nextActionScreen === "pair") {
      setAuthModalOpen(true);
    } else {
      setActiveScreen(statusInfo.nextActionScreen);
    }
  };

  const selectedMaint =
    maintenance.filters.find((f) => f.filterDbId === activeFilter?.id) ??
    maintenance.filters[0] ??
    null;
  const collectionMon = selectedMaint?.collectionMonitoring;
  const latestAi = aiState.latestCompleted ?? aiState.latestAttempt;
  const syncLabel =
    syncState.mode === "realtime"
      ? "Supabase Realtime"
      : syncState.mode === "polling"
        ? "30s Fallback Polling"
        : syncState.mode === "offline"
          ? "Offline (Cached)"
          : "Pending Configuration";

  return (
    <div className="space-y-6">
      {/* Main Hero Status Card — Plain words, online/offline, washes until clean, ONE clear next action */}
      <section
        className={cn("rounded-3xl border p-5 shadow-soft sm:p-7", TONE_ACCENT[statusInfo.tone])}
      >
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 font-semibold",
                  filterOnline ? "text-leaf" : "text-muted-foreground",
                )}
              >
                {filterOnline ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
                {filterOnline ? t("onlineLabel") : t("offlineLabel")}
              </span>
              {activeFilter && (
                <>
                  <span className="text-muted-foreground">·</span>
                  <span className="font-mono font-semibold text-foreground">
                    {activeFilter.filterId}
                  </span>
                  <span className="text-muted-foreground">·</span>
                  <span className="text-muted-foreground">{activeFilter.location}</span>
                </>
              )}
            </div>

            <h1 className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              {statusInfo.headline}
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
              {statusInfo.explanation}
            </p>

            {/* Primary single CTA */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                type="button"
                size="lg"
                onClick={handlePrimaryCta}
                className="min-h-[48px] gap-2 rounded-xl px-6 text-sm font-semibold"
              >
                {statusInfo.nextActionLabel}
                <ArrowRight className="h-4 w-4" />
              </Button>
              {!user && !demoMode && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    onClick={() => setDemoMode(true)}
                    className="min-h-[48px] rounded-xl text-sm font-semibold"
                  >
                    {t("demoModeOff")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="lg"
                    onClick={() => setAuthModalOpen(true)}
                    className="min-h-[48px] gap-2 rounded-xl text-sm"
                  >
                    <LogIn className="h-4 w-4" />
                    {t("signIn")}
                  </Button>
                </>
              )}
              <WifiHotspotGuideModal />
            </div>
          </div>

          {/* Estimated washes until cleaning */}
          <div className="shrink-0 rounded-2xl border bg-muted/40 p-5 sm:min-w-[260px]">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t("washesUntilClean")}
              </p>
              <ProvenanceTag type="Estimated" />
            </div>
            {rinseEstimate ? (
              <>
                <p className="mt-2 font-display text-4xl font-bold text-foreground">
                  ~{rinseEstimate.washesRemaining}
                  <span className="ml-1.5 text-base font-normal text-muted-foreground">washes</span>
                </p>
                <p className="mt-1.5 text-xs text-muted-foreground">{rinseEstimate.note}</p>
              </>
            ) : (
              <>
                <p className="mt-2 font-display text-2xl font-bold text-foreground">—</p>
                <p className="mt-1.5 text-xs text-muted-foreground">{t("notEnoughData")}</p>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Essential 4-metric glanceable summary with strict provenance labels */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border bg-card p-4 shadow-soft">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Water flow</span>
            <ProvenanceTag type="Measured" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-foreground">
            {reading.flow.toFixed(1)}
            <span className="ml-1 text-xs font-normal text-muted-foreground">L/min</span>
          </p>
        </div>

        <div className="rounded-2xl border bg-card p-4 shadow-soft">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Filter mesh load</span>
            <ProvenanceTag type="Estimated" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-foreground">
            {reading.filterLoad.toFixed(0)}
            <span className="ml-1 text-xs font-normal text-muted-foreground">%</span>
          </p>
        </div>

        <div className="rounded-2xl border bg-card p-4 shadow-soft">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Dried fibre logged</span>
            <ProvenanceTag type="User-entered" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-foreground">
            {fibreBank.impact.totalUserGrams.toFixed(1)}
            <span className="ml-1 text-xs font-normal text-muted-foreground">g</span>
          </p>
        </div>

        <div className="rounded-2xl border bg-card p-4 shadow-soft">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Partner verified</span>
            <ProvenanceTag type="Measured" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-foreground">
            {fibreBank.impact.totalConfirmedGrams.toFixed(1)}
            <span className="ml-1 text-xs font-normal text-muted-foreground">g</span>
          </p>
        </div>
      </section>

      {/* Synchronised Filter AI Prediction, Collection Monitoring & System Sync Status */}
      {user && !demoMode && (
        <section className="grid gap-3 lg:grid-cols-3">
          <div className="rounded-2xl border bg-card p-4 shadow-soft space-y-2">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                AI Clogging Prediction
              </span>
              {latestAi?.createdAt && (
                <span className="text-[11px] text-muted-foreground">
                  {new Date(latestAi.createdAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              )}
            </div>
            {latestAi ? (
              <>
                <p className="text-sm font-semibold text-foreground">
                  {(latestAi.cloggingCondition || latestAi.filterHealthStatus || latestAi.status)
                    .replace(/_/g, " ")
                    .replace(/\b\w/g, (m) => m.toUpperCase())}
                  {typeof latestAi.flowRateDelta === "number"
                    ? ` · Δ ${latestAi.flowRateDelta > 0 ? "+" : ""}${latestAi.flowRateDelta.toFixed(2)} L/min`
                    : ""}
                  {typeof latestAi.confidenceScore === "number"
                    ? ` · ${latestAi.confidenceScore.toFixed(0)}% confidence`
                    : ""}
                </p>
                <p className="text-xs text-muted-foreground line-clamp-2">{latestAi.summary}</p>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                No routine AI clogging prediction stored yet. Updates appear automatically when n8n
                &amp; Gemini analyse incoming flow readings.
              </p>
            )}
          </div>

          <div className="rounded-2xl border bg-card p-4 shadow-soft space-y-2">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <PackageCheck className="h-3.5 w-3.5 text-primary" />
                Collection Monitoring
              </span>
              <span className="rounded border bg-muted/40 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                {collectionMon?.accumulationCalibrated ? "Calibrated" : "Uncalibrated"}
              </span>
            </div>
            {collectionMon?.accumulationCalibrated &&
            typeof collectionMon.estimatedAccumulationGrams === "number" ? (
              <p className="text-sm font-semibold text-foreground">
                Estimated accumulation: {collectionMon.estimatedAccumulationGrams.toFixed(1)} g
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Accumulation estimation disabled until hardware accumulation rate &amp; reminder
                threshold are calibrated.
              </p>
            )}
            <p className="text-[11px] text-muted-foreground">
              Cycle status:{" "}
              {selectedMaint
                ? `${selectedMaint.cyclesSinceChamberCleaning}/${selectedMaint.chamberCleaningThreshold} filter cleanings`
                : "No filter selected"}
              {maintenance.summary.latestCleaningDate
                ? ` · Last record: ${new Date(maintenance.summary.latestCleaningDate).toLocaleDateString()}`
                : ""}
            </p>
          </div>

          <div className="rounded-2xl border bg-card p-4 shadow-soft space-y-2">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <Clock className="h-3.5 w-3.5 text-primary" />
                System &amp; Sync Status
              </span>
              <span className="rounded border bg-muted/40 px-1.5 py-0.5 text-[10px] font-semibold text-foreground">
                {syncLabel}
              </span>
            </div>
            <p className="text-xs text-foreground">
              ESP8266 device:{" "}
              <span className="font-semibold">
                {filterOnline ? "Connected (Live Telemetry)" : "Not connected / Idle"}
              </span>
            </p>
            <p className="text-[11px] text-muted-foreground">
              {syncState.lastSyncedAt
                ? `Last synced: ${new Date(syncState.lastSyncedAt).toLocaleTimeString()}`
                : "Waiting for initial sync"}
              {` · ${history.length} stored reading(s)`}
            </p>
          </div>
        </section>
      )}

      {/* MicroTrap Cleaning & Maintenance Section (Filter Cycles + Collection Chamber Alerts) */}
      <MaintenanceSection />

      {/* Quick navigation tiles to all Micro Trap modules */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
            Jump to Workspace Tools
          </h2>
          <span className="hidden text-xs text-muted-foreground sm:inline">
            Or press <kbd className="font-mono font-semibold text-foreground">⌘K</kbd> anytime
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-3">
          {(
            [
              {
                id: "live",
                label: t("navLive"),
                desc: filterOnline ? "Device online · Live stream" : "Flow, mesh load & brush",
                icon: Activity,
              },
              {
                id: "history",
                label: t("navHistory"),
                desc: "Past wash trends & AI",
                icon: History,
              },
              { id: "coach", label: t("navCoach"), desc: "Tag fabric & Gemini AI", icon: Sparkles },
              {
                id: "alerts",
                label: t("navAlerts"),
                desc: `${alerts.filter((a) => !a.resolved).length + maintenance.notifications.filter((n) => !n.isResolved).length} unresolved`,
                icon: AlertTriangle,
              },
              {
                id: "cleaning",
                label: t("navCleaning"),
                desc: "5 safe steps & care",
                icon: Wrench,
              },
              {
                id: "fibre_bank",
                label: t("navFibreBank"),
                desc: "Pouch QR & eco points",
                icon: PackageCheck,
              },
              {
                id: "trace",
                label: t("navTrace"),
                desc: "Collected fibre to tile",
                icon: GitBranch,
              },
              { id: "impact", label: t("navImpact"), desc: "Shareable report card", icon: Award },
              {
                id: "manager",
                label: t("navManager"),
                desc: "Multi-filter unit view",
                icon: QrCode,
              },
            ] as const
          ).map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => setActiveScreen(card.id)}
                className="group flex min-h-[76px] flex-col items-start justify-between rounded-2xl border bg-card p-3.5 text-left transition hover:border-primary/60 hover:shadow-soft"
              >
                <div className="flex w-full items-center justify-between">
                  <Icon className="h-4 w-4 text-primary" />
                  <ArrowRight className="h-3.5 w-3.5 text-muted-foreground opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
                </div>
                <div className="mt-2">
                  <p className="text-sm font-semibold text-foreground">{card.label}</p>
                  <p className="text-[11px] text-muted-foreground">{card.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
