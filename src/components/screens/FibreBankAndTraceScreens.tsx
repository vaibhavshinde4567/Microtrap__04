import { useState, type FormEvent } from "react";
import {
  CheckCircle2,
  GitBranch,
  Layers,
  MapPin,
  PackageCheck,
  QrCode,
  Scale,
  Sparkles,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "@/components/ui/button";
import { useTelemetry } from "@/store/telemetry";
import { ProvenanceTag } from "./ProvenanceTag";

const TRACE_STAGES = [
  { id: "collected", label: "Collected", desc: "Dried & logged by household/hostel" },
  { id: "received", label: "Received", desc: "Weighed on partner scale (points unlocked)" },
  { id: "batched", label: "Batched", desc: "Grouped into material recovery batch" },
  { id: "tile_made", label: "Made into a tile", desc: "Pressed into composite reuse tile" },
] as const;

function stageIndex(stage: string): number {
  const idx = TRACE_STAGES.findIndex((s) => s.id === stage);
  return idx >= 0 ? idx : 0;
}

export function FibreBankScreen() {
  const {
    user,
    demoMode,
    fibreBank,
    createFibrePouch,
    confirmPartnerPouch,
    advancePouchStage,
    setActiveScreen,
    setAuthModalOpen,
  } = useTelemetry();

  const [weightInput, setWeightInput] = useState("");
  const [collectionPoint, setCollectionPoint] = useState(
    fibreBank.collectionPoints[0] ?? "Koramangala Eco Drop-Off · Bengaluru",
  );
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Partner Desk controls
  const [demoPartnerDesk, setDemoPartnerDesk] = useState(false);
  const [scanCode, setScanCode] = useState("");
  const [partnerGrams, setPartnerGrams] = useState("");
  const [tileRefInput, setTileRefInput] = useState("");
  const [partnerFeedback, setPartnerFeedback] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  const canUsePartnerDesk = user?.role === "partner" || (demoMode && demoPartnerDesk);
  const partnerPouches = user?.role === "partner" ? fibreBank.partnerQueue : fibreBank.pouches;

  const handleCreatePouch = async (e: FormEvent) => {
    e.preventDefault();
    const g = Number.parseFloat(weightInput);
    if (!Number.isFinite(g) || g <= 0 || g > 5000) {
      setFeedback({ ok: false, text: "Enter dried fibre weight in grams between 0.1 and 5000 g." });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const trimmedNotes = notes.trim();
      const res = await createFibrePouch({
        userWeightGrams: g,
        collectionPoint,
        ...(trimmedNotes ? { notes: trimmedNotes } : {}),
      });
      setFeedback({ ok: res.ok, text: res.message });
      if (res.ok) {
        setWeightInput("");
        setNotes("");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmPartner = async (e: FormEvent) => {
    e.preventDefault();
    const g = Number.parseFloat(partnerGrams);
    if (!scanCode.trim() || !Number.isFinite(g) || g <= 0) {
      setPartnerFeedback({
        ok: false,
        text: "Enter the pouch code (e.g., POUCH-902) and measured scale grams (> 0).",
      });
      return;
    }
    setPartnerFeedback(null);
    const cleaned = scanCode.trim();
    const res = await confirmPartnerPouch({
      ...(cleaned.startsWith("pouch_") ? { pouchQrToken: cleaned } : { pouchCode: cleaned }),
      partnerWeightGrams: g,
    });
    setPartnerFeedback({ ok: res.ok, text: res.message });
    if (res.ok) {
      setScanCode("");
      setPartnerGrams("");
    }
  };

  const qrBaseOrigin =
    typeof window !== "undefined" ? window.location.origin : "https://microtrap.app";

  return (
    <div className="space-y-5">
      <section className="rounded-3xl border bg-card p-5 shadow-soft">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Screen 7 · Dried fibre logging & partner scale verification
            </p>
            <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold">
              <PackageCheck className="h-5 w-5 text-primary" />
              Fibre Bank
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Fibre weight never comes from flow sensor estimates — dry your lint mat, weigh it, and
              hand the QR pouch to a Collection Partner to earn points.
            </p>
          </div>
          <div className="rounded-2xl border bg-muted/40 p-4 text-right">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Verified Points
            </p>
            <p className="font-display text-3xl font-bold text-primary">{fibreBank.points}</p>
            <p className="text-[11px] text-muted-foreground">
              Streak: {fibreBank.maintenanceStreak} cycle(s)
            </p>
          </div>
        </div>

        {demoMode && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <p className="text-xs text-muted-foreground">
              Demo Mode tip: test weighing a pouch as a Collection Partner right here.
            </p>
            <Button
              type="button"
              size="sm"
              variant={demoPartnerDesk ? "default" : "outline"}
              className="min-h-[40px]"
              onClick={() => setDemoPartnerDesk((v) => !v)}
            >
              <Scale className="h-4 w-4" />
              {demoPartnerDesk ? "Hide Partner Scale Desk" : "Switch to Partner Scale Desk"}
            </Button>
          </div>
        )}
      </section>

      {!user && !demoMode ? (
        <div className="rounded-2xl border border-dashed bg-card p-6 text-center shadow-soft">
          <p className="text-base font-bold text-foreground">
            Sign in to log pouches & earn points
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Your dried pouches and partner verification records stay private to your account.
          </p>
          <Button
            type="button"
            className="mt-4 min-h-[44px]"
            onClick={() => setAuthModalOpen(true)}
          >
            Sign in / Register
          </Button>
        </div>
      ) : (
        <>
          {/* Create dried fibre pouch */}
          {user?.role !== "partner" && (
            <section className="rounded-2xl border bg-card p-5 shadow-soft">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-foreground">Log Dried Fibre Pouch</h2>
                <ProvenanceTag type="User-entered" extra="Scale weigh-in required" />
              </div>
              <form onSubmit={handleCreatePouch} className="mt-4 grid gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="pouch-grams"
                    className="block text-xs font-semibold text-muted-foreground mb-1"
                  >
                    Dried weight (grams)
                  </label>
                  <input
                    id="pouch-grams"
                    type="number"
                    step="0.1"
                    min="0.1"
                    max="5000"
                    required
                    value={weightInput}
                    onChange={(e) => setWeightInput(e.target.value)}
                    placeholder="e.g. 12.5"
                    className="w-full min-h-[44px] rounded-xl border bg-background px-3 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="pouch-point"
                    className="block text-xs font-semibold text-muted-foreground mb-1"
                  >
                    Drop-off collection point
                  </label>
                  <select
                    id="pouch-point"
                    value={collectionPoint}
                    onChange={(e) => setCollectionPoint(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border bg-background px-3 text-sm"
                  >
                    {fibreBank.collectionPoints.map((pt) => (
                      <option key={pt} value={pt}>
                        {pt}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="pouch-notes"
                    className="block text-xs font-semibold text-muted-foreground mb-1"
                  >
                    Optional notes
                  </label>
                  <input
                    id="pouch-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Air-dried fleece blend"
                    className="w-full min-h-[44px] rounded-xl border bg-background px-3 text-sm"
                  />
                </div>
                <div className="sm:col-span-3 flex flex-wrap items-center gap-3">
                  <Button
                    type="submit"
                    className="min-h-[48px] px-6 font-semibold"
                    disabled={submitting}
                  >
                    <QrCode className="h-4 w-4" />
                    {submitting ? "Generating Pouch QR..." : "Generate Pouch QR"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-[48px]"
                    onClick={() => setActiveScreen("trace")}
                  >
                    <GitBranch className="h-4 w-4" />
                    Trace My Fibre
                  </Button>
                </div>
              </form>
              {feedback && (
                <p
                  className={`mt-3 text-xs font-medium ${feedback.ok ? "text-leaf" : "text-critical"}`}
                >
                  {feedback.text}
                </p>
              )}
            </section>
          )}

          {/* Collection Partner Verification Desk */}
          {canUsePartnerDesk && (
            <section className="rounded-2xl border border-primary/40 bg-card p-5 shadow-soft space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
                    <Scale className="h-4 w-4 text-primary" />
                    Collection Partner Verification Desk
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Enter or scan a user pouch QR code, weigh the dried pouch on your partner scale,
                    and confirm receipt to award contributor points.
                  </p>
                </div>
                <ProvenanceTag type="Measured" extra="Partner calibrated scale" />
              </div>

              <form onSubmit={handleConfirmPartner} className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="partner-pouch-code"
                    className="block text-xs font-semibold text-muted-foreground mb-1"
                  >
                    Pouch code or QR token
                  </label>
                  <input
                    id="partner-pouch-code"
                    type="text"
                    value={scanCode}
                    onChange={(e) => setScanCode(e.target.value)}
                    placeholder="POUCH-902"
                    className="w-full min-h-[44px] rounded-xl border bg-background px-3 font-mono text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="partner-grams"
                    className="block text-xs font-semibold text-muted-foreground mb-1"
                  >
                    Scale weight (g) · Measured
                  </label>
                  <input
                    id="partner-grams"
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={partnerGrams}
                    onChange={(e) => setPartnerGrams(e.target.value)}
                    placeholder="e.g. 9.6"
                    className="w-full min-h-[44px] rounded-xl border bg-background px-3 text-sm"
                  />
                </div>
                <div className="flex items-end">
                  <Button type="submit" className="w-full min-h-[44px] font-semibold">
                    Confirm Receipt & Award Points
                  </Button>
                </div>
              </form>

              {partnerFeedback && (
                <p
                  className={`text-xs font-medium ${partnerFeedback.ok ? "text-leaf" : "text-critical"}`}
                >
                  {partnerFeedback.text}
                </p>
              )}

              <div className="space-y-2 border-t pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Incoming & Active Partner Pouches
                  </p>
                  <input
                    type="text"
                    value={tileRefInput}
                    onChange={(e) => setTileRefInput(e.target.value)}
                    placeholder="Optional Tile ID (e.g. TILE-BLR-22)"
                    aria-label="Optional Tile ID"
                    className="min-h-[36px] rounded-lg border bg-background px-2.5 text-xs"
                  />
                </div>
                {partnerPouches.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-col gap-2 rounded-xl border bg-muted/30 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="font-mono text-sm font-bold text-foreground">
                        {p.pouchCode} ·{" "}
                        <span className="font-sans font-normal text-muted-foreground">
                          {p.collectionPoint}
                        </span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        User-entered: {p.userWeightGrams} g ·{" "}
                        {p.partnerWeightGrams !== null
                          ? `Partner measured: ${p.partnerWeightGrams} g`
                          : "Awaiting partner scale"}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {p.traceStage === "collected" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-h-[36px]"
                          onClick={() => {
                            setScanCode(p.pouchCode);
                            setPartnerGrams(String(p.userWeightGrams));
                          }}
                        >
                          Fill Weigh Form
                        </Button>
                      )}
                      {p.traceStage === "received" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-h-[36px]"
                          onClick={() =>
                            void advancePouchStage({ pouchId: p.id, nextStage: "batched" }).then(
                              (r) => setPartnerFeedback({ ok: r.ok, text: r.message }),
                            )
                          }
                        >
                          <Layers className="h-3.5 w-3.5" />
                          Mark Batched
                        </Button>
                      )}
                      {(p.traceStage === "received" || p.traceStage === "batched") && (
                        <Button
                          type="button"
                          size="sm"
                          className="min-h-[36px]"
                          onClick={() => {
                            const ref = tileRefInput.trim();
                            void advancePouchStage({
                              pouchId: p.id,
                              nextStage: "tile_made",
                              ...(ref ? { tileReference: ref } : {}),
                            }).then((r) => setPartnerFeedback({ ok: r.ok, text: r.message }));
                          }}
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          Mark Tile Made
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* User Pouches & QR Codes */}
          <section className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
              Your Pouches & Drop-Off QR Codes
            </h2>
            {fibreBank.pouches.length === 0 ? (
              <div className="rounded-2xl border bg-card p-6 text-center text-sm text-muted-foreground">
                No dried pouches logged yet. Dry your trapped fibres completely, weigh them, and log
                your first pouch above.
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {fibreBank.pouches.map((p) => {
                  const qrValue = `${qrBaseOrigin}/?pouch=${encodeURIComponent(p.pouchCode)}&pouchToken=${encodeURIComponent(p.pouchQrToken)}`;
                  return (
                    <div
                      key={p.id}
                      className="flex gap-4 rounded-2xl border bg-card p-4 shadow-soft"
                    >
                      <div className="shrink-0 rounded-xl border bg-white p-2">
                        <QRCodeSVG value={qrValue} size={92} level="M" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-sm font-bold text-foreground">
                            {p.pouchCode}
                          </span>
                          <span className="text-xs font-semibold capitalize text-primary">
                            {p.traceStage.replace("_", " ")}
                          </span>
                        </div>
                        <p className="flex items-center gap-1 text-xs text-muted-foreground">
                          <MapPin className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{p.collectionPoint}</span>
                        </p>
                        <div className="pt-1 text-xs">
                          <p className="text-foreground">
                            Logged: <strong>{p.userWeightGrams} g</strong>{" "}
                            <ProvenanceTag type="User-entered" />
                          </p>
                          {p.partnerWeightGrams !== null ? (
                            <p className="text-leaf">
                              Verified: <strong>{p.partnerWeightGrams} g</strong>{" "}
                              <ProvenanceTag type="Measured" /> · +{p.pointsAwarded} pts
                            </p>
                          ) : (
                            <p className="text-muted-foreground">
                              Awaiting drop-off scale confirmation (0 pts until verified)
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

export function TraceScreen() {
  const { fibreBank, setActiveScreen } = useTelemetry();

  return (
    <div className="space-y-5">
      <section className="rounded-3xl border bg-card p-5 shadow-soft">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Screen 8 · Full recovery lifecycle
        </p>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold">
          <GitBranch className="h-5 w-5 text-primary" />
          Trace My Fibre
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Follow each dried pouch from household collection through partner weighing, batching, and
          pressing into composite reuse tiles.
        </p>
      </section>

      {fibreBank.pouches.length === 0 ? (
        <div className="rounded-2xl border bg-card p-8 text-center shadow-soft">
          <p className="text-base font-bold text-foreground">No pouches in your trace ledger yet</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Create your first dried fibre pouch in Fibre Bank to follow its chain of custody.
          </p>
          <Button
            type="button"
            className="mt-4 min-h-[44px]"
            onClick={() => setActiveScreen("fibre_bank")}
          >
            Go to Fibre Bank
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {fibreBank.pouches.map((p) => {
            const currentIdx = stageIndex(p.traceStage);
            return (
              <div key={p.id} className="rounded-2xl border bg-card p-5 shadow-soft space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-mono text-base font-bold text-foreground">{p.pouchCode}</p>
                    <p className="text-xs text-muted-foreground">
                      {p.collectionPoint} · User-entered {p.userWeightGrams} g
                      {p.partnerWeightGrams !== null
                        ? ` · Partner-measured ${p.partnerWeightGrams} g`
                        : ""}
                    </p>
                  </div>
                  {p.tileReference && (
                    <span className="font-mono text-xs font-bold text-leaf">
                      Output: {p.tileReference}
                    </span>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-4">
                  {TRACE_STAGES.map((stage, idx) => {
                    const completed = idx <= currentIdx;
                    const ts =
                      stage.id === "collected"
                        ? p.createdAt
                        : stage.id === "received"
                          ? p.receivedAt
                          : stage.id === "batched"
                            ? p.batchedAt
                            : p.tileMadeAt;

                    return (
                      <div
                        key={stage.id}
                        className={`rounded-xl border p-3 ${
                          completed
                            ? "border-leaf/50 bg-leaf/10"
                            : "border-dashed bg-muted/20 opacity-65"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-foreground">{stage.label}</span>
                          {completed && <CheckCircle2 className="h-4 w-4 text-leaf" />}
                        </div>
                        <p className="mt-1 text-[11px] text-muted-foreground">{stage.desc}</p>
                        <p className="mt-2 font-mono text-[10px] text-muted-foreground">
                          {ts ? new Date(ts).toLocaleDateString() : "Pending"}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
