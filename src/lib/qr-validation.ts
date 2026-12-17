import type { QrEnvironment } from "@/lib/qr-parser";

export type QrValidationStatus = "valid" | "unregistered" | "invalid" | "expired" | "revoked";

export type QrValidationCode =
  | "VALID"
  | "UNREGISTERED_QR"
  | "INVALID_QR"
  | "INVALID_CLAIM_CODE"
  | "QR_EXPIRED"
  | "QR_REVOKED"
  | "OWNED_BY_OTHER";

export type QrOwnershipStatus = "unclaimed" | "claimed" | "owned_by_you" | "owned_by_other";

export interface FilterRecordForQrValidation {
  id: number;
  filterId: string;
  qrCodeToken: string;
  claimCode: string | null;
  qrRevoked: boolean;
  status: string;
  installationStatus: string;
  userId: number | null;
  modelName: string;
  sensorMode?: string | null | undefined;
}

export interface QrValidationRequestInput {
  token?: string | undefined;
  deviceId?: string | undefined;
  claimCode?: string | undefined;
  environment?: string | undefined;
  forClaim?: boolean;
}

export interface QrValidationOutcome {
  found: boolean;
  valid: boolean;
  validationStatus: QrValidationStatus;
  code: QrValidationCode;
  environment: QrEnvironment;
  isTestQr: boolean;
  filterId: string | null;
  modelName: string | null;
  sensorMode?: string | null | undefined;
  installationStatus: string | null;
  qrRevoked: boolean;
  qrExpired: boolean;
  claimCodeRequired: boolean;
  ownershipStatus: QrOwnershipStatus;
  message: string;
}

export function normalizeQrEnvironment(rawEnv: string | null | undefined): {
  environment: QrEnvironment;
  valid: boolean;
  rawNormalized: string;
} {
  const clean = (rawEnv ?? "").trim().toUpperCase();
  if (!clean || clean === "PRODUCTION" || clean === "PROD") {
    return { environment: "PRODUCTION", valid: true, rawNormalized: clean || "PRODUCTION" };
  }
  if (clean === "TEST") {
    return { environment: "TEST", valid: true, rawNormalized: "TEST" };
  }
  return { environment: "PRODUCTION", valid: false, rawNormalized: clean };
}

export function isValidFilterIdFormat(deviceId: string): boolean {
  return /^(DEV-\d{3,8}|MT-PRO-\d{3,8}|MT-IND-\d{3,8}|MT-\d{3,8})$/.test(deviceId);
}

export function isValidClaimCodeFormat(claimCode: string): boolean {
  return /^MT-[A-Z0-9]{4}(?:-[A-Z0-9]{4})?$/.test(claimCode);
}

