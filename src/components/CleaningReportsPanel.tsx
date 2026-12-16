import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Download, FileText, RefreshCw } from "lucide-react";
import { authFetch } from "@/lib/firebase";
import { Button } from "@/components/ui/button";

export interface CleaningReportItem {
  id: number;
  reportCode: string;
  cleaningEventId: string | null;
  eventType: string;
  filterId: number;
  deviceCode: string;
  reportStatus: "generated" | "failed" | string;
  checksumSha256: string | null;
  errorMessage: string | null;
  retryCount: number;
  version: number;
  generatedAt: string | null;
  createdAt: string;
  summaryData?: {
    cleaningCycleCount?: number;
    cleaningOutcome?: string;
    microfiberCollection?: {
      measuredWeightGrams?: number | null;
      chamberEmptied?: boolean;
    };
  } | null;
}

interface IntegrationTelemetry {
  n8n?: { configured: boolean; status: string };
  supabase?: { configured: boolean; status: string };
  gemini?: { configured: boolean; model: string };
  emailWebhookConfigured?: boolean;
}

export function CleaningReportsPanel({
  title = "Automated Cleaning PDF Reports",
  description = "Every filter brush or chamber cleaning event generates a structured, tamper-evident non-PII PDF report.",
  refreshKey = 0,
  showIntegrationStatus = false,
}: {
  title?: string;
  description?: string;
  refreshKey?: number;
  showIntegrationStatus?: boolean;
}) {
  const [reports, setReports] = useState<CleaningReportItem[]>([]);
  const [statusInfo, setStatusInfo] = useState<IntegrationTelemetry | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [retryingId, setRetryingId] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [repRes, intRes] = await Promise.all([
        authFetch("/api/reports", { cache: "no-store" }),
        showIntegrationStatus
          ? authFetch("/api/webhooks/n8n", { cache: "no-store" })
          : Promise.resolve(null),
      ]);
      const repData = (await repRes.json()) as {
        reports?: CleaningReportItem[];
        error?: string;
      };
      if (repRes.ok && Array.isArray(repData.reports)) {
        setReports(repData.reports);
      } else if (!repRes.ok && repData.error) {
        setErrorMsg(repData.error);
      }

      if (intRes && intRes.ok) {
        const intData = (await intRes.json()) as IntegrationTelemetry;
        setStatusInfo(intData);
      }
    } catch {
      setErrorMsg("Unable to load PDF cleaning reports.");
    } finally {
      setLoading(false);
    }
  }, [showIntegrationStatus]);

  useEffect(() => {
    void loadReports();
  }, [loadReports, refreshKey]);

  const handleDownloadPdf = async (report: CleaningReportItem) => {
    setDownloadingId(report.id);
    setErrorMsg(null);
    try {
      const res = await authFetch(`/api/reports?id=${report.id}&download=1`);
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        setErrorMsg(errBody.error ?? "Failed to download PDF report.");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${report.reportCode}_${report.deviceCode}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setErrorMsg("Network error downloading PDF report.");
    } finally {
      setDownloadingId(null);
    }
  };

  const handleRetryPdf = async (reportId: number) => {
    setRetryingId(reportId);
    setErrorMsg(null);
    try {
      const res = await authFetch("/api/reports", {
        method: "POST",
        body: JSON.stringify({ action: "retry", reportId }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        setErrorMsg(errBody.error ?? "Retry failed.");
      }
      await loadReports();
    } catch {
      setErrorMsg("Network error retrying PDF generation.");
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <section className="rounded-3xl border bg-card p-5 shadow-soft space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
            <FileText className="h-4 w-4 text-primary" />
            {title}
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={loading}
          onClick={() => void loadReports()}
          className="min-h-[36px] shrink-0 gap-1.5"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {showIntegrationStatus && statusInfo && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-[11px]">
          <div className="rounded-xl border bg-muted/30 p-2.5">
            <p className="font-semibold text-muted-foreground">PDF Engine</p>
            <p className="mt-0.5 font-mono font-bold text-leaf">Active (PDF 1.4)</p>
          </div>
          <div className="rounded-xl border bg-muted/30 p-2.5">
            <p className="font-semibold text-muted-foreground">Gemini AI</p>
            <p
              className={`mt-0.5 font-mono font-bold ${statusInfo.gemini?.configured ? "text-leaf" : "text-warn"}`}
            >
              {statusInfo.gemini?.configured ? "Configured" : "Pending Secret"}
            </p>
          </div>
          <div className="rounded-xl border bg-muted/30 p-2.5">
            <p className="font-semibold text-muted-foreground">n8n Webhooks</p>
            <p
              className={`mt-0.5 font-mono font-bold ${statusInfo.n8n?.configured ? "text-leaf" : "text-warn"}`}
            >
              {statusInfo.n8n?.configured ? "Connected" : "Pending URL"}
            </p>
          </div>
          <div className="rounded-xl border bg-muted/30 p-2.5">
            <p className="font-semibold text-muted-foreground">Supabase Mirror</p>
            <p
              className={`mt-0.5 font-mono font-bold ${statusInfo.supabase?.configured ? "text-leaf" : "text-warn"}`}
            >
              {statusInfo.supabase?.configured ? "Connected" : "Pending Config"}
            </p>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-2xl border border-critical/40 bg-critical/10 p-3 text-xs text-critical">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {reports.length === 0 ? (
        <div className="rounded-2xl border border-dashed bg-muted/20 p-4 text-xs text-muted-foreground">
          {loading
            ? "Loading authorised cleaning PDF reports..."
            : "No cleaning PDF reports recorded yet. When a filter cleaning or chamber emptying event is confirmed, its official PDF report appears here automatically."}
        </div>
      ) : (
        <div className="space-y-2.5">
          {reports.map((rep) => {
            const weight = rep.summaryData?.microfiberCollection?.measuredWeightGrams;
            const cycles = rep.summaryData?.cleaningCycleCount;
            const isFailed = rep.reportStatus !== "generated";
            return (
              <div
                key={rep.id}
                className="flex flex-col gap-3 rounded-2xl border bg-muted/25 p-3.5 text-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-primary">{rep.reportCode}</span>
                    <span className="font-mono font-semibold text-foreground">
                      {rep.deviceCode}
                    </span>
                    <span className="rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">
                      {rep.eventType === "chamber_cleaning" ? "Chamber Emptied" : "Filter Cleaning"}
                    </span>
                    {isFailed ? (
                      <span className="inline-flex items-center gap-1 rounded-md border border-critical/40 bg-critical/10 px-1.5 py-0.5 text-[10px] font-bold text-critical">
                        <AlertCircle className="h-3 w-3" />
                        Generation Failed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md border border-leaf/40 bg-leaf/10 px-1.5 py-0.5 text-[10px] font-bold text-leaf">
                        <CheckCircle2 className="h-3 w-3" />
                        PDF Ready
                      </span>
                    )}
                  </div>
                  <p className="text-muted-foreground">
                    {new Date(rep.generatedAt ?? rep.createdAt).toLocaleString()}
                    {typeof cycles === "number" ? ` · Cycle #${cycles}` : ""}
                    {typeof weight === "number" ? ` · Measured fibre: ${weight} g` : ""}
                    {rep.checksumSha256 ? ` · SHA-256: ${rep.checksumSha256.slice(0, 12)}…` : ""}
                  </p>
                  {isFailed && rep.errorMessage && (
                    <p className="text-critical">{rep.errorMessage}</p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {isFailed ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={retryingId === rep.id}
                      onClick={() => void handleRetryPdf(rep.id)}
                      className="min-h-[36px] gap-1.5"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${retryingId === rep.id ? "animate-spin" : ""}`}
                      />
                      {retryingId === rep.id ? "Retrying..." : "Retry PDF"}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={downloadingId === rep.id}
                      onClick={() => void handleDownloadPdf(rep)}
                      className="min-h-[36px] gap-1.5"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {downloadingId === rep.id ? "Downloading..." : "Download PDF"}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
