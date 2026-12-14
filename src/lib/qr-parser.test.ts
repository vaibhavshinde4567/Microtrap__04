// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildFilterQrStickerUrl, parseFilterQrPayload } from "./qr-parser";

describe("Filter QR payload parser & sticker builder", () => {
  it("parses full MicroTrap QR sticker URLs including ESP32 endpoint", () => {
    const parsed = parseFilterQrPayload(
      "https://microtrap.app/?qr=QR_abc123XYZ&device=dev-007&endpoint=http://192.168.4.1/data&ws=ws://192.168.4.1:81",
    );
    expect(parsed).toEqual({
      raw: "https://microtrap.app/?qr=QR_abc123XYZ&device=dev-007&endpoint=http://192.168.4.1/data&ws=ws://192.168.4.1:81",
      deviceId: "DEV-007",
      qrToken: "QR_abc123XYZ",
      endpoint: "http://192.168.4.1/data",
      wsUrl: "ws://192.168.4.1:81/",
    });
  });

  it("parses JSON QR sticker payloads and rejects unsafe endpoint protocols", () => {
    const parsed = parseFilterQrPayload(
      JSON.stringify({
        deviceId: "DEV-101",
        qrToken: "QR_secure99",
        endpoint: "javascript:alert(1)",
        wsUrl: "wss://esp.example.com/ws",
      }),
    );
    expect(parsed).toEqual({
      raw: expect.any(String),
      deviceId: "DEV-101",
      qrToken: "QR_secure99",
      wsUrl: "wss://esp.example.com/ws",
    });
    expect(parsed?.endpoint).toBeUndefined();
  });

  it("parses plain device IDs and standalone QR tokens", () => {
    expect(parseFilterQrPayload("dev-042")).toEqual({
      raw: "dev-042",
      deviceId: "DEV-042",
    });
    expect(parseFilterQrPayload("QR_tokenValue123")).toEqual({
      raw: "QR_tokenValue123",
      qrToken: "QR_tokenValue123",
    });
    expect(parseFilterQrPayload("invalid")).toBeNull();
  });

  it("builds round-trippable filter QR sticker URLs", () => {
    const stickerUrl = buildFilterQrStickerUrl("https://microtrap.aqua-nova.app", {
      qrToken: "QR_998877",
      deviceId: "DEV-005",
      endpoint: "http://192.168.1.50/data",
    });
    const roundTrip = parseFilterQrPayload(stickerUrl);
    expect(roundTrip?.deviceId).toBe("DEV-005");
    expect(roundTrip?.qrToken).toBe("QR_998877");
    expect(roundTrip?.endpoint).toBe("http://192.168.1.50/data");
  });
});