export function evaluateQrValidation(params: {
  request: QrValidationRequestInput;
  foundFilter: FilterRecordForQrValidation | null | undefined;
  activeOwnerUserIds: number[];
  requesterUserId: number | null;
}): QrValidationOutcome {
  const cleanToken = params.request.token?.trim() ?? "";
  const cleanDeviceId = params.request.deviceId?.trim().toUpperCase() ?? "";
  const cleanClaimCode = params.request.claimCode?.trim().toUpperCase() ?? "";
  const envCheck = normalizeQrEnvironment(params.request.environment);
  const environment = envCheck.environment;
  const isTestQr = environment === "TEST";
  const foundFilter = params.foundFilter ?? null;

  if (!envCheck.valid) {
    return {
      found: Boolean(foundFilter),
      valid: false,
      validationStatus: "invalid",
      code: "INVALID_QR",
      environment,
      isTestQr,
      filterId: cleanDeviceId || foundFilter?.filterId || null,
      modelName: foundFilter?.modelName ?? null,
      installationStatus: foundFilter?.installationStatus ?? null,
      qrRevoked: false,
      qrExpired: false,
      claimCodeRequired: false,
      ownershipStatus: "unclaimed",
      message: `Unsupported QR environment "${envCheck.rawNormalized}". Expected TEST or PRODUCTION.`,
    };
  }

  if (cleanDeviceId && !isValidFilterIdFormat(cleanDeviceId)) {
    return {
      found: false,
      valid: false,
      validationStatus: "invalid",
      code: "INVALID_QR",
      environment,
      isTestQr,
      filterId: cleanDeviceId,
      modelName: null,
      installationStatus: null,
      qrRevoked: false,
      qrExpired: false,
      claimCodeRequired: false,
      ownershipStatus: "unclaimed",
      message: `Invalid Filter ID "${cleanDeviceId}". Expected a registered MicroTrap ID (e.g. DEV-001 or DEV-635).`,
    };
  }

  if (cleanClaimCode && !isValidClaimCodeFormat(cleanClaimCode)) {
    return {
      found: Boolean(foundFilter),
      valid: false,
      validationStatus: "invalid",
      code: "INVALID_CLAIM_CODE",
      environment,
      isTestQr,
      filterId: cleanDeviceId || foundFilter?.filterId || null,
      modelName: foundFilter?.modelName ?? null,
      installationStatus: foundFilter?.installationStatus ?? null,
      qrRevoked: false,
      qrExpired: false,
      claimCodeRequired: false,
      ownershipStatus: "unclaimed",
      message: `Invalid Claim Code format "${cleanClaimCode}". Expected MT-XXXX or MT-XXXX-XXXX.`,
    };
  }

  if (!foundFilter) {
    return {
      found: false,
      valid: false,
      validationStatus: "unregistered",
      code: "UNREGISTERED_QR",
      environment,
      isTestQr,
      filterId: cleanDeviceId || null,
      modelName: null,
      installationStatus: null,
      qrRevoked: false,
      qrExpired: false,
      claimCodeRequired: false,
      ownershipStatus: "unclaimed",
      message: isTestQr
        ? `Unregistered TEST QR code: Filter ${cleanDeviceId || "unit"} and token are not registered in the database. Test QR payloads still require a registered filter record.`
        : "Unregistered QR code: No registered MicroTrap filter matched that QR token, claim code, or Filter ID.",
    };
  }

  // Ensure token/claim and deviceId belong to the same registered filter
  if (cleanDeviceId && foundFilter.filterId.toUpperCase() !== cleanDeviceId) {
    return {
      found: true,
      valid: false,
      validationStatus: "invalid",
      code: "INVALID_QR",
      environment,
      isTestQr,
      filterId: foundFilter.filterId,
      modelName: foundFilter.modelName,
      installationStatus: foundFilter.installationStatus,
      qrRevoked: false,
      qrExpired: false,
      claimCodeRequired: false,
      ownershipStatus: "unclaimed",
      message: `Invalid QR payload: QR token or claim code belongs to ${foundFilter.filterId}, not ${cleanDeviceId}.`,
    };
  }

  const tokenMismatch = Boolean(cleanToken && foundFilter.qrCodeToken !== cleanToken);
  const statusLower = foundFilter.status.trim().toLowerCase();
  const installLower = foundFilter.installationStatus.trim().toLowerCase();

  if (
    foundFilter.qrRevoked ||
    statusLower === "revoked" ||
    installLower === "revoked" ||
    tokenMismatch
  ) {
    return {
      found: true,
      valid: false,
      validationStatus: "revoked",
      code: "QR_REVOKED",
      environment,
      isTestQr,
      filterId: foundFilter.filterId,
      modelName: foundFilter.modelName,
      installationStatus: foundFilter.installationStatus,
      qrRevoked: true,
      qrExpired: false,
      claimCodeRequired: false,
      ownershipStatus: "unclaimed",
      message: tokenMismatch
        ? "This QR sticker token is invalid or has been revoked after replacement. Scan the latest QR code on the unit."
        : "This QR identity has been revoked. Please request a replacement QR code.",
    };
  }

  if (statusLower === "expired" || installLower === "expired") {
    return {
      found: true,
      valid: false,
      validationStatus: "expired",
      code: "QR_EXPIRED",
      environment,
      isTestQr,
      filterId: foundFilter.filterId,
      modelName: foundFilter.modelName,
      installationStatus: foundFilter.installationStatus,
      qrRevoked: false,
      qrExpired: true,
      claimCodeRequired: false,
      ownershipStatus: "unclaimed",
      message:
        "This MicroTrap filter QR code has expired. Issue a replacement QR sticker to continue.",
    };
  }

  const hasOwner = params.activeOwnerUserIds.length > 0 || foundFilter.userId !== null;
  let ownershipStatus: QrOwnershipStatus = "unclaimed";
  if (hasOwner) {
    if (params.requesterUserId !== null) {
      const isMine =
        params.activeOwnerUserIds.includes(params.requesterUserId) ||
        (params.activeOwnerUserIds.length === 0 && foundFilter.userId === params.requesterUserId);
      ownershipStatus = isMine ? "owned_by_you" : "owned_by_other";
    } else {
      ownershipStatus = "claimed";
    }
  }

  if (ownershipStatus === "owned_by_other") {
    return {
      found: true,
      valid: true,
      validationStatus: "valid",
      code: params.request.forClaim ? "OWNED_BY_OTHER" : "VALID",
      environment,
      isTestQr,
      filterId: foundFilter.filterId,
      modelName: foundFilter.modelName,
      installationStatus: foundFilter.installationStatus,
      qrRevoked: false,
      qrExpired: false,
      claimCodeRequired: false,
      ownershipStatus,
      message:
        "This Micro Trap filter is already claimed by another account. Ask the previous owner to unpair it or submit an ownership check.",
    };
  }

  if (ownershipStatus === "owned_by_you" || ownershipStatus === "claimed") {
    return {
      found: true,
      valid: true,
      validationStatus: "valid",
      code: "VALID",
      environment,
      isTestQr,
      filterId: foundFilter.filterId,
      modelName: foundFilter.modelName,
      sensorMode: foundFilter.sensorMode ?? "flow_only",
      installationStatus: foundFilter.installationStatus,
      qrRevoked: false,
      qrExpired: false,
      claimCodeRequired: false,
      ownershipStatus,
      message:
        ownershipStatus === "owned_by_you"
          ? `${isTestQr ? "TEST " : ""}Filter ${foundFilter.filterId} is verified and linked to your account.`
          : `Filter ${foundFilter.filterId} is registered and currently claimed. Sign in to verify ownership.`,
    };
  }

  // Unclaimed unit verification: require valid claimCode / qrToken match
  if (foundFilter.claimCode) {
    const expectedClaim = foundFilter.claimCode.toUpperCase();
    const matchesClaim = Boolean(cleanClaimCode && cleanClaimCode === expectedClaim);
    const matchesToken = Boolean(cleanToken && cleanToken === foundFilter.qrCodeToken);

    if (cleanClaimCode && !matchesClaim) {
      return {
        found: true,
        valid: false,
        validationStatus: "invalid",
        code: "INVALID_CLAIM_CODE",
        environment,
        isTestQr,
        filterId: foundFilter.filterId,
        modelName: foundFilter.modelName,
        installationStatus: foundFilter.installationStatus,
        qrRevoked: false,
        qrExpired: false,
        claimCodeRequired: true,
        ownershipStatus: "unclaimed",
        message: "The one-time claim code does not match this registered filter unit.",
      };
    }

    if (params.request.forClaim && !matchesClaim && !matchesToken) {
      return {
        found: true,
        valid: false,
        validationStatus: "invalid",
        code: "INVALID_CLAIM_CODE",
        environment,
        isTestQr,
        filterId: foundFilter.filterId,
        modelName: foundFilter.modelName,
        installationStatus: foundFilter.installationStatus,
        qrRevoked: false,
        qrExpired: false,
        claimCodeRequired: true,
        ownershipStatus: "unclaimed",
        message:
          "Enter the one-time claim code printed on this filter (e.g. MT-XXXX or MT-XXXX-XXXX) or scan its QR sticker.",
      };
    }
  } else if (params.request.forClaim && !cleanToken) {
    return {
      found: true,
      valid: false,
      validationStatus: "invalid",
      code: "INVALID_CLAIM_CODE",
      environment,
      isTestQr,
      filterId: foundFilter.filterId,
      modelName: foundFilter.modelName,
      installationStatus: foundFilter.installationStatus,
      qrRevoked: false,
      qrExpired: false,
      claimCodeRequired: false,
      ownershipStatus: "unclaimed",
      message: "Scan a valid QR sticker token to verify and claim this registered filter.",
    };
  }

  return {
    found: true,
    valid: true,
    validationStatus: "valid",
    code: "VALID",
    environment,
    isTestQr,
    filterId: foundFilter.filterId,
    modelName: foundFilter.modelName,
    sensorMode: foundFilter.sensorMode ?? "flow_only",
    installationStatus: foundFilter.installationStatus,
    qrRevoked: false,
    qrExpired: false,
    claimCodeRequired: Boolean(foundFilter.claimCode),
    ownershipStatus: "unclaimed",
    message: isTestQr
      ? `Verified TEST QR for registered unit ${foundFilter.filterId}. Ready to link.`
      : `Verified QR for registered unit ${foundFilter.filterId}. Ready to link.`,
  };
}
