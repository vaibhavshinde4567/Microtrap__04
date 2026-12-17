import { Cloud, Radio, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTelemetry } from "@/store/telemetry";
import { cn } from "@/lib/utils";

export function ControlPanel() {
  const {
    settings,
    setSettings,
    status,
    lastError,
    refreshNow,
    clearHistory,
    history,
    isFlowOnly,
  } = useTelemetry();

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-muted p-1">
        {(
          [
            { id: "cloudsql", label: "Cloud Sync", icon: Cloud },
            { id: "live", label: "Live ESP8266", icon: Radio },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSettings({ ...settings, mode: id })}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition",
              settings.mode === id
                ? "bg-card text-foreground shadow-soft"
                : "text-muted-foreground",
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={refreshNow}>
          <RefreshCw className="h-4 w-4" />
          Sync now
        </Button>
        <Button variant="secondary" onClick={clearHistory} disabled={history.length === 0}>
          <Trash2 className="h-4 w-4" />
          Clear buffer
        </Button>
      </div>

      <div className="space-y-2 rounded-xl bg-muted/60 p-3 text-xs">
        <p className="font-semibold uppercase tracking-wider text-muted-foreground">
          Real-time stream thresholds
        </p>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Clean flow baseline</span>
          <span className="font-mono font-medium">10.0–12.0 L/min</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Clog warning flow</span>
          <span className="font-mono font-medium">&lt; 7.2 L/min</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">
            {isFlowOnly ? "Sensor hardware mode" : "Turbidity / Pressure alert"}
          </span>
          <span className="font-mono font-medium">
            {isFlowOnly ? "Flow Only (YF-S201)" : "170 NTU · 19 kPa"}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Samples buffered</span>
          <span className="font-mono font-medium">{history.length}</span>
        </div>
      </div>

      {status === "disconnected" && lastError && (
        <p className="rounded-xl border border-warn/50 bg-warn/10 p-3 text-xs text-foreground">
          {lastError}
        </p>
      )}
    </div>
  );
}
