import crypto from "node:crypto";

let fallbackSessionSecret: string | undefined;

function getSessionSecret(): string {
  const envSecret = process.env["AUTH_SESSION_SECRET"];
  if (envSecret && envSecret.trim().length >= 16) {
    return envSecret.trim();
  }
  if (!fallbackSessionSecret) {
    fallbackSessionSecret = crypto.randomBytes(32).toString("hex");
  }
  return fallbackSessionSecret;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashSecretToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

export function generateOtpCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function generateRecoveryCode(): string {
  const raw = crypto.randomBytes(6).toString("hex").toUpperCase();
  return `REC-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export function generateSessionToken(): string {
  const raw = crypto.randomBytes(32).toString("hex");
  const sig = crypto.createHmac("sha256", getSessionSecret()).update(raw).digest("hex");
  return `${raw}.${sig}`;
}

export function verifySignedSessionToken(token: string): string | null {
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;
  const raw = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!raw || !sig) return null;
  const expectedSig = crypto.createHmac("sha256", getSessionSecret()).update(raw).digest("hex");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  return raw;
}

export function generateQrDeviceToken(): string {
  return `qr_${crypto.randomBytes(16).toString("hex")}`;
}

export function formatAccountCode(seq: number): string {
  return `MT-U-${String(Math.max(1, seq)).padStart(3, "0")}`;
}

export function formatDeviceCode(seq: number): string {
  return `DEV-${String(Math.max(1, seq)).padStart(3, "0")}`;
}

export function formatOrganisationCode(seq: number): string {
  return `MT-MFG-${String(Math.max(1, seq)).padStart(3, "0")}`;
}

export function formatGovernmentCode(seq: number): string {
  return `MT-GOV-${String(Math.max(1, seq)).padStart(3, "0")}`;
}

export function formatFactoryCode(seq: number): string {
  return `FAC-${String(Math.max(1, seq)).padStart(3, "0")}`;
}

export function formatBatchCode(seq: number): string {
  return `BATCH-${String(Math.max(1, seq)).padStart(3, "0")}`;
}

export function formatEmployeeCode(seq: number): string {
  return `EMP-${String(Math.max(1, seq)).padStart(3, "0")}`;
}

export function formatGovEmployeeCode(seq: number): string {
  return `GOV-EMP-${String(Math.max(1, seq)).padStart(3, "0")}`;
}

const CLAIM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateClaimCode(): string {
  const bytes = crypto.randomBytes(8);
  let chars = "";
  for (let i = 0; i < 8; i += 1) {
    chars += CLAIM_ALPHABET[bytes[i]! % CLAIM_ALPHABET.length];
  }
  return `MT-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

export function generateDeviceKey(): { rawKey: string; hash: string; last4: string } {
  const rawKey = `mt_dev_${crypto.randomBytes(20).toString("hex")}`;
  return {
    rawKey,
    hash: hashSecretToken(rawKey),
    last4: rawKey.slice(-4),
  };
}

export function formatPouchCode(seq: number): string {
  return `POUCH-${String(Math.max(1, seq)).padStart(3, "0")}`;
}

export function generatePouchQrToken(): string {
  return `pouch_${crypto.randomBytes(12).toString("hex")}`;
}

export const EMPLOYEE_ROLES = [
  "org_admin",
  "factory_manager",
  "maintenance_engineer",
  "collection_coordinator",
  "read_only_analyst",
] as const;

export type EmployeeRole = (typeof EMPLOYEE_ROLES)[number];

export const EMPLOYEE_ROLE_PERMISSIONS: Record<EmployeeRole, string[]> = {
  org_admin: [
    "org:read",
    "org:manage",
    "factory:manage",
    "fleet:read",
    "fleet:manage",
    "ledger:read",
    "ledger:manage",
    "service:manage",
    "reports:export",
    "employees:manage",
  ],
  factory_manager: [
    "org:read",
    "factory:manage",
    "fleet:read",
    "fleet:manage",
    "ledger:read",
    "service:manage",
    "reports:export",
  ],
  maintenance_engineer: ["org:read", "fleet:read", "fleet:manage", "service:manage"],
  collection_coordinator: [
    "org:read",
    "fleet:read",
    "ledger:read",
    "ledger:manage",
    "service:manage",
  ],
  read_only_analyst: ["org:read", "fleet:read", "ledger:read", "reports:export"],
};

export function getPermissionsForEmployeeRole(role: string): string[] {
  if (role in EMPLOYEE_ROLE_PERMISSIONS) {
    return [...EMPLOYEE_ROLE_PERMISSIONS[role as EmployeeRole]];
  }
  return [...EMPLOYEE_ROLE_PERMISSIONS.read_only_analyst];
}

export function hasEmployeePermission(
  role: string,
  explicitPermissions: string[] | undefined,
  requiredPermission: string,
): boolean {
  const effective =
    explicitPermissions && explicitPermissions.length > 0
      ? explicitPermissions
      : getPermissionsForEmployeeRole(role);
  return effective.includes(requiredPermission);
}

export const GOVERNMENT_ROLES = [
  "gov_admin",
  "regional_inspector",
  "data_analyst",
  "policy_reviewer",
] as const;

export type GovernmentRole = (typeof GOVERNMENT_ROLES)[number];

export const GOVERNMENT_ROLE_PERMISSIONS: Record<GovernmentRole, string[]> = {
  gov_admin: [
    "gov:read",
    "gov:export_reports",
    "gov:manage_officers",
    "gov:verify_orgs",
    "gov:audit_read",
  ],
  regional_inspector: ["gov:read", "gov:export_reports", "gov:verify_orgs", "gov:audit_read"],
  data_analyst: ["gov:read", "gov:export_reports"],
  policy_reviewer: ["gov:read"],
};

export function getPermissionsForGovRole(role: string): string[] {
  if (role in GOVERNMENT_ROLE_PERMISSIONS) {
    return [...GOVERNMENT_ROLE_PERMISSIONS[role as GovernmentRole]];
  }
  return [...GOVERNMENT_ROLE_PERMISSIONS.policy_reviewer];
}

export function hasGovPermission(
  role: string,
  explicitPermissions: string[] | undefined,
  requiredPermission: string,
): boolean {
  const effective =
    explicitPermissions && explicitPermissions.length > 0
      ? explicitPermissions
      : getPermissionsForGovRole(role);
  return effective.includes(requiredPermission);
}

export function verifyAdminKeyHeader(req: Request): boolean {
  const expected = process.env["ADMIN_VERIFICATION_KEY"]?.trim();
  if (!expected || expected.length < 8) return false;
  const provided = req.headers.get("x-admin-verification-key")?.trim();
  if (!provided) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const rateBuckets = new Map<string, number[]>();

export function checkRateLimit(key: string, maxRequests = 15, windowMs = 60_000): boolean {
  const now = Date.now();
  const prev = rateBuckets.get(key) ?? [];
  const active = prev.filter((ts) => now - ts < windowMs);
  if (active.length >= maxRequests) {
    rateBuckets.set(key, active);
    return false;
  }
  active.push(now);
  rateBuckets.set(key, active);
  return true;
}

export function resetRateLimiterForTests() {
  rateBuckets.clear();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function parseCookieHeader(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const k = part.slice(0, eqIdx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(eqIdx + 1).trim());
    }
  }
  return null;
}

export function isAllowedMutationOrigin(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  // Bearer token auth is not ambient CSRF-vulnerable; if Bearer present, allow
  const authHeader = req.headers.get("authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) return true;

  const origin = req.headers.get("origin");
  if (!origin) return true; // same-origin non-browser or curl
  try {
    const originHost = new URL(origin).host;
    const forwardedHost = req.headers.get("x-forwarded-host");
    const host = req.headers.get("host");
    return originHost === forwardedHost || originHost === host;
  } catch {
    return false;
  }
}
