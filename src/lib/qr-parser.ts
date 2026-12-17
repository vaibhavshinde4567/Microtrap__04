import type { SensorMode } from "./esp32.ts";

export type QrEnvironment = "TEST" | "PRODUCTION";

export interface ParsedFilterQr {
  raw: string;
  deviceId?: string | undefined;
  qrToken?: string | undefined;
  claimCode?: string | undefined;
  environment?: QrEnvironment | undefined;
  sensorMode?: SensorMode | undefined;
  modelName?: string | undefined;
  mfgCode?: string | undefined;
  invalidReason?: string | undefined;
  pouchCode?: string | undefined;
  pouchToken?: string | undefined;
  endpoint?: string | undefined;
  wsUrl?: string | undefined;
}

export const COMPANY_QR_SPEC = {
  version: "1.0",
  requiredFields: ["filter_id", "qr_token", "claim_code", "sensor_mode"] as const,
  optionalFields: ["model", "mfg_code", "environment", "endpoint", "wsUrl"] as const,
  forbiddenFields: ["deviceKey", "device_key", "deviceKeyHash"] as const,
  defaultSensorMode: "flow_only" as SensorMode,
  summary:
    "Factory QR stickers carry filter_id, qr_token, one-time claim_code, and sensor_mode ('flow_only' for YF-S201 units). Secret deviceKey values stay inside ESP8266 firmware and are never printed on QR stickers.",
};

export function buildCompanyFilterQrJson(opts: {
  filterId: string;
  qrToken: string;
  claimCode?: string | null | undefined;
  sensorMode?: SensorMode | undefined;
  modelName?: string | undefined;
  mfgCode?: string | undefined;
  environment?: QrEnvironment | undefined;
}): string {
  const payload: Record<string, string> = {
    filter_id: opts.filterId.trim().toUpperCase(),
    qr_token: opts.qrToken.trim(),
    sensor_mode: opts.sensorMode ?? "flow_only",
  };
  if (opts.claimCode && opts.claimCode.trim()) {
    payload["claim_code"] = opts.claimCode.trim().toUpperCase();
  }
  if (opts.modelName && opts.modelName.trim()) {
    payload["model"] = opts.modelName.trim();
  }
  if (opts.mfgCode && opts.mfgCode.trim()) {
    payload["mfg_code"] = opts.mfgCode.trim().toUpperCase();
  }
  if (opts.environment) {
    payload["environment"] = opts.environment;
  }
  return JSON.stringify(payload);
}

