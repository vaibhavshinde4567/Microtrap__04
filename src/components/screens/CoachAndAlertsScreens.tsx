import { useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, ShieldAlert, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTelemetry } from "@/store/telemetry";
import { MAINTENANCE_STATUS_PRESENTATION } from "@/lib/maintenance";
import { ChamberCleaningModal } from "@/components/maintenance/ChamberCleaningModal";
import { AiInsightsPanel } from "@/components/AiInsightsPanel";
import { ProvenanceTag } from "./ProvenanceTag";

const FABRICS = ["Cotton", "Polyester / Fleece", "Denim", "Mixed"] as const;
const CYCLES = ["Quick", "Normal", "Heavy", "Delicate"] as const;
const TEMPS = ["Cold", "Warm 40°C", "Hot 60°C"] as const;

export function WashCoachScreen() {
  const { user, activeFilter, washes, washCoach, tagWash } = useTelemetry();
  const [drafts, setDrafts] = useState<
    Record<number, { fabric: string; cycle: string; temp: string }>
  >({});
  const [savingId, setSavingId] = useState<number | null>(null);

  const getDraft = (
    wId: number,
    fallbackFabric: string | null,
    fallbackCycle: string | null,
    fallbackTemp: string | null,
  ) =>
    drafts[wId] ?? {
      fabric: fallbackFabric ?? "Cotton",
      cycle: fallbackCycle ?? "Normal",
      temp: fallbackTemp ?? "Cold",
    };

  const setDraftField = (
    wId: number,
    key: "fabric" | "cycle" | "temp",
    value: string,
    base: { fabric: string; cycle: string; temp: string },
  ) => {
    setDrafts((prev) => ({
      ...prev,
      [wId]: { ...base, [key]: value },
    }));
  };

  return (
    <div className="space-y-5">
      <section className="rounded-3xl border bg-card p-5 shadow-soft">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Screen 4 · Load tagging & simple habit comparisons
        </p>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold">
          <Sparkles className="h-5 w-5 text-primary" />
          Wash Coach
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Tag what was inside each load to see which fabric, cycle, and water temperature fills your
          filter fastest.
        </p>
      </section>

      {user && <AiInsightsPanel scope="user" filterDbId={activeFilter?.id ?? null} />}

      {/* Coaching tips gated strictly on >= 3 tagged washes across >= 2 distinct habits */}
      <section className="rounded-2xl border bg-card p-5 shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-foreground">Habit Comparison</h2>
          <ProvenanceTag
            type="Estimated"
            extra={`${washCoach.taggedCount} tagged · ${washCoach.distinctHabitsCount} habits`}
          />
        </div>

        {!washCoach.hasEnoughData ? (
          <div className="mt-3 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
            <p className="font-semibold text-foreground">Not enough tagged washes yet for tips</p>
            <p className="mt-1 text-xs">
              Tag at least <strong>3 washes</strong> across <strong>2 or more</strong> different
              fabric/cycle combinations below. Currently tagged: {washCoach.taggedCount} wash(es)
              across {washCoach.distinctHabitsCount} habit(s).
            </p>
          </div>
        ) : (
          <div className="mt-3 space-y-4">
            <div className="space-y-2">
              {washCoach.tips.map((tip, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border bg-muted/40 p-3 text-sm text-foreground"
                >
                  {tip}
                </div>
              ))}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3">Fabric · Cycle · Temp</th>
                    <th className="py-2 pr-3">Washes</th>
                    <th className="py-2">Avg Load Added (Estimated)</th>
                  </tr>
                </thead>
                <tbody>
                  {washCoach.habits.map((h) => (
                    <tr key={h.habitKey} className="border-b last:border-b-0">
                      <td className="py-2.5 pr-3 font-medium text-foreground">
                        {h.fabricType} · {h.cycleType} · {h.waterTemp}
                      </td>
                      <td className="py-2.5 pr-3 font-mono">{h.washCount}</td>
                      <td className="py-2.5 font-mono font-bold text-primary">
                        +{h.avgLoadDelta}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Tagging list */}
      <section className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
          Tag Recent Washes
        </h2>
        {washes.length === 0 ? (
          <div className="rounded-2xl border bg-card p-6 text-center text-sm text-muted-foreground">
            No wash cycles available to tag yet. Run a wash or toggle Demo Mode.
          </div>
        ) : (
          washes.map((w) => {
            const draft = getDraft(w.id, w.fabricType, w.cycleType, w.waterTemp);
            return (
              <div key={w.id} className="rounded-2xl border bg-card p-4 shadow-soft space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-foreground">
                      Wash #{w.id} ·{" "}
                      {new Date(w.startedAt).toLocaleString([], {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Estimated load added: +{w.loadDelta.toFixed(1)}% · Avg flow:{" "}
                      {w.avgFlow.toFixed(1)} L/min
                    </p>
                  </div>
                  {w.taggedAt && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-leaf">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Tagged
                    </span>
                  )}
                </div>

                <div className="grid gap-2 sm:grid-cols-3">
                  <select
                    aria-label="Fabric type"
                    value={draft.fabric}
                    onChange={(e) => setDraftField(w.id, "fabric", e.target.value, draft)}
                    className="min-h-[44px] rounded-xl border bg-background px-3 text-xs font-medium"
                  >
                    {FABRICS.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Cycle type"
                    value={draft.cycle}
                    onChange={(e) => setDraftField(w.id, "cycle", e.target.value, draft)}
                    className="min-h-[44px] rounded-xl border bg-background px-3 text-xs font-medium"
                  >
                    {CYCLES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Water temperature"
                    value={draft.temp}
                    onChange={(e) => setDraftField(w.id, "temp", e.target.value, draft)}
                    className="min-h-[44px] rounded-xl border bg-background px-3 text-xs font-medium"
                  >
                    {TEMPS.map((temp) => (
                      <option key={temp} value={temp}>
                        {temp}
                      </option>
                    ))}
                  </select>
                </div>

                <Button
                  type="button"
                  size="sm"
                  className="min-h-[44px]"
                  disabled={savingId === w.id}
                  onClick={() => {
                    setSavingId(w.id);
                    void tagWash(w.id, draft.fabric, draft.cycle, draft.temp).finally(() =>
                      setSavingId(null),
                    );
                  }}
                >
                  {w.taggedAt ? "Update Wash Tag" : "Save Wash Tag"}
                </Button>
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}

const ALERT_TYPE_LABELS: Record<string, string> = {
  clean_soon: "Clean Soon",
  clogged: "Clogged",
  sudden_flow_drop: "Sudden Flow Drop",
  sensor_fault: "Sensor Fault",
  device_offline: "Device Offline",
};

const NOTIFICATION_CATEGORY_LABEL: Record<string, string> = {
  filter_clogging_warning: "Filter clogging warning",
  chamber_cleaning_reminder: "Collection chamber cleaning reminder",
  microfibre_collection_reminder: "Microfibre collection reminder",
};

export function AlertsScreen() {
  const {
    alerts,
    maintenance,
    automationEvents,
    acknowledgeAlert,
    resolveAlert,
    resolveInAppNotification,
    confirmChamberCleaning,
    postponeChamberReminder,
    dismissChamberReminder,
    setActiveScreen,
    isFlowOnly,
  } = useTelemetry();
  const [modalTarget, setModalTarget] = useState<{
    filterDbId: number;
    filterCode: string;
    cycles: number;
  } | null>(null);

  const dueFilters = maintenance.filters.filter((f) => f.evaluation.isThresholdReached);
  const inAppNotifications = maintenance.notifications.filter((n) => n.channel === "in_dashboard");

  return (
    <div className="space-y-5">
      <section className="rounded-3xl border bg-card p-5 shadow-soft">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Screen 5 · Filter health, in-app notifications &amp; connectivity
        </p>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold">
          <AlertTriangle className="h-5 w-5 text-warn" />
          Alerts &amp; In-App Notifications
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Tracks filter clogging warnings, collection chamber cleaning reminders, microfibre
          collection reminders, and device alerts.
        </p>
      </section>

      {dueFilters.map((f) => {
        const pres = MAINTENANCE_STATUS_PRESENTATION[f.maintenanceStatus];
        return (
          <div
            key={f.filterDbId}
            className={`rounded-2xl border bg-card p-4 shadow-soft space-y-3 ${pres.cardClass}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p
                className={`flex items-center gap-2 text-xs font-bold uppercase ${pres.textClass}`}
              >
                <ShieldAlert className="h-4 w-4" />
                MICROTRAP MAINTENANCE ALERT · {f.filterId}
              </p>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${pres.badgeClass}`}
              >
                {pres.label}
              </span>
            </div>
            <p className="text-sm font-semibold text-foreground">
              Your filter has completed {f.cyclesSinceChamberCleaning} cleaning cycles. Your
              microfiber collection chamber now requires cleaning.
            </p>
            <p className="text-xs text-muted-foreground">
              {f.evaluation.safetyNotice}
              {f.activeReminder?.nextReminderAt
                ? ` Next scheduled reminder: ${new Date(f.activeReminder.nextReminderAt).toLocaleString()}.`
                : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                className="min-h-[40px]"
                onClick={() =>
                  setModalTarget({
                    filterDbId: f.filterDbId,
                    filterCode: f.filterId,
                    cycles: f.cyclesSinceChamberCleaning,
                  })
                }
              >
                I&apos;ve cleaned the chamber
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-[40px] gap-1"
                onClick={() =>
                  void postponeChamberReminder({ filterDbId: f.filterDbId, hours: 24 })
                }
              >
                <Clock className="h-3.5 w-3.5" />
                Remind me later (24h)
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="min-h-[40px]"
                onClick={() => void dismissChamberReminder({ filterDbId: f.filterDbId })}
              >
                Dismiss
              </Button>
            </div>
          </div>
        );
      })}

      {/* Categorised In-App Notifications */}
      {inAppNotifications.length > 0 && (
        <section className="rounded-2xl border bg-card p-4 shadow-soft space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            In-App Notifications ({inAppNotifications.filter((n) => !n.isResolved).length}{" "}
            unresolved)
          </h2>
          <div className="space-y-2">
            {inAppNotifications.slice(0, 15).map((n) => {
              const resolved = Boolean(
                n.isResolved || n.resolvedAt || n.deliveryStatus === "resolved",
              );
              const categoryLabel =
                NOTIFICATION_CATEGORY_LABEL[n.notificationCategory ?? ""] ??
                "Collection chamber cleaning reminder";
              return (
                <div
                  key={n.id}
                  className={`rounded-xl border p-3 text-xs flex flex-wrap items-start justify-between gap-2 ${
                    resolved ? "opacity-65 bg-background/40" : "bg-muted/30 border-primary/40"
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-primary">{n.filterCode}</span>
                      <span className="rounded border bg-background px-1.5 py-0.5 text-[10px] font-semibold">
                        {categoryLabel}
                      </span>
                      <span className="text-[10px] font-semibold uppercase text-muted-foreground">
                        {resolved ? "Resolved" : "Unresolved"}
                      </span>
                    </div>
                    <p className="font-semibold text-foreground">{n.title}</p>
                    <p className="text-muted-foreground">{n.message}</p>
                    <p className="text-[11px] text-muted-foreground">
                      Created: {new Date(n.createdAt).toLocaleString()}
                    </p>
                  </div>
                  {!resolved && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        onClick={() => void resolveInAppNotification(n.id)}
                      >
                        Mark Resolved
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {alerts.length === 0 && dueFilters.length === 0 && inAppNotifications.length === 0 ? (
        <div className="rounded-2xl border bg-card p-8 text-center shadow-soft">
          <CheckCircle2 className="mx-auto h-10 w-10 text-leaf" />
          <p className="mt-3 text-base font-bold text-foreground">All clear — no active alerts</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {isFlowOnly
              ? "Your inline flow rate, estimated mesh load, chamber schedule, and device heartbeat are normal."
              : "Your filter flow, pressure, turbidity, chamber status, and device heartbeat are normal."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {alerts.map((a) => (
            <div
              key={a.id}
              className={`rounded-2xl border bg-card p-4 shadow-soft ${
                a.resolved
                  ? "opacity-65"
                  : a.severity === "critical"
                    ? "border-critical/50"
                    : "border-warn/50"
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {ALERT_TYPE_LABELS[a.alertType] ?? a.alertType} ·{" "}
                    {new Date(a.createdAt).toLocaleString()}
                  </p>
                  <p className="flex items-center gap-1.5 text-base font-bold text-foreground">
                    <ShieldAlert
                      className={`h-4 w-4 ${
                        a.severity === "critical" ? "text-critical" : "text-warn"
                      }`}
                    />
                    {a.title}
                  </p>
                  <p className="text-sm text-muted-foreground">{a.message}</p>
                </div>
                <span className="text-xs font-semibold text-foreground">
                  {a.resolved ? "Resolved" : a.acknowledged ? "Acknowledged" : "Open"}
                </span>
              </div>

              {!a.resolved && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {(a.alertType === "clogged" || a.alertType === "clean_soon") && (
                    <Button
                      type="button"
                      size="sm"
                      className="min-h-[44px]"
                      onClick={() => setActiveScreen("cleaning")}
                    >
                      Open Cleaning Guide
                    </Button>
                  )}
                  {!a.acknowledged && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-h-[44px]"
                      onClick={() => void acknowledgeAlert(a.id)}
                    >
                      Acknowledge
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-[44px]"
                    onClick={() => void resolveAlert(a.id)}
                  >
                    Mark Resolved
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {automationEvents.length > 0 && (
        <section className="rounded-2xl border bg-card p-4 shadow-soft space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Recent Authorised Automation Events ({automationEvents.length})
          </h2>
          <div className="space-y-1.5 max-h-48 overflow-y-auto text-xs">
            {automationEvents.slice(0, 10).map((evt) => (
              <div
                key={evt.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/20 px-3 py-2"
              >
                <div>
                  <span className="font-mono font-semibold text-foreground">{evt.eventCode}</span>{" "}
                  <span className="text-muted-foreground">· {evt.eventType}</span>
                  {evt.errorMessage && (
                    <p className="text-[11px] text-critical">{evt.errorMessage}</p>
                  )}
                </div>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {evt.processingStatus} · {new Date(evt.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {modalTarget && (
        <ChamberCleaningModal
          open
          filterDbId={modalTarget.filterDbId}
          filterCode={modalTarget.filterCode}
          cyclesSinceChamberCleaning={modalTarget.cycles}
          onClose={() => setModalTarget(null)}
          onConfirm={confirmChamberCleaning}
        />
      )}
    </div>
  );
}
