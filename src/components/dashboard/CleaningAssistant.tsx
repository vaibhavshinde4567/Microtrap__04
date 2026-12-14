import { useEffect, useState } from "react";
import { Brush, CheckCircle2, AlertCircle } from "lucide-react";
import { Panel } from "./widgets";
import { useTelemetry } from "@/store/telemetry";
import { authFetch } from "@/lib/firebase";
import { Button } from "@/components/ui/button";

export function CleaningAssistant() {
  const { reading, user, activeFilterDbId } = useTelemetry();
  const [cleaningConfirmed, setCleaningConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [records, setRecords] = useState<
    Array<{ id: number; confirmedAt: string; wasteWeightGrams: number; notes: string | null }>
  >([]);

  useEffect(() => {
    if (!user) {
      setRecords([]);
      return;
    }
    let alive = true;
    authFetch("/api/cleaning")
      .then((res) => res.json())
      .then((data) => {
        if (!alive) return;
        if (Array.isArray(data.records)) setRecords(data.records);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [user]);

  const confirmPhysicalCleaning = async () => {
    setSubmitting(true);
    setSuccessMsg(null);
    try {
      if (user) {
        const estimatedChamberGrams = Number(
          Math.max(0.5, (reading.collectionLevel / 100) * 12).toFixed(1),
        );
        const res = await authFetch("/api/cleaning", {
          method: "POST",
          body: JSON.stringify({
            ...(activeFilterDbId ? { filterId: activeFilterDbId } : {}),
            chamberEmptied: true,
            wasteWeightGrams: estimatedChamberGrams,
            notes: "Physical mesh brushed and chamber emptied by user.",
          }),
        });
        const data = (await res.json()) as {
          record?: {
            id: number;
            confirmedAt: string;
            wasteWeightGrams: number;
            notes: string | null;
          };
        };
        if (!res.ok) {
          throw new Error("Failed to save cleaning confirmation");
        }
        if (data.record) {
          setRecords((prev) => [data.record!, ...prev]);
        }
        setCleaningConfirmed(true);
        setSuccessMsg("Physical cleaning confirmed! Maintenance history & eco points updated.");
      } else {
        setSuccessMsg(
          "Sign in with your MicroTrap account or Google to save verified cleaning confirmations to Cloud SQL.",
        );
      }
    } catch {
      setSuccessMsg("Unable to sync cleaning confirmation right now.");
    } finally {
      setSubmitting(false);
    }
  };

  const needsCleaning =
    reading.filterLoad > 60 || reading.state === "FILTER FULL" || reading.state === "CLEAN SOON";
  const latestClean = records[0];
  const lastCleanedLabel = latestClean
    ? new Date(latestClean.confirmedAt).toLocaleDateString()
    : user
      ? "No confirmation logged"
      : "Sign in to view";

  return (
    <Panel title="Smart Cleaning Assistant" icon={<Brush className="h-4 w-4 text-brand" />}>
      <div className="space-y-4">
        <div
          className={`rounded-2xl border p-4 ${needsCleaning ? "border-warn/50 bg-warn/10" : "border-leaf/40 bg-leaf/10"}`}
        >
          <div className="flex items-center gap-3">
            {needsCleaning ? (
              <AlertCircle className="h-6 w-6 text-warn shrink-0" />
            ) : (
              <CheckCircle2 className="h-6 w-6 text-leaf shrink-0" />
            )}
            <div>
              <p className="font-display text-sm font-bold">
                {needsCleaning
                  ? "Filter Maintenance Recommended"
                  : "Filter Mesh in Optimal Condition"}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {needsCleaning
                  ? `Filter load is at ${reading.filterLoad.toFixed(0)}%. Run motorized cleaning cycle and empty chamber.`
                  : `Filter load nominal (${reading.filterLoad.toFixed(0)}%). Routine inspection every 5–7 days.`}
              </p>
            </div>
          </div>
        </div>

        {successMsg && (
          <div className="rounded-xl border border-leaf/40 bg-leaf/10 p-3 text-xs font-medium text-leaf flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {successMsg}
          </div>
        )}

        <div className="rounded-2xl border bg-card p-4 space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Physical Maintenance Confirmation
          </p>
          <p className="text-xs text-muted-foreground">
            Please confirm only after you have physically cleaned the stainless steel mesh and
            emptied the collection chamber.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button
              size="sm"
              onClick={() => void confirmPhysicalCleaning()}
              disabled={submitting}
              className="bg-brand text-white hover:bg-brand/90"
            >
              <Brush className="h-4 w-4 mr-1.5" />
              Confirm Physical Cleaning Done
            </Button>
            {cleaningConfirmed && (
              <span className="flex items-center gap-1 text-xs font-semibold text-leaf">
                <CheckCircle2 className="h-4 w-4" /> Logged & Verified
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs text-muted-foreground">
          <div className="rounded-xl border p-3">
            <p className="font-semibold text-foreground">Confirmed Cleanings</p>
            <p className="mt-1 font-mono text-sm font-bold text-deep">
              {records.length} cycle{records.length === 1 ? "" : "s"}
            </p>
          </div>
          <div className="rounded-xl border p-3">
            <p className="font-semibold text-foreground">Last Cleaned</p>
            <p className="mt-1 font-mono text-sm font-bold text-foreground">{lastCleanedLabel}</p>
          </div>
        </div>
      </div>
    </Panel>
  );
}
