import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, RefreshCw, Sparkles } from "lucide-react";
import { authFetch } from "@/lib/firebase";
import { Button } from "@/components/ui/button";

export interface StoredAiAnalysis {
  id: number;
  analysisCode: string;
  scope: string;
  status: "completed" | "insufficient_data" | "failed" | string;
  modelName: string;
  modelVersion: string;
  observations: string[];
  recommendations: string[];
  predictions: string[];
  summary: string | null;
  dataQualityNotes: string | null;
  errorMessage: string | null;
  createdAt: string;
}

interface AiAnalyzeResponse {
  scope?: string;
  modelName?: string;
  geminiConfigured?: boolean;
  insufficientDataMessage?: string;
  analyses?: StoredAiAnalysis[];
  latestCompleted?: StoredAiAnalysis | null;
  latestAttempt?: StoredAiAnalysis | null;
  analysis?: StoredAiAnalysis;
  error?: string;
}

export function AiInsightsPanel({
  scope,
  filterDbId,
  title,
  subtitle,
}: {
  scope: "user" | "manufacturer" | "government";
  filterDbId?: number | null;
  title?: string;
  subtitle?: string;
}) {
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [modelName, setModelName] = useState<string>("gemini-4-hydrogen");
  const [latestAttempt, setLatestAttempt] = useState<StoredAiAnalysis | null>(null);
  const [latestCompleted, setLatestCompleted] = useState<StoredAiAnalysis | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch(`/api/ai/analyze?scope=${scope}`, { cache: "no-store" });
      const data = (await res.json()) as AiAnalyzeResponse;
      if (typeof data.geminiConfigured === "boolean") {
        setGeminiConfigured(data.geminiConfigured);
      }
      if (data.modelName) setModelName(data.modelName);
      if (data.latestAttempt !== undefined) setLatestAttempt(data.latestAttempt ?? null);
      if (data.latestCompleted !== undefined) setLatestCompleted(data.latestCompleted ?? null);
      if (!res.ok && data.error) {
        setErrorBanner(data.error);
      } else {
        setErrorBanner(null);
      }
    } catch {
      setErrorBanner("Unable to reach AI analysis endpoint.");
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const triggerAnalysis = async () => {
    setRunning(true);
    setErrorBanner(null);
    try {
      const res = await authFetch("/api/ai/analyze", {
        method: "POST",
        body: JSON.stringify({
          scope,
          ...(scope === "user" && filterDbId ? { filterDbId } : {}),
        }),
      });
      const data = (await res.json()) as AiAnalyzeResponse;
      if (data.analysis) setLatestAttempt(data.analysis);
      if (data.latestCompleted !== undefined) setLatestCompleted(data.latestCompleted ?? null);
      if (!res.ok) {
        setErrorBanner(data.error ?? "Gemini AI analysis failed.");
      }
    } catch {
      setErrorBanner("Network error running AI analysis.");
    } finally {
      setRunning(false);
    }
  };

  const heading =
    title ??
    (scope === "manufacturer"
      ? "AI Fleet & Product Reliability Analysis"
      : scope === "government"
        ? "AI Environmental Policy & Recovery Analysis"
        : "AI Filter Health & Predictive Analysis");

  const desc =
    subtitle ??
    (scope === "manufacturer"
      ? "Analyzes fleet telemetry, maintenance cycles, and batch verification records without exposing personal user identities."
      : scope === "government"
        ? "Analyzes non-PII regional recovery totals, cleaning PDFs, and opted-in manufacturer batches."
        : "Analyzes your real YF-S201 flow readings and cleaning logs via Gemini. Never fabricates missing readings.");

  const displayedAnalysis =
    latestCompleted ?? (latestAttempt?.status === "completed" ? latestAttempt : null);

  return (
    <section className="rounded-3xl border bg-card p-5 shadow-soft space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
              <Sparkles className="h-4 w-4 text-primary" />
              {heading}
            </h2>
            <span className="rounded-md border bg-muted/50 px-2 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
              {modelName}
            </span>
            {geminiConfigured === false && (
              <span className="rounded-md border border-warn/40 bg-warn/10 px-2 py-0.5 text-[10px] font-semibold text-warn">
                GEMINI_API_KEY Pending
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{desc}</p>
        </div>

        <Button
          type="button"
          size="sm"
          disabled={running || loading}
          onClick={() => void triggerAnalysis()}
          className="min-h-[40px] shrink-0 gap-1.5"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${running ? "animate-spin" : ""}`} />
          {running ? "Analyzing..." : "Run AI Analysis"}
        </Button>
      </div>

      {errorBanner && (
        <div className="flex items-start gap-2 rounded-2xl border border-critical/40 bg-critical/10 p-3 text-xs text-critical">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Live Gemini analysis unavailable</p>
            <p className="mt-0.5 opacity-90">{errorBanner}</p>
          </div>
        </div>
      )}

      {latestAttempt?.status === "insufficient_data" && (
        <div className="rounded-2xl border border-dashed bg-muted/30 p-4 text-xs space-y-1">
          <p className="font-semibold text-foreground">{latestAttempt.summary}</p>
          {latestAttempt.dataQualityNotes && (
            <p className="text-muted-foreground">{latestAttempt.dataQualityNotes}</p>
          )}
        </div>
      )}

      {!latestAttempt && !loading && (
        <div className="rounded-2xl border border-dashed bg-muted/20 p-4 text-xs text-muted-foreground">
          No AI analysis stored yet for this portal. Click &ldquo;Run AI Analysis&rdquo; to evaluate
          your real sensor readings and cleaning history.
        </div>
      )}

      {displayedAnalysis && (
        <div className="space-y-3 rounded-2xl border bg-muted/25 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 text-[11px] text-muted-foreground">
            <span className="font-mono font-semibold text-foreground">
              {displayedAnalysis.analysisCode} · {displayedAnalysis.modelName} (
              {displayedAnalysis.modelVersion})
            </span>
            <span>{new Date(displayedAnalysis.createdAt).toLocaleString()}</span>
          </div>

          {displayedAnalysis.summary && (
            <p className="text-sm font-medium text-foreground">{displayedAnalysis.summary}</p>
          )}

          {displayedAnalysis.observations.length > 0 && (
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Observations
              </p>
              <ul className="list-disc space-y-1 pl-4 text-xs text-foreground">
                {displayedAnalysis.observations.map((obs, idx) => (
                  <li key={idx}>{obs}</li>
                ))}
              </ul>
            </div>
          )}

          {displayedAnalysis.recommendations.length > 0 && (
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Recommendations
              </p>
              <ul className="list-disc space-y-1 pl-4 text-xs text-foreground">
                {displayedAnalysis.recommendations.map((rec, idx) => (
                  <li key={idx}>{rec}</li>
                ))}
              </ul>
            </div>
          )}

          {displayedAnalysis.predictions.length > 0 && (
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Predictive Maintenance Insights
              </p>
              <ul className="list-disc space-y-1 pl-4 text-xs text-foreground">
                {displayedAnalysis.predictions.map((pred, idx) => (
                  <li key={idx}>{pred}</li>
                ))}
              </ul>
            </div>
          )}

          {displayedAnalysis.dataQualityNotes && (
            <p className="border-t pt-2 text-[11px] text-muted-foreground">
              Data basis: {displayedAnalysis.dataQualityNotes}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
