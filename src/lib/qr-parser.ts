export interface ParsedFilterQr {
  raw: string;
  deviceId?: string | undefined;
  qrToken?: string | undefined;
  claimCode?: string | undefined;
  pouchCode?: string | undefined;
  pouchToken?: string | undefined;
  endpoint?: string | undefined;
  wsUrl?: string | undefined;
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
  if (/^MT-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(clean)) {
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

/**
 * Parses QR code strings printed on MicroTrap filter stickers, pouch QR tags, or URLs.
 * Supports:
 * 1. App/device URLs: https://host/?qr=QR_xxx&device=DEV-001&claim=MT-XXXX-XXXX&endpoint=http://192.168.4.1/data
 * 2. JSON stickers: {"deviceId":"DEV-001","qrToken":"QR_xxx","claimCode":"MT-ABCD-1234"}
 * 3. Plain device/claim/pouch codes: DEV-001, MT-PRO-102, MT-ABCD-1234, POUCH-001
 * 4. Plain QR tokens: QR_xxx, pouch_xxx
 */
export function parseFilterQrPayload(rawInput: string): ParsedFilterQr | null {
  const raw = rawInput.trim();
  if (!raw) return null;

  // 1. JSON format
  if (raw.startsWith("{") && raw.endsWith("}")) {
    try {
      const obj = JSON.parse(raw) as Record<string, unknown>;
      const deviceId =
        normalizeDeviceId(obj["deviceId"]) ??
        normalizeDeviceId(obj["filterId"]) ??
        normalizeDeviceId(obj["device"]) ??
        normalizeDeviceId(obj["id"]);
      const claimCode =
        normalizeClaimCode(obj["claimCode"]) ??
        normalizeClaimCode(obj["claim"]) ??
        normalizeClaimCode(obj["code"]);
      const pouchCode = normalizePouchCode(obj["pouchCode"]) ?? normalizePouchCode(obj["pouch"]);
      const pouchToken =
        typeof obj["pouchToken"] === "string" && obj["pouchToken"].trim().startsWith("pouch_")
          ? obj["pouchToken"].trim()
          : undefined;
      const qrTokenRaw =
        typeof obj["qrToken"] === "string"
          ? obj["qrToken"].trim()
          : typeof obj["qr"] === "string"
            ? obj["qr"].trim()
            : typeof obj["token"] === "string"
              ? obj["token"].trim()
              : undefined;
      const endpoint =
        sanitizeHttpUrl(obj["endpoint"]) ??
        sanitizeHttpUrl(obj["url"]) ??
        sanitizeHttpUrl(obj["esp32Url"]);
      const wsUrl = sanitizeWsUrl(obj["wsUrl"]) ?? sanitizeWsUrl(obj["ws"]);
      if (deviceId || qrTokenRaw || claimCode || pouchCode || pouchToken || endpoint || wsUrl) {
        return {
          raw,
          ...(deviceId ? { deviceId } : {}),
          ...(qrTokenRaw ? { qrToken: qrTokenRaw } : {}),
          ...(claimCode ? { claimCode } : {}),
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
    raw.includes("qr=") ||
    raw.includes("claim=") ||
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
        normalizeDeviceId(p.get("id")) ??
        normalizeDeviceId(p.get("filterId"));
      const claimCode =
        normalizeClaimCode(p.get("claim")) ?? normalizeClaimCode(p.get("claimCode"));
      const pouchCode =
        normalizePouchCode(p.get("pouch")) ?? normalizePouchCode(p.get("pouchCode"));
      const qrToken = (p.get("qr") ?? p.get("token") ?? p.get("qrToken") ?? "").trim() || undefined;
      const pouchToken =
        (p.get("pouchToken") ?? "").trim() ||
        (qrToken && qrToken.startsWith("pouch_") ? qrToken : undefined);
      const endpoint =
        sanitizeHttpUrl(p.get("endpoint")) ??
        sanitizeHttpUrl(p.get("url")) ??
        sanitizeHttpUrl(p.get("esp32"));
      const wsUrl = sanitizeWsUrl(p.get("ws")) ?? sanitizeWsUrl(p.get("wsUrl"));

      if (deviceId || qrToken || claimCode || pouchCode || pouchToken || endpoint || wsUrl) {
        return {
          raw,
          ...(deviceId ? { deviceId } : {}),
          ...(qrToken ? { qrToken } : {}),
          ...(claimCode ? { claimCode } : {}),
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

  // 4. Plain QR sticker token (e.g., QR_xxxx or alphanumeric token >= 6 chars)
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
