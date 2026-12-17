// @vitest-environment node
import { describe, expect, it } from "vitest";
import { evaluateQrValidation, type FilterRecordForQrValidation } from "./qr-validation";

function makeFilter(
  overrides: Partial<FilterRecordForQrValidation> = {},
): FilterRecordForQrValidation {
  return {
    id: 635,
    filterId: "DEV-635",
    qrCodeToken: "EVE6AYXJ8XB9NBG4PWYFWRQP",
    claimCode: "MT-C6YU",
    qrRevoked: false,
    status: "active",
    installationStatus: "installed",
    userId: null,
    modelName: "MicroTrap Pro v2",
    ...overrides,
  };
}

describe("Server-side QR validation (evaluateQrValidation)", () => {
  it("rejects unregistered TEST QR payloads instead of auto-provisioning", () => {
    const res = evaluateQrValidation({
      request: {
        deviceId: "DEV-635",
        claimCode: "MT-C6YU",
        token: "EVE6AYXJ8XB9NBG4PWYFWRQP",
        environment: "TEST",
        forClaim: true,
      },
      foundFilter: null,
      activeOwnerUserIds: [],
      requesterUserId: 10,
    });

    expect(res.found).toBe(false);
    expect(res.valid).toBe(false);
    expect(res.validationStatus).toBe("unregistered");
    expect(res.code).toBe("UNREGISTERED_QR");
    expect(res.environment).toBe("TEST");
    expect(res.isTestQr).toBe(true);
    expect(res.message.toLowerCase()).toContain("unregistered test qr");
  });

  it("validates a registered TEST filter when token, deviceId, and claimCode all match", () => {
    const res = evaluateQrValidation({
      request: {
        deviceId: "DEV-635",
        claimCode: "MT-C6YU",
        token: "EVE6AYXJ8XB9NBG4PWYFWRQP",
        environment: "TEST",
        forClaim: true,
      },
      foundFilter: makeFilter(),
      activeOwnerUserIds: [],
      requesterUserId: 10,
    });

    expect(res.found).toBe(true);
    expect(res.valid).toBe(true);
    expect(res.validationStatus).toBe("valid");
    expect(res.environment).toBe("TEST");
    expect(res.isTestQr).toBe(true);
    expect(res.sensorMode).toBe("flow_only");
    expect(res.ownershipStatus).toBe("unclaimed");
  });

  it("distinguishes PRODUCTION QR defaults when environment is omitted", () => {
    const res = evaluateQrValidation({
      request: {
        deviceId: "DEV-635",
        claimCode: "MT-C6YU",
        token: "EVE6AYXJ8XB9NBG4PWYFWRQP",
      },
      foundFilter: makeFilter(),
      activeOwnerUserIds: [],
      requesterUserId: null,
    });

    expect(res.valid).toBe(true);
    expect(res.environment).toBe("PRODUCTION");
    expect(res.isTestQr).toBe(false);
  });

  it("returns meaningful errors for revoked, expired, mismatched, and invalid claim code states", () => {
    const revokedToken = evaluateQrValidation({
      request: {
        deviceId: "DEV-635",
        token: "OLD_REVOKED_TOKEN",
        environment: "TEST",
      },
      foundFilter: makeFilter(),
      activeOwnerUserIds: [],
      requesterUserId: 10,
    });
    expect(revokedToken.valid).toBe(false);
    expect(revokedToken.validationStatus).toBe("revoked");
    expect(revokedToken.code).toBe("QR_REVOKED");
    expect(revokedToken.qrRevoked).toBe(true);

    const revokedFlag = evaluateQrValidation({
      request: { deviceId: "DEV-635", token: "EVE6AYXJ8XB9NBG4PWYFWRQP" },
      foundFilter: makeFilter({ qrRevoked: true }),
      activeOwnerUserIds: [],
      requesterUserId: 10,
    });
    expect(revokedFlag.validationStatus).toBe("revoked");

    const expired = evaluateQrValidation({
      request: { deviceId: "DEV-635", token: "EVE6AYXJ8XB9NBG4PWYFWRQP" },
      foundFilter: makeFilter({ status: "expired" }),
      activeOwnerUserIds: [],
      requesterUserId: 10,
    });
    expect(expired.valid).toBe(false);
    expect(expired.validationStatus).toBe("expired");
    expect(expired.code).toBe("QR_EXPIRED");
    expect(expired.qrExpired).toBe(true);

    const wrongClaim = evaluateQrValidation({
      request: {
        deviceId: "DEV-635",
        claimCode: "MT-9999",
        token: "EVE6AYXJ8XB9NBG4PWYFWRQP",
        forClaim: true,
      },
      foundFilter: makeFilter(),
      activeOwnerUserIds: [],
      requesterUserId: 10,
    });
    expect(wrongClaim.valid).toBe(false);
    expect(wrongClaim.validationStatus).toBe("invalid");
    expect(wrongClaim.code).toBe("INVALID_CLAIM_CODE");

    const deviceMismatch = evaluateQrValidation({
      request: {
        deviceId: "DEV-999",
        token: "EVE6AYXJ8XB9NBG4PWYFWRQP",
      },
      foundFilter: makeFilter(),
      activeOwnerUserIds: [],
      requesterUserId: 10,
    });
    expect(deviceMismatch.valid).toBe(false);
    expect(deviceMismatch.validationStatus).toBe("invalid");
    expect(deviceMismatch.code).toBe("INVALID_QR");
  });

  it("enforces server-side ownership checks (never treats QR payload as proof of ownership)", () => {
    const ownedByOther = evaluateQrValidation({
      request: {
        deviceId: "DEV-635",
        claimCode: "MT-C6YU",
        token: "EVE6AYXJ8XB9NBG4PWYFWRQP",
        environment: "TEST",
        forClaim: true,
      },
      foundFilter: makeFilter({ userId: 77, claimCode: null }),
      activeOwnerUserIds: [77],
      requesterUserId: 10,
    });
    expect(ownedByOther.ownershipStatus).toBe("owned_by_other");
    expect(ownedByOther.code).toBe("OWNED_BY_OTHER");

    const ownedByYou = evaluateQrValidation({
      request: {
        deviceId: "DEV-635",
        token: "EVE6AYXJ8XB9NBG4PWYFWRQP",
        forClaim: true,
      },
      foundFilter: makeFilter({ userId: 10, claimCode: null }),
      activeOwnerUserIds: [10],
      requesterUserId: 10,
    });
    expect(ownedByYou.ownershipStatus).toBe("owned_by_you");
    expect(ownedByYou.valid).toBe(true);
  });
});
