import { Activity, Droplets, Gauge, History, Layers, Package, Radio, Waves } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTelemetry } from "@/store/telemetry";
import { Buzzer, Leds, Oled, StateChip } from "@/components/common";
import { Panel, RadialGauge } from "@/components/dashboard/widgets";
import { ControlPanel } from "@/components/dashboard/ControlPanel";
import { Progress } from "@/components/ui/progress";
import { ProvenanceTag } from "./ProvenanceTag";

function MetricChart({
  dataKey,
  color,
  unit,
  threshold,
  domain,
}: {
  dataKey: "flow" | "turbidity" | "pressure";
  color: string;
  unit: string;
  threshold: number;
  domain: [number, number];
}) {
  const { history } = useTelemetry();
  return (
    <div className="h-40">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={history} margin={{ top: 5, right: 8, left: -18, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 10 }}
            interval={10}
            stroke="var(--muted-foreground)"
          />
          <YAxis domain={domain} tick={{ fontSize: 10 }} stroke="var(--muted-foreground)" />
          <Tooltip
            contentStyle={{
              borderRadius: 12,
              border: "1px solid var(--border)",
              backgroundColor: "var(--card)",
              color: "var(--foreground)",
              fontSize: 12,
            }}
            formatter={(v: number) => [`${v} ${unit}`, dataKey]}
          />
          <ReferenceLine y={threshold} stroke="var(--warn)" strokeDasharray="4 4" />
          <Line
            type="monotone"
            dataKey={dataKey}
            stroke={color}
            strokeWidth={2.2}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LiveWashScreen() {
  const { reading, history, analysis, filterOnline } = useTelemetry();

  return (
    <div className="space-y-5">
      <section className="rounded-3xl border bg-card p-5 shadow-soft">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Screen 2 · Real-time sensor stream
            </p>
            <h1 className="mt-1 text-2xl font-bold">Live Wash Monitor</h1>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <StateChip state={reading.state} size="md" />
              <span className="text-xs text-muted-foreground">
                {filterOnline ? "Device online" : "Device offline"}
                {analysis.analyzedAt
                  ? ` · Last sample ${new Date(analysis.analyzedAt).toLocaleTimeString([], { hour12: false })}`
                  : ""}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-muted/60 p-3">
            <Oled />
            <Leds state={reading.state} />
            <Buzzer active={reading.state === "FILTER FULL"} />
          </div>
        </div>
      </section>

      {/* 5 Live metrics cleanly labeled Measured vs Estimated */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-2xl border bg-card p-4 shadow-soft">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Waves className="h-3.5 w-3.5 text-ocean" /> Flow rate
            </span>
            <ProvenanceTag type="Measured" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold">
            {reading.flow.toFixed(2)}{" "}
            <span className="text-xs font-normal text-muted-foreground">L/min</span>
          </p>
        </div>

        <div className="rounded-2xl border bg-card p-4 shadow-soft">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Droplets className="h-3.5 w-3.5 text-teal" /> Turbidity
            </span>
            <ProvenanceTag type="Measured" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold">
            {reading.turbidity.toFixed(0)}{" "}
            <span className="text-xs font-normal text-muted-foreground">NTU</span>
          </p>
        </div>

        <div className="rounded-2xl border bg-card p-4 shadow-soft">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Gauge className="h-3.5 w-3.5 text-warn" /> Pressure
            </span>
            <ProvenanceTag type="Measured" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold">
            {reading.pressure.toFixed(1)}{" "}
            <span className="text-xs font-normal text-muted-foreground">kPa</span>
          </p>
        </div>

        <div className="rounded-2xl border bg-card p-4 shadow-soft">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Layers className="h-3.5 w-3.5 text-critical" /> Filter load
            </span>
            <ProvenanceTag type="Estimated" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold">
            {reading.filterLoad.toFixed(0)}{" "}
            <span className="text-xs font-normal text-muted-foreground">%</span>
          </p>
        </div>

        <div className="col-span-2 rounded-2xl border bg-card p-4 shadow-soft sm:col-span-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Package className="h-3.5 w-3.5 text-primary" /> Chamber
            </span>
            <ProvenanceTag type="Estimated" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold">
            {reading.collectionLevel.toFixed(0)}{" "}
            <span className="text-xs font-normal text-muted-foreground">%</span>
          </p>
          <Progress value={reading.collectionLevel} className="mt-2 h-1.5" />
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="Estimated filter load" icon={<Layers className="h-4 w-4 text-primary" />}>
          <div className="flex flex-col items-center">
            <RadialGauge value={reading.filterLoad} />
            <p className="mt-2 text-center text-[11px] text-muted-foreground">
              Computed from measured flow drop, back-pressure, and turbidity.
            </p>
          </div>
        </Panel>

        <Panel
          title="Sensor waveforms (last 60 packets)"
          icon={<Activity className="h-4 w-4 text-primary" />}
          className="lg:col-span-2"
        >
          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <p className="text-xs font-semibold text-ocean">Flow (L/min) · Measured</p>
              <MetricChart
                dataKey="flow"
                color="var(--ocean)"
                unit="L/min"
                threshold={7.2}
                domain={[0, 13]}
              />
            </div>
            <div>
              <p className="text-xs font-semibold text-teal">Turbidity (NTU) · Measured</p>
              <MetricChart
                dataKey="turbidity"
                color="var(--teal)"
                unit="NTU"
                threshold={170}
                domain={[0, 400]}
              />
            </div>
            <div>
              <p className="text-xs font-semibold text-foreground">Pressure (kPa) · Measured</p>
              <MetricChart
                dataKey="pressure"
                color="var(--warn)"
                unit="kPa"
                threshold={19}
                domain={[0, 42]}
              />
            </div>
          </div>
          {history.length === 0 && (
            <p className="mt-3 text-center text-xs text-muted-foreground">
              Waiting for incoming packets from your ESP32 or enable Demo Mode in the top bar.
            </p>
          )}
        </Panel>
      </div>

      <Panel title="Connection source" icon={<Radio className="h-4 w-4 text-primary" />}>
        <ControlPanel />
      </Panel>
    </div>
  );
}

export function HistoryScreen() {
  const { washes, history, aiState, setActiveScreen } = useTelemetry();

  const chartData = [...washes]
    .slice(0, 12)
    .reverse()
    .map((w, idx) => ({
      name: `#${idx + 1}`,
      loadDelta: w.loadDelta,
      avgFlow: w.avgFlow,
    }));

  const latestAi = aiState.latestCompleted ?? aiState.latestAttempt;

  return (
    <div className="space-y-5">
      <section className="rounded-3xl border bg-card p-5 shadow-soft">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Screen 3 · Wash history & trends
        </p>
        <h1 className="mt-1 text-2xl font-bold">Wash History</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Each completed wash shows measured flow/turbidity/pressure and the estimated load added to
          your filter mesh.
        </p>
        {latestAi && (
          <div className="mt-3 rounded-2xl border bg-muted/30 p-3 text-xs">
            <span className="font-semibold text-foreground">
              Latest AI Prediction ({latestAi.analysisCode}):{" "}
            </span>
            <span className="text-muted-foreground">{latestAi.summary}</span>
            <span className="ml-2 text-[11px] text-muted-foreground">
              ({new Date(latestAi.createdAt).toLocaleString()})
            </span>
          </div>
        )}
      </section>

      <Panel
        title="Historical flow-rate trend (L/min)"
        icon={<Waves className="h-4 w-4 text-primary" />}
      >
        {history.length === 0 ? (
          <div className="grid h-36 place-items-center rounded-xl border border-dashed p-4 text-center text-xs text-muted-foreground">
            No flow-rate readings recorded yet. Historical flow trends appear here automatically as
            readings are stored.
          </div>
        ) : (
          <div className="h-44">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={history} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={10} />
                <YAxis domain={[0, 14]} tick={{ fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: 12,
                    border: "1px solid var(--border)",
                    backgroundColor: "var(--card)",
                    color: "var(--foreground)",
                    fontSize: 12,
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="flow"
                  name="Flow Rate (L/min)"
                  stroke="var(--ocean)"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </Panel>

      <Panel title="Load added per wash trend" icon={<History className="h-4 w-4 text-primary" />}>
        {chartData.length === 0 ? (
          <div className="grid h-44 place-items-center rounded-xl border border-dashed p-4 text-center text-xs text-muted-foreground">
            No completed washes logged yet. Once your ESP32 reports a wash cycle or Demo Mode is
            active, trends appear here.
          </div>
        ) : (
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: 12,
                    border: "1px solid var(--border)",
                    backgroundColor: "var(--card)",
                    color: "var(--foreground)",
                    fontSize: 12,
                  }}
                />
                <Bar
                  dataKey="loadDelta"
                  name="Load added (% Estimated)"
                  fill="var(--teal)"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Panel>

      <div className="space-y-3">
        {washes.length === 0 ? (
          <div className="rounded-2xl border bg-card p-6 text-center text-sm text-muted-foreground">
            No wash cycles recorded yet.
          </div>
        ) : (
          washes.map((w) => {
            const mins = Math.max(1, Math.round(w.durationSec / 60));
            return (
              <div key={w.id} className="rounded-2xl border bg-card p-4 shadow-soft">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-foreground">
                      {new Date(w.startedAt).toLocaleString([], {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}{" "}
                      · {mins} min
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Unit <span className="font-mono">{w.deviceId}</span>
                      {w.fabricType
                        ? ` · ${w.fabricType} (${w.cycleType}, ${w.waterTemp})`
                        : " · Untagged load"}
                    </p>
                  </div>
                  {!w.fabricType && (
                    <button
                      type="button"
                      onClick={() => setActiveScreen("coach")}
                      className="min-h-[36px] text-xs font-semibold text-primary hover:underline"
                    >
                      Tag in Wash Coach →
                    </button>
                  )}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-3 border-t pt-3 text-xs sm:grid-cols-4">
                  <div>
                    <p className="text-muted-foreground">Avg flow</p>
                    <p className="font-mono font-bold text-foreground">
                      {w.avgFlow.toFixed(1)} L/min
                    </p>
                    <ProvenanceTag type="Measured" />
                  </div>
                  <div>
                    <p className="text-muted-foreground">Avg turbidity</p>
                    <p className="font-mono font-bold text-foreground">
                      {w.avgTurbidity.toFixed(0)} NTU
                    </p>
                    <ProvenanceTag type="Measured" />
                  </div>
                  <div>
                    <p className="text-muted-foreground">Peak pressure</p>
                    <p className="font-mono font-bold text-foreground">
                      {w.maxPressure.toFixed(1)} kPa
                    </p>
                    <ProvenanceTag type="Measured" />
                  </div>
                  <div>
                    <p className="text-muted-foreground">Filter load added</p>
                    <p className="font-mono font-bold text-foreground">
                      +{w.loadDelta.toFixed(1)}%
                    </p>
                    <ProvenanceTag type="Estimated" />
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
