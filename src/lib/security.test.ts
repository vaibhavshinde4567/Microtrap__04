// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  checkRateLimit,
  formatAccountCode,
  formatBatchCode,
  formatDeviceCode,
  formatEmployeeCode,
  formatFactoryCode,
  formatGovEmployeeCode,
  formatGovernmentCode,
  formatOrganisationCode,
  generateOtpCode,
  generateQrDeviceToken,
  generateRecoveryCode,
  generateSessionToken,
  getPermissionsForGovRole,
  GOVERNMENT_ROLES,
  hashPassword,
  hashSecretToken,
  hasEmployeePermission,
  hasGovPermission,
  isAllowedMutationOrigin,
  isValidEmail,
  normalizeEmail,
  resetRateLimiterForTests,
  verifyAdminKeyHeader,
  verifyPassword,
  verifySignedSessionToken,
} from "./security";

describe("security helpers & RBAC", () => {
  it("password hashing uses per-user salt and verifies accurately", () => {
    const h1 = hashPassword("AquaNova#2026");
    const h2 = hashPassword("AquaNova#2026");
    expect(h1).not.toBe(h2);
    expect(verifyPassword("AquaNova#2026", h1)).toBe(true);
    expect(verifyPassword("wrong-password", h1)).toBe(false);
  });

  it("signed session tokens verify when valid and reject tampering", () => {
    const token = generateSessionToken();
    const raw = verifySignedSessionToken(token);
    expect(raw).toBeTruthy();
    expect(raw?.length).toBe(64);
    const tampered = `${token.slice(0, -1)}x`;
    expect(verifySignedSessionToken(tampered)).toBeNull();
  });

  it("OTP, recovery code, and QR device token generation formats are secure", () => {
    const otp = generateOtpCode();
    expect(otp).toMatch(/^\d{6}$/);
    const rec = generateRecoveryCode();
    expect(rec).toMatch(/^REC-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/);
    const qr = generateQrDeviceToken();
    expect(qr.startsWith("qr_")).toBe(true);
    expect(qr.length).toBeGreaterThan(20);
    expect(hashSecretToken(otp)).not.toBe(otp);
  });

  it("ID formatters follow MicroTrap naming conventions", () => {
    expect(formatAccountCode(1)).toBe("MT-U-001");
    expect(formatDeviceCode(1)).toBe("DEV-001");
    expect(formatOrganisationCode(2)).toBe("MT-MFG-002");
    expect(formatGovernmentCode(3)).toBe("MT-GOV-003");
    expect(formatFactoryCode(12)).toBe("FAC-012");
    expect(formatBatchCode(7)).toBe("BATCH-007");
    expect(formatEmployeeCode(5)).toBe("EMP-005");
    expect(formatGovEmployeeCode(4)).toBe("GOV-EMP-004");
  });

  it("employee role RBAC permissions enforce least privilege across all 5 roles", () => {
    expect(hasEmployeePermission("org_admin", [], "employees:manage")).toBe(true);
    expect(hasEmployeePermission("org_admin", [], "org:manage")).toBe(true);
    expect(hasEmployeePermission("factory_manager", [], "factory:manage")).toBe(true);
    expect(hasEmployeePermission("factory_manager", [], "employees:manage")).toBe(false);
    expect(hasEmployeePermission("maintenance_engineer", [], "service:manage")).toBe(true);
    expect(hasEmployeePermission("maintenance_engineer", [], "employees:manage")).toBe(false);
    expect(hasEmployeePermission("collection_coordinator", [], "ledger:manage")).toBe(true);
    expect(hasEmployeePermission("collection_coordinator", [], "org:manage")).toBe(false);
    expect(hasEmployeePermission("read_only_analyst", [], "reports:export")).toBe(true);
    expect(hasEmployeePermission("read_only_analyst", [], "ledger:manage")).toBe(false);
  });

  it("government officer RBAC permissions enforce least privilege across all roles", () => {
    expect(GOVERNMENT_ROLES).toEqual([
      "gov_admin",
      "regional_inspector",
      "data_analyst",
      "policy_reviewer",
    ]);
    expect(hasGovPermission("gov_admin", [], "gov:manage_officers")).toBe(true);
    expect(hasGovPermission("gov_admin", [], "gov:verify_orgs")).toBe(true);
    expect(hasGovPermission("regional_inspector", [], "gov:verify_orgs")).toBe(true);
    expect(hasGovPermission("regional_inspector", [], "gov:manage_officers")).toBe(false);
    expect(hasGovPermission("data_analyst", [], "gov:export_reports")).toBe(true);
    expect(hasGovPermission("data_analyst", [], "gov:audit_read")).toBe(false);
    expect(hasGovPermission("policy_reviewer", [], "gov:read")).toBe(true);
    expect(hasGovPermission("policy_reviewer", [], "gov:export_reports")).toBe(false);
    expect(getPermissionsForGovRole("unknown_role")).toEqual(["gov:read"]);
  });

  it("verifyAdminKeyHeader enforces env key presence and constant-time equality", () => {
    const prevKey = process.env["ADMIN_VERIFICATION_KEY"];
    try {
      delete process.env["ADMIN_VERIFICATION_KEY"];
      const reqNoEnv = new Request("https://microtrap.test/api/admin/verify-org", {
        method: "POST",
        headers: { "x-admin-verification-key": "some-test-admin-key-123" },
      });
      expect(verifyAdminKeyHeader(reqNoEnv)).toBe(false);

      process.env["ADMIN_VERIFICATION_KEY"] = "microtrap-admin-verify-2026";
      const reqBad = new Request("https://microtrap.test/api/admin/verify-org", {
        method: "POST",
        headers: { "x-admin-verification-key": "wrong-key-value-0000000000" },
      });
      expect(verifyAdminKeyHeader(reqBad)).toBe(false);

      const reqShort = new Request("https://microtrap.test/api/admin/verify-org", {
        method: "POST",
        headers: { "x-admin-verification-key": "short" },
      });
      expect(verifyAdminKeyHeader(reqShort)).toBe(false);

      const reqGood = new Request("https://microtrap.test/api/admin/verify-org", {
        method: "POST",
        headers: { "x-admin-verification-key": "microtrap-admin-verify-2026" },
      });
      expect(verifyAdminKeyHeader(reqGood)).toBe(true);
    } finally {
      if (prevKey === undefined) {
        delete process.env["ADMIN_VERIFICATION_KEY"];
      } else {
        process.env["ADMIN_VERIFICATION_KEY"] = prevKey;
      }
    }
  });

  it("email validation, normalization, and origin checks behave securely", () => {
    expect(normalizeEmail("  User@Example.COM ")).toBe("user@example.com");
    expect(isValidEmail("ops@company.com")).toBe(true);
    expect(isValidEmail("invalid-email")).toBe(false);

    const sameOriginReq = new Request("https://microtrap.test/api/qr", {
      method: "POST",
      headers: { host: "microtrap.test", origin: "https://microtrap.test" },
    });
    const crossOriginReq = new Request("https://microtrap.test/api/qr", {
      method: "POST",
      headers: { host: "microtrap.test", origin: "https://evil.test" },
    });
    expect(isAllowedMutationOrigin(sameOriginReq)).toBe(true);
    expect(isAllowedMutationOrigin(crossOriginReq)).toBe(false);
  });

  it("sliding window rate limiter blocks after maxRequests", () => {
    resetRateLimiterForTests();
    expect(checkRateLimit("login:test", 2, 60_000)).toBe(true);
    expect(checkRateLimit("login:test", 2, 60_000)).toBe(true);
    expect(checkRateLimit("login:test", 2, 60_000)).toBe(false);
  });
});
