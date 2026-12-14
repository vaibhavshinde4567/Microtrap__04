import { describe, expect, it } from "vitest";
import {
  buildCameraConstraintAttempts,
  computeScaledDimensions,
  describeCameraError,
} from "./camera";

describe("camera helpers", () => {
  it("builds constraint fallback chain ending with unconstrained video: true", () => {
    const attempts = buildCameraConstraintAttempts("cam-back-1", "environment");
    expect(attempts.length).toBeGreaterThanOrEqual(4);
    expect(attempts[0]?.video).toMatchObject({ deviceId: { exact: "cam-back-1" } });
    expect(attempts[attempts.length - 1]).toEqual({ video: true, audio: false });
  });

  it("scales large dimensions proportionally while leaving smaller ones unchanged", () => {
    expect(computeScaledDimensions(1920, 1080, 640)).toEqual({ width: 640, height: 360 });
    expect(computeScaledDimensions(480, 360, 640)).toEqual({ width: 480, height: 360 });
    expect(computeScaledDimensions(0, 100, 640)).toEqual({ width: 1, height: 1 });
  });

  it("provides specific actionable diagnostics for permission, hardware, and busy errors", () => {
    expect(describeCameraError({ name: "NotAllowedError" }, true)).toContain("permission");
    expect(describeCameraError({ name: "NotFoundError" }, true)).toContain("No camera");
    expect(describeCameraError({ name: "NotReadableError" }, true)).toContain("busy");
    expect(describeCameraError(new Error("x"), false)).toContain("HTTPS");
  });
});
