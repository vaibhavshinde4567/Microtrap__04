import { motion } from "framer-motion";
import { Volume2 } from "lucide-react";
import { stateMeta, type FilterState } from "@/lib/esp32";
import { useTelemetry } from "@/store/telemetry";
import { cn } from "@/lib/utils";

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={cn("h-9 w-9", className)} aria-hidden>
      <defs>
        <linearGradient id="lg-drop" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--ocean)" />
          <stop offset="1" stopColor="var(--teal)" />
        </linearGradient>
      </defs>
      <path d="M20 3C14 12 8 18 8 25a12 12 0 0 0 24 0c0-7-6-13-12-22Z" fill="url(#lg-drop)" />
      <path d="M14 27c2-6 7-9 13-9-1 6-5 11-13 9Z" fill="var(--leaf)" />
      <path
        d="M14 27c3-3 6-5 10-7"
        stroke="var(--card)"
        strokeWidth="1.2"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  );
}

export const toneClasses = {
  leaf: "bg-leaf/15 text-deep border-leaf/40",
  warn: "bg-warn/20 text-foreground border-warn/50",
  critical: "bg-critical/15 text-critical border-critical/50",
  ocean: "bg-ocean/15 text-ocean border-ocean/40",
  muted: "bg-muted text-muted-foreground border-border",
} as const;

export const toneDot = {
  leaf: "bg-leaf",
  warn: "bg-warn",
  critical: "bg-critical",
  ocean: "bg-ocean",
  muted: "bg-muted-foreground",
} as const;

export function StateChip({
  state,
  size = "md",
}: {
  state: FilterState;
  size?: "sm" | "md" | "lg";
}) {
  const m = stateMeta[state];
  return (
    <motion.span
      key={state}
      initial={{ scale: 0.9, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      role="status"
      aria-label={`Filter state ${m.label}`}
      className={cn(
        "inline-flex items-center gap-2 rounded-full border font-display font-semibold tracking-wide",
        toneClasses[m.tone],
        size === "lg"
          ? "px-5 py-2 text-lg sm:text-2xl"
          : size === "sm"
            ? "px-2.5 py-0.5 text-xs"
            : "px-3.5 py-1 text-sm",
        state === "FILTER FULL" && "animate-pulse",
      )}
    >
      <span className={cn("relative flex rounded-full", size === "lg" ? "h-3 w-3" : "h-2 w-2")}>
        <span
          className={cn("absolute inset-0 animate-ping rounded-full opacity-60", toneDot[m.tone])}
        />
        <span className={cn("relative inline-flex h-full w-full rounded-full", toneDot[m.tone])} />
      </span>
      {m.label}
    </motion.span>
  );
}

export function Leds({ state }: { state: FilterState }) {
  const led = stateMeta[state].led;
  const items = [
    { k: "green", on: led === "green", c: "bg-leaf" },
    { k: "yellow", on: led === "yellow", c: "bg-warn" },
    { k: "red", on: led === "red", c: "bg-critical" },
  ];
  return (
    <div className="flex items-center gap-2" aria-label={`LED ${led}`}>
      {items.map((i) => (
        <span
          key={i.k}
          title={`${i.k} LED`}
          className={cn(
            "h-4 w-4 rounded-full border border-foreground/10 transition-all",
            i.on ? `${i.c} shadow-glow scale-110` : "bg-muted",
          )}
        />
      ))}
    </div>
  );
}

export function Oled() {
  const { reading, isFlowOnly } = useTelemetry();
  return (
    <div
      className="min-w-[150px] rounded-md border-2 border-foreground/20 bg-oled px-3 py-2 font-mono text-[11px] leading-tight text-oled-text shadow-inner"
      aria-label="OLED display"
    >
      <div>FLOW {reading.flow.toFixed(1)} L/m</div>
      <div>
        {isFlowOnly
          ? `LOAD ${reading.filterLoad.toFixed(0)}% CH ${reading.collectionLevel.toFixed(0)}%`
          : `TURB ${reading.turbidity.toFixed(0)} NTU`}
      </div>
      <div className="font-bold">{stateMeta[reading.state].oled}</div>
    </div>
  );
}

export function Buzzer({ active }: { active: boolean }) {
  return (
    <div
      className="flex items-center gap-1.5 text-xs text-muted-foreground"
      aria-label={active ? "Buzzer sounding" : "Buzzer off"}
    >
      <span
        className={cn(
          "grid h-8 w-8 place-items-center rounded-full border",
          active ? "animate-buzz border-critical bg-critical/15 text-critical" : "bg-muted",
        )}
      >
        <Volume2 className="h-4 w-4" />
      </span>
      Buzzer {active ? "ON" : "off"}
    </div>
  );
}

export function SectionTitle({
  eyebrow,
  title,
  sub,
}: {
  eyebrow?: string;
  title: string;
  sub?: string;
}) {
  return (
    <div className="mb-8 max-w-2xl">
      {eyebrow && (
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-deep">{eyebrow}</p>
      )}
      <h2 className="text-2xl font-bold sm:text-4xl">{title}</h2>
      {sub && <p className="mt-3 text-muted-foreground">{sub}</p>}
    </div>
  );
}
