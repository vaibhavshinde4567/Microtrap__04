import { useCallback, useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { Camera, CameraOff, ImageUp, QrCode, RefreshCw, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  acquireCameraStream,
  computeScaledDimensions,
  describeCameraError,
  listVideoInputDevices,
  type CameraDeviceInfo,
} from "@/lib/camera";
import { parseFilterQrPayload, type ParsedFilterQr } from "@/lib/qr-parser";

interface QrCameraScannerProps {
  onDetected: (parsed: ParsedFilterQr) => void;
  compact?: boolean;
  tone?: "auto" | "dark";
}

interface BarcodeDetectorLike {
  detect: (source: CanvasImageSource) => Promise<Array<{ rawValue?: string }>>;
}

function createBarcodeDetector(): BarcodeDetectorLike | null {
  if (typeof window === "undefined") return null;
  const ctor = (
    window as unknown as {
      BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
    }
  ).BarcodeDetector;
  if (!ctor) return null;
  try {
    return new ctor({ formats: ["qr_code"] });
  } catch {
    return null;
  }
}

export function QrCameraScanner({
  onDetected,
  compact = false,
  tone = "auto",
}: QrCameraScannerProps) {
  const isDark = tone === "dark";
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const detectorRef = useRef<BarcodeDetectorLike | null>(null);
  const mountedRef = useRef(true);

  const [cameraActive, setCameraActive] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const [streamVersion, setStreamVersion] = useState(0);
  const [devices, setDevices] = useState<CameraDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");
  const [scanError, setScanError] = useState<string | null>(null);
  const [pasteInput, setPasteInput] = useState("");
  const [lastScannedSummary, setLastScannedSummary] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setStartingCamera(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    detectorRef.current = createBarcodeDetector();
    return () => {
      mountedRef.current = false;
      stopCamera();
    };
  }, [stopCamera]);

  const handleDecodedString = useCallback(
    (rawValue: string) => {
      const parsed = parseFilterQrPayload(rawValue);
      if (!parsed) {
        setScanError(
          "QR detected, but it is not a recognized MicroTrap filter QR sticker or Device ID.",
        );
        return false;
      }
      if (parsed.invalidReason) {
        setScanError(parsed.invalidReason);
        return false;
      }
      setScanError(null);
      const envPrefix =
        parsed.environment === "TEST"
          ? "[TEST QR] "
          : parsed.environment === "PRODUCTION"
            ? "[PRODUCTION QR] "
            : "";
      setLastScannedSummary(
        `${envPrefix}Scanned ${parsed.deviceId ?? parsed.qrToken ?? "Filter QR"}${parsed.endpoint ? ` · ${parsed.endpoint}` : ""}`,
      );
      stopCamera();
      onDetected(parsed);
      return true;
    },
    [onDetected, stopCamera],
  );

  const startCamera = useCallback(
    async (overrideDeviceId?: string) => {
      setScanError(null);
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setScanError(describeCameraError(new Error("Unsupported"), window.isSecureContext));
        return;
      }

      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }

      setStartingCamera(true);
      try {
        const targetId = overrideDeviceId ?? (selectedDeviceId || undefined);
        const stream = await acquireCameraStream(targetId, "environment");

        if (!mountedRef.current) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }

        streamRef.current = stream;
        const activeTrack = stream.getVideoTracks()[0];
        const activeId = activeTrack?.getSettings()?.deviceId;
        if (activeId) {
          setSelectedDeviceId(activeId);
        }

        const available = await listVideoInputDevices();
        if (mountedRef.current && available.length > 0) {
          setDevices(available);
        }

        setCameraActive(true);
        setStreamVersion((v) => v + 1);
      } catch (err) {
        if (mountedRef.current) {
          stopCamera();
          setScanError(describeCameraError(err, window.isSecureContext));
        }
      } finally {
        if (mountedRef.current) {
          setStartingCamera(false);
        }
      }
    },
    [selectedDeviceId, stopCamera],
  );

  // Attach MediaStream only AFTER React mounts the <video> element
  useEffect(() => {
    if (!cameraActive || !streamRef.current) return;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video) return;

    video.setAttribute("playsinline", "true");
    video.muted = true;
    video.srcObject = stream;

    const tryPlay = () => {
      void video.play().catch(() => {
        // Autoplay fallback handled by muted + playsInline
      });
    };

    if (video.readyState >= 1) {
      tryPlay();
    } else {
      video.addEventListener("loadedmetadata", tryPlay, { once: true });
    }

    return () => {
      video.removeEventListener("loadedmetadata", tryPlay);
    };
  }, [cameraActive, streamVersion]);

  useEffect(() => {
    if (!cameraActive) return;

    let active = true;
    let lastTick = 0;
    let detectorBusy = false;

    const scanFrame = (now: number) => {
      if (!active) return;
      rafRef.current = requestAnimationFrame(scanFrame);

      if (now - lastTick < 120) return;
      lastTick = now;

      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState < 2 || video.videoWidth === 0) return;

      const scaled = computeScaledDimensions(video.videoWidth, video.videoHeight, 640);
      canvas.width = scaled.width;
      canvas.height = scaled.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, scaled.width, scaled.height);
      const imageData = ctx.getImageData(0, 0, scaled.width, scaled.height);
      const result = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: "attemptBoth",
      });
      if (result?.data) {
        handleDecodedString(result.data);
        return;
      }

      if (detectorRef.current && !detectorBusy) {
        detectorBusy = true;
        void detectorRef.current
          .detect(canvas)
          .then((codes) => {
            if (!active) return;
            const raw = codes.find((c) => c.rawValue)?.rawValue;
            if (raw) {
              handleDecodedString(raw);
            }
          })
          .catch(() => {})
          .finally(() => {
            detectorBusy = false;
          });
      }
    };

    rafRef.current = requestAnimationFrame(scanFrame);
    return () => {
      active = false;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [cameraActive, handleDecodedString]);

  const switchCamera = () => {
    if (devices.length < 2) return;
    const currentIdx = devices.findIndex((d) => d.deviceId === selectedDeviceId);
    const next = devices[(currentIdx + 1) % devices.length];
    if (next) {
      setSelectedDeviceId(next.deviceId);
      void startCamera(next.deviceId);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setScanError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = async () => {
        const canvas = canvasRef.current ?? document.createElement("canvas");
        const scaled = computeScaledDimensions(img.width, img.height, 1024);
        canvas.width = scaled.width;
        canvas.height = scaled.height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) {
          setScanError("Unable to read QR image.");
          return;
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, scaled.width, scaled.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        let decoded = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: "attemptBoth",
        })?.data;

        // Quiet-zone padded retry for tight or borderless QR exports
        if (!decoded) {
          const pad = 40;
          canvas.width = scaled.width + pad * 2;
          canvas.height = scaled.height + pad * 2;
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, pad, pad, scaled.width, scaled.height);
          const paddedData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          decoded = jsQR(paddedData.data, paddedData.width, paddedData.height, {
            inversionAttempts: "attemptBoth",
          })?.data;
        }

        // Center crop retry for photos where QR sticker is small in the frame
        if (!decoded && Math.min(img.width, img.height) >= 400) {
          const cropSize = Math.round(Math.min(img.width, img.height) * 0.6);
          const sx = Math.round((img.width - cropSize) / 2);
          const sy = Math.round((img.height - cropSize) / 2);
          canvas.width = 640;
          canvas.height = 640;
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, 640, 640);
          ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, 640, 640);
          const cropData = ctx.getImageData(0, 0, 640, 640);
          decoded = jsQR(cropData.data, cropData.width, cropData.height, {
            inversionAttempts: "attemptBoth",
          })?.data;
        }

        if (!decoded && detectorRef.current) {
          try {
            canvas.width = scaled.width;
            canvas.height = scaled.height;
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, scaled.width, scaled.height);
            ctx.drawImage(img, 0, 0, scaled.width, scaled.height);
            const found = await detectorRef.current.detect(canvas);
            decoded = found.find((c) => c.rawValue)?.rawValue;
          } catch {
            // ignore
          }
        }

        if (!decoded) {
          setScanError(
            "No readable QR code found in that image. Try a clearer, closer photo or paste the link.",
          );
          return;
        }
        handleDecodedString(decoded);
      };
      img.onerror = () => setScanError("Could not decode the selected image file.");
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleManualParse = () => {
    setScanError(null);
    const ok = handleDecodedString(pasteInput);
    if (ok) {
      setPasteInput("");
    }
  };

  const outlineBtnCls = isDark
    ? "h-8 gap-1.5 border-white/20 bg-slate-800/90 text-xs font-medium text-slate-100 hover:bg-slate-700 hover:text-white"
    : "h-8 gap-1.5 border-border bg-background text-xs font-medium text-foreground hover:bg-muted hover:text-foreground";

  return (
    <div
      className={`space-y-3 rounded-2xl border p-3.5 ${
        isDark
          ? "border-white/15 bg-slate-900/75 text-slate-100"
          : "border-border bg-muted/25 text-foreground"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ScanLine className={`h-4 w-4 ${isDark ? "text-cyan-400" : "text-brand"}`} />
          <p className={`text-xs font-bold ${isDark ? "text-white" : "text-foreground"}`}>
            Camera QR Scanner (Filter Sticker)
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {!cameraActive ? (
            <Button
              type="button"
              size="sm"
              disabled={startingCamera}
              className={
                isDark
                  ? "h-8 gap-1.5 bg-cyan-500 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
                  : "h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand/90"
              }
              onClick={() => void startCamera()}
            >
              <Camera className="h-3.5 w-3.5" />
              {startingCamera ? "Starting Camera..." : "Scan with Camera"}
            </Button>
          ) : (
            <>
              {devices.length > 1 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className={outlineBtnCls}
                  onClick={switchCamera}
                  aria-label="Switch camera"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Switch
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className={outlineBtnCls}
                onClick={stopCamera}
              >
                <CameraOff className="h-3.5 w-3.5" />
                Stop Camera
              </Button>
            </>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={outlineBtnCls}
            onClick={() => fileInputRef.current?.click()}
          >
            <ImageUp className="h-3.5 w-3.5" />
            Scan Photo
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={handleImageUpload}
          />
        </div>
      </div>

      {cameraActive && (
        <div className="relative overflow-hidden rounded-xl border bg-black">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`w-full object-cover ${compact ? "h-48" : "h-56"}`}
          />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-36 w-36 rounded-2xl border-2 border-brand/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
          </div>
          <p className="bg-black/75 px-3 py-1.5 text-center text-[11px] text-white">
            Point camera at the QR sticker on your MicroTrap filter
          </p>
        </div>
      )}

      <canvas ref={canvasRef} className="hidden" />

      <div className="flex gap-2">
        <input
          type="text"
          value={pasteInput}
          onChange={(e) => setPasteInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleManualParse();
            }
          }}
          placeholder="Or paste scanned QR link / JSON / DEV-001"
          className={`flex-1 rounded-xl border px-3 py-1.5 font-mono text-xs ${
            isDark
              ? "border-white/15 bg-slate-950/75 text-slate-100 placeholder:text-slate-400"
              : "border-border bg-background text-foreground placeholder:text-muted-foreground"
          }`}
        />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className={
            isDark
              ? "h-8 gap-1 bg-cyan-500/20 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/30"
              : "h-8 gap-1 text-xs"
          }
          onClick={handleManualParse}
          disabled={!pasteInput.trim()}
        >
          <QrCode className="h-3.5 w-3.5" />
          Connect
        </Button>
      </div>

      {lastScannedSummary && (
        <p className={`text-[11px] font-medium ${isDark ? "text-emerald-300" : "text-leaf"}`}>
          {lastScannedSummary}
        </p>
      )}
      {scanError && (
        <p className={`text-[11px] font-medium ${isDark ? "text-rose-300" : "text-critical"}`}>
          {scanError}
        </p>
      )}
    </div>
  );
}