function sanitizeHttpUrl(candidate: unknown): string | undefined {
  if (typeof candidate !== "string") return undefined;
  const trimmed = candidate.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function sanitizeWsUrl(candidate: unknown): string | undefined {
  if (typeof candidate !== "string") return undefined;
  const trimmed = candidate.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "ws:" || parsed.protocol === "wss:") {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function normalizeDeviceId(candidate: unknown): string | undefined {
  if (typeof candidate !== "string") return undefined;
  const clean = candidate.trim().toUpperCase();
  if (!clean) return undefined;
  if (/^(DEV-\d{3,8}|MT-PRO-\d{3,8}|MT-IND-\d{3,8}|MT-\d{3,8})$/.test(clean)) {
    return clean;
  }
  return undefined;
}

function normalizeClaimCode(candidate: unknown): string | undefined {
  if (typeof candidate !== "string") return undefined;
  const clean = candidate.trim().toUpperCase();
  if (!clean) return undefined;
  if (/^MT-[A-Z0-9]{4}(?:-[A-Z0-9]{4})?$/.test(clean)) {
    return clean;
  }
  return undefined;
}

function normalizePouchCode(candidate: unknown): string | undefined {
  if (typeof candidate !== "string") return undefined;
  const clean = candidate.trim().toUpperCase();
  if (!clean) return undefined;
  if (/^POUCH-\d{3,8}$/.test(clean)) {
    return clean;
  }
  return undefined;
}

function normalizeEnvironment(candidate: unknown): QrEnvironment | undefined {
  if (typeof candidate !== "string") return undefined;
  const clean = candidate.trim().toUpperCase();
  if (!clean) return undefined;
  if (clean === "TEST") return "TEST";
  if (clean === "PRODUCTION" || clean === "PROD") return "PRODUCTION";
  return undefined;
}

function normalizeSensorMode(candidate: unknown): SensorMode | undefined {
  if (typeof candidate !== "string") return undefined;
  const clean = candidate.trim().toLowerCase();
  if (!clean) return undefined;
  if (clean === "flow_only" || clean === "flow-only" || clean === "flow") return "flow_only";
  if (clean === "multi_sensor" || clean === "multi-sensor" || clean === "multi") {
    return "multi_sensor";
  }
  return undefined;
}

function firstNonEmptyString(values: unknown[]): string | undefined {
  for (const val of values) {
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
  }
  return undefined;
}

/**
 * Parses QR code strings printed on MicroTrap filter stickers, pouch QR tags, or URLs.
 * Supports:
 * 1. App/device URLs: https://host/?qr=QR_xxx&device=DEV-001&claim=MT-XXXX-XXXX&sensor_mode=flow_only
 * 2. Company JSON stickers (camelCase or snake_case):
 *    - {"filter_id":"DEV-001","qr_token":"QR_xxx","claim_code":"MT-ABCD-1234","sensor_mode":"flow_only"}
 *    - {"filter_id":"DEV-635","claim_code":"MT-C6YU","qr_token":"EVE6AYXJ8XB9NBG4PWYFWRQP","environment":"TEST"}
 * 3. Plain device/claim/pouch codes: DEV-001, MT-PRO-102, MT-ABCD-1234, MT-C6YU, POUCH-001
 * 4. Plain QR tokens: QR_xxx, pouch_xxx
 */
export function parseFilterQrPayload(rawInput: string): ParsedFilterQr | null {
  const raw = rawInput.trim();
  if (!raw) return null;

  // 1. JSON format
  if (raw.startsWith("{") && raw.endsWith("}")) {
    try {
      const obj = JSON.parse(raw) as Record<string, unknown>;
      const rawDeviceCandidate = firstNonEmptyString([
        obj["deviceId"],
        obj["filterId"],
        obj["filter_id"],
        obj["device_id"],
        obj["device"],
        obj["id"],
      ]);
      const rawClaimCandidate = firstNonEmptyString([
        obj["claimCode"],
        obj["claim_code"],
        obj["claim"],
        obj["code"],
      ]);
      const rawEnvCandidate = firstNonEmptyString([obj["environment"], obj["env"]]);
      const rawSensorCandidate = firstNonEmptyString([obj["sensor_mode"], obj["sensorMode"]]);

      const deviceId = normalizeDeviceId(rawDeviceCandidate);
      const claimCode = normalizeClaimCode(rawClaimCandidate);
      const environment = normalizeEnvironment(rawEnvCandidate);
      const sensorMode = normalizeSensorMode(rawSensorCandidate);
      const modelName = firstNonEmptyString([obj["model"], obj["modelName"], obj["model_name"]]);
      const mfgCode = firstNonEmptyString([obj["mfg_code"], obj["mfgCode"], obj["org_code"]]);

      const pouchCode =
        normalizePouchCode(obj["pouchCode"]) ??
        normalizePouchCode(obj["pouch_code"]) ??
        normalizePouchCode(obj["pouch"]);
      const pouchTokenRaw = firstNonEmptyString([obj["pouchToken"], obj["pouch_token"]]);
      const pouchToken =
        pouchTokenRaw && pouchTokenRaw.startsWith("pouch_") ? pouchTokenRaw : undefined;

      const qrTokenRaw = firstNonEmptyString([
        obj["qrToken"],
        obj["qr_token"],
        obj["qr"],
        obj["token"],
      ]);
      const endpoint =
        sanitizeHttpUrl(obj["endpoint"]) ??
        sanitizeHttpUrl(obj["url"]) ??
        sanitizeHttpUrl(obj["esp32Url"]) ??
        sanitizeHttpUrl(obj["esp32_url"]);
      const wsUrl =
        sanitizeWsUrl(obj["wsUrl"]) ?? sanitizeWsUrl(obj["ws_url"]) ?? sanitizeWsUrl(obj["ws"]);

      let invalidReason: string | undefined;
      if (rawDeviceCandidate && !deviceId) {
        invalidReason = `Invalid Filter ID "${rawDeviceCandidate}" in QR payload.`;
      } else if (rawClaimCandidate && !claimCode) {
        invalidReason = `Invalid Claim Code "${rawClaimCandidate}" in QR payload.`;
      } else if (rawEnvCandidate && !environment) {
        invalidReason = `Unsupported QR environment "${rawEnvCandidate}". Expected TEST or PRODUCTION.`;
      }

      if (
        deviceId ||
        qrTokenRaw ||
        claimCode ||
        pouchCode ||
        pouchToken ||
        endpoint ||
        wsUrl ||
        invalidReason
      ) {
        return {
          raw,
          ...(deviceId ? { deviceId } : {}),
          ...(qrTokenRaw ? { qrToken: qrTokenRaw } : {}),
          ...(claimCode ? { claimCode } : {}),
          ...(environment ? { environment } : {}),
          ...(sensorMode ? { sensorMode } : {}),
          ...(modelName ? { modelName } : {}),
          ...(mfgCode ? { mfgCode: mfgCode.toUpperCase() } : {}),
          ...(invalidReason ? { invalidReason } : {}),
          ...(pouchCode ? { pouchCode } : {}),
          ...(pouchToken ? { pouchToken } : {}),
          ...(endpoint ? { endpoint } : {}),
          ...(wsUrl ? { wsUrl } : {}),
        };
      }
    } catch {
      // fall through
    }
  }

  // 2. URL format (full URL or query string)
  if (
    /^https?:\/\//i.test(raw) ||
    raw.includes("?") ||
    raw.includes("device=") ||
    raw.includes("filter_id=") ||
    raw.includes("qr=") ||
    raw.includes("qr_token=") ||
    raw.includes("claim=") ||
    raw.includes("claim_code=") ||
    raw.includes("pouch=")
  ) {
    try {
      const url = /^https?:\/\//i.test(raw)
        ? new URL(raw)
        : new URL(
            raw.startsWith("?")
              ? `https://microtrap.local/${raw}`
              : `https://microtrap.local/?${raw}`,
          );
      const p = url.searchParams;
      const deviceId =
        normalizeDeviceId(p.get("device")) ??
        normalizeDeviceId(p.get("deviceId")) ??
        normalizeDeviceId(p.get("device_id")) ??
        normalizeDeviceId(p.get("id")) ??
        normalizeDeviceId(p.get("filterId")) ??
        normalizeDeviceId(p.get("filter_id"));
      const claimCode =
        normalizeClaimCode(p.get("claim")) ??
        normalizeClaimCode(p.get("claimCode")) ??
        normalizeClaimCode(p.get("claim_code"));
      const environment = normalizeEnvironment(p.get("environment") ?? p.get("env"));
      const sensorMode = normalizeSensorMode(p.get("sensor_mode") ?? p.get("sensorMode"));
      const modelName = firstNonEmptyString([p.get("model"), p.get("modelName")]);
      const mfgCode = firstNonEmptyString([p.get("mfg_code"), p.get("mfgCode")]);
      const pouchCode =
        normalizePouchCode(p.get("pouch")) ??
        normalizePouchCode(p.get("pouchCode")) ??
        normalizePouchCode(p.get("pouch_code"));
      const qrToken =
        (p.get("qr") ?? p.get("token") ?? p.get("qrToken") ?? p.get("qr_token") ?? "").trim() ||
        undefined;
      const pouchToken =
        (p.get("pouchToken") ?? p.get("pouch_token") ?? "").trim() ||
        (qrToken && qrToken.startsWith("pouch_") ? qrToken : undefined);
      const endpoint =
        sanitizeHttpUrl(p.get("endpoint")) ??
        sanitizeHttpUrl(p.get("url")) ??
        sanitizeHttpUrl(p.get("esp32"));
      const wsUrl =
        sanitizeWsUrl(p.get("ws")) ??
        sanitizeWsUrl(p.get("wsUrl")) ??
        sanitizeWsUrl(p.get("ws_url"));

      if (deviceId || qrToken || claimCode || pouchCode || pouchToken || endpoint || wsUrl) {
        return {
          raw,
          ...(deviceId ? { deviceId } : {}),
          ...(qrToken ? { qrToken } : {}),
          ...(claimCode ? { claimCode } : {}),
          ...(environment ? { environment } : {}),
          ...(sensorMode ? { sensorMode } : {}),
          ...(modelName ? { modelName } : {}),
          ...(mfgCode ? { mfgCode: mfgCode.toUpperCase() } : {}),
          ...(pouchCode ? { pouchCode } : {}),
          ...(pouchToken ? { pouchToken } : {}),
          ...(endpoint ? { endpoint } : {}),
          ...(wsUrl ? { wsUrl } : {}),
        };
      }
    } catch {
      // fall through
    }
  }

  // 3. Direct codes
  const directDevice = normalizeDeviceId(raw);
  if (directDevice) {
    return { raw, deviceId: directDevice };
  }

  const directClaim = normalizeClaimCode(raw);
  if (directClaim) {
    return { raw, claimCode: directClaim };
  }

  const directPouch = normalizePouchCode(raw);
  if (directPouch) {
    return { raw, pouchCode: directPouch };
  }

  if (/^pouch_[A-Za-z0-9_-]{8,}$/.test(raw)) {
    return { raw, pouchToken: raw };
  }

  // 4. Plain QR sticker token (e.g., QR_xxxx or alphanumeric token >= 8 chars)
  if (/^(QR_|qr_)[A-Za-z0-9_-]{4,}$/.test(raw) || /^[A-Za-z0-9_-]{8,80}$/.test(raw)) {
    return { raw, qrToken: raw };
  }

  return null;
}

export function buildFilterQrStickerUrl(
  origin: string,
  opts: {
    qrToken: string;
    deviceId: string;
    claimCode?: string | null | undefined;
    environment?: QrEnvironment | undefined;
    sensorMode?: SensorMode | undefined;
    endpoint?: string | undefined;
    wsUrl?: string | undefined;
  },
): string {
  const url = new URL("/", origin);
  url.searchParams.set("qr", opts.qrToken);
  url.searchParams.set("device", opts.deviceId);
  if (opts.claimCode && opts.claimCode.trim()) {
    url.searchParams.set("claim", opts.claimCode.trim().toUpperCase());
  }
  if (opts.environment) {
    url.searchParams.set("environment", opts.environment);
  }
  if (opts.sensorMode) {
    url.searchParams.set("sensor_mode", opts.sensorMode);
  }
  const cleanEndpoint = sanitizeHttpUrl(opts.endpoint);
  if (cleanEndpoint) {
    url.searchParams.set("endpoint", cleanEndpoint);
  }
  const cleanWs = sanitizeWsUrl(opts.wsUrl);
  if (cleanWs) {
    url.searchParams.set("ws", cleanWs);
  }
  return url.toString();
}
