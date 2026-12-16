import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Bell,
  BellRing,
  CheckCircle2,
  Clock,
  History,
  RefreshCw,
  Settings2,
  ShieldAlert,
  Smartphone,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTelemetry } from "@/store/telemetry";
import { MAINTENANCE_STATUS_PRESENTATION } from "@/lib/maintenance";
import { ChamberCleaningModal } from "./ChamberCleaningModal";
import { cn } from "@/lib/utils";

type MaintTab = "history" | "notifications" | "settings";

const NOTIF_CATEGORY_LABELS: Record<string, string> = {
  filter_clogging_warning: "Filter clogging warning",
  chamber_cleaning_reminder: "Collection chamber cleaning reminder",
  microfibre_collection_reminder: "Microfibre collection reminder",
};

export function MaintenanceSection() {
  const {
    maintenance,
    activeFilter,
    setActiveFilterDbId,
    recordFilterCleaning,
    confirmChamberCleaning,
    postponeChamberReminder,
    dismissChamberReminder,
    updateMaintenanceConfig,
    updateNotificationPreferences,
    markNotificationRead,
    resolveInAppNotification,
  } = useTelemetry();

  const [subTab, setSubTab] = useState<MaintTab>("history");
  const [modalOpen, setModalOpen] = useState(false);
  const [postponeHours, setPostponeHours] = useState(
    maintenance.preferences.reminderPreferences.defaultPostponeHours || 24,
  );
  const [bannerDismissedLocally, setBannerDismissedLocally] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [browserPerm, setBrowserPerm] = useState<string>(() =>
    typeof window !== "undefined" && typeof Notification !== "undefined"
      ? Notification.permission
      : "unsupported",
  );

  const selectedSummary =
    maintenance.filters.find((f) => f.filterDbId === activeFilter?.id) ??
    maintenance.filters[0] ??
    null;

  const [thresholdInput, setThresholdInput] = useState<string>(
    String(selectedSummary?.chamberCleaningThreshold ?? 5),
  );
  const [maxSafeInput, setMaxSafeInput] = useState<string>(
    selectedSummary?.maxSafeOperatingCapacity != null
      ? String(selectedSummary.maxSafeOperatingCapacity)
      : "",
  );
  const [calibratedInput, setCalibratedInput] = useState<boolean>(
    Boolean(selectedSummary?.thresholdCalibratedFromTesting),
  );

  useEffect(() => {
    if (selectedSummary) {
      setThresholdInput(String(selectedSummary.chamberCleaningThreshold));
      setMaxSafeInput(
        selectedSummary.maxSafeOperatingCapacity != null
          ? String(selectedSummary.maxSafeOperatingCapacity)
          : "",
      );
      setCalibratedInput(selectedSummary.thresholdCalibratedFromTesting);
    }
  }, [
    selectedSummary?.filterDbId,
    selectedSummary?.chamberCleaningThreshold,
    selectedSummary?.maxSafeOperatingCapacity,
    selectedSummary?.thresholdCalibratedFromTesting,
  ]);

  useEffect(() => {
    setBannerDismissedLocally(false);
  }, [selectedSummary?.filterDbId, selectedSummary?.activeReminder?.reminderStage]);

  if (!selectedSummary) {
    return (
      <section className="rounded-3xl border bg-card p-5 shadow-soft sm:p-6">
        <div className="flex items-center gap-2">
          <RefreshCw className="h-5 w-5 text-primary" />
          <h2 className="font-display text-lg font-bold text-foreground">
            MicroTrap Cleaning &amp; Maintenance
          </h2>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Pair or sign in with a registered MicroTrap filter to track filter-cleaning cycles,
          collection chamber alerts, and maintenance history.
        </p>
      </section>
    );
  }

  const presentation = MAINTENANCE_STATUS_PRESENTATION[selectedSummary.maintenanceStatus];
  const thresholdReached = selectedSummary.evaluation.isThresholdReached;
  const activeReminder = selectedSummary.activeReminder;
  const showAlertBanner =
    thresholdReached &&
    (!bannerDismissedLocally || selectedSummary.maintenanceStatus === "cleaning_overdue");

  const handleRecordCycle = async () => {
    setBusyAction("cycle");
    setFeedback(null);
    try {
      const res = await recordFilterCleaning({
        filterDbId: selectedSummary.filterDbId,
        eventSource: "user_manual_confirmation",
        notes: `Recorded filter cleaning cycle #${selectedSummary.totalFilterCleaningCycles + 1}`,
      });
      setFeedback({ tone: res.ok ? "ok" : "err", text: res.message });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePostpone = async () => {
    setBusyAction("postpone");
    setFeedback(null);
    try {
      const res = await postponeChamberReminder({
        filterDbId: selectedSummary.filterDbId,
        hours: postponeHours,
      });
      setBannerDismissedLocally(true);
      setFeedback({ tone: res.ok ? "ok" : "err", text: res.message });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDismiss = async () => {
    setBusyAction("dismiss");
    setFeedback(null);
    try {
      const res = await dismissChamberReminder({
        filterDbId: selectedSummary.filterDbId,
      });
      setBannerDismissedLocally(true);
      setFeedback({ tone: res.ok ? "ok" : "err", text: res.message });
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleBrowserPush = async (enabled: boolean) => {
    if (enabled && typeof window !== "undefined" && typeof Notification !== "undefined") {
      try {
        const perm = await Notification.requestPermission();
        setBrowserPerm(perm);
        if (perm !== "granted") {
          setFeedback({
            tone: "err",
            text: "Browser notification permission was not granted. In-dashboard notifications remain active.",
          });
          await updateNotificationPreferences({ pushNotifications: false });
          return;
        }
      } catch {
        setFeedback({
          tone: "err",
          text: "Browser push notifications are not supported in this context.",
        });
        return;
      }
    }
    const res = await updateNotificationPreferences({ pushNotifications: enabled });
    setFeedback({ tone: res.ok ? "ok" : "err", text: res.message });
  };

  const handleSaveSettings = async () => {
    const parsedThreshold = Number(thresholdInput);
    if (!Number.isFinite(parsedThreshold) || parsedThreshold < 1 || parsedThreshold > 50) {
      setFeedback({ tone: "err", text: "Threshold must be between 1 and 50 cleaning cycles." });
      return;
    }
    const parsedMaxSafe = maxSafeInput.trim() === "" ? null : Number(maxSafeInput);
    if (
      parsedMaxSafe !== null &&
      (!Number.isFinite(parsedMaxSafe) || parsedMaxSafe < parsedThreshold)
    ) {
      setFeedback({
        tone: "err",
        text: "Maximum tested capacity must be greater than or equal to the chamber threshold.",
      });
      return;
    }
    setBusyAction("settings");
    try {
      const res = await updateMaintenanceConfig({
        filterDbId: selectedSummary.filterDbId,
        chamberCleaningThreshold: Math.round(parsedThreshold),
        maxSafeOperatingCapacity: parsedMaxSafe !== null ? Math.round(parsedMaxSafe) : null,
        thresholdCalibratedFromTesting: calibratedInput,
      });
      setFeedback({ tone: res.ok ? "ok" : "err", text: res.message });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section
      aria-label="MicroTrap Cleaning and Maintenance"
      className={cn(
        "rounded-3xl border bg-card p-5 shadow-soft sm:p-6 space-y-5",
        presentation.cardClass,
      )}
    >
      {/* Header + Filter Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-bold text-foreground sm:text-xl">
              MicroTrap Cleaning &amp; Maintenance
            </h2>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold",
                presentation.badgeClass,
              )}
              data-testid="chamber-status-badge"
            >
              {presentation.label}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Filter-specific cleaning cycle counter and microfiber collection chamber maintenance
            tracking.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {maintenance.filters.length > 1 && (
            <select
              aria-label="Select filter for maintenance"
              value={selectedSummary.filterDbId}
              onChange={(e) => setActiveFilterDbId(Number(e.target.value))}
              className="min-h-[40px] rounded-xl border bg-background px-3 font-mono text-xs font-semibold text-foreground"
            >
              {maintenance.filters.map((f) => (
                <option key={f.filterDbId} value={f.filterDbId}>
                  {f.filterId} · {f.location}
                </option>
              ))}
            </select>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busyAction !== null}
            onClick={() => void handleRecordCycle()}
            className="min-h-[40px] gap-1.5 rounded-xl text-xs font-semibold"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {busyAction === "cycle" ? "Recording..." : "Record Filter Cleaning Cycle"}
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => setModalOpen(true)}
            className="min-h-[40px] gap-1.5 rounded-xl text-xs font-semibold"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            I&apos;ve cleaned the chamber
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          className={cn(
            "rounded-2xl border px-4 py-2.5 text-xs font-medium",
            feedback.tone === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
          )}
        >
          {feedback.text}
        </div>
      )}

      {/* Prominent Threshold / Escalation Maintenance Alert Card */}
      {showAlertBanner && (
        <div
          role="alert"
          data-testid="chamber-maintenance-alert"
          className={cn(
            "rounded-2xl border p-4 sm:p-5 space-y-3",
            selectedSummary.maintenanceStatus === "cleaning_overdue"
              ? "border-red-500/70 bg-red-500/10"
              : selectedSummary.maintenanceStatus === "reminder_pending"
                ? "border-orange-500/60 bg-orange-500/10"
                : "border-amber-400/60 bg-amber-400/10",
          )}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <p
                className={cn(
                  "flex items-center gap-2 text-xs font-bold uppercase tracking-wider",
                  presentation.textClass,
                )}
              >
                <ShieldAlert className="h-4 w-4 shrink-0" />
                MICROTRAP MAINTENANCE ALERT
                {activeReminder ? ` · Stage ${activeReminder.reminderStage}/4` : ""}
              </p>
              <p className="text-sm font-semibold text-foreground sm:text-base">
                Your filter ({selectedSummary.filterId}) has completed{" "}
                {selectedSummary.cyclesSinceChamberCleaning} cleaning cycles. Your microfiber
                collection chamber now requires cleaning.
              </p>
              <p className="text-xs text-muted-foreground">
                {selectedSummary.evaluation.safetyNotice}
                {activeReminder?.nextReminderAt
                  ? ` Next scheduled reminder: ${new Date(activeReminder.nextReminderAt).toLocaleString()}.`
                  : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <Button
              type="button"
              size="sm"
              onClick={() => setModalOpen(true)}
              className="min-h-[42px] gap-1.5 rounded-xl font-semibold"
            >
              <CheckCircle2 className="h-4 w-4" />
              I&apos;ve cleaned the chamber
            </Button>

            <div className="flex items-center overflow-hidden rounded-xl border bg-background">
              <select
                aria-label="Postpone duration"
                value={postponeHours}
                onChange={(e) => setPostponeHours(Number(e.target.value))}
                className="min-h-[40px] border-r bg-transparent px-2.5 text-xs font-medium text-foreground focus:outline-none"
              >
                <option value={6}>6 hours</option>
                <option value={12}>12 hours</option>
                <option value={24}>24 hours</option>
                <option value={48}>48 hours</option>
              </select>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => void handlePostpone()}
                className="min-h-[40px] gap-1.5 rounded-none px-3 text-xs font-medium"
              >
                <Clock className="h-3.5 w-3.5" />
                Remind me later
              </Button>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busyAction !== null}
              onClick={() => void handleDismiss()}
              className="min-h-[42px] rounded-xl text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              Dismiss
            </Button>
          </div>
        </div>
      )}

      {thresholdReached && !showAlertBanner && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-orange-500/40 bg-orange-500/10 px-4 py-3 text-xs">
          <span className="flex items-center gap-2 font-medium text-foreground">
            <AlertTriangle className="h-4 w-4 text-orange-500" />
            Reminder pending: {selectedSummary.cyclesSinceChamberCleaning} cycles recorded since
            last chamber cleaning. Next reminder{" "}
            {activeReminder?.nextReminderAt
              ? new Date(activeReminder.nextReminderAt).toLocaleString()
              : "scheduled"}
            .
          </span>
          <button
            type="button"
            onClick={() => setBannerDismissedLocally(false)}
            className="font-semibold text-primary underline underline-offset-2"
          >
            Open maintenance alert
          </button>
        </div>
      )}

      {/* Required Filter & Chamber Info Grid */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border bg-muted/25 p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Registered Filter ID
          </p>
          <p className="mt-1 font-mono text-base font-bold text-foreground">
            {selectedSummary.filterId}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
            {selectedSummary.location}
          </p>
        </div>

        <div className="rounded-2xl border bg-muted/25 p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Total Filter Cleanings
          </p>
          <p
            className="mt-1 font-display text-2xl font-bold text-foreground"
            data-testid="total-filter-cycles"
          >
            {selectedSummary.totalFilterCleaningCycles}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">Lifetime filter cycles</p>
        </div>

        <div className="rounded-2xl border bg-muted/25 p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Since Last Chamber Clean
          </p>
          <p
            className={cn("mt-1 font-display text-2xl font-bold", presentation.textClass)}
            data-testid="cycles-since-chamber"
          >
            {selectedSummary.cyclesSinceChamberCleaning}
            <span className="ml-1 text-sm font-normal text-muted-foreground">
              / {selectedSummary.chamberCleaningThreshold}
            </span>
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Threshold: every {selectedSummary.chamberCleaningThreshold} cycle(s)
          </p>
        </div>

        <div className="rounded-2xl border bg-muted/25 p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Last Chamber Cleaning
          </p>
          <p className="mt-1 text-sm font-bold text-foreground">
            {selectedSummary.lastChamberCleaning
              ? new Date(selectedSummary.lastChamberCleaning).toLocaleDateString()
              : "Not recorded yet"}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {selectedSummary.evaluation.nextCleaningRequirement}
          </p>
        </div>
      </div>

      {/* Sub-tabs: Cleaning History | Notifications & Channels | Threshold & Safety */}
      <div className="flex flex-wrap items-center gap-2 border-b pb-3">
        <button
          type="button"
          onClick={() => setSubTab("history")}
          className={cn(
            "inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition",
            subTab === "history"
              ? "bg-primary text-primary-foreground"
              : "border bg-background text-muted-foreground hover:text-foreground",
          )}
        >
          <History className="h-3.5 w-3.5" />
          Cleaning History ({maintenance.history.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab("notifications")}
          className={cn(
            "inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition",
            subTab === "notifications"
              ? "bg-primary text-primary-foreground"
              : "border bg-background text-muted-foreground hover:text-foreground",
          )}
        >
          <Bell className="h-3.5 w-3.5" />
          Notification Centre
          {maintenance.unreadCount > 0 && (
            <span className="ml-0.5 rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
              {maintenance.unreadCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setSubTab("settings")}
          className={cn(
            "inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition",
            subTab === "settings"
              ? "bg-primary text-primary-foreground"
              : "border bg-background text-muted-foreground hover:text-foreground",
          )}
        >
          <Settings2 className="h-3.5 w-3.5" />
          Threshold &amp; Safety
        </button>
      </div>

      {/* Sub-tab 1: Cleaning History */}
      {subTab === "history" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            <div className="rounded-xl border bg-background/60 p-3">
              <p className="text-[11px] text-muted-foreground">Total Filter Cleanings</p>
              <p className="mt-0.5 font-mono text-base font-bold text-foreground">
                {maintenance.summary.totalFilterCleanings}
              </p>
            </div>
            <div className="rounded-xl border bg-background/60 p-3">
              <p className="text-[11px] text-muted-foreground">Total Chamber Cleanings</p>
              <p className="mt-0.5 font-mono text-base font-bold text-foreground">
                {maintenance.summary.totalChamberCleanings}
              </p>
            </div>
            <div className="rounded-xl border bg-background/60 p-3">
              <p className="text-[11px] text-muted-foreground">Avg Cycles / Chamber</p>
              <p className="mt-0.5 font-mono text-base font-bold text-foreground">
                {maintenance.summary.averageCyclesBetweenCleanings ?? "—"}
              </p>
            </div>
            <div className="rounded-xl border bg-background/60 p-3">
              <p className="text-[11px] text-muted-foreground">Latest Cleaning</p>
              <p className="mt-0.5 text-xs font-semibold text-foreground">
                {maintenance.summary.latestCleaningDate
                  ? new Date(maintenance.summary.latestCleaningDate).toLocaleDateString()
                  : "—"}
              </p>
            </div>
            <div className="rounded-xl border bg-background/60 p-3">
              <p className="text-[11px] text-muted-foreground">Pending Alerts</p>
              <p className="mt-0.5 font-mono text-base font-bold text-foreground">
                {maintenance.summary.pendingMaintenanceAlerts}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b text-[11px] uppercase text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Event</th>
                  <th className="py-2 pr-3">Details / Source</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {maintenance.history.slice(0, 15).map((item) => (
                  <tr key={item.id} className="border-b last:border-b-0">
                    <td className="py-2.5 pr-3 whitespace-nowrap text-muted-foreground">
                      {new Date(item.timestamp).toLocaleString([], {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td className="py-2.5 pr-3 font-semibold text-foreground">
                      <span className="font-mono text-[11px] text-primary mr-1.5">
                        {item.recordCode}
                      </span>
                      {item.eventLabel}
                    </td>
                    <td className="py-2.5 pr-3 text-muted-foreground">
                      {item.detail}
                      {item.reportedWeightGrams !== null
                        ? ` · Self-reported: ${item.reportedWeightGrams} g`
                        : ""}
                    </td>
                    <td className="py-2.5">
                      <span
                        className={cn(
                          "rounded-md border px-2 py-0.5 text-[11px] font-semibold capitalize",
                          item.category === "chamber_cleaning"
                            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : item.category === "reminder"
                              ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                              : "border-border bg-muted/40 text-foreground",
                        )}
                      >
                        {item.status.replace(/_/g, " ")}
                      </span>
                    </td>
                  </tr>
                ))}
                {maintenance.history.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-muted-foreground">
                      No cleaning or maintenance events recorded for {selectedSummary.filterId} yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sub-tab 2: In-App Notification Centre & Channel Preferences */}
      {subTab === "notifications" && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border bg-background/60 p-3.5 text-xs">
              <div className="flex items-center gap-2">
                <BellRing className="h-4 w-4 text-primary" />
                <div>
                  <p className="font-semibold text-foreground">In-App Notifications</p>
                  <p className="text-[11px] text-muted-foreground">
                    Primary in-dashboard notification centre (in-app only)
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={maintenance.preferences.inDashboardNotifications}
                onChange={(e) =>
                  void updateNotificationPreferences({
                    inDashboardNotifications: e.target.checked,
                  })
                }
                className="h-4 w-4 accent-primary"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border bg-background/60 p-3.5 text-xs">
              <div className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-primary" />
                <div>
                  <p className="font-semibold text-foreground">Browser Push</p>
                  <p className="text-[11px] text-muted-foreground">Permission: {browserPerm}</p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={maintenance.preferences.pushNotifications}
                onChange={(e) => void handleToggleBrowserPush(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
            </label>
          </div>

          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Recent In-App Notifications
            </h3>
            {maintenance.unreadCount > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void markNotificationRead()}
                className="h-8 text-xs"
              >
                Mark all read
              </Button>
            )}
          </div>

          <div className="space-y-2 max-h-64 overflow-y-auto">
            {maintenance.notifications.slice(0, 20).map((n) => {
              const resolved = Boolean(
                n.isResolved || n.resolvedAt || n.deliveryStatus === "resolved",
              );
              const categoryLabel =
                NOTIF_CATEGORY_LABELS[n.notificationCategory ?? ""] ??
                "Collection chamber cleaning reminder";
              return (
                <div
                  key={n.id}
                  className={cn(
                    "rounded-2xl border p-3 text-xs flex flex-wrap items-start justify-between gap-2",
                    resolved ? "bg-background/40 opacity-75" : "bg-muted/30 border-primary/40",
                  )}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-primary">{n.filterCode}</span>
                      <span className="rounded border bg-background px-1.5 py-0.5 text-[10px] font-semibold text-foreground">
                        {categoryLabel}
                      </span>
                      <span
                        className={cn(
                          "rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                          resolved
                            ? "border-leaf/40 bg-leaf/10 text-leaf"
                            : "border-warn/40 bg-warn/10 text-warn",
                        )}
                      >
                        {resolved ? "Resolved" : "Unresolved"}
                      </span>
                    </div>
                    <p className="font-semibold text-foreground">{n.title}</p>
                    <p className="text-muted-foreground">{n.message}</p>
                    <p className="text-[11px] text-muted-foreground">
                      Created: {new Date(n.createdAt).toLocaleString()}
                      {n.resolvedAt
                        ? ` · Resolved: ${new Date(n.resolvedAt).toLocaleString()}`
                        : n.nextReminderAt
                          ? ` · Next reminder: ${new Date(n.nextReminderAt).toLocaleString()}`
                          : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {!n.readAt && n.channel === "in_dashboard" && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void markNotificationRead(n.id)}
                        className="h-7 text-[11px]"
                      >
                        Mark read
                      </Button>
                    )}
                    {!resolved && n.channel === "in_dashboard" && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void resolveInAppNotification(n.id)}
                        className="h-7 text-[11px]"
                      >
                        Resolve
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
            {maintenance.notifications.length === 0 && (
              <p className="py-5 text-center text-xs text-muted-foreground">
                No in-app maintenance notifications generated yet.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Sub-tab 3: Threshold & Safety */}
      {subTab === "settings" && (
        <div className="space-y-4">
          <div className="rounded-2xl border bg-muted/30 p-4 text-xs text-muted-foreground space-y-1">
            <p className="font-semibold text-foreground">Safety &amp; Capacity Calibration Note</p>
            <p>{selectedSummary.evaluation.safetyNotice}</p>
            <p>
              Escalation schedule: Immediate (Stage 1) → 24 hours (Stage 2) → 3 days prominent alert
              (Stage 3) → 7 days &ldquo;Cleaning Overdue&rdquo; (Stage 4).
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="cfg-threshold" className="text-xs font-semibold text-foreground">
                Chamber Cleaning Threshold (filter cycles)
              </label>
              <input
                id="cfg-threshold"
                type="number"
                min={1}
                max={50}
                value={thresholdInput}
                onChange={(e) => setThresholdInput(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border bg-background px-3 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="cfg-max-safe" className="text-xs font-semibold text-foreground">
                Max Tested Operating Capacity (cycles, optional)
              </label>
              <input
                id="cfg-max-safe"
                type="number"
                min={1}
                max={100}
                value={maxSafeInput}
                onChange={(e) => setMaxSafeInput(e.target.value)}
                placeholder="Blank until physically tested"
                className="w-full min-h-[42px] rounded-xl border bg-background px-3 text-sm"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-xs text-foreground">
            <input
              type="checkbox"
              checked={calibratedInput}
              onChange={(e) => setCalibratedInput(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Threshold verified against physical chamber capacity testing for this unit
          </label>

          <Button
            type="button"
            size="sm"
            disabled={busyAction !== null}
            onClick={() => void handleSaveSettings()}
            className="min-h-[40px]"
          >
            {busyAction === "settings" ? "Saving..." : "Save Maintenance Threshold"}
          </Button>
        </div>
      )}

      <ChamberCleaningModal
        open={modalOpen}
        filterDbId={selectedSummary.filterDbId}
        filterCode={selectedSummary.filterId}
        cyclesSinceChamberCleaning={selectedSummary.cyclesSinceChamberCleaning}
        onClose={() => setModalOpen(false)}
        onConfirm={async (params) => {
          const res = await confirmChamberCleaning(params);
          setFeedback({ tone: res.ok ? "ok" : "err", text: res.message });
          if (res.ok) {
            setBannerDismissedLocally(false);
          }
          return res;
        }}
      />
    </section>
  );
}
