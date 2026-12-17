import { useState, useEffect, useCallback } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  QrCode,
  Plus,
  Check,
  ShieldCheck,
  MapPin,
  Cpu,
  RefreshCw,
  AlertTriangle,
  Wifi,
  ScanLine,
  KeyRound,
  Unlink,
  Copy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useTelemetry, type LinkedFilterSummary } from "@/store/telemetry";
import { authFetch } from "@/lib/firebase";
import { QrCameraScanner } from "@/components/QrCameraScanner";
import { WifiHotspotGuideModal } from "@/components/WifiHotspotGuideModal";
import {
  buildCompanyFilterQrJson,
  buildFilterQrStickerUrl,
  COMPANY_QR_SPEC,
  type ParsedFilterQr,
} from "@/lib/qr-parser";
import type { SensorMode } from "@/lib/esp32";

export type FilterItem = LinkedFilterSummary;

export function QrFilterManager() {
  const {
    user,
    authReady,
    linkedFilters,
    activeFilterDbId,
    setActiveFilterDbId,
    refreshSession,
    setAuthModalOpen,
    setPendingQr,
    connectFilterTelemetry,
    settings,
    filterOnline,
  } = useTelemetry();

  const [filters, setFilters] = useState<FilterItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [newLocation, setNewLocation] = useState("");
  const [claimDeviceId, setClaimDeviceId] = useState("");
  const [manualClaimCode, setManualClaimCode] = useState("");
  const [manualQrToken, setManualQrToken] = useState("");
  const [scannedEnvironment, setScannedEnvironment] = useState<"TEST" | "PRODUCTION" | undefined>(
    undefined,
  );
  const [scannedSensorMode, setScannedSensorMode] = useState<SensorMode | undefined>(undefined);
  const [stickerFormat, setStickerFormat] = useState<"company_json" | "url">("company_json");
  const [copiedQrJson, setCopiedQrJson] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [tab, setTab] = useState<"scan" | "fleet">("scan");
  const [stickerEndpoint, setStickerEndpoint] = useState(settings.url);
  const [includeEndpointInSticker, setIncludeEndpointInSticker] = useState(false);
  const [conflictDeviceId, setConflictDeviceId] = useState<string | null>(null);
  const [issuedDeviceKey, setIssuedDeviceKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    setFilters(linkedFilters);
    if (linkedFilters.length > 0 && !activeFilterDbId) {
      setActiveFilterDbId(linkedFilters[0]!.id);
    }
  }, [linkedFilters, activeFilterDbId, setActiveFilterDbId]);

  useEffect(() => {
    if (!user) {
      setFilters([]);
      return;
    }
    let alive = true;
    authFetch("/api/filters")
      .then((res) => res.json())
      .then((data) => {
        if (!alive) return;
        if (Array.isArray(data.filters) && data.filters.length > 0) {
          setFilters(data.filters);
          if (!activeFilterDbId) {
            setActiveFilterDbId(data.filters[0].id);
          }
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [user, activeFilterDbId, setActiveFilterDbId]);

  const handleScannedWhileSignedOut = useCallback(
    (parsed: ParsedFilterQr) => {
      setPendingQr({
        token: parsed.qrToken,
        deviceId: parsed.deviceId,
        claimCode: parsed.claimCode,
        environment: parsed.environment,
        sensorMode: parsed.sensorMode,
        endpoint: parsed.endpoint,
        wsUrl: parsed.wsUrl,
      });
      setModalOpen(false);
      setAuthModalOpen(true);
    },
    [setPendingQr, setAuthModalOpen],
  );

  const handleScanAndConnect = useCallback(
    async (parsed: ParsedFilterQr) => {
      setClaimDeviceId(parsed.deviceId ?? "");
      setManualClaimCode(parsed.claimCode ?? "");
      setManualQrToken(parsed.qrToken ?? "");
      setScannedEnvironment(parsed.environment);
      setScannedSensorMode(parsed.sensorMode);

      if (!user) {
        handleScannedWhileSignedOut(parsed);
        return;
      }

      if (
        !parsed.deviceId &&
        !parsed.qrToken &&
        !parsed.claimCode &&
        (parsed.endpoint || parsed.wsUrl)
      ) {
        connectFilterTelemetry({
          filterDbId: activeFilterDbId ?? undefined,
          deviceId: filters.find((f) => f.id === activeFilterDbId)?.filterId,
          sensorMode: parsed.sensorMode,
          endpoint: parsed.endpoint,
          wsUrl: parsed.wsUrl,
        });
        setFeedback({
          tone: "ok",
          text: `App connected to filter telemetry stream (${parsed.endpoint ?? parsed.wsUrl}).`,
        });
        return;
      }

      setLoading(true);
      setFeedback(null);
      setConflictDeviceId(null);
      try {
        const res = await authFetch("/api/qr", {
          method: "POST",
          body: JSON.stringify({
            action: "claim",
            qrToken: parsed.qrToken,
            deviceId: parsed.deviceId,
            claimCode: parsed.claimCode,
            ...(parsed.environment ? { environment: parsed.environment } : {}),
            ...(parsed.sensorMode ? { sensorMode: parsed.sensorMode } : {}),
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          status?: string;
          code?: string;
          message?: string;
          filter?: FilterItem;
        };
        if (!res.ok || !data.filter) {
          if (data.code === "OWNED_BY_OTHER" && parsed.deviceId) {
            setConflictDeviceId(parsed.deviceId);
          }
          setFeedback({
            tone: "err",
            text: data.message ?? "Unable to pair this filter.",
          });
          return;
        }

        const linked = data.filter;
        setFilters((prev) => {
          const exists = prev.some((f) => f.id === linked.id);
          return exists ? prev.map((f) => (f.id === linked.id ? linked : f)) : [linked, ...prev];
        });
        connectFilterTelemetry({
          filterDbId: linked.id,
          deviceId: linked.filterId,
          sensorMode:
            linked.sensorMode === "multi_sensor"
              ? "multi_sensor"
              : (parsed.sensorMode ?? "flow_only"),
          endpoint: parsed.endpoint,
          wsUrl: parsed.wsUrl,
        });
        setFeedback({
          tone: "ok",
          text: `Paired ${linked.filterId} (${(linked.sensorMode ?? parsed.sensorMode) === "multi_sensor" ? "Multi-Sensor" : "Flow-Only YF-S201"}) — cloud telemetry linked.`,
        });
        await refreshSession();
      } catch {
        setFeedback({ tone: "err", text: "Failed to connect scanned filter QR." });
      } finally {
        setLoading(false);
      }
    },
    [
      user,
      handleScannedWhileSignedOut,
      connectFilterTelemetry,
      activeFilterDbId,
      filters,
      refreshSession,
    ],
  );

  const requestTransferForConflict = async () => {
    if (!conflictDeviceId || !user) return;
    setLoading(true);
    try {
      const res = await authFetch("/api/qr", {
        method: "POST",
        body: JSON.stringify({
          action: "request_transfer",
          deviceId: conflictDeviceId,
        }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      setFeedback({
        tone: res.ok ? "ok" : "err",
        text: data.message ?? data.error ?? "Ownership verification request sent.",
      });
      if (res.ok) setConflictDeviceId(null);
    } finally {
      setLoading(false);
    }
  };

  const registerOrClaimFilter = async () => {
    if (!user) return;
    setLoading(true);
    setFeedback(null);
    setIssuedDeviceKey(null);
    try {
      const res = await authFetch("/api/filters", {
        method: "POST",
        body: JSON.stringify({
          ...(claimDeviceId.trim() ? { filterId: claimDeviceId.trim().toUpperCase() } : {}),
          ...(manualClaimCode.trim() ? { claimCode: manualClaimCode.trim().toUpperCase() } : {}),
          ...(manualQrToken.trim() ? { qrToken: manualQrToken.trim() } : {}),
          ...(scannedEnvironment ? { environment: scannedEnvironment } : {}),
          sensorMode: scannedSensorMode ?? "flow_only",
          location: newLocation || "Home Laundry Line",
          modelName: "MicroTrap Pro v2",
        }),
      });
      const data = (await res.json()) as {
        filter?: FilterItem;
        issuedDeviceKey?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ tone: "err", text: data.message || data.error || "Unable to pair filter." });
        return;
      }
      if (data.filter) {
        const added = data.filter;
        setFilters((prev) => {
          const exists = prev.some((f) => f.id === added.id);
          return exists ? prev : [added, ...prev];
        });
        connectFilterTelemetry({
          filterDbId: added.id,
          deviceId: added.filterId,
          sensorMode:
            added.sensorMode === "multi_sensor"
              ? "multi_sensor"
              : (scannedSensorMode ?? "flow_only"),
        });
        setNewLocation("");
        setClaimDeviceId("");
        setManualClaimCode("");
        setManualQrToken("");
        setScannedEnvironment(undefined);
        setScannedSensorMode(undefined);
        if (data.issuedDeviceKey) {
          setIssuedDeviceKey(data.issuedDeviceKey);
        }
        setFeedback({
          tone: "ok",
          text: `Filter ${added.filterId} paired to your account.`,
        });
        await refreshSession();
      }
    } catch {
      setFeedback({ tone: "err", text: "Failed to link filter." });
    } finally {
      setLoading(false);
    }
  };

  const unpairFilter = async (filterItem: FilterItem) => {
    if (!user) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await authFetch("/api/qr", {
        method: "POST",
        body: JSON.stringify({
          action: "unpair",
          filterDbId: filterItem.id,
          deviceId: filterItem.filterId,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        newClaimCode?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({
          tone: "err",
          text: data.error ?? data.message ?? "Could not unpair filter.",
        });
        return;
      }
      setFeedback({
        tone: "ok",
        text:
          data.message ??
          `Unpaired ${filterItem.filterId}. One-time re-claim code: ${data.newClaimCode}`,
      });
      await refreshSession();
    } finally {
      setLoading(false);
    }
  };

  const rotateDeviceKey = async (filterItem: FilterItem) => {
    if (!user) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await authFetch("/api/filters", {
        method: "POST",
        body: JSON.stringify({
          action: "rotate_device_key",
          filterDbId: filterItem.id,
          filterId: filterItem.filterId,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        deviceKey?: string;
        error?: string;
      };
      if (!res.ok || !data.deviceKey) {
        setFeedback({ tone: "err", text: data.error ?? "Failed to rotate ESP32 device key." });
        return;
      }
      setIssuedDeviceKey(data.deviceKey);
      setFeedback({
        tone: "ok",
        text: `Generated new ESP32 secret key for ${filterItem.filterId}. Copy it into your ESP32 sketch now.`,
      });
      await refreshSession();
    } finally {
      setLoading(false);
    }
  };

  const replaceLostQr = async (deviceId: string) => {
    if (!user) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await authFetch("/api/qr", {
        method: "POST",
        body: JSON.stringify({ action: "replace_qr", deviceId }),
      });
      const data = (await res.json()) as {
        filter?: FilterItem;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ tone: "err", text: data.error ?? "Failed to replace QR token." });
        return;
      }
      if (data.filter) {
        setFilters((prev) => prev.map((f) => (f.id === data.filter!.id ? data.filter! : f)));
        setFeedback({
          tone: "ok",
          text:
            data.message ?? `Old QR revoked. Replacement QR generated for ${data.filter.filterId}.`,
        });
        await refreshSession();
      }
    } catch {
      setFeedback({ tone: "err", text: "Unable to replace QR token." });
    } finally {
      setLoading(false);
    }
  };

  const currentFilter = filters.find((f) => f.id === activeFilterDbId) || filters[0];
  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://microtrap.lovable.app";
  const currentSensorMode: SensorMode =
    currentFilter?.sensorMode === "multi_sensor" ? "multi_sensor" : "flow_only";
  const companyQrJsonValue = currentFilter
    ? buildCompanyFilterQrJson({
        filterId: currentFilter.filterId,
        qrToken: currentFilter.qrCodeToken,
        claimCode: currentFilter.claimCode,
        sensorMode: currentSensorMode,
        modelName: currentFilter.modelName,
        environment: "PRODUCTION",
      })
    : "";
  const qrStickerUrlValue = currentFilter
    ? buildFilterQrStickerUrl(origin, {
        qrToken: currentFilter.qrCodeToken,
        deviceId: currentFilter.filterId,
        claimCode: currentFilter.claimCode,
        sensorMode: currentSensorMode,
        ...(includeEndpointInSticker && stickerEndpoint.trim()
          ? { endpoint: stickerEndpoint.trim() }
          : {}),
      })
    : "";
  const qrStickerValue =
    stickerFormat === "company_json" && !includeEndpointInSticker
      ? companyQrJsonValue
      : qrStickerUrlValue;

  return (
    <Dialog
      open={modalOpen}
      onOpenChange={(open) => {
        setModalOpen(open);
        if (open) {
          setStickerEndpoint(settings.url);
          setTab(filters.length === 0 || !user ? "scan" : "fleet");
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label="Pair or Manage Filter"
          className="min-h-[44px] gap-1.5 whitespace-nowrap px-2.5 sm:min-h-[36px] sm:px-3"
        >
          <QrCode className="h-4 w-4 shrink-0 text-primary" />
          <span className="hidden font-mono text-xs font-bold sm:inline">
            {currentFilter?.filterId ?? "Pair Filter"}
          </span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto rounded-3xl p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-bold">
            <QrCode className="h-5 w-5 text-primary" />
            Filter Pairing & Wi-Fi Setup
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-muted/40 p-3">
            <div className="text-xs">
              <p className="font-semibold text-foreground">
                Connecting a new filter to home Wi-Fi?
              </p>
              <p className="text-muted-foreground">Runs once through MicroTrap-Setup hotspot.</p>
            </div>
            <WifiHotspotGuideModal triggerLabel="Illustrated Steps" />
          </div>

          {!authReady || !user ? (
            <div className="space-y-4">
              <p className="text-xs text-muted-foreground">
                Scan the QR code on your Micro Trap unit (contains Filter ID & one-time claim code)
                or enter it manually after signing in.
              </p>
              <QrCameraScanner onDetected={handleScannedWhileSignedOut} />
              <div className="rounded-2xl border p-3.5 text-center text-xs text-muted-foreground space-y-2.5">
                <p>Sign in first to pair by manual claim code or manage linked filters.</p>
                <Button
                  size="sm"
                  className="min-h-[44px]"
                  onClick={() => {
                    setModalOpen(false);
                    setAuthModalOpen(true);
                  }}
                >
                  Open Sign In / Register
                </Button>
              </div>
            </div>
          ) : (
            <>
              {/* Mode Switcher */}
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-muted p-1">
                <button
                  type="button"
                  onClick={() => setTab("scan")}
                  className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                    tab === "scan"
                      ? "bg-card text-foreground shadow-soft"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <ScanLine className="h-3.5 w-3.5 text-primary" />
                  Scan QR / Claim
                </button>
                <button
                  type="button"
                  onClick={() => setTab("fleet")}
                  className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                    tab === "fleet"
                      ? "bg-card text-foreground shadow-soft"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <QrCode className="h-3.5 w-3.5 text-primary" />
                  My Filters ({filters.length})
                </button>
              </div>

              {currentFilter && (
                <div className="flex items-center justify-between rounded-xl border bg-muted/30 px-3 py-2 text-xs">
                  <span className="flex items-center gap-1.5 font-medium text-foreground">
                    <Wifi
                      className={`h-3.5 w-3.5 ${filterOnline ? "text-leaf" : "text-muted-foreground"}`}
                    />
                    Active:{" "}
                    <span className="font-mono font-bold text-primary">
                      {currentFilter.filterId}
                    </span>
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${filterOnline ? "text-leaf" : "text-muted-foreground"}`}
                  >
                    {filterOnline ? "Online" : "Offline"}
                  </span>
                </div>
              )}

              {feedback && (
                <div
                  className={`flex flex-col gap-2 rounded-xl border p-3 text-xs ${
                    feedback.tone === "ok"
                      ? "border-leaf/40 bg-leaf/10 text-foreground"
                      : "border-critical/40 bg-critical/10 text-critical"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{feedback.text}</span>
                  </div>
                  {conflictDeviceId && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={loading}
                      onClick={() => void requestTransferForConflict()}
                      className="min-h-[40px] self-start"
                    >
                      Request Ownership Verification ({conflictDeviceId})
                    </Button>
                  )}
                </div>
              )}

              {issuedDeviceKey && (
                <div className="rounded-xl border border-primary/40 bg-primary/5 p-3 text-xs space-y-1.5">
                  <p className="font-bold text-foreground">Secret ESP32 Device Key (shown once):</p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 break-all rounded bg-background px-2 py-1 font-mono text-[11px] text-foreground">
                      {issuedDeviceKey}
                    </code>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void navigator.clipboard.writeText(issuedDeviceKey);
                        setCopiedKey(true);
                        setTimeout(() => setCopiedKey(false), 1500);
                      }}
                    >
                      {copiedKey ? (
                        <Check className="h-3.5 w-3.5 text-leaf" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                </div>
              )}

              {tab === "scan" ? (
                <div className="space-y-4">
                  <QrCameraScanner onDetected={(parsed) => void handleScanAndConnect(parsed)} />

                  {(scannedEnvironment || scannedSensorMode) && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      {scannedEnvironment && (
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-semibold uppercase ${
                            scannedEnvironment === "TEST"
                              ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                              : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          }`}
                        >
                          {scannedEnvironment === "TEST" ? "TEST QR" : "PRODUCTION QR"}
                        </span>
                      )}
                      {scannedSensorMode && (
                        <span className="inline-flex items-center rounded-full border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-0.5 font-semibold uppercase text-cyan-700 dark:text-cyan-300">
                          {scannedSensorMode === "flow_only"
                            ? "FLOW-ONLY (YF-S201)"
                            : "MULTI-SENSOR"}
                        </span>
                      )}
                      <span className="text-muted-foreground">
                        {scannedEnvironment === "TEST"
                          ? "Test payload verified through standard server checks."
                          : "Sticker verified through server checks."}
                      </span>
                    </div>
                  )}

                  <div className="border-t pt-3 space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Or Enter Filter ID, Claim Code &amp; QR Token
                    </p>
                    <div className="grid gap-2 sm:grid-cols-3">
                      <input
                        type="text"
                        aria-label="Filter ID"
                        placeholder="Filter ID (DEV-002)"
                        value={claimDeviceId}
                        onChange={(e) => setClaimDeviceId(e.target.value.toUpperCase())}
                        className="min-h-[44px] rounded-xl border bg-background px-3 py-2 font-mono text-xs"
                      />
                      <input
                        type="text"
                        aria-label="Claim Code"
                        placeholder="Claim Code (MT-XXXX)"
                        value={manualClaimCode}
                        onChange={(e) => setManualClaimCode(e.target.value.toUpperCase())}
                        className="min-h-[44px] rounded-xl border bg-background px-3 py-2 font-mono text-xs"
                      />
                      <input
                        type="text"
                        aria-label="QR Token"
                        placeholder="QR Token (optional)"
                        value={manualQrToken}
                        onChange={(e) => setManualQrToken(e.target.value)}
                        className="min-h-[44px] rounded-xl border bg-background px-3 py-2 font-mono text-xs"
                      />
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Location (e.g. Utility Balcony)"
                        value={newLocation}
                        onChange={(e) => setNewLocation(e.target.value)}
                        className="min-h-[44px] flex-1 rounded-xl border bg-background px-3 py-2 text-xs"
                      />
                      <Button
                        size="sm"
                        className="min-h-[44px]"
                        onClick={() => void registerOrClaimFilter()}
                        disabled={loading}
                      >
                        <Plus className="h-4 w-4" />
                        Pair Unit
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {currentFilter && (
                    <div className="flex flex-col items-center rounded-2xl border bg-muted/30 p-5 text-center">
                      <div className="rounded-xl bg-white p-3 shadow-soft">
                        <QRCodeSVG
                          value={qrStickerValue}
                          size={140}
                          level="H"
                          includeMargin={true}
                        />
                      </div>
                      <p className="mt-3 font-mono text-sm font-bold">{currentFilter.filterId}</p>
                      <div className="mt-1 flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground">
                        <MapPin className="h-3.5 w-3.5 text-primary" />
                        <span>{currentFilter.location}</span>
                        <span>·</span>
                        <Cpu className="h-3.5 w-3.5 text-deep" />
                        <span>{currentFilter.modelName}</span>
                        <span>·</span>
                        <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-cyan-700 dark:text-cyan-300">
                          {currentSensorMode === "flow_only"
                            ? "Flow-Only (YF-S201)"
                            : "Multi-Sensor"}
                        </span>
                      </div>
                      {currentFilter.deviceKeyLast4 && (
                        <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                          ESP8266 / ESP32 Key: ••••{currentFilter.deviceKeyLast4}
                        </p>
                      )}

                      <div className="mt-3 w-full space-y-2 rounded-xl border bg-background/80 p-2.5 text-left">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-foreground">
                            Company QR Payload ({COMPANY_QR_SPEC.version})
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setStickerFormat("company_json")}
                              className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                                stickerFormat === "company_json"
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-muted text-muted-foreground"
                              }`}
                            >
                              JSON Sticker
                            </button>
                            <button
                              type="button"
                              onClick={() => setStickerFormat("url")}
                              className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                                stickerFormat === "url"
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-muted text-muted-foreground"
                              }`}
                            >
                              App URL
                            </button>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <code className="flex-1 truncate rounded bg-muted/70 px-2 py-1 font-mono text-[10px] text-muted-foreground">
                            {companyQrJsonValue}
                          </code>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[10px]"
                            onClick={() => {
                              void navigator.clipboard.writeText(companyQrJsonValue);
                              setCopiedQrJson(true);
                              setTimeout(() => setCopiedQrJson(false), 1500);
                            }}
                          >
                            {copiedQrJson ? (
                              <Check className="h-3 w-3 text-leaf" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </Button>
                        </div>
                        <label className="flex items-center gap-2 text-[11px] font-medium text-foreground">
                          <input
                            type="checkbox"
                            checked={includeEndpointInSticker}
                            onChange={(e) => setIncludeEndpointInSticker(e.target.checked)}
                          />
                          Include local ESP8266 endpoint in URL sticker
                        </label>
                        {includeEndpointInSticker && (
                          <input
                            type="url"
                            value={stickerEndpoint}
                            onChange={(e) => setStickerEndpoint(e.target.value)}
                            placeholder="http://192.168.4.1/data"
                            className="w-full rounded-lg border bg-background px-2.5 py-1.5 font-mono text-[11px]"
                          />
                        )}
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-leaf">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Verified Owner
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          className="min-h-[36px] text-xs"
                          disabled={loading}
                          onClick={() => void replaceLostQr(currentFilter.filterId)}
                        >
                          <RefreshCw className="h-3 w-3" />
                          Rotate QR
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="min-h-[36px] text-xs"
                          disabled={loading}
                          onClick={() => void rotateDeviceKey(currentFilter)}
                        >
                          <KeyRound className="h-3 w-3" />
                          ESP32 Key
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="min-h-[36px] text-xs text-critical hover:bg-critical/10"
                          disabled={loading}
                          onClick={() => void unpairFilter(currentFilter)}
                        >
                          <Unlink className="h-3 w-3" />
                          Unpair
                        </Button>
                      </div>
                    </div>
                  )}

                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Select Active Filter ({filters.length})
                    </p>
                    <div className="mt-2 flex max-h-40 flex-col gap-2 overflow-auto">
                      {filters.map((f) => (
                        <button
                          key={f.id}
                          onClick={() => {
                            connectFilterTelemetry({
                              filterDbId: f.id,
                              deviceId: f.filterId,
                              sensorMode:
                                f.sensorMode === "multi_sensor" ? "multi_sensor" : "flow_only",
                            });
                            setFeedback({
                              tone: "ok",
                              text: `Switched active unit to ${f.filterId}.`,
                            });
                          }}
                          className={`flex min-h-[48px] items-center justify-between rounded-xl border p-3 text-left transition ${
                            f.id === currentFilter?.id
                              ? "border-primary bg-primary/5 font-semibold"
                              : "hover:bg-muted/50"
                          }`}
                        >
                          <div>
                            <p className="font-mono text-xs">{f.filterId}</p>
                            <p className="text-[11px] text-muted-foreground">{f.location}</p>
                          </div>
                          {f.id === currentFilter?.id && <Check className="h-4 w-4 text-primary" />}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
