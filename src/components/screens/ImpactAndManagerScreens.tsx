import { useState } from "react";
import {
  AlertTriangle,
  Award,
  Building2,
  Download,
  Info,
  Plus,
  Share2,
  Trophy,
  Wifi,
  WifiOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { QrFilterManager } from "@/components/QrFilterModal";
import { useTelemetry } from "@/store/telemetry";
import { useAppLocale } from "@/lib/i18n";
import { ProvenanceTag } from "./ProvenanceTag";

export function ImpactScreen() {
  const { user, demoMode, fibreBank, washes, activeFilter, isFlowOnly } = useTelemetry();
  const { t } = useAppLocale();
  const [shareNote, setShareNote] = useState<string | null>(null);

  const washesMonitored = Math.max(fibreBank.impact.washesMonitored, washes.length);
  const verifiedGrams = fibreBank.impact.totalConfirmedGrams;
  const userGrams = fibreBank.impact.totalUserGrams;
  const tilesCount = fibreBank.impact.tilesProducedCount;

  const handleDownloadCardPng = () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 630;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const grad = ctx.createLinearGradient(0, 0, 1200, 630);
    grad.addColorStop(0, "#0b2238");
    grad.addColorStop(1, "#0d7377");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1200, 630);

    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.beginPath();
    ctx.arc(1050, 120, 220, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#5ec4c8";
    ctx.font = "bold 24px sans-serif";
    ctx.fillText("MICRO TRAP · CATCH IT. TRACK IT. REUSE IT.", 64, 86);

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 52px sans-serif";
    ctx.fillText("Recovery Impact Report Card", 64, 152);

    ctx.fillStyle = "#d1eef0";
    ctx.font = "24px sans-serif";
    const owner = demoMode
      ? "Demo Household / Hostel Profile"
      : user?.displayName || user?.email || "Micro Trap Contributor";
    ctx.fillText(`${owner} · Unit ${activeFilter?.filterId ?? "MicroTrap"}`, 64, 198);

    const cards = [
      { label: "Verified Fibre (Measured)", value: `${verifiedGrams.toFixed(1)} g` },
      { label: "Logged Dried (User-entered)", value: `${userGrams.toFixed(1)} g` },
      { label: "Washes Monitored (Measured)", value: `${washesMonitored}` },
      { label: "Reuse Tiles Crafted", value: `${tilesCount}` },
    ];

    cards.forEach((c, idx) => {
      const x = 64 + (idx % 2) * 548;
      const y = 248 + Math.floor(idx / 2) * 145;
      ctx.fillStyle = "rgba(255,255,255,0.1)";
      ctx.fillRect(x, y, 520, 120);
      ctx.fillStyle = "#9bdcdf";
      ctx.font = "bold 20px sans-serif";
      ctx.fillText(c.label, x + 24, y + 40);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 46px sans-serif";
      ctx.fillText(c.value, x + 24, y + 96);
    });

    ctx.fillStyle = "#b8dfe1";
    ctx.font = "18px sans-serif";
    ctx.fillText(
      "Note: Capture efficiency % is not claimed; filter retention has not yet undergone lab testing.",
      64,
      582,
    );

    const url = canvas.toDataURL("image/png");
    const link = document.createElement("a");
    link.href = url;
    link.download = `microtrap-impact-${new Date().toISOString().slice(0, 10)}.png`;
    link.click();
    setShareNote("Downloaded microtrap-impact PNG report card.");
  };

  const handleShareText = async () => {
    const summary = `Micro Trap Impact Report — ${verifiedGrams.toFixed(1)} g partner-verified fibre (${userGrams.toFixed(1)} g dried logged), ${washesMonitored} washes monitored, ${tilesCount} composite tile(s) crafted. Catch it. Track it. Reuse it.`;
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({ title: "Micro Trap Impact Report", text: summary });
        setShareNote("Shared impact summary.");
        return;
      }
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(summary);
        setShareNote("Copied report summary to clipboard.");
        return;
      }
    } catch {
      // fall through
    }
    setShareNote(summary);
  };

  return (
    <div className="space-y-5">
      <section className="rounded-3xl border bg-card p-5 shadow-soft">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Screen 9 · Verified recovery impact & shareable card
        </p>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold">
          <Award className="h-5 w-5 text-primary" />
          My Impact
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Honest summary of your physically weighed microfibres, monitored washes, and composite
          reuse tiles.
        </p>
      </section>

      {/* Visual Shareable Report Card */}
      <section className="rounded-3xl border bg-gradient-to-br from-slate-900 via-teal-950 to-cyan-900 p-6 text-white shadow-soft">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-300">
              Micro Trap Report Card
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold">
              {demoMode
                ? "Demo Household / Hostel"
                : user?.displayName || user?.email || "Household Account"}
            </h2>
            <p className="text-xs text-cyan-100/80">
              Filter {activeFilter?.filterId ?? "Unpaired"} · Catch it. Track it. Reuse it.
            </p>
          </div>
          <span className="font-mono text-xs text-cyan-200">{new Date().toLocaleDateString()}</span>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-2xl bg-white/10 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-cyan-200">
              Partner Verified
            </p>
            <p className="mt-1 font-display text-3xl font-bold">{verifiedGrams.toFixed(1)} g</p>
            <p className="mt-1 text-[11px] text-cyan-100/80">Measured on partner scale</p>
          </div>
          <div className="rounded-2xl bg-white/10 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-cyan-200">
              Dried Logged
            </p>
            <p className="mt-1 font-display text-3xl font-bold">{userGrams.toFixed(1)} g</p>
            <p className="mt-1 text-[11px] text-cyan-100/80">User-entered weight</p>
          </div>
          <div className="rounded-2xl bg-white/10 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-cyan-200">
              Washes Monitored
            </p>
            <p className="mt-1 font-display text-3xl font-bold">{washesMonitored}</p>
            <p className="mt-1 text-[11px] text-cyan-100/80">Measured cycle telemetry</p>
          </div>
          <div className="rounded-2xl bg-white/10 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-cyan-200">
              Tiles Crafted
            </p>
            <p className="mt-1 font-display text-3xl font-bold">{tilesCount}</p>
            <p className="mt-1 text-[11px] text-cyan-100/80">Verified batch records</p>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          <Button
            type="button"
            variant="secondary"
            className="min-h-[44px] gap-2 font-semibold"
            onClick={handleDownloadCardPng}
          >
            <Download className="h-4 w-4" />
            Download Report Card PNG
          </Button>
          <Button
            type="button"
            variant="outline"
            className="min-h-[44px] gap-2 border-white/30 bg-white/10 text-white hover:bg-white/20"
            onClick={() => void handleShareText()}
          >
            <Share2 className="h-4 w-4" />
            Share Report
          </Button>
        </div>
        {shareNote && <p className="mt-3 text-xs text-cyan-100">{shareNote}</p>}
      </section>

      {/* Honest scientific notice — never claim % capture efficiency */}
      <section className="rounded-2xl border bg-card p-4 shadow-soft">
        <div className="flex items-start gap-2.5">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div className="space-y-1 text-xs text-muted-foreground">
            <p className="font-bold text-foreground">Measurement Transparency Notice</p>
            <p>{t("noEfficiencyClaim")}</p>
            <div className="flex flex-wrap gap-4 pt-1">
              <span>
                {isFlowOnly ? "Flow Rate / Scale Weight:" : "Flow / Turbidity / Scale Weight:"}{" "}
                <ProvenanceTag type="Measured" />
              </span>
              <span>
                Mesh Load / Washes Remaining: <ProvenanceTag type="Estimated" />
              </span>
              <span>
                Home Dried Fibre Weight: <ProvenanceTag type="User-entered" />
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

export function ManagerScreen() {
  const { user, demoMode, managerFleet, setActiveFilterDbId, setActiveScreen, setAuthModalOpen } =
    useTelemetry();
  const [filterMode, setFilterMode] = useState<"all" | "attention">("all");
  const [showLeaderboard, setShowLeaderboard] = useState(true);

  const units =
    filterMode === "attention"
      ? managerFleet.filters.filter((f) => f.needsAttention)
      : managerFleet.filters;

  return (
    <div className="space-y-5">
      <section className="rounded-3xl border bg-card p-5 shadow-soft">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Screen 10 · Multi-filter hostel & laundromat fleet
            </p>
            <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold">
              <Building2 className="h-5 w-5 text-primary" />
              Manager Dashboard
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Monitor every filter across your hostel or laundromat blocks, isolate units needing
              cleaning, and toggle the block leaderboard.
            </p>
          </div>
          {user ? (
            <QrFilterManager />
          ) : (
            <Button
              type="button"
              variant="outline"
              className="min-h-[44px] gap-2"
              onClick={() => setAuthModalOpen(true)}
            >
              <Plus className="h-4 w-4" />
              Add / Pair Unit
            </Button>
          )}
        </div>
      </section>

      {!user && !demoMode ? (
        <div className="rounded-2xl border border-dashed bg-card p-6 text-center shadow-soft">
          <p className="text-base font-bold text-foreground">
            Sign in as a Hostel / Laundromat Manager
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Or turn on Demo Mode in the top bar to inspect a 3-unit hostel fleet.
          </p>
          <Button
            type="button"
            className="mt-4 min-h-[44px]"
            onClick={() => setAuthModalOpen(true)}
          >
            Sign in
          </Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-2xl border bg-card p-4 shadow-soft">
              <p className="text-xs text-muted-foreground">Total units</p>
              <p className="mt-1 font-display text-2xl font-bold">
                {managerFleet.summary.totalFilters}
              </p>
              <ProvenanceTag type="Measured" />
            </div>
            <div className="rounded-2xl border bg-card p-4 shadow-soft">
              <p className="text-xs text-muted-foreground">Online right now</p>
              <p className="mt-1 font-display text-2xl font-bold text-leaf">
                {managerFleet.summary.onlineFilters}
              </p>
              <ProvenanceTag type="Measured" />
            </div>
            <div className="rounded-2xl border bg-card p-4 shadow-soft">
              <p className="text-xs text-muted-foreground">Needs attention</p>
              <p className="mt-1 font-display text-2xl font-bold text-warn">
                {managerFleet.summary.needsAttentionCount}
              </p>
              <ProvenanceTag type="Estimated" />
            </div>
            <div className="rounded-2xl border bg-card p-4 shadow-soft">
              <p className="text-xs text-muted-foreground">Open alerts</p>
              <p className="mt-1 font-display text-2xl font-bold text-critical">
                {managerFleet.summary.totalOpenAlerts}
              </p>
              <ProvenanceTag type="Measured" />
            </div>
          </div>

          {/* Filter controls & Leaderboard toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={filterMode === "all" ? "default" : "outline"}
                className="min-h-[40px]"
                onClick={() => setFilterMode("all")}
              >
                All Filters ({managerFleet.filters.length})
              </Button>
              <Button
                type="button"
                size="sm"
                variant={filterMode === "attention" ? "default" : "outline"}
                className="min-h-[40px]"
                onClick={() => setFilterMode("attention")}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                Needs Attention ({managerFleet.summary.needsAttentionCount})
              </Button>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-[40px]"
              onClick={() => setShowLeaderboard((v) => !v)}
            >
              <Trophy className="h-3.5 w-3.5" />
              {showLeaderboard ? "Hide Leaderboard" : "Show Leaderboard"}
            </Button>
          </div>

          <div className="space-y-3">
            {units.length === 0 ? (
              <div className="rounded-2xl border bg-card p-6 text-center text-sm text-muted-foreground">
                No units match the selected filter view.
              </div>
            ) : (
              units.map((unit) => (
                <div
                  key={unit.id}
                  className={`flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-soft sm:flex-row sm:items-center sm:justify-between ${
                    unit.needsAttention ? "border-warn/60" : ""
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-foreground">
                        {unit.filterId}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold ${
                          unit.isOnline ? "text-leaf" : "text-muted-foreground"
                        }`}
                      >
                        {unit.isOnline ? (
                          <Wifi className="h-3.5 w-3.5" />
                        ) : (
                          <WifiOff className="h-3.5 w-3.5" />
                        )}
                        {unit.isOnline ? "Online" : "Offline"}
                      </span>
                      {unit.needsAttention && (
                        <span className="text-xs font-bold text-warn">· Needs attention</span>
                      )}
                    </div>
                    <p className="text-sm text-foreground">{unit.location}</p>
                    <p className="text-xs text-muted-foreground">
                      Flow: {unit.flowRate.toFixed(1)} L/min (Measured) · Mesh load:{" "}
                      {unit.filterLoad.toFixed(0)}% (Estimated) · Open alerts:{" "}
                      {unit.openAlertsCount} · Washes: {unit.washCount}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-h-[40px]"
                      onClick={() => {
                        if (!demoMode) setActiveFilterDbId(unit.id);
                        setActiveScreen("live");
                      }}
                    >
                      Inspect Live
                    </Button>
                    {unit.needsAttention && (
                      <Button
                        type="button"
                        size="sm"
                        className="min-h-[40px]"
                        onClick={() => {
                          if (!demoMode) setActiveFilterDbId(unit.id);
                          setActiveScreen("cleaning");
                        }}
                      >
                        Clean Guide
                      </Button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {showLeaderboard && managerFleet.leaderboard.length > 0 && (
            <section className="rounded-2xl border bg-card p-5 shadow-soft space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
                  <Trophy className="h-4 w-4 text-warn" />
                  Location Recovery Leaderboard (Optional)
                </h2>
                <ProvenanceTag type="Measured" extra="Based on verified records" />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-3">Rank</th>
                      <th className="py-2 pr-3">Location / Block</th>
                      <th className="py-2 pr-3">Units</th>
                      <th className="py-2 pr-3">Washes</th>
                      <th className="py-2">Recovered (g)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {managerFleet.leaderboard.map((row, idx) => (
                      <tr key={row.location} className="border-b last:border-b-0">
                        <td className="py-2.5 pr-3 font-mono font-bold">#{idx + 1}</td>
                        <td className="py-2.5 pr-3 font-medium text-foreground">{row.location}</td>
                        <td className="py-2.5 pr-3 font-mono">{row.units}</td>
                        <td className="py-2.5 pr-3 font-mono">{row.washes}</td>
                        <td className="py-2.5 font-mono font-bold text-primary">
                          {row.recoveredGrams.toFixed(1)} g
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
