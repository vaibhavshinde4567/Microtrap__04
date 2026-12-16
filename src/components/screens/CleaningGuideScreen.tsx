import { useState } from "react";
import { CheckCircle2, PackageCheck, RotateCcw, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTelemetry } from "@/store/telemetry";
import { ChamberCleaningModal } from "@/components/maintenance/ChamberCleaningModal";
import { CleaningReportsPanel } from "@/components/CleaningReportsPanel";

interface CleaningStep {
  number: number;
  title: string;
  detail: string;
  safetyNote: string;
  illustration: "unplug" | "open" | "rinse" | "dry" | "seal";
}

const CLEANING_STEPS: CleaningStep[] = [
  {
    number: 1,
    title: "Pause washer & unplug power",
    detail:
      "Wait until the washing machine drain pump stops completely. Turn off the wall switch and close the inlet valve before touching the filter housing.",
    safetyNote: "Never open the canister while water is actively draining.",
    illustration: "unplug",
  },
  {
    number: 2,
    title: "Release pressure & twist housing open",
    detail:
      "Place a shallow pan beneath the filter cup. Press the top vent button, then turn the clear sump counter-clockwise to slide out the stainless mesh cartridge.",
    safetyNote: "Keep the O-ring gasket clean and seated in its groove.",
    illustration: "open",
  },
  {
    number: 3,
    title: "Rinse mesh over a collection bucket",
    detail:
      "Lift out the trapped lint sheet and rinse the mesh gently inside a dedicated bucket — never flush microfibres straight down the household sink.",
    safetyNote: "Use a soft nylon brush only; avoid sharp blades that tear the mesh.",
    illustration: "rinse",
  },
  {
    number: 4,
    title: "Press water out & air-dry the fibre mat",
    detail:
      "Pour the bucket water through a fine cloth or let fibres settle, press excess moisture out, and air-dry the fibre ball on a small tray for 6–12 hours before weighing.",
    safetyNote: "Only dry fibre should be weighed and sealed in your Fibre Bank pouch.",
    illustration: "dry",
  },
  {
    number: 5,
    title: "Re-seat cartridge, lock & mark cleaned",
    detail:
      "Slide the rinsed mesh cartridge back into the housing, hand-tighten until the alignment marks meet, and tap 'Mark as cleaned' below to reset your maintenance log.",
    safetyNote: "Check for drips during the first 30 seconds of the next wash.",
    illustration: "seal",
  },
];

function StepIllustration({ kind }: { kind: CleaningStep["illustration"] }) {
  return (
    <svg
      viewBox="0 0 120 88"
      className="h-20 w-28 shrink-0 rounded-xl border bg-muted/40 p-1.5"
      aria-hidden="true"
    >
      {kind === "unplug" && (
        <>
          <rect
            x="18"
            y="22"
            width="32"
            height="44"
            rx="6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            className="text-foreground"
          />
          <circle
            cx="34"
            cy="38"
            r="5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            className="text-primary"
          />
          <path
            d="M50 44 H74 M74 34 V54 M74 38 H86 M74 50 H86"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            className="text-ocean"
          />
          <line
            x1="60"
            y1="22"
            x2="96"
            y2="66"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            className="text-critical"
          />
        </>
      )}
      {kind === "open" && (
        <>
          <rect
            x="38"
            y="16"
            width="44"
            height="14"
            rx="4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            className="text-foreground"
          />
          <path
            d="M44 32 H76 V64 A8 8 0 0 1 68 72 H52 A8 8 0 0 1 44 64 Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            className="text-primary"
          />
          <path
            d="M26 52 C26 64 40 72 60 72"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeDasharray="4 3"
            className="text-warn"
          />
          <polygon points="58,67 66,72 58,77" fill="currentColor" className="text-warn" />
        </>
      )}
      {kind === "rinse" && (
        <>
          <path
            d="M28 42 L36 74 H84 L92 42 Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            className="text-ocean"
          />
          <path
            d="M35 58 Q60 52 85 58"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="text-ocean"
          />
          <rect
            x="46"
            y="16"
            width="28"
            height="28"
            rx="4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            className="text-foreground"
          />
          <line
            x1="52"
            y1="22"
            x2="52"
            y2="38"
            stroke="currentColor"
            strokeWidth="1.5"
            className="text-muted-foreground"
          />
          <line
            x1="60"
            y1="22"
            x2="60"
            y2="38"
            stroke="currentColor"
            strokeWidth="1.5"
            className="text-muted-foreground"
          />
          <line
            x1="68"
            y1="22"
            x2="68"
            y2="38"
            stroke="currentColor"
            strokeWidth="1.5"
            className="text-muted-foreground"
          />
        </>
      )}
      {kind === "dry" && (
        <>
          <rect
            x="20"
            y="56"
            width="80"
            height="12"
            rx="4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            className="text-foreground"
          />
          <ellipse
            cx="60"
            cy="48"
            rx="20"
            ry="9"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            className="text-leaf"
          />
          <path
            d="M44 20 Q48 28 44 35 M60 16 Q64 25 60 32 M76 20 Q80 28 76 35"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            className="text-warn"
          />
        </>
      )}
      {kind === "seal" && (
        <>
          <rect
            x="38"
            y="18"
            width="44"
            height="52"
            rx="8"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            className="text-primary"
          />
          <circle
            cx="60"
            cy="44"
            r="14"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            className="text-leaf"
          />
          <path
            d="M53 44 L58 49 L68 38"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-leaf"
          />
        </>
      )}
    </svg>
  );
}

