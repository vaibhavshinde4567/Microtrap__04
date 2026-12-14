import { useState, useEffect } from "react";
import { Package, TrendingUp } from "lucide-react";
import { Panel } from "./widgets";
import { useTelemetry } from "@/store/telemetry";
import { authFetch } from "@/lib/firebase";

export function MicrofiberTracker() {
  const { user, reading } = useTelemetry();
  const [records, setRecords] = useState<
    Array<{
      id: number;
      weightGrams: number;
      status: string;
      partnerName: string;
      updatedAt: string;
    }>
  >([]);

  useEffect(() => {
    if (!user) {
      setRecords([]);
      return;
    }
    let alive = true;
    authFetch("/api/recovery")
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

  const totalCollectedGrams = records.reduce((acc, r) => acc + r.weightGrams, 0);
  const now = Date.now();
  const last7DaysGrams = records
    .filter((r) => now - new Date(r.updatedAt).getTime() <= 7 * 24 * 60 * 60_000)
    .reduce((acc, r) => acc + r.weightGrams, 0);
  const latestRecord = records[0];
  const sensorEstimatedGrams = Number(((reading.collectionLevel / 100) * 12).toFixed(1));

  return (
    <Panel
      title="Microfiber Collection & Recovery Tracker"
      icon={<Package className="h-4 w-4 text-brand" />}
    >
      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl border bg-card p-4 shadow-soft">
          <p className="text-xs font-semibold uppercase text-muted-foreground">
            Recorded Recovery Weight
          </p>
          <p className="mt-2 font-display text-2xl font-bold text-brand">
            {totalCollectedGrams.toFixed(1)}{" "}
            <span className="text-sm font-normal text-muted-foreground">grams</span>
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Logged pickups · Sensor est: ~{sensorEstimatedGrams} g in chamber
          </p>
        </div>
        <div className="rounded-2xl border bg-card p-4 shadow-soft">
          <p className="text-xs font-semibold uppercase text-muted-foreground">7-Day Total</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-display text-2xl font-bold">{last7DaysGrams.toFixed(1)} g</span>
            <span className="flex items-center text-xs font-medium text-leaf">
              <TrendingUp className="h-3 w-3 mr-0.5" /> {records.length} batch
              {records.length === 1 ? "" : "es"}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">Verified Cloud SQL ledger</p>
        </div>
        <div className="rounded-2xl border bg-card p-4 shadow-soft">
          <p className="text-xs font-semibold uppercase text-muted-foreground">
            Recovery Chain Status
          </p>
          <p className="mt-2 font-display text-lg font-bold text-deep">
            {latestRecord ? latestRecord.status : "Awaiting First Pickup"}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Partner: {latestRecord?.partnerName ?? "AquaRecycle Hub Bengaluru"}
          </p>
        </div>
      </div>

      <div className="mt-5">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
          Collection & Handover History
        </p>
        <div className="space-y-2 max-h-56 overflow-auto">
          {records.length === 0 ? (
            <p className="rounded-xl border border-dashed p-4 text-center text-xs text-muted-foreground">
              No physical recovery handovers recorded yet for this account.
            </p>
          ) : (
            records.map((rec) => (
              <div
                key={rec.id}
                className="flex items-center justify-between rounded-xl border bg-card p-3 text-sm"
              >
                <div className="flex items-center gap-3">
                  <div className="grid h-8 w-8 place-items-center rounded-lg bg-brand/10 text-brand font-bold text-xs">
                    {rec.weightGrams}g
                  </div>
                  <div>
                    <p className="font-medium">Chamber Cleaned & Collected</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(rec.updatedAt).toLocaleString()}
                    </p>
                  </div>
                </div>
                <span className="rounded-full border px-2.5 py-0.5 text-xs font-semibold bg-secondary text-secondary-foreground">
                  {rec.status}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </Panel>
  );
}
