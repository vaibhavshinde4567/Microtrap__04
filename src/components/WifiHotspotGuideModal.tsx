import { useState } from "react";
import { Check, Code2, Copy, Wifi } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { SAMPLE_ESP32_ARDUINO_SKETCH } from "@/lib/microtrap-logic";

export function WifiHotspotGuideModal({
  triggerLabel = "Wi-Fi Setup Guide",
}: {
  triggerLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [showSketch, setShowSketch] = useState(false);
  const [copied, setCopied] = useState(false);

  const copySketch = async () => {
    try {
      await navigator.clipboard.writeText(SAMPLE_ESP32_ARDUINO_SKETCH);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-[44px] gap-1.5 sm:min-h-[36px]"
        >
          <Wifi className="h-4 w-4 text-primary" />
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto rounded-3xl p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-bold">
            <Wifi className="h-5 w-5 text-primary" />
            Filter Wi-Fi Hotspot Setup (Once Only)
          </DialogTitle>
          <p className="text-xs text-muted-foreground">
            Your Micro Trap ESP32 unit creates its own temporary Wi-Fi hotspot the first time it
            powers on.
          </p>
        </DialogHeader>

        <div className="space-y-3 pt-1">
          {/* Step 1 */}
          <div className="flex gap-3 rounded-2xl border bg-card p-3.5">
            <svg viewBox="0 0 64 64" className="h-14 w-14 shrink-0" aria-hidden>
              <rect
                x="6"
                y="10"
                width="52"
                height="44"
                rx="10"
                fill="var(--secondary)"
                stroke="var(--primary)"
                strokeWidth="2"
              />
              <circle cx="32" cy="40" r="4" fill="var(--primary)" />
              <path
                d="M22 32a14 14 0 0 1 20 0"
                fill="none"
                stroke="var(--primary)"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <path
                d="M15 24a24 24 0 0 1 34 0"
                fill="none"
                stroke="var(--ocean)"
                strokeWidth="3"
                strokeLinecap="round"
              />
            </svg>
            <div className="text-xs">
              <p className="font-bold text-foreground">1. Power on & join “MicroTrap-Setup”</p>
              <p className="mt-1 text-muted-foreground">
                Plug in the filter controller near your washing machine. On your phone Wi-Fi
                settings, connect to the network named{" "}
                <span className="font-mono font-semibold text-foreground">MicroTrap-Setup</span>.
              </p>
            </div>
          </div>

          {/* Step 2 */}
          <div className="flex gap-3 rounded-2xl border bg-card p-3.5">
            <svg viewBox="0 0 64 64" className="h-14 w-14 shrink-0" aria-hidden>
              <rect
                x="14"
                y="6"
                width="36"
                height="52"
                rx="7"
                fill="var(--secondary)"
                stroke="var(--primary)"
                strokeWidth="2"
              />
              <rect x="19" y="14" width="26" height="10" rx="3" fill="var(--card)" />
              <text
                x="32"
                y="21"
                textAnchor="middle"
                fontSize="6.5"
                fontFamily="monospace"
                fill="var(--foreground)"
              >
                192.168.4.1
              </text>
              <rect x="20" y="30" width="24" height="6" rx="2" fill="var(--border)" />
              <rect x="20" y="40" width="24" height="8" rx="3" fill="var(--primary)" />
            </svg>
            <div className="text-xs">
              <p className="font-bold text-foreground">2. Open 192.168.4.1 & enter home Wi-Fi</p>
              <p className="mt-1 text-muted-foreground">
                Your phone opens the filter setup page automatically (or visit{" "}
                <span className="font-mono font-semibold text-foreground">http://192.168.4.1</span>
                ). Enter your 2.4 GHz home Wi-Fi name and password, then tap Save.
              </p>
            </div>
          </div>

          {/* Step 3 */}
          <div className="flex gap-3 rounded-2xl border bg-card p-3.5">
            <svg viewBox="0 0 64 64" className="h-14 w-14 shrink-0" aria-hidden>
              <circle
                cx="32"
                cy="32"
                r="24"
                fill="var(--accent)"
                stroke="var(--leaf)"
                strokeWidth="2"
              />
              <path
                d="M22 33l7 7 14-16"
                fill="none"
                stroke="var(--leaf)"
                strokeWidth="4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <div className="text-xs">
              <p className="font-bold text-foreground">3. Reconnect phone & watch Live Wash</p>
              <p className="mt-1 text-muted-foreground">
                Switch your phone back to home Wi-Fi or mobile data. Within 15 seconds the filter
                sends its first authenticated packet to Micro Trap and shows{" "}
                <strong className="text-foreground">Filter Online</strong>.
              </p>
            </div>
          </div>

          <div className="border-t pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowSketch((v) => !v)}
                className="min-h-[40px] gap-1.5 text-xs"
              >
                <Code2 className="h-3.5 w-3.5 text-primary" />
                {showSketch ? "Hide ESP32 Firmware Sketch" : "View ESP32 Firmware Sketch"}
              </Button>
              {showSketch && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void copySketch()}
                  className="min-h-[40px] gap-1.5 text-xs"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-leaf" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copied ? "Copied" : "Copy Sketch"}
                </Button>
              )}
            </div>
            {showSketch && (
              <pre className="mt-2 max-h-60 overflow-auto rounded-xl border bg-oled p-3 font-mono text-[11px] leading-relaxed text-oled-text">
                {SAMPLE_ESP32_ARDUINO_SKETCH}
              </pre>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
