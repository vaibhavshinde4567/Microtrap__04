export interface CameraDeviceInfo {
  deviceId: string;
  label: string;
}

export function buildCameraConstraintAttempts(
  preferredDeviceId?: string,
  preferFacing: "environment" | "user" = "environment",
): MediaStreamConstraints[] {
  const attempts: MediaStreamConstraints[] = [];
  if (preferredDeviceId) {
    attempts.push({
      video: {
        deviceId: { exact: preferredDeviceId },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
    attempts.push({
      video: { deviceId: { exact: preferredDeviceId } },
      audio: false,
    });
  }
  attempts.push({
    video: {
      facingMode: { ideal: preferFacing },
      width: { ideal: 1280 },
      height: { ideal: 720 },
    },
    audio: false,
  });
  attempts.push({
    video: { facingMode: preferFacing },
    audio: false,
  });
  attempts.push({
    video: true,
    audio: false,
  });
  return attempts;
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxDimension: number,
): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: 1, height: 1 };
  }
  const largest = Math.max(width, height);
  if (largest <= maxDimension) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const scale = maxDimension / largest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function describeCameraError(err: unknown, isSecureContext = true): string {
  if (!isSecureContext) {
    return "Live camera requires a secure HTTPS connection (or localhost). Open the HTTPS URL or use 'Scan Photo' instead.";
  }
  if (err && typeof err === "object" && "name" in err) {
    const name = String((err as { name?: unknown }).name ?? "");
    const message =
      "message" in err ? String((err as { message?: unknown }).message ?? "").toLowerCase() : "";

    if (
      name === "NotAllowedError" ||
      name === "PermissionDeniedError" ||
      name === "SecurityError"
    ) {
      if (message.includes("policy") || message.includes("permissions")) {
        return "Camera access is restricted by the browser or embed permissions policy. Try opening MicroTrap in a new tab or use 'Scan Photo'.";
      }
      return "Camera permission was denied. Allow camera access in your browser site settings and tap Retry, or use 'Scan Photo'.";
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      return "No camera was found on this device. Use 'Scan Photo' to upload a QR picture or paste the filter code.";
    }
    if (name === "NotReadableError" || name === "TrackStartError") {
      return "Camera is currently busy in another app or browser tab. Close the other camera stream and try again.";
    }
    if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") {
      return "Your camera could not match the requested resolution. Try switching cameras or use 'Scan Photo'.";
    }
  }
  return "Unable to start the camera. You can upload a photo of the QR sticker or enter the Filter ID manually.";
}

export async function acquireCameraStream(
  preferredDeviceId?: string,
  preferFacing: "environment" | "user" = "environment",
): Promise<MediaStream> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("MediaDevicesUnavailable");
  }

  const attempts = buildCameraConstraintAttempts(preferredDeviceId, preferFacing);
  let lastError: unknown = null;

  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      lastError = err;
      const name =
        err && typeof err === "object" && "name" in err
          ? String((err as { name?: unknown }).name ?? "")
          : "";
      // Permission / hardware-busy errors won't resolve by relaxing constraints
      if (
        name === "NotAllowedError" ||
        name === "PermissionDeniedError" ||
        name === "SecurityError" ||
        name === "NotReadableError"
      ) {
        throw err;
      }
    }
  }

  throw lastError ?? new Error("Unable to acquire camera stream");
}

export async function listVideoInputDevices(): Promise<CameraDeviceInfo[]> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all
      .filter((d) => d.kind === "videoinput" && Boolean(d.deviceId))
      .map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label?.trim() || `Camera ${idx + 1}`,
      }));
  } catch {
    return [];
  }
}
