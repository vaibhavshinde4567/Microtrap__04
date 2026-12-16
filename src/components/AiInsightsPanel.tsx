import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, RefreshCw, Sparkles } from "lucide-react";
import { authFetch } from "@/lib/firebase";
import { Button } from "@/components/ui/button";
import { useTelemetry } from "@/store/telemetry";

export interface StoredAiAnalysis {
  id: number;
  analysisCode: string;
  scope: string;
  status: "completed" | "insufficient_data" | "failed" | string;
  modelName: string;
  modelVersion: string;
  filterHealthStatus?: string | null;
  cloggingCondition?: string | null;
  flowRateDelta?: number | null;
  confidenceScore?: number | null;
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

function formatStatusLabel(value?: string | null): string {
  if (!value) return "Unavailable";
  return value.replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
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
  const { aiState, syncState } = useTelemetry();
  const useSharedUserSync = scope === "user";

  const [localLoading, setLocalLoading] = useState(false);
  const [localRunning, setLocalRunning] = useState(false);
  const [localGeminiConfigured, setLocalGeminiConfigured] = useState<boolean | null>(null);
  const [localModelName, setLocalModelName] = useState<string>("gemini-4-hydrogen");
  const [localLatestAttempt, setLocalLatestAttempt] = useState<StoredAiAnalysis | null>(null);
  const [localLatestCompleted, setLocalLatestCompleted] = useState<StoredAiAnalysis | null>(null);
  const [localAnalyses, setLocalAnalyses] = useState<StoredAiAnalysis[]>([]);
  const [localErrorBanner, setLocalErrorBanner] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    if (useSharedUserSync) {
      await aiState.refresh();
      return;
    }
    setLocalLoading(true);
    try {
      const res = await authFetch(`/api/ai/analyze?scope=${scope}`, { cache: "no-store" });
      const data = (await res.json()) as AiAnalyzeResponse;
      if (typeof data.geminiConfigured === "boolean") {
        setLocalGeminiConfigured(data.geminiConfigured);
      }
      if (data.modelName) setLocalModelName(data.modelName);
      if (Array.isArray(data.analyses)) setLocalAnalyses(data.analyses);
      if (data.latestAttempt !== undefined) setLocalLatestAttempt(data.latestAttempt ?? null);
      if (data.latestCompleted !== undefined) setLocalLatestCompleted(data.latestCompleted ?? null);
      if (!res.ok && data.error) {
        setLocalErrorBanner(data.error);
      } else {
        setLocalErrorBanner(null);
      }
    } catch {
      setLocalErrorBanner("Unable to reach AI analysis endpoint.");
    } finally {
      setLocalLoading(false);
    }
  }, [useSharedUserSync, scope, aiState]);

  useEffect(() => {
    if (!useSharedUserSync) {
      void loadHistory();
    }
  }, [useSharedUserSync, loadHistory, syncState.lastSyncedAt]);

  const triggerAnalysis = async () => {
    if (useSharedUserSync) {
      await aiState.runNow();
      return;
    }
    setLocalRunning(true);
    setLocalErrorBanner(null);
    try {
      const res = await authFetch("/api/ai/analyze", {
        method: "POST",
        body: JSON.stringify({
          scope,
          ...(scope === "user" && filterDbId ? { filterDbId } : {}),
        }),
      });
      const data = (await res.json()) as AiAnalyzeResponse;
      if (data.analysis) setLocalLatestAttempt(data.analysis);
      if (data.latestCompleted !== undefined) setLocalLatestCompleted(data.latestCompleted ?? null);
      if (Array.isArray(data.analyses)) setLocalAnalyses(data.analyses);
      if (!res.ok) {
        setLocalErrorBanner(data.error ?? "Gemini AI analysis failed.");
      }
    } catch {
      setLocalErrorBanner("Network error running AI analysis.");
    } finally {
      setLocalRunning(false);
    }
  };

  const loading = useSharedUserSync ? aiState.loading : localLoading;
  const running = useSharedUserSync ? aiState.running : localRunning;
  const geminiConfigured = useSharedUserSync ? aiState.geminiConfigured : localGeminiConfigured;
  const modelName = useSharedUserSync ? aiState.modelName : localModelName;
  const latestAttempt = useSharedUserSync ? aiState.latestAttempt : localLatestAttempt;
  const latestCompleted = useSharedUserSync ? aiState.latestCompleted : localLatestCompleted;
  const analyses = useSharedUserSync ? aiState.analyses : localAnalyses;
  const errorBanner = useSharedUserSync ? aiState.error : localErrorBanner;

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
        : "Automatically displays stored Gemini clogging predictions from Supabase & n8n, plus on-demand analysis of real YF-S201 readings.");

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
          No AI analysis stored yet for this portal. Background n8n predictions or manual &ldquo;Run
          AI Analysis&rdquo; results appear here automatically.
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

          {(displayedAnalysis.filterHealthStatus ||
            displayedAnalysis.cloggingCondition ||
            displayedAnalysis.flowRateDelta !== undefined ||
            typeof displayedAnalysis.confidenceScore === "number") && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-[11px]">
              {displayedAnalysis.filterHealthStatus && (
                <div className="rounded-xl border bg-card/70 px-2.5 py-2">
                  <p className="text-muted-foreground">Filter Health</p>
                  <p className="font-semibold text-foreground">
                    {formatStatusLabel(displayedAnalysis.filterHealthStatus)}
                  </p>
                </div>
              )}
              {displayedAnalysis.cloggingCondition && (
                <div className="rounded-xl border bg-card/70 px-2.5 py-2">
                  <p className="text-muted-foreground">Clogging Condition</p>
                  <p className="font-semibold text-foreground">
                    {formatStatusLabel(displayedAnalysis.cloggingCondition)}
                  </p>
                </div>
              )}
              {typeof displayedAnalysis.flowRateDelta === "number" && (
                <div className="rounded-xl border bg-card/70 px-2.5 py-2">
                  <p className="text-muted-foreground">Flow-Rate Delta</p>
                  <p className="font-mono font-semibold text-foreground">
                    {displayedAnalysis.flowRateDelta > 0 ? "+" : ""}
                    {displayedAnalysis.flowRateDelta.toFixed(2)} L/min
                  </p>
                </div>
              )}
              {typeof displayedAnalysis.confidenceScore === "number" && (
                <div className="rounded-xl border bg-card/70 px-2.5 py-2">
                  <p className="text-muted-foreground">Confidence</p>
                  <p className="font-mono font-semibold text-foreground">
                    {displayedAnalysis.confidenceScore.toFixed(0)}%
                  </p>
                </div>
              )}
            </div>
          )}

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

      {analyses.length > 1 && (
        <div className="space-y-1.5 border-t pt-3">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Recent Analysis History ({analyses.length})
          </p>
          <div className="space-y-1.5 max-h-36 overflow-y-auto">
            {analyses.slice(0, 5).map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-background/50 px-3 py-1.5 text-[11px]"
              >
                <span className="font-mono font-semibold text-foreground">
                  {item.analysisCode} · {formatStatusLabel(item.status)}
                </span>
                <span className="text-muted-foreground">
                  {item.filterHealthStatus
                    ? `${formatStatusLabel(item.filterHealthStatus)} · `
                    : ""}
                  {new Date(item.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
