import { useState, useEffect } from "react";
import { Award, Flame, Sparkles, ShieldCheck } from "lucide-react";
import { Panel } from "./widgets";
import { useTelemetry } from "@/store/telemetry";
import { authFetch } from "@/lib/firebase";

export function EcoRewards() {
  const { user } = useTelemetry();
  const [rewards, setRewards] = useState({
    points: 0,
    maintenanceStreak: 0,
    badges: [] as string[],
  });

  useEffect(() => {
    if (!user) {
      setRewards({ points: 0, maintenanceStreak: 0, badges: [] });
      return;
    }
    let alive = true;
    authFetch("/api/rewards")
      .then((res) => res.json())
      .then((data) => {
        if (!alive) return;
        if (data.rewards) setRewards(data.rewards);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [user]);

  return (
    <Panel
      title="Eco Rewards & Sustainability Milestones"
      icon={<Award className="h-4 w-4 text-brand" />}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border bg-card p-4 shadow-soft flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase text-muted-foreground">
              Eco Points Earned
            </p>
            <p className="mt-2 font-display text-3xl font-bold text-brand">{rewards.points}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              +25 points per verified cleaning
            </p>
          </div>
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-brand/10 text-brand">
            <Sparkles className="h-7 w-7" />
          </div>
        </div>

        <div className="rounded-2xl border bg-card p-4 shadow-soft flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase text-muted-foreground">
              Maintenance Streak
            </p>
            <p className="mt-2 font-display text-3xl font-bold text-warn">
              {rewards.maintenanceStreak} <span className="text-sm font-normal">weeks</span>
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Consistent on-time cleaning cycles
            </p>
          </div>
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-warn/10 text-warn">
            <Flame className="h-7 w-7" />
          </div>
        </div>
      </div>

      <div className="mt-5">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
          Unlocked Sustainability Badges
        </p>
        <div className="flex flex-wrap gap-2">
          {rewards.badges.map((b) => (
            <span
              key={b}
              className="inline-flex items-center gap-1.5 rounded-full border border-brand/40 bg-brand/10 px-3 py-1.5 text-xs font-semibold text-brand"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {b}
            </span>
          ))}
        </div>
      </div>
    </Panel>
  );
}