export function CleaningGuideScreen() {
  const {
    user,
    activeFilter,
    maintenance,
    markFilterCleaned,
    confirmChamberCleaning,
    setActiveScreen,
  } = useTelemetry();
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [cleanedDone, setCleanedDone] = useState(false);
  const [chamberModalOpen, setChamberModalOpen] = useState(false);

  const completedCount = Object.values(checked).filter(Boolean).length;
  const activeMaint =
    maintenance.filters.find((f) => f.filterDbId === activeFilter?.id) ??
    maintenance.filters[0] ??
    null;

  const handleMarkCleaned = async () => {
    setSaving(true);
    try {
      const ok = await markFilterCleaned(0, notes.trim() || undefined);
      if (ok) {
        setCleanedDone(true);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <section className="rounded-3xl border bg-card p-5 shadow-soft">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Screen 6 · Illustrated safe maintenance
        </p>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold">
          <Wrench className="h-5 w-5 text-primary" />
          Cleaning Guide
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Follow these 5 illustrated steps to rinse {activeFilter?.filterId ?? "your filter"} safely
          without sending trapped microfibres back into wastewater.
        </p>
      </section>

      <div className="space-y-3">
        {CLEANING_STEPS.map((step) => {
          const isChecked = Boolean(checked[step.number]);
          return (
            <div
              key={step.number}
              className={`flex flex-col gap-4 rounded-2xl border bg-card p-4 shadow-soft sm:flex-row sm:items-center ${
                isChecked ? "border-leaf/50" : ""
              }`}
            >
              <StepIllustration kind={step.illustration} />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-primary">
                    Step {step.number} of 5
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setChecked((prev) => ({ ...prev, [step.number]: !prev[step.number] }))
                    }
                    className={`min-h-[36px] rounded-xl border px-3 text-xs font-semibold transition ${
                      isChecked
                        ? "border-leaf/50 bg-leaf/15 text-leaf"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {isChecked ? "Step Done" : "Check Step"}
                  </button>
                </div>
                <h2 className="text-base font-bold text-foreground">{step.title}</h2>
                <p className="text-sm text-muted-foreground">{step.detail}</p>
                <p className="text-xs font-medium text-warn">Safety: {step.safetyNote}</p>
              </div>
            </div>
          );
        })}
      </div>

      <section className="rounded-2xl border bg-card p-5 shadow-soft space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-foreground">Confirm Filter Cleaned</h2>
            <p className="text-xs text-muted-foreground">
              Checked {completedCount} of 5 steps. Marks a filter mesh cleaning cycle (+1)
              {activeMaint
                ? ` · ${activeMaint.cyclesSinceChamberCleaning}/${activeMaint.chamberCleaningThreshold} cycles since last chamber emptying`
                : ""}
              .
            </p>
          </div>
          {cleanedDone && (
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-leaf">
              <CheckCircle2 className="h-4 w-4" />
              Filter cycle recorded
            </span>
          )}
        </div>

        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional note (e.g., O-ring inspected, tray drying)..."
          aria-label="Cleaning maintenance note"
          className="w-full min-h-[44px] rounded-xl border bg-background px-3 text-sm"
        />

        <div className="flex flex-wrap gap-3">
          <Button
            type="button"
            size="lg"
            className="min-h-[48px] gap-2 rounded-xl px-6 font-semibold"
            disabled={saving}
            onClick={() => void handleMarkCleaned()}
          >
            <CheckCircle2 className="h-4 w-4" />
            {saving ? "Recording..." : "Mark filter as cleaned"}
          </Button>
          {activeMaint && (
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="min-h-[48px] gap-2 rounded-xl font-semibold"
              onClick={() => setChamberModalOpen(true)}
            >
              <CheckCircle2 className="h-4 w-4 text-primary" />
              I&apos;ve cleaned the chamber
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="min-h-[48px] gap-2 rounded-xl"
            onClick={() => setActiveScreen("fibre_bank")}
          >
            <PackageCheck className="h-4 w-4" />
            Log dried fibre in Fibre Bank
          </Button>
          {cleanedDone && (
            <Button
              type="button"
              variant="ghost"
              size="lg"
              className="min-h-[48px] gap-2 rounded-xl"
              onClick={() => {
                setChecked({});
                setNotes("");
                setCleanedDone(false);
              }}
            >
              <RotateCcw className="h-4 w-4" />
              Reset checklist
            </Button>
          )}
        </div>
      </section>

      {user && <CleaningReportsPanel refreshKey={cleanedDone ? 1 : 0} showIntegrationStatus />}

      {activeMaint && (
        <ChamberCleaningModal
          open={chamberModalOpen}
          filterDbId={activeMaint.filterDbId}
          filterCode={activeMaint.filterId}
          cyclesSinceChamberCleaning={activeMaint.cyclesSinceChamberCleaning}
          onClose={() => setChamberModalOpen(false)}
          onConfirm={confirmChamberCleaning}
        />
      )}
    </div>
  );
}
