// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  buildCompanyFilterQrJson,
  buildFilterQrStickerUrl,
  COMPANY_QR_SPEC,
  parseFilterQrPayload,
} from "./qr-parser";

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

  it("builds round-trippable filter QR sticker URLs with sensor_mode", () => {
    const stickerUrl = buildFilterQrStickerUrl("https://microtrap.aqua-nova.app", {
      qrToken: "QR_998877",
      deviceId: "DEV-005",
      sensorMode: "flow_only",
      endpoint: "http://192.168.1.50/data",
    });
    const roundTrip = parseFilterQrPayload(stickerUrl);
    expect(roundTrip?.deviceId).toBe("DEV-005");
    expect(roundTrip?.qrToken).toBe("QR_998877");
    expect(roundTrip?.sensorMode).toBe("flow_only");
    expect(roundTrip?.endpoint).toBe("http://192.168.1.50/data");
  });

  it("builds standardized Company QR v1.0 JSON with sensor_mode and no secret deviceKey", () => {
    const json = buildCompanyFilterQrJson({
      filterId: "dev-701",
      qrToken: "QR_factory_701",
      claimCode: "mt-9x2k",
      sensorMode: "flow_only",
      modelName: "MicroTrap Home v2",
      mfgCode: "mt-mfg-001",
      environment: "PRODUCTION",
    });
    const parsedObj = JSON.parse(json) as Record<string, string>;
    expect(parsedObj["filter_id"]).toBe("DEV-701");
    expect(parsedObj["qr_token"]).toBe("QR_factory_701");
    expect(parsedObj["claim_code"]).toBe("MT-9X2K");
    expect(parsedObj["sensor_mode"]).toBe("flow_only");
    for (const forbidden of COMPANY_QR_SPEC.forbiddenFields) {
      expect(parsedObj[forbidden]).toBeUndefined();
    }

    const reparsed = parseFilterQrPayload(json);
    expect(reparsed?.deviceId).toBe("DEV-701");
    expect(reparsed?.sensorMode).toBe("flow_only");
    expect(reparsed?.modelName).toBe("MicroTrap Home v2");
    expect(reparsed?.mfgCode).toBe("MT-MFG-001");
  });

  it("parses structured TEST JSON payloads with filter_id, claim_code, qr_token, and environment", () => {
    const payload = JSON.stringify({
      filter_id: "DEV-635",
      claim_code: "MT-C6YU",
      qr_token: "EVE6AYXJ8XB9NBG4PWYFWRQP",
      environment: "TEST",
    });
    const parsed = parseFilterQrPayload(payload);
    expect(parsed).toEqual({
      raw: payload,
      deviceId: "DEV-635",
      claimCode: "MT-C6YU",
      qrToken: "EVE6AYXJ8XB9NBG4PWYFWRQP",
      environment: "TEST",
    });
  });

  it("parses snake_case URL params and 4-char or 8-char claim codes", () => {
    const parsed = parseFilterQrPayload(
      "https://microtrap.app/?filter_id=dev-635&claim_code=mt-c6yu&qr_token=EVE6AYXJ8XB9NBG4PWYFWRQP&environment=test",
    );
    expect(parsed?.deviceId).toBe("DEV-635");
    expect(parsed?.claimCode).toBe("MT-C6YU");
    expect(parsed?.qrToken).toBe("EVE6AYXJ8XB9NBG4PWYFWRQP");
    expect(parsed?.environment).toBe("TEST");
    expect(parseFilterQrPayload("MT-C6YU")?.claimCode).toBe("MT-C6YU");
    expect(parseFilterQrPayload("MT-ABCD-1234")?.claimCode).toBe("MT-ABCD-1234");
  });

  it("flags invalid filter_id or environment inside JSON payloads instead of silently dropping them", () => {
    const badFilter = parseFilterQrPayload(
      JSON.stringify({
        filter_id: "BAD_ID",
        qr_token: "EVE6AYXJ8XB9NBG4PWYFWRQP",
        environment: "TEST",
      }),
    );
    expect(badFilter?.invalidReason).toContain("Invalid Filter ID");

    const badEnv = parseFilterQrPayload(
      JSON.stringify({
        filter_id: "DEV-635",
        qr_token: "EVE6AYXJ8XB9NBG4PWYFWRQP",
        environment: "STAGING",
      }),
    );
    expect(badEnv?.invalidReason).toContain("Unsupported QR environment");
  });
});
