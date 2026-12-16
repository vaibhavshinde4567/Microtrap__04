import { useState } from "react";
import { Check, ChevronDown, Copy, Settings2 } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useTelemetry } from "@/store/telemetry";
import { ARDUINO_SKETCH, EXAMPLE_JSON } from "@/lib/esp32";
import { cn } from "@/lib/utils";

function CopyBlock({ code, label }: { code: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="relative">
      <button
        aria-label={`Copy ${label}`}
        onClick={() => {
          navigator.clipboard?.writeText(code);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }}
        className="absolute right-2 top-2 rounded-md bg-card/90 p-1.5 text-foreground shadow-soft hover:bg-card"
      >
        {done ? <Check className="h-4 w-4 text-leaf" /> : <Copy className="h-4 w-4" />}
      </button>
      <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-oled p-3 pr-10 font-mono text-[11px] leading-relaxed text-oled-text">
        {code}
      </pre>
    </div>
  );
}

export function StatusBadge() {
  const { status } = useTelemetry();
  const map = {
    live: { t: "Live", c: "bg-leaf/15 text-deep border-leaf/40", d: "bg-leaf" },
    cloudsql: { t: "Cloud", c: "bg-leaf/15 text-deep border-leaf/40", d: "bg-leaf" },
    disconnected: {
      t: "Disconnected",
      c: "bg-critical/12 text-critical border-critical/40",
      d: "bg-critical",
    },
  }[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold",
        map.c,
      )}
      aria-label={`Connection ${map.t}`}
    >
      <span className={cn("h-1.5 w-1.5 animate-pulse rounded-full", map.d)} />
      {map.t}
    </span>
  );
}

export function ConnectionSettings() {
  const { settings, setSettings, status, lastError, syncState } = useTelemetry();
  const [draft, setDraft] = useState(settings);
  return (
    <Sheet onOpenChange={(o) => o && setDraft(settings)}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Device connection settings">
          <Settings2 className="h-5 w-5" />
        </Button>
      </SheetTrigger>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Device connection</SheetTitle>
          <SheetDescription>
            Connect to real-time ESP8266/ESP32 flow sensor readings via Cloud Sync or direct device
            polling.
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-5 px-4 pb-8">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-muted p-1">
            {(
              [
                { id: "cloudsql", label: "Cloud Sync" },
                { id: "live", label: "Live ESP32" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                onClick={() => setDraft({ ...draft, mode: m.id })}
                className={cn(
                  "rounded-lg py-2 text-xs font-semibold transition sm:text-sm",
                  draft.mode === m.id
                    ? "bg-card text-foreground shadow-soft"
                    : "text-muted-foreground",
                )}
              >
                {m.label}
              </button>
            ))}
          </div>

          {draft.mode === "cloudsql" && (
            <div className="space-y-1.5 rounded-xl border bg-muted/40 p-3 text-xs text-muted-foreground">
              <p className="font-semibold text-foreground">Supabase Realtime &amp; Cloud Sync</p>
              <p>
                Transport:{" "}
                <strong className="text-foreground">
                  {syncState.realtimeSubscribed
                    ? "Supabase Realtime (Subscribed)"
                    : "30s Fallback Polling"}
                </strong>
              </p>
              {syncState.lastSyncedAt && (
                <p>Last updated: {new Date(syncState.lastSyncedAt).toLocaleTimeString()}</p>
              )}
              <p>
                Flow readings also refresh via <code>/api/flow-readings</code>.
              </p>
            </div>
          )}

          {draft.mode === "live" && (
            <div className="space-y-2">
              <Label htmlFor="url">ESP32 HTTP endpoint</Label>
              <Input
                id="url"
                value={draft.url}
                onChange={(e) => setDraft({ ...draft, url: e.target.value })}
                placeholder="http://192.168.1.50/data"
              />
              <Label htmlFor="ws">WebSocket URL (optional)</Label>
              <Input
                id="ws"
                value={draft.wsUrl}
                onChange={(e) => setDraft({ ...draft, wsUrl: e.target.value })}
                placeholder="ws://192.168.1.50:81"
              />
              <p className="text-xs text-muted-foreground">
                Polled every 1.5 s. Live readings are archived to Cloud Sync while signed in.
              </p>
            </div>
          )}

          <div className="flex items-center justify-between rounded-xl border p-3">
            <span className="text-sm">Status</span>
            <StatusBadge />
          </div>
          {status === "disconnected" && lastError && (
            <p className="text-xs text-critical">{lastError}</p>
          )}
          <Button className="w-full" onClick={() => setSettings(draft)}>
            Save & apply
          </Button>

          <div className="space-y-2">
            <h4 className="text-sm font-semibold">Expected JSON schema</h4>
            <CopyBlock code={EXAMPLE_JSON} label="JSON example" />
          </div>
          <Collapsible>
            <CollapsibleTrigger className="flex w-full items-center justify-between rounded-xl border px-3 py-2 text-sm font-semibold">
              ESP32 setup guide <ChevronDown className="h-4 w-4" />
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-3 space-y-2 text-sm text-muted-foreground">
              <ol className="list-decimal space-y-1 pl-5">
                <li>Install the ESP32 board package in Arduino IDE.</li>
                <li>Paste the sketch, set your Wi-Fi SSID/password, upload.</li>
                <li>
                  Read the IP from Serial Monitor and enter <code>http://IP/data</code> above, or
                  POST real sensor readings to <code>/api/flow-readings</code>.
                </li>
              </ol>
              <CopyBlock code={ARDUINO_SKETCH} label="Arduino sketch" />
            </CollapsibleContent>
          </Collapsible>
        </div>
      </SheetContent>
    </Sheet>
  );
}
