import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { Camera, CameraOff, CheckCircle2, ImageUp, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { acquireCameraStream, computeScaledDimensions, describeCameraError } from "@/lib/camera";

interface ChamberCleaningModalProps {
  open: boolean;
  filterDbId: number;
  filterCode: string;
  cyclesSinceChamberCleaning: number;
  onClose: () => void;
  onConfirm: (params: {
    filterDbId: number;
    cleaningTimestamp: string;
    chamberEmptiedConfirmed: boolean;
    reportedCollectedWeight: number | null;
    photoReference: string | null;
    emptiedChamberPhotoRef: string | null;
    notes?: string | undefined;
  }) => Promise<{ ok: boolean; message: string }>;
}

function toLocalDateTimeInput(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read selected image file."));
    reader.onload = () => {
      const rawUrl = String(reader.result ?? "");
      const img = new Image();
      img.onerror = () => reject(new Error("Unsupported image format."));
      img.onload = () => {
        const scaled = computeScaledDimensions(img.width, img.height, 720);
        const canvas = document.createElement("canvas");
        canvas.width = scaled.width;
        canvas.height = scaled.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, scaled.width, scaled.height);
        resolve(canvas.toDataURL("image/jpeg", 0.78));
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function ChamberCleaningModal({
  open,
  filterDbId,
  filterCode,
  cyclesSinceChamberCleaning,
  onClose,
  onConfirm,
}: ChamberCleaningModalProps) {
  const titleId = useId();
  const [cleaningTime, setCleaningTime] = useState(() => toLocalDateTimeInput());
  const [confirmed, setConfirmed] = useState(false);
  const [weightInput, setWeightInput] = useState("");
  const [collectedPhoto, setCollectedPhoto] = useState<string | null>(null);
  const [emptiedPhoto, setEmptiedPhoto] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Live camera photo capture state
  const [cameraTarget, setCameraTarget] = useState<"collected" | "emptied" | null>(null);
  const [cameraBusy, setCameraBusy] = useState(false);
  const [streamVersion, setStreamVersion] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCaptureCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraTarget(null);
    setCameraBusy(false);
  }, []);

  useEffect(() => {
    if (open) {
      setCleaningTime(toLocalDateTimeInput());
      setConfirmed(false);
      setWeightInput("");
      setCollectedPhoto(null);
      setEmptiedPhoto(null);
      setNotes("");
      setError(null);
    } else {
      stopCaptureCamera();
    }
  }, [open, filterDbId, stopCaptureCamera]);

  useEffect(() => {
    return () => stopCaptureCamera();
  }, [stopCaptureCamera]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        stopCaptureCamera();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, stopCaptureCamera]);

  useEffect(() => {
    if (!cameraTarget || !streamRef.current) return;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video) return;
    video.setAttribute("playsinline", "true");
    video.muted = true;
    video.srcObject = stream;
    const playNow = () => {
      void video.play().catch(() => {});
    };
    if (video.readyState >= 1) {
      playNow();
    } else {
      video.addEventListener("loadedmetadata", playNow, { once: true });
    }
    return () => {
      video.removeEventListener("loadedmetadata", playNow);
    };
  }, [cameraTarget, streamVersion]);

  if (!open) return null;

  const startCaptureCamera = async (target: "collected" | "emptied") => {
    setError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError(describeCameraError(new Error("Unsupported"), window.isSecureContext));
      return;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    setCameraBusy(true);
    try {
      const stream = await acquireCameraStream(undefined, "environment");
      streamRef.current = stream;
      setCameraTarget(target);
      setStreamVersion((v) => v + 1);
    } catch (err) {
      stopCaptureCamera();
      setError(describeCameraError(err, window.isSecureContext));
    } finally {
      setCameraBusy(false);
    }
  };

  const snapPhotoFromCamera = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || !cameraTarget) {
      setError("Camera preview is still warming up. Please wait a second and try again.");
      return;
    }
    const scaled = computeScaledDimensions(video.videoWidth, video.videoHeight, 720);
    const canvas = document.createElement("canvas");
    canvas.width = scaled.width;
    canvas.height = scaled.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, scaled.width, scaled.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
    if (cameraTarget === "collected") {
      setCollectedPhoto(dataUrl);
    } else {
      setEmptiedPhoto(dataUrl);
    }
    stopCaptureCamera();
  };

  const handlePhotoChange = async (
    e: ChangeEvent<HTMLInputElement>,
    setter: (val: string | null) => void,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setError(null);
      const compressed = await compressImageToDataUrl(file);
      if (compressed.length > 520_000) {
        setError("Photo is too large after compression. Please select a smaller image.");
        return;
      }
      setter(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to process image.");
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!confirmed) {
      setError("Please check the confirmation box confirming the chamber has been emptied.");
      return;
    }

    let parsedWeight: number | null = null;
    if (weightInput.trim() !== "") {
      const n = Number(weightInput);
      if (!Number.isFinite(n) || n < 0 || n > 10000) {
        setError("Enter a valid collected microfiber weight between 0 and 10,000 grams.");
        return;
      }
      parsedWeight = n;
    }

    const parsedDate = new Date(cleaningTime);
    const isoTime = Number.isNaN(parsedDate.getTime())
      ? new Date().toISOString()
      : parsedDate.toISOString();

    setSubmitting(true);
    setError(null);
    try {
      const res = await onConfirm({
        filterDbId,
        cleaningTimestamp: isoTime,
        chamberEmptiedConfirmed: true,
        reportedCollectedWeight: parsedWeight,
        photoReference: collectedPhoto,
        emptiedChamberPhotoRef: emptiedPhoto,
        notes: notes.trim() || undefined,
      });
      if (!res.ok) {
        setError(res.message);
      } else {
        stopCaptureCamera();
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl border bg-card p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-primary">
              Chamber Maintenance Verification
            </p>
            <h2 id={titleId} className="mt-1 text-xl font-bold text-foreground">
              Confirm Collection Chamber Emptied
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Submitting this confirmation resets the chamber cycle counter (currently{" "}
              <span className="font-semibold text-foreground">{cyclesSinceChamberCleaning}</span>{" "}
              filter cleaning cycle{cyclesSinceChamberCleaning === 1 ? "" : "s"}) for{" "}
              <span className="font-mono font-semibold text-foreground">{filterCode}</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCaptureCamera();
              onClose();
            }}
            aria-label="Close chamber cleaning modal"
            className="rounded-xl border p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          {error && (
            <div className="rounded-xl border border-critical/50 bg-critical/10 px-3 py-2 text-xs font-medium text-critical">
              {error}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="chamber-filter-id" className="text-xs font-semibold text-foreground">
                Filter ID
              </label>
              <input
                id="chamber-filter-id"
                type="text"
                readOnly
                value={filterCode}
                className="w-full min-h-[42px] rounded-xl border bg-muted/50 px-3 font-mono text-sm font-semibold text-foreground"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="chamber-date-time" className="text-xs font-semibold text-foreground">
                Cleaning Date &amp; Time
              </label>
              <input
                id="chamber-date-time"
                type="datetime-local"
                value={cleaningTime}
                onChange={(e) => setCleaningTime(e.target.value)}
                required
                className="w-full min-h-[42px] rounded-xl border bg-background px-3 text-sm text-foreground"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-2xl border bg-muted/30 p-3.5">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-primary"
            />
            <span className="text-xs leading-relaxed text-foreground">
              <strong>I confirm the microfiber collection chamber has been emptied.</strong> All
              accumulated microfibres have been safely removed into a storage pouch or bin (not
              flushed down the drain).
            </span>
          </label>

          <div className="space-y-1.5">
            <label htmlFor="chamber-weight-g" className="text-xs font-semibold text-foreground">
              Collected Microfiber Weight (g) — Optional · Self-reported
            </label>
            <input
              id="chamber-weight-g"
              type="number"
              step="0.1"
              min={0}
              max={10000}
              value={weightInput}
              onChange={(e) => setWeightInput(e.target.value)}
              placeholder="e.g. 12.4 (leave blank if unweighed)"
              className="w-full min-h-[42px] rounded-xl border bg-background px-3 text-sm text-foreground"
            />
            <p className="text-[11px] text-muted-foreground">
              Marked strictly as user self-reported. Partner or certified lab scale weights are
              tracked separately.
            </p>
          </div>

          {cameraTarget && (
            <div className="space-y-2 rounded-2xl border bg-black p-3">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="h-44 w-full rounded-xl object-cover"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-white/80">
                  {cameraTarget === "collected"
                    ? "Frame collected microfibre material"
                    : "Frame emptied collection chamber"}
                </span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={stopCaptureCamera}
                    className="h-8 gap-1 text-xs"
                  >
                    <CameraOff className="h-3.5 w-3.5" />
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={snapPhotoFromCamera}
                    className="h-8 gap-1 text-xs"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    Capture Photo
                  </Button>
                </div>
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="chamber-collected-photo"
                className="text-xs font-semibold text-foreground"
              >
                Collected Material Photo (Optional)
              </label>
              <div className="flex gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={cameraBusy}
                  onClick={() => void startCaptureCamera("collected")}
                  className="min-h-[40px] flex-1 gap-1.5 text-xs"
                >
                  <Camera className="h-3.5 w-3.5 text-primary" />
                  Camera
                </Button>
                <label
                  htmlFor="chamber-collected-photo"
                  className="flex min-h-[40px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed bg-muted/30 px-2.5 text-xs font-medium text-muted-foreground hover:bg-muted"
                >
                  <ImageUp className="h-3.5 w-3.5 text-primary" />
                  {collectedPhoto ? "Replace" : "Upload"}
                </label>
              </div>
              <input
                id="chamber-collected-photo"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                capture="environment"
                onChange={(e) => void handlePhotoChange(e, setCollectedPhoto)}
                className="sr-only"
              />
              {collectedPhoto && (
                <img
                  src={collectedPhoto}
                  alt="Collected microfiber preview"
                  className="mt-1 h-20 w-full rounded-xl border object-cover"
                />
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="chamber-emptied-photo"
                className="text-xs font-semibold text-foreground"
              >
                Emptied Chamber Photo (Optional)
              </label>
              <div className="flex gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={cameraBusy}
                  onClick={() => void startCaptureCamera("emptied")}
                  className="min-h-[40px] flex-1 gap-1.5 text-xs"
                >
                  <Camera className="h-3.5 w-3.5 text-primary" />
                  Camera
                </Button>
                <label
                  htmlFor="chamber-emptied-photo"
                  className="flex min-h-[40px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed bg-muted/30 px-2.5 text-xs font-medium text-muted-foreground hover:bg-muted"
                >
                  <ImageUp className="h-3.5 w-3.5 text-primary" />
                  {emptiedPhoto ? "Replace" : "Upload"}
                </label>
              </div>
              <input
                id="chamber-emptied-photo"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                capture="environment"
                onChange={(e) => void handlePhotoChange(e, setEmptiedPhoto)}
                className="sr-only"
              />
              {emptiedPhoto && (
                <img
                  src={emptiedPhoto}
                  alt="Emptied chamber preview"
                  className="mt-1 h-20 w-full rounded-xl border object-cover"
                />
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="chamber-notes" className="text-xs font-semibold text-foreground">
              Notes (Optional)
            </label>
            <input
              id="chamber-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Dried lint transferred to Pouch #2, gasket wiped clean"
              className="w-full min-h-[42px] rounded-xl border bg-background px-3 text-sm text-foreground"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                stopCaptureCamera();
                onClose();
              }}
              className="min-h-[44px]"
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting} className="min-h-[44px] gap-2">
              <CheckCircle2 className="h-4 w-4" />
              {submitting ? "Confirming..." : "Confirm Chamber Cleaned"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
