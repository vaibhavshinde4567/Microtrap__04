import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Droplets,
  Eye,
  EyeOff,
  Factory,
  FileText,
  KeyRound,
  Landmark,
  LogIn,
  MailCheck,
  Play,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  UserCheck,
  UserPlus,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/common";
import { useTelemetry } from "@/store/telemetry";
import { authFetch } from "@/lib/firebase";
import { QrCameraScanner } from "@/components/QrCameraScanner";
import type { ParsedFilterQr } from "@/lib/qr-parser";

export type AuthViewMode = "portal_home" | "login" | "register" | "verify" | "recover" | "qr_scan";
export type PortalCategory = "user" | "manager" | "partner" | "manufacturer" | "government";

interface QrLookupResult {
  found: boolean;
  valid?: boolean;
  validationStatus?: "valid" | "unregistered" | "invalid" | "expired" | "revoked";
  code?: string;
  environment?: "TEST" | "PRODUCTION";
  isTestQr?: boolean;
  preProvisioned?: boolean;
  filterId: string | null;
  modelName: string | null;
  sensorMode?: string | null;
  installationStatus: string | null;
  qrRevoked: boolean;
  qrExpired?: boolean;
  claimCodeRequired?: boolean;
  ownershipStatus: "unclaimed" | "claimed" | "owned_by_you" | "owned_by_other";
  message?: string;
}

interface UnifiedAuthPortalProps {
  /** 'page' renders full dark landing + cards experience; 'modal' renders inside dialog */
  variant?: "page" | "modal";
  onSuccessClose?: () => void;
}

export function UnifiedAuthPortal({ variant = "page", onSuccessClose }: UnifiedAuthPortalProps) {
  const {
    user,
    pendingQr,
    setPendingQr,
    completeCustomAuth,
    signInGoogle,
    setActivePortal,
    setActiveScreen,
    refreshSession,
    connectFilterTelemetry,
    setDemoMode,
  } = useTelemetry();

  const [mode, setMode] = useState<AuthViewMode>(variant === "modal" ? "login" : "portal_home");
  const [category, setCategory] = useState<PortalCategory>("user");
  const [genericEmailLogin, setGenericEmailLogin] = useState(false);
  const [loginMethod, setLoginMethod] = useState<"password" | "otp">("password");
  const [loginOtp, setLoginOtp] = useState("");
  const [loginOtpSent, setLoginOtpSent] = useState(false);
  const [loginPreviewOtp, setLoginPreviewOtp] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Password visibility toggles
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Common auth fields
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [stateRegion, setStateRegion] = useState("");
  const [initialFilterId, setInitialFilterId] = useState("");
  const [initialClaimCode, setInitialClaimCode] = useState("");

  // Manufacturer fields
  const [companyName, setCompanyName] = useState("");
  const [industryCategory, setIndustryCategory] = useState("Textile & Apparel Manufacturing");
  const [contactPerson, setContactPerson] = useState("");
  const [designation, setDesignation] = useState("Operations Manager");
  const [workEmail, setWorkEmail] = useState("");
  const [companyAddress, setCompanyAddress] = useState("");
  const [registrationDocRef, setRegistrationDocRef] = useState("");
  const [factorySummary, setFactorySummary] = useState("");
  const [agreementType, setAgreementType] = useState("Free Pilot Programme");

  // Government fields
  const [govOrgName, setGovOrgName] = useState("");
  const [govDeptName, setGovDeptName] = useState("");
  const [govDeptCategory, setGovDeptCategory] = useState("Municipal Corporation");
  const [govAddress, setGovAddress] = useState("");
  const [govStateCity, setGovStateCity] = useState("");
  const [govOfficerName, setGovOfficerName] = useState("");
  const [govOfficerDesignation, setGovOfficerDesignation] = useState(
    "Senior Environmental Engineer",
  );
  const [govOfficerEmail, setGovOfficerEmail] = useState("");
  const [govOfficerPhone, setGovOfficerPhone] = useState("");
  const [govAuthRef, setGovAuthRef] = useState("");

  // Verification & Recovery fields
  const [verifyOtp, setVerifyOtp] = useState("");
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [previewRecoveryCode, setPreviewRecoveryCode] = useState<string | null>(null);
  const [issuedAccountCode, setIssuedAccountCode] = useState<string | null>(null);
  const [issuedOrgCode, setIssuedOrgCode] = useState<string | null>(null);

  const [recoverMethod, setRecoverMethod] = useState<"otp" | "recovery_code">("otp");
  const [recoverReason, setRecoverReason] = useState<"forgot_password" | "lost_mobile">(
    "forgot_password",
  );
  const [recoverCodeInput, setRecoverCodeInput] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [revokeOtherSessions, setRevokeOtherSessions] = useState(true);

  // QR scan / lookup fields
  const [qrDeviceInput, setQrDeviceInput] = useState("");
  const [qrTokenInput, setQrTokenInput] = useState("");
  const [qrClaimCodeInput, setQrClaimCodeInput] = useState("");
  const [qrEnvironment, setQrEnvironment] = useState<"TEST" | "PRODUCTION" | undefined>(undefined);
  const [qrSensorMode, setQrSensorMode] = useState<"flow_only" | "multi_sensor" | undefined>(
    undefined,
  );
  const [qrLookup, setQrLookup] = useState<QrLookupResult | null>(null);
  const [transferReason, setTransferReason] = useState("");

  const clearFeedback = () => {
    setError(null);
    setNotice(null);
  };

  const openPortalAction = (
    targetCategory: PortalCategory,
    targetMode: AuthViewMode,
    useGenericEmail = false,
  ) => {
    setCategory(targetCategory);
    setGenericEmailLogin(useGenericEmail);
    setMode(targetMode);
    clearFeedback();
  };

  const lookupQr = async (
    token?: string,
    deviceId?: string,
    claimCode?: string,
    updatePending = true,
    clearMsgs = true,
    environmentOverride?: "TEST" | "PRODUCTION",
  ) => {
    const cleanToken = (token ?? qrTokenInput).trim();
    const cleanDevice = (deviceId ?? qrDeviceInput).trim().toUpperCase();
    const cleanClaim = (claimCode ?? qrClaimCodeInput).trim().toUpperCase();
    const cleanEnv = environmentOverride ?? qrEnvironment;
    if (!cleanToken && !cleanDevice && !cleanClaim) return;
    setBusy(true);
    if (clearMsgs) clearFeedback();
    try {
      const qs = new URLSearchParams();
      if (cleanToken) qs.set("token", cleanToken);
      if (cleanDevice) qs.set("deviceId", cleanDevice);
      if (cleanClaim) qs.set("claimCode", cleanClaim);
      if (cleanEnv) qs.set("environment", cleanEnv);
      const res = await fetch(`/api/qr?${qs.toString()}`, { credentials: "include" });
      const data = (await res.json()) as QrLookupResult & { error?: string };
      if (!res.ok) {
        setError(data.error ?? "QR lookup failed.");
        return;
      }
      setQrLookup(data);
      const isValidLookup =
        data.found !== false && data.valid !== false && !data.qrRevoked && !data.qrExpired;
      if (!isValidLookup) {
        if (clearMsgs && data.message) {
          setError(data.message);
        }
        setPendingQr(null);
      } else if (updatePending) {
        const inferredSensorMode =
          data.sensorMode === "multi_sensor"
            ? "multi_sensor"
            : data.sensorMode === "flow_only"
              ? "flow_only"
              : qrSensorMode;
        setPendingQr({
          token: cleanToken || undefined,
          deviceId: data.filterId || cleanDevice || undefined,
          claimCode: cleanClaim || undefined,
          ...(cleanEnv ? { environment: cleanEnv } : {}),
          ...(inferredSensorMode ? { sensorMode: inferredSensorMode } : {}),
        });
      }
    } catch {
      setError("Unable to inspect QR identity right now.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!pendingQr?.deviceId && !pendingQr?.token && !pendingQr?.claimCode) return;
    setQrDeviceInput(pendingQr.deviceId ?? "");
    setQrTokenInput(pendingQr.token ?? "");
    setQrClaimCodeInput(pendingQr.claimCode ?? "");
    setQrEnvironment(pendingQr.environment);
    setQrSensorMode(pendingQr.sensorMode);
    setMode("qr_scan");
    void lookupQr(
      pendingQr.token,
      pendingQr.deviceId,
      pendingQr.claimCode,
      false,
      true,
      pendingQr.environment,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingQr?.token, pendingQr?.deviceId, pendingQr?.claimCode, pendingQr?.environment, user]);

  const claimPendingQrNow = async () => {
    if (
      !pendingQr?.deviceId &&
      !pendingQr?.token &&
      !pendingQr?.claimCode &&
      !qrDeviceInput &&
      !qrTokenInput &&
      !qrClaimCodeInput
    ) {
      return;
    }
    setBusy(true);
    clearFeedback();
    try {
      const effectiveEnv = pendingQr?.environment ?? qrEnvironment;
      const effectiveSensorMode =
        pendingQr?.sensorMode ??
        qrSensorMode ??
        (qrLookup?.sensorMode === "multi_sensor" ? "multi_sensor" : undefined);
      const res = await authFetch("/api/qr", {
        method: "POST",
        body: JSON.stringify({
          action: "claim",
          qrToken: pendingQr?.token || qrTokenInput || undefined,
          deviceId: pendingQr?.deviceId || qrDeviceInput || undefined,
          claimCode: pendingQr?.claimCode || qrClaimCodeInput || undefined,
          ...(effectiveEnv ? { environment: effectiveEnv } : {}),
          ...(effectiveSensorMode ? { sensorMode: effectiveSensorMode } : {}),
          location: address || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        status?: string;
        message?: string;
        filter?: { id: number; filterId: string; sensorMode?: string | null };
      };
      if (!res.ok) {
        setError(data.message ?? "Unable to link this filter.");
        await lookupQr(
          pendingQr?.token || qrTokenInput,
          pendingQr?.deviceId || qrDeviceInput,
          pendingQr?.claimCode || qrClaimCodeInput,
          false,
          false,
          effectiveEnv,
        );
        return;
      }
      connectFilterTelemetry({
        filterDbId: data.filter?.id,
        deviceId: data.filter?.filterId ?? pendingQr?.deviceId,
        sensorMode:
          data.filter?.sensorMode === "multi_sensor"
            ? "multi_sensor"
            : (effectiveSensorMode ?? "flow_only"),
        endpoint: pendingQr?.endpoint,
        wsUrl: pendingQr?.wsUrl,
      });
      setNotice(
        data.status === "already_owned"
          ? `Connected to ${data.filter?.filterId} — collecting live filter data.`
          : `Filter ${data.filter?.filterId} linked & connected to collect data.`,
      );
      setPendingQr(null);
      await refreshSession();
      onSuccessClose?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to link filter.");
    } finally {
      setBusy(false);
    }
  };

  const replaceLostQr = async () => {
    const dev = (pendingQr?.deviceId || qrDeviceInput || qrLookup?.filterId || "").trim();
    if (!dev) {
      setError("Enter the Filter ID (e.g. DEV-001) to issue a replacement QR code.");
      return;
    }
    setBusy(true);
    clearFeedback();
    try {
      const res = await authFetch("/api/qr", {
        method: "POST",
        body: JSON.stringify({
          action: "replace_qr",
          deviceId: dev,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        error?: string;
        filter?: { qrCodeToken?: string; filterId?: string };
      };
      if (!res.ok) {
        setError(data.error ?? "Failed to regenerate QR code.");
        return;
      }
      if (data.filter?.qrCodeToken) {
        setQrTokenInput(data.filter.qrCodeToken);
      }
      setNotice(data.message ?? "New QR token issued and old QR revoked.");
      await refreshSession();
    } catch {
      setError("Network error while regenerating QR code.");
    } finally {
      setBusy(false);
    }
  };

  const requestOwnershipTransfer = async () => {
    const dev = (pendingQr?.deviceId || qrDeviceInput || qrLookup?.filterId || "").trim();
    if (!dev) return;
    setBusy(true);
    clearFeedback();
    try {
      const res = await authFetch("/api/qr", {
        method: "POST",
        body: JSON.stringify({
          action: "request_transfer",
          deviceId: dev,
          reason:
            transferReason || "Purchased or relocated physical unit; requesting verification.",
        }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok) {
        setError(data.error ?? "Transfer request failed.");
        return;
      }
      setNotice(data.message ?? "Ownership verification ticket submitted.");
    } catch {
      setError("Failed to submit transfer request.");
    } finally {
      setBusy(false);
    }
  };

  const routeAfterAuth = (role: string | undefined) => {
    if (role === "manufacturer") {
      setActivePortal("manufacturer");
    } else if (role === "government") {
      setActivePortal("government");
    } else if (role === "manager") {
      setActivePortal("user");
      setActiveScreen("manager");
    } else if (role === "partner") {
      setActivePortal("user");
      setActiveScreen("fibre_bank");
    } else {
      setActivePortal("user");
      setActiveScreen("home");
    }
  };

  const requestLoginOtp = async () => {
    if (!email.trim()) {
      setError("Enter your registered email address first.");
      return;
    }
    setBusy(true);
    clearFeedback();
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "request_login_otp",
          email,
          ...(genericEmailLogin ? {} : { expectedCategory: category }),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        verificationRequired?: boolean;
        previewOtp?: string;
        message?: string;
      };
      if (!res.ok) {
        if (data.verificationRequired) {
          setMode("verify");
          setNotice(
            "Your email is not verified yet. Enter or resend your 6-digit verification code.",
          );
        }
        setError(data.error ?? "Unable to send Email OTP.");
        return;
      }
      setLoginOtpSent(true);
      setLoginPreviewOtp(data.previewOtp ?? null);
      setNotice(data.message ?? "6-digit Email OTP sent.");
    } catch {
      setError("Network error while requesting Email OTP.");
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    clearFeedback();
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: loginMethod === "otp" ? "verify_login_otp" : "password",
          email,
          ...(loginMethod === "otp" ? { otp: loginOtp } : { password }),
          ...(genericEmailLogin ? {} : { expectedCategory: category }),
          deviceLabel: navigator.userAgent.includes("Mobile")
            ? "Mobile Browser"
            : "Desktop Browser",
          pendingQrToken: pendingQr?.token,
          pendingDeviceId: pendingQr?.deviceId || initialFilterId || undefined,
          pendingClaimCode: pendingQr?.claimCode || initialClaimCode || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        verificationRequired?: boolean;
        sessionToken?: string;
        user?: { role: string; accountCode: string | null };
        qrLinkResult?: {
          ok?: boolean;
          message?: string;
          filter?: { id: number; filterId: string };
        };
      };
      if (!res.ok) {
        if (data.verificationRequired) {
          setMode("verify");
          setNotice("Your email is not verified yet. Enter or resend your 6-digit code.");
        }
        setError(data.error ?? "Sign in failed.");
        return;
      }
      await completeCustomAuth(data.sessionToken ?? null);
      routeAfterAuth(data.user?.role);

      if (data.qrLinkResult && data.qrLinkResult.ok === false) {
        setNotice(
          `Signed in (${data.user?.accountCode}), but filter alert: ${data.qrLinkResult.message}`,
        );
        return;
      }
      if (data.qrLinkResult?.filter || pendingQr?.endpoint || pendingQr?.wsUrl) {
        connectFilterTelemetry({
          filterDbId: data.qrLinkResult?.filter?.id,
          deviceId: data.qrLinkResult?.filter?.filterId ?? pendingQr?.deviceId,
          endpoint: pendingQr?.endpoint,
          wsUrl: pendingQr?.wsUrl,
        });
      }
      setPendingQr(null);
      onSuccessClose?.();
    } catch {
      setError("Network error while signing in.");
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Password and Confirm Password do not match.");
      return;
    }
    setBusy(true);
    try {
      const payload =
        category === "manufacturer"
          ? {
              accountCategory: "manufacturer",
              companyName,
              industryCategory,
              businessEmail: email,
              contactPerson,
              designation,
              workEmail: workEmail || email,
              phone,
              companyAddress,
              city,
              state: stateRegion,
              registrationDocRef,
              factorySummary,
              agreementType,
              password,
              confirmPassword,
            }
          : category === "government"
            ? {
                accountCategory: "government",
                organisationName: govOrgName,
                departmentName: govDeptName,
                departmentCategory: govDeptCategory,
                govEmail: email,
                officeAddress: govAddress,
                stateCity: govStateCity,
                officerName: govOfficerName,
                officerDesignation: govOfficerDesignation,
                officerEmail: govOfficerEmail || email,
                officerPhone: govOfficerPhone || phone,
                authorisationDocRef: govAuthRef,
                password,
                confirmPassword,
              }
            : {
                accountCategory:
                  category === "manager" || category === "partner" ? category : "user",
                fullName,
                email,
                phone,
                address,
                city,
                state: stateRegion,
                password,
                confirmPassword,
              };

      if (initialFilterId.trim() || initialClaimCode.trim()) {
        setPendingQr({
          token: pendingQr?.token,
          deviceId: initialFilterId.trim().toUpperCase() || pendingQr?.deviceId,
          claimCode: initialClaimCode.trim().toUpperCase() || pendingQr?.claimCode,
          endpoint: pendingQr?.endpoint,
          wsUrl: pendingQr?.wsUrl,
        });
      }

      const res = await fetch("/api/auth/register", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        accountCode?: string;
        organisationCode?: string;
        previewOtp?: string;
        previewRecoveryCode?: string;
        message?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Registration failed.");
        return;
      }
      setIssuedAccountCode(data.accountCode ?? null);
      setIssuedOrgCode(data.organisationCode ?? null);
      setPreviewOtp(data.previewOtp ?? null);
      setPreviewRecoveryCode(data.previewRecoveryCode ?? null);
      setNotice(data.message ?? "Account created. Verify your email below.");
      setMode("verify");
    } catch {
      setError("Network error during registration.");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    clearFeedback();
    try {
      const res = await fetch("/api/auth/verify-email", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          code: verifyOtp,
          pendingQrToken: pendingQr?.token,
          pendingDeviceId: pendingQr?.deviceId || initialFilterId || undefined,
          pendingClaimCode: pendingQr?.claimCode || initialClaimCode || undefined,
          pendingSensorMode: pendingQr?.sensorMode,
          location: address || companyAddress || govAddress || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        sessionToken?: string;
        user?: { role: string; accountCode: string | null };
        qrLinkResult?: {
          ok?: boolean;
          message?: string;
          filter?: { id: number; filterId: string; sensorMode?: string | null };
        };
      };
      if (!res.ok) {
        setError(data.error ?? "Verification failed.");
        return;
      }
      await completeCustomAuth(data.sessionToken ?? null);
      routeAfterAuth(data.user?.role);

      if (data.qrLinkResult && data.qrLinkResult.ok === false) {
        setNotice(data.qrLinkResult.message ?? "Verified, but QR linking needs review.");
        return;
      }
      if (data.qrLinkResult?.filter || pendingQr?.endpoint || pendingQr?.wsUrl) {
        connectFilterTelemetry({
          filterDbId: data.qrLinkResult?.filter?.id,
          deviceId: data.qrLinkResult?.filter?.filterId ?? pendingQr?.deviceId,
          sensorMode:
            data.qrLinkResult?.filter?.sensorMode === "multi_sensor"
              ? "multi_sensor"
              : (pendingQr?.sensorMode ?? "flow_only"),
          endpoint: pendingQr?.endpoint,
          wsUrl: pendingQr?.wsUrl,
        });
      }
      setPendingQr(null);
      onSuccessClose?.();
    } catch {
      setError("Network error during verification.");
    } finally {
      setBusy(false);
    }
  };

  const resendVerificationOtp = async () => {
    if (!email) {
      setError("Enter your registered email address first.");
      return;
    }
    setBusy(true);
    clearFeedback();
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resend_otp", email }),
      });
      const data = (await res.json()) as { previewOtp?: string; message?: string; error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not resend OTP.");
        return;
      }
      if (data.previewOtp) setPreviewOtp(data.previewOtp);
      setNotice(data.message ?? "Verification code prepared.");
    } finally {
      setBusy(false);
    }
  };

  const requestRecoveryOtp = async () => {
    if (!email) {
      setError("Enter your registered email address first.");
      return;
    }
    setBusy(true);
    clearFeedback();
    try {
      const res = await fetch("/api/auth/recover", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request_otp", email }),
      });
      const data = (await res.json()) as { previewOtp?: string; message?: string; error?: string };
      if (!res.ok) {
        setError(data.error ?? "Failed to request recovery OTP.");
        return;
      }
      if (data.previewOtp) setPreviewOtp(data.previewOtp);
      setNotice(data.message ?? "Recovery OTP prepared.");
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters long.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError("New password and confirmation do not match.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/recover", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reset_password",
          email,
          ...(recoverMethod === "otp"
            ? { otp: recoverCodeInput }
            : { recoveryCode: recoverCodeInput }),
          newPassword,
          confirmPassword: confirmNewPassword,
          recoveryReason: recoverReason,
          revokeOtherSessions,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        sessionToken?: string;
        message?: string;
        error?: string;
        user?: { role: string };
      };
      if (!res.ok) {
        setError(data.error ?? "Account recovery failed.");
        return;
      }
      await completeCustomAuth(data.sessionToken ?? null);
      routeAfterAuth(data.user?.role);
      setNotice(data.message ?? "Account restored.");
      setTimeout(() => onSuccessClose?.(), 700);
    } catch {
      setError("Network error during recovery.");
    } finally {
      setBusy(false);
    }
  };

  const categoryTitle =
    category === "government"
      ? "Government Organisation"
      : category === "manufacturer"
        ? "Manufacturer Partner"
        : category === "manager"
          ? "Hostel / Laundromat Manager"
          : category === "partner"
            ? "Collection Partner"
            : "Residential / Filter User";

  const isDarkPage = variant === "page";
  const inputCls = isDarkPage
    ? "mt-1 w-full rounded-xl border border-cyan-400/20 bg-slate-950/70 px-3 py-2.5 text-sm text-white placeholder:text-slate-400 focus:border-cyan-400 focus:outline-none"
    : "mt-1 w-full rounded-xl border bg-background px-3 py-2 text-sm text-foreground";
  const labelCls = isDarkPage
    ? "text-xs font-semibold text-cyan-100/85"
    : "text-xs font-semibold text-muted-foreground";

  return (
    <div
      className={
        isDarkPage
          ? "relative min-h-[calc(100vh-4rem)] overflow-hidden bg-gradient-to-br from-[#040b18] via-[#07182c] to-[#082438] text-slate-100"
          : "space-y-4"
      }
    >
      {isDarkPage && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            backgroundImage:
              "radial-gradient(650px 320px at 12% 8%, rgba(34, 211, 238, 0.16), transparent 65%), radial-gradient(600px 320px at 88% 15%, rgba(16, 185, 129, 0.15), transparent 65%)",
          }}
        />
      )}

      <div
        className={
          isDarkPage ? "relative mx-auto max-w-6xl px-4 py-8 sm:py-12 space-y-8" : "space-y-4"
        }
      >
        {/* Brand Header (Page View) */}
        {isDarkPage && (
          <div className="flex flex-col gap-5 rounded-3xl border border-cyan-400/20 bg-white/[0.04] p-6 backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <Logo />
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-emerald-300">
                    Catch it. Track it. Reuse it.
                  </span>
                  <h1 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                    MicroTrap Unified Access Portal
                  </h1>
                </div>
              </div>
              <p className="max-w-2xl text-sm text-slate-300">
                Centralised smart microfibre filtration platform connecting household &amp; hostel
                units, verified textile manufacturers, and municipal sewage authorities with strict
                role-based isolation.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => openPortalAction("user", "qr_scan")}
                className="border-cyan-400/35 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/25 hover:text-cyan-100"
              >
                <QrCode className="h-4 w-4" />
                Scan Filter QR
              </Button>
              <Link
                to="/feature-report"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/20 bg-white/[0.06] px-3 text-xs font-semibold text-slate-200 hover:bg-white/15"
              >
                <FileText className="h-4 w-4 text-cyan-300" />
                Feature Report (PDF)
              </Link>
              <Button
                type="button"
                onClick={() => setDemoMode(true)}
                className="bg-emerald-500 text-slate-950 font-semibold hover:bg-emerald-400"
              >
                <Play className="h-4 w-4" />
                Explore Demo
              </Button>
            </div>
          </div>
        )}

        {/* Pending QR Notice (only when valid/ready) */}
        {(pendingQr?.deviceId || pendingQr?.token || pendingQr?.claimCode) &&
          (!qrLookup ||
            (qrLookup.found &&
              qrLookup.valid !== false &&
              !qrLookup.qrRevoked &&
              !qrLookup.qrExpired)) && (
            <div
              className={`rounded-2xl border p-3.5 text-xs ${
                isDarkPage
                  ? "border-cyan-400/40 bg-cyan-500/10 text-cyan-100"
                  : "border-primary/40 bg-primary/5"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-semibold text-cyan-400">
                  <QrCode className="h-4 w-4" />
                  {pendingQr.environment === "TEST" ? "[TEST QR] " : ""}
                  Scanned Filter Ready: {pendingQr.deviceId || pendingQr.claimCode || "QR Sticker"}
                </span>
                {user && (
                  <Button size="sm" onClick={() => void claimPendingQrNow()} disabled={busy}>
                    Pair to My Account
                  </Button>
                )}
              </div>
              {!user && (
                <p className="mt-1 opacity-85">
                  Sign in or create a User account below — this filter unit will pair automatically
                  after verification.
                </p>
              )}
            </div>
          )}

        {/* PORTAL HOME: 3 DEDICATED ACCOUNT-TYPE CARDS */}
        {mode === "portal_home" && (
          <div className="space-y-6">
            <div className="grid gap-5 md:grid-cols-3">
              {/* CARD 1 - USER */}
              <div className="flex flex-col justify-between rounded-3xl border border-cyan-400/25 bg-white/[0.04] p-6 backdrop-blur-xl transition hover:border-cyan-400/50">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-400/30">
                      <Droplets className="h-6 w-6" />
                    </div>
                    <span className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-2.5 py-0.5 font-mono text-[10px] font-bold text-cyan-300">
                      MT-U-XXX
                    </span>
                  </div>
                  <h2 className="font-display text-lg font-bold tracking-wide text-white">USER</h2>
                  <p className="text-xs leading-relaxed text-slate-300">
                    Access your registered MicroTrap filter, monitor its performance and track
                    collected microfibres.
                  </p>
                </div>
                <div className="mt-6 grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    onClick={() => openPortalAction("user", "login")}
                    className="bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400"
                  >
                    <LogIn className="h-4 w-4" />
                    User Login
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => openPortalAction("user", "register")}
                    className="border-cyan-400/30 bg-white/[0.03] text-cyan-100 hover:bg-cyan-500/15"
                  >
                    <UserPlus className="h-4 w-4" />
                    Register
                  </Button>
                </div>
              </div>

              {/* CARD 2 - MANUFACTURER */}
              <div className="flex flex-col justify-between rounded-3xl border border-emerald-400/25 bg-white/[0.04] p-6 backdrop-blur-xl transition hover:border-emerald-400/50">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/30">
                      <Factory className="h-6 w-6" />
                    </div>
                    <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                      MT-MFG-XXX
                    </span>
                  </div>
                  <h2 className="font-display text-lg font-bold tracking-wide text-white">
                    MANUFACTURER
                  </h2>
                  <p className="text-xs leading-relaxed text-slate-300">
                    Manage industrial filtration installations, monitor microfibre collection,
                    manage service operations and access factory analytics.
                  </p>
                </div>
                <div className="mt-6 grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    onClick={() => openPortalAction("manufacturer", "login")}
                    className="bg-emerald-500 text-slate-950 font-semibold hover:bg-emerald-400"
                  >
                    <LogIn className="h-4 w-4" />
                    Org Login
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => openPortalAction("manufacturer", "register")}
                    className="border-emerald-400/30 bg-white/[0.03] text-emerald-100 hover:bg-emerald-500/15"
                  >
                    <Building2 className="h-4 w-4" />
                    Register
                  </Button>
                </div>
              </div>

              {/* CARD 3 - GOVERNMENT ORGANISATION */}
              <div className="flex flex-col justify-between rounded-3xl border border-sky-400/25 bg-white/[0.04] p-6 backdrop-blur-xl transition hover:border-sky-400/50">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/30">
                      <Landmark className="h-6 w-6" />
                    </div>
                    <span className="rounded-full border border-sky-400/30 bg-sky-400/10 px-2.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                      MT-GOV-XXX
                    </span>
                  </div>
                  <h2 className="font-display text-lg font-bold tracking-wide text-white">
                    GOVERNMENT ORGANISATION
                  </h2>
                  <p className="text-xs leading-relaxed text-slate-300">
                    Monitor authorised regional environmental data, industrial collection statistics
                    and microplastic reduction activities.
                  </p>
                </div>
                <div className="mt-6 grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    onClick={() => openPortalAction("government", "login")}
                    className="bg-sky-500 text-slate-950 font-semibold hover:bg-sky-400"
                  >
                    <LogIn className="h-4 w-4" />
                    Gov Login
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => openPortalAction("government", "register")}
                    className="border-sky-400/30 bg-white/[0.03] text-sky-100 hover:bg-sky-500/15"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    Register
                  </Button>
                </div>
              </div>
            </div>

            {/* Bottom Utility & Account Recovery Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-4 backdrop-blur-xl">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openPortalAction("user", "login", true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
                >
                  <MailCheck className="h-3.5 w-3.5" />
                  Login Using Registered Email
                </button>
                <button
                  type="button"
                  onClick={() => openPortalAction("user", "qr_scan")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
                >
                  <QrCode className="h-3.5 w-3.5 text-cyan-300" />
                  Scan QR Code / Lost QR Code?
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setRecoverReason("forgot_password");
                    openPortalAction("user", "recover");
                  }}
                  className="font-semibold text-cyan-300 hover:underline"
                >
                  Forgot Password?
                </button>
                <span className="text-slate-600">·</span>
                <button
                  type="button"
                  onClick={() => {
                    setRecoverReason("lost_mobile");
                    openPortalAction("user", "recover");
                  }}
                  className="inline-flex items-center gap-1 font-semibold text-emerald-300 hover:underline"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  Lost Mobile Phone? Recover Account
                </button>
              </div>
            </div>
          </div>
        )}

        {/* FORM CONTAINER FOR LOGIN / REGISTER / VERIFY / RECOVER / QR */}
        {mode !== "portal_home" && (
          <div
            className={
              isDarkPage
                ? "mx-auto max-w-2xl rounded-3xl border border-cyan-400/25 bg-white/[0.05] p-6 backdrop-blur-xl shadow-2xl space-y-5"
                : "space-y-4"
            }
          >
            {/* Top Mode & Back Navigation */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {isDarkPage && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode("portal_home");
                      clearFeedback();
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-white/10"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Portals
                  </button>
                )}
                {(
                  [
                    ["login", "Login", LogIn],
                    ["register", "Register", UserPlus],
                    ["verify", "Verify Email", CheckCircle2],
                    ["recover", "Recover Account", KeyRound],
                    ["qr_scan", "QR Scanner", QrCode],
                  ] as const
                ).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setMode(id);
                      clearFeedback();
                    }}
                    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      mode === id
                        ? isDarkPage
                          ? "bg-cyan-500 text-slate-950"
                          : "bg-primary text-primary-foreground"
                        : isDarkPage
                          ? "bg-white/[0.06] text-slate-300 hover:bg-white/10"
                          : "bg-muted/70 text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Category Selector */}
            {(mode === "login" || mode === "register") && (
              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ["user", "User", Droplets],
                      ["manufacturer", "Manufacturer", Factory],
                      ["government", "Government", Landmark],
                    ] as const
                  ).map(([cat, label, Icon]) => {
                    const selected =
                      category === cat ||
                      (cat === "user" && (category === "manager" || category === "partner"));
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          setCategory(cat);
                          setGenericEmailLogin(false);
                          clearFeedback();
                        }}
                        className={`flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-2xl border p-2.5 text-center text-xs font-semibold transition ${
                          selected
                            ? isDarkPage
                              ? "border-cyan-400 bg-cyan-500/15 text-cyan-200"
                              : "border-primary bg-primary/10 text-primary"
                            : isDarkPage
                              ? "border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10"
                              : "text-muted-foreground hover:bg-muted/50"
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>

                {(category === "user" || category === "manager" || category === "partner") && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className={isDarkPage ? "text-slate-400" : "text-muted-foreground"}>
                      User role:
                    </span>
                    {(
                      [
                        ["user", "Household User"],
                        ["manager", "Hostel / Laundromat"],
                        ["partner", "Collection Partner"],
                      ] as const
                    ).map(([sub, label]) => (
                      <button
                        key={sub}
                        type="button"
                        onClick={() => {
                          setCategory(sub);
                          clearFeedback();
                        }}
                        className={`rounded-lg border px-2 py-1 font-semibold transition ${
                          category === sub
                            ? isDarkPage
                              ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
                              : "border-primary bg-primary/10 text-primary"
                            : isDarkPage
                              ? "border-white/10 text-slate-400 hover:text-white"
                              : "text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {notice && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-3 text-xs text-emerald-400">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{notice}</span>
              </div>
            )}

            {/* LOGIN */}
            {mode === "login" && (
              <form onSubmit={(e) => void handleLogin(e)} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold">
                    {genericEmailLogin
                      ? "Login Using Registered Email (Auto Role Routing)"
                      : `${categoryTitle} Login`}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setGenericEmailLogin((v) => !v)}
                    className="text-[11px] font-semibold text-cyan-400 hover:underline"
                  >
                    {genericEmailLogin ? "Lock to Selected Portal" : "Auto-detect Portal by Email"}
                  </button>
                </div>

                {/* Password vs Brevo Email OTP toggle */}
                <div
                  className={`grid grid-cols-2 gap-1.5 rounded-xl p-1 text-xs font-semibold ${
                    isDarkPage ? "bg-slate-950/60 border border-white/10" : "bg-muted"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod("password");
                      clearFeedback();
                    }}
                    className={`rounded-lg py-1.5 transition ${
                      loginMethod === "password"
                        ? isDarkPage
                          ? "bg-cyan-500 text-slate-950"
                          : "bg-card text-foreground shadow-sm"
                        : isDarkPage
                          ? "text-slate-300 hover:text-white"
                          : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Password Sign-In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod("otp");
                      clearFeedback();
                    }}
                    className={`rounded-lg py-1.5 transition ${
                      loginMethod === "otp"
                        ? isDarkPage
                          ? "bg-cyan-500 text-slate-950"
                          : "bg-card text-foreground shadow-sm"
                        : isDarkPage
                          ? "text-slate-300 hover:text-white"
                          : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Email OTP Sign-In
                  </button>
                </div>

                <div>
                  <label className={labelCls}>Registered Email Address</label>
                  <div className={loginMethod === "otp" ? "mt-1 flex gap-2" : ""}>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className={
                        loginMethod === "otp"
                          ? isDarkPage
                            ? "flex-1 rounded-xl border border-cyan-400/20 bg-slate-950/70 px-3 py-2 text-sm text-white placeholder:text-slate-400 focus:border-cyan-400 focus:outline-none"
                            : "flex-1 rounded-xl border bg-background px-3 py-2 text-sm text-foreground"
                          : inputCls
                      }
                    />
                    {loginMethod === "otp" && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void requestLoginOtp()}
                        className={
                          isDarkPage
                            ? "border-cyan-400/35 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25"
                            : ""
                        }
                      >
                        {loginOtpSent ? "Resend OTP" : "Send Login OTP"}
                      </Button>
                    )}
                  </div>
                </div>

                {loginMethod === "password" ? (
                  <div>
                    <label className={labelCls}>Password</label>
                    <div className="relative">
                      <input
                        type={showPassword ? "text" : "password"}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter password"
                        className={`${inputCls} pr-10`}
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {loginPreviewOtp && (
                      <div className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 p-3 text-xs">
                        Sandbox Email Preview OTP (configure <code>BREVO_API_KEY</code> for live
                        email):{" "}
                        <span className="font-mono text-sm font-bold text-cyan-400">
                          {loginPreviewOtp}
                        </span>
                      </div>
                    )}
                    <div>
                      <label className={labelCls}>6-Digit Email Sign-In OTP</label>
                      <input
                        type="text"
                        required
                        inputMode="numeric"
                        maxLength={6}
                        value={loginOtp}
                        onChange={(e) => setLoginOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                        placeholder="Enter 6-digit OTP from inbox"
                        className={`${inputCls} font-mono tracking-[0.2em]`}
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setRecoverReason("forgot_password");
                      setMode("recover");
                      clearFeedback();
                    }}
                    className="font-semibold text-cyan-400 hover:underline"
                  >
                    Forgot Password? / Lost Mobile?
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode("qr_scan");
                      clearFeedback();
                    }}
                    className="font-semibold text-emerald-400 hover:underline"
                  >
                    Lost QR Code or Scan Filter
                  </button>
                </div>

                <div className="grid gap-2 pt-2 sm:grid-cols-2">
                  <Button
                    type="submit"
                    disabled={busy}
                    className={
                      isDarkPage
                        ? "w-full bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400"
                        : "w-full bg-brand text-white hover:bg-brand/90"
                    }
                  >
                    <LogIn className="h-4 w-4" />
                    {loginMethod === "otp" ? "Verify OTP & Sign In" : "Sign In"}
                  </Button>
                  {category !== "government" && category !== "manufacturer" && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void signInGoogle()}
                      className={
                        isDarkPage
                          ? "w-full border-white/20 bg-white/[0.04] text-white hover:bg-white/10"
                          : "w-full"
                      }
                    >
                      Continue with Google
                    </Button>
                  )}
                </div>
              </form>
            )}

            {/* REGISTRATION */}
            {mode === "register" && (
              <form onSubmit={(e) => void handleRegister(e)} className="space-y-3">
                <h3 className="text-sm font-bold">{categoryTitle} Registration</h3>

                {category === "manufacturer" ? (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className={labelCls}>Company Name</label>
                        <input
                          type="text"
                          required
                          value={companyName}
                          onChange={(e) => setCompanyName(e.target.value)}
                          placeholder="Kaveri Textile Mills Pvt Ltd"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Industry Category</label>
                        <input
                          type="text"
                          required
                          value={industryCategory}
                          onChange={(e) => setIndustryCategory(e.target.value)}
                          placeholder="Textile Dyeing & Finishing"
                          className={inputCls}
                        />
                      </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className={labelCls}>Official Business Email</label>
                        <input
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="ops@company.com"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Authorised Contact Person</label>
                        <input
                          type="text"
                          required
                          value={contactPerson}
                          onChange={(e) => setContactPerson(e.target.value)}
                          placeholder="Ananya Rao"
                          className={inputCls}
                        />
                      </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className={labelCls}>Designation</label>
                        <input
                          type="text"
                          required
                          value={designation}
                          onChange={(e) => setDesignation(e.target.value)}
                          placeholder="Plant Sustainability Head"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Contact Work Email</label>
                        <input
                          type="email"
                          value={workEmail}
                          onChange={(e) => setWorkEmail(e.target.value)}
                          placeholder="contact@company.com"
                          className={inputCls}
                        />
                      </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className={labelCls}>Phone Number</label>
                        <input
                          type="tel"
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="+91 80xxxxxx00"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>GST / CIN / Registration Ref</label>
                        <input
                          type="text"
                          required
                          value={registrationDocRef}
                          onChange={(e) => setRegistrationDocRef(e.target.value)}
                          placeholder="29AABCU9603R1ZM"
                          className={inputCls}
                        />
                      </div>
                    </div>
                    <div>
                      <label className={labelCls}>Company Address</label>
                      <input
                        type="text"
                        required
                        value={companyAddress}
                        onChange={(e) => setCompanyAddress(e.target.value)}
                        placeholder="Peenya Industrial Area, Bengaluru"
                        className={inputCls}
                      />
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className={labelCls}>Service / Partnership Agreement</label>
                        <select
                          value={agreementType}
                          onChange={(e) => setAgreementType(e.target.value)}
                          className={inputCls}
                        >
                          <option value="Free Pilot Programme">Free Pilot Programme</option>
                          <option value="Collection-Based Service">Collection-Based Service</option>
                          <option value="Monthly Service Agreement">
                            Monthly Service Agreement
                          </option>
                          <option value="Hybrid Agreement">Hybrid Agreement</option>
                          <option value="Material Recovery Agreement">
                            Material Recovery Agreement
                          </option>
                        </select>
                      </div>
                      <div>
                        <label className={labelCls}>Factory &amp; Discharge Locations</label>
                        <input
                          type="text"
                          value={factorySummary}
                          onChange={(e) => setFactorySummary(e.target.value)}
                          placeholder="2 dyeing discharge lines"
                          className={inputCls}
                        />
                      </div>
                    </div>
                  </>
                ) : category === "government" ? (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className={labelCls}>Organisation / Authority Name</label>
                        <input
                          type="text"
                          required
                          value={govOrgName}
                          onChange={(e) => setGovOrgName(e.target.value)}
                          placeholder="Karnataka State Pollution Control Board"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Department Name</label>
                        <input
                          type="text"
                          required
                          value={govDeptName}
                          onChange={(e) => setGovDeptName(e.target.value)}
                          placeholder="Urban Wastewater & Microplastics Cell"
                          className={inputCls}
                        />
                      </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className={labelCls}>Department Category</label>
                        <select
                          value={govDeptCategory}
                          onChange={(e) => setGovDeptCategory(e.target.value)}
                          className={inputCls}
                        >
                          <option value="Municipal Corporation">Municipal Corporation</option>
                          <option value="Sewage Treatment Board">Sewage Treatment Board</option>
                          <option value="Environmental Agency">Environmental Agency</option>
                          <option value="Pollution Control Authority">
                            Pollution Control Authority
                          </option>
                          <option value="Smart City / Urban Development Authority">
                            Smart City / Urban Development Authority
                          </option>
                        </select>
                      </div>
                      <div>
                        <label className={labelCls}>Official Government Email</label>
                        <input
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="monitoring@gov-water.org"
                          className={inputCls}
                        />
                      </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className={labelCls}>State / City Jurisdiction</label>
                        <input
                          type="text"
                          required
                          value={govStateCity}
                          onChange={(e) => setGovStateCity(e.target.value)}
                          placeholder="Bengaluru, Karnataka"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Office Address</label>
                        <input
                          type="text"
                          required
                          value={govAddress}
                          onChange={(e) => setGovAddress(e.target.value)}
                          placeholder="Parisara Bhavana, Church Street"
                          className={inputCls}
                        />
                      </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className={labelCls}>Authorised Officer Name</label>
                        <input
                          type="text"
                          required
                          value={govOfficerName}
                          onChange={(e) => setGovOfficerName(e.target.value)}
                          placeholder="Dr. Kavitha Shetty"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Officer Designation</label>
                        <input
                          type="text"
                          required
                          value={govOfficerDesignation}
                          onChange={(e) => setGovOfficerDesignation(e.target.value)}
                          placeholder="Chief Environmental Officer"
                          className={inputCls}
                        />
                      </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className={labelCls}>Officer Phone Number</label>
                        <input
                          type="tel"
                          required
                          value={govOfficerPhone}
                          onChange={(e) => setGovOfficerPhone(e.target.value)}
                          placeholder="+91 80 2558 xxxx"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Govt ID / Authorisation Letter Ref</label>
                        <input
                          type="text"
                          required
                          value={govAuthRef}
                          onChange={(e) => setGovAuthRef(e.target.value)}
                          placeholder="GO-KSPCB-2026-8841"
                          className={inputCls}
                        />
                      </div>
                    </div>
                    <div>
                      <label className={labelCls}>Officer Direct Email (optional)</label>
                      <input
                        type="email"
                        value={govOfficerEmail}
                        onChange={(e) => setGovOfficerEmail(e.target.value)}
                        placeholder="officer@gov-water.org"
                        className={inputCls}
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className={labelCls}>Full Name</label>
                        <input
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Noor Afshar"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Phone Number</label>
                        <input
                          type="tel"
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="+91 98xxxxxx00"
                          className={inputCls}
                        />
                      </div>
                    </div>
                    <div>
                      <label className={labelCls}>Email Address</label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="user@example.com"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Installation Address / Location</label>
                      <input
                        type="text"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="SKSJTI Laundry Outlet / Utility Room"
                        className={inputCls}
                      />
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className={labelCls}>City</label>
                        <input
                          type="text"
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          placeholder="Bengaluru"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>State</label>
                        <input
                          type="text"
                          value={stateRegion}
                          onChange={(e) => setStateRegion(e.target.value)}
                          placeholder="Karnataka"
                          className={inputCls}
                        />
                      </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className={labelCls}>Filter Device ID (optional)</label>
                        <input
                          type="text"
                          value={initialFilterId}
                          onChange={(e) => setInitialFilterId(e.target.value.toUpperCase())}
                          placeholder="DEV-001 (auto-issued if blank)"
                          className={`${inputCls} font-mono`}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>One-Time Claim Code (if printed)</label>
                        <input
                          type="text"
                          value={initialClaimCode}
                          onChange={(e) => setInitialClaimCode(e.target.value.toUpperCase())}
                          placeholder="MT-XXXX-XXXX"
                          className={`${inputCls} font-mono`}
                        />
                      </div>
                    </div>
                  </>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className={labelCls}>Password (min 8 chars)</label>
                    <div className="relative">
                      <input
                        type={showPassword ? "text" : "password"}
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Create strong password"
                        className={`${inputCls} pr-10`}
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className={labelCls}>Confirm Password</label>
                    <div className="relative">
                      <input
                        type={showConfirmPassword ? "text" : "password"}
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className={`${inputCls} pr-10`}
                      />
                      <button
                        type="button"
                        aria-label={
                          showConfirmPassword ? "Hide confirm password" : "Show confirm password"
                        }
                        onClick={() => setShowConfirmPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                <Button
                  type="submit"
                  disabled={busy}
                  className={
                    isDarkPage
                      ? "w-full bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400"
                      : "w-full bg-brand text-white hover:bg-brand/90"
                  }
                >
                  <UserPlus className="h-4 w-4" />
                  Create {categoryTitle} Account
                </Button>
              </form>
            )}

            {/* VERIFY EMAIL */}
            {mode === "verify" && (
              <form onSubmit={(e) => void handleVerifyEmail(e)} className="space-y-3">
                {(issuedAccountCode || issuedOrgCode || previewRecoveryCode) && (
                  <div className="rounded-2xl border border-cyan-400/25 bg-slate-900/40 p-3.5 space-y-2 text-xs">
                    {issuedAccountCode && (
                      <p>
                        Permanent Account ID:{" "}
                        <span className="font-mono font-bold text-cyan-400">
                          {issuedAccountCode}
                        </span>
                      </p>
                    )}
                    {issuedOrgCode && (
                      <p>
                        Organisation ID:{" "}
                        <span className="font-mono font-bold text-emerald-400">
                          {issuedOrgCode}
                        </span>
                      </p>
                    )}
                    {previewRecoveryCode && (
                      <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-2.5">
                        <p className="font-semibold">
                          Save Your Permanent Recovery Code (Shown Once):
                        </p>
                        <p className="mt-1 font-mono text-sm font-bold text-amber-400">
                          {previewRecoveryCode}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {previewOtp && (
                  <div className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 p-3 text-xs">
                    Preview Verification Code (sandbox mail preview):{" "}
                    <span className="font-mono text-sm font-bold text-cyan-400">{previewOtp}</span>
                  </div>
                )}

                <div>
                  <label className={labelCls}>Registered Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>6-Digit Verification OTP</label>
                  <input
                    type="text"
                    required
                    value={verifyOtp}
                    onChange={(e) => setVerifyOtp(e.target.value)}
                    placeholder="123456"
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div className="flex gap-2">
                  <Button
                    type="submit"
                    disabled={busy}
                    className={
                      isDarkPage
                        ? "flex-1 bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400"
                        : "flex-1 bg-brand text-white hover:bg-brand/90"
                    }
                  >
                    Verify &amp; Activate Account
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void resendVerificationOtp()}
                  >
                    Resend Code
                  </Button>
                </div>
              </form>
            )}

            {/* ACCOUNT RECOVERY */}
            {mode === "recover" && (
              <form onSubmit={(e) => void handleResetPassword(e)} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold">
                    {recoverReason === "lost_mobile"
                      ? "Lost Mobile Phone — Restore Access & Linked Filters"
                      : "Forgot Password — Email OTP / Recovery Code"}
                  </h3>
                  <div className="flex gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setRecoverReason("forgot_password")}
                      className={`rounded-lg border px-2 py-1 font-semibold ${
                        recoverReason === "forgot_password"
                          ? "border-cyan-400 bg-cyan-500/15 text-cyan-300"
                          : "border-white/15 opacity-75"
                      }`}
                    >
                      Forgot Password
                    </button>
                    <button
                      type="button"
                      onClick={() => setRecoverReason("lost_mobile")}
                      className={`rounded-lg border px-2 py-1 font-semibold ${
                        recoverReason === "lost_mobile"
                          ? "border-cyan-400 bg-cyan-500/15 text-cyan-300"
                          : "border-white/15 opacity-75"
                      }`}
                    >
                      Lost Phone
                    </button>
                  </div>
                </div>
                <p
                  className={
                    isDarkPage ? "text-xs text-slate-300" : "text-xs text-muted-foreground"
                  }
                >
                  Restore access to your permanent ID (`MT-U-XXX`, `MT-MFG-XXX`, or `MT-GOV-XXX`),
                  linked filters, and telemetry history.
                </p>
                <div>
                  <label className={labelCls}>Registered Email</label>
                  <div className="mt-1 flex gap-2">
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className={
                        isDarkPage
                          ? "flex-1 rounded-xl border border-cyan-400/20 bg-slate-950/70 px-3 py-2 text-sm text-white"
                          : "flex-1 rounded-xl border bg-background px-3 py-2 text-sm"
                      }
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => void requestRecoveryOtp()}
                    >
                      Send OTP
                    </Button>
                  </div>
                </div>

                {previewOtp && (
                  <div className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 p-3 text-xs">
                    Preview Recovery OTP:{" "}
                    <span className="font-mono text-sm font-bold text-cyan-400">{previewOtp}</span>
                  </div>
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setRecoverMethod("otp")}
                    className={`flex-1 rounded-xl border px-3 py-2 text-xs font-semibold ${
                      recoverMethod === "otp"
                        ? "border-cyan-400 bg-cyan-500/15 text-cyan-300"
                        : "border-white/15 opacity-75"
                    }`}
                  >
                    Use 6-Digit Email OTP
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecoverMethod("recovery_code")}
                    className={`flex-1 rounded-xl border px-3 py-2 text-xs font-semibold ${
                      recoverMethod === "recovery_code"
                        ? "border-cyan-400 bg-cyan-500/15 text-cyan-300"
                        : "border-white/15 opacity-75"
                    }`}
                  >
                    Use Backup Recovery Code
                  </button>
                </div>

                <div>
                  <label className={labelCls}>
                    {recoverMethod === "otp" ? "6-Digit OTP" : "Permanent Recovery Code"}
                  </label>
                  <input
                    type="text"
                    required
                    value={recoverCodeInput}
                    onChange={(e) => setRecoverCodeInput(e.target.value)}
                    placeholder={recoverMethod === "otp" ? "123456" : "REC-XXXX-XXXX-XXXX"}
                    className={`${inputCls} font-mono`}
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className={labelCls}>New Password (8+ chars)</label>
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Enter new password"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Confirm New Password</label>
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={8}
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      placeholder="Confirm password"
                      className={inputCls}
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs opacity-85">
                  <input
                    type="checkbox"
                    checked={revokeOtherSessions}
                    onChange={(e) => setRevokeOtherSessions(e.target.checked)}
                  />
                  Revoke all older phone/browser sessions (recommended if mobile was lost)
                </label>

                <Button
                  type="submit"
                  disabled={busy}
                  className={
                    isDarkPage
                      ? "w-full bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400"
                      : "w-full bg-brand text-white hover:bg-brand/90"
                  }
                >
                  Restore Account &amp; Sign In
                </Button>
              </form>
            )}

            {/* QR SCANNER & LOST QR CODE WORKFLOW */}
            {mode === "qr_scan" && (
              <div className="space-y-3">
                <p
                  className={
                    isDarkPage ? "text-xs text-slate-300" : "text-xs text-muted-foreground"
                  }
                >
                  Scan the QR sticker on your MicroTrap unit to pair it with your account, verify
                  existing ownership, or replace a damaged/lost QR code while keeping all telemetry
                  intact.
                </p>
                <QrCameraScanner
                  compact
                  tone={isDarkPage ? "dark" : "auto"}
                  onDetected={(parsed: ParsedFilterQr) => {
                    setQrDeviceInput(parsed.deviceId ?? "");
                    setQrTokenInput(parsed.qrToken ?? "");
                    setQrClaimCodeInput(parsed.claimCode ?? "");
                    setQrEnvironment(parsed.environment);
                    setQrSensorMode(parsed.sensorMode);
                    setPendingQr({
                      token: parsed.qrToken,
                      deviceId: parsed.deviceId,
                      claimCode: parsed.claimCode,
                      environment: parsed.environment,
                      sensorMode: parsed.sensorMode,
                      endpoint: parsed.endpoint,
                      wsUrl: parsed.wsUrl,
                    });
                    void lookupQr(
                      parsed.qrToken,
                      parsed.deviceId,
                      parsed.claimCode,
                      false,
                      true,
                      parsed.environment,
                    );
                  }}
                />
                {(qrEnvironment ||
                  qrLookup?.environment ||
                  qrSensorMode ||
                  qrLookup?.sensorMode) && (
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    {(qrEnvironment || qrLookup?.environment) && (
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-semibold uppercase tracking-wide ${
                          (qrEnvironment ?? qrLookup?.environment) === "TEST"
                            ? isDarkPage
                              ? "border-amber-400/50 bg-amber-500/15 text-amber-300"
                              : "border-amber-500/40 bg-amber-50 text-amber-800"
                            : isDarkPage
                              ? "border-cyan-400/40 bg-cyan-500/10 text-cyan-300"
                              : "border-emerald-500/30 bg-emerald-50 text-emerald-800"
                        }`}
                      >
                        {(qrEnvironment ?? qrLookup?.environment) === "TEST"
                          ? "TEST QR"
                          : "PRODUCTION QR"}
                      </span>
                    )}
                    {(qrSensorMode || qrLookup?.sensorMode) && (
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-semibold uppercase tracking-wide ${
                          isDarkPage
                            ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-300"
                            : "border-cyan-500/40 bg-cyan-50 text-cyan-800"
                        }`}
                      >
                        {(qrSensorMode ?? qrLookup?.sensorMode) === "multi_sensor"
                          ? "MULTI-SENSOR"
                          : "FLOW-ONLY (YF-S201)"}
                      </span>
                    )}
                    {(qrEnvironment ?? qrLookup?.environment) === "TEST" && (
                      <span className={isDarkPage ? "text-slate-400" : "text-muted-foreground"}>
                        Validated against registered database records (no bypass).
                      </span>
                    )}
                  </div>
                )}
                <div className="grid gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    aria-label="Filter ID"
                    value={qrDeviceInput}
                    onChange={(e) => setQrDeviceInput(e.target.value.toUpperCase())}
                    placeholder="Filter ID (DEV-001)"
                    className={`${inputCls} mt-0 font-mono text-xs`}
                  />
                  <input
                    type="text"
                    aria-label="Claim Code"
                    value={qrClaimCodeInput}
                    onChange={(e) => setQrClaimCodeInput(e.target.value.toUpperCase())}
                    placeholder="Claim Code (MT-XXXX)"
                    className={`${inputCls} mt-0 font-mono text-xs`}
                  />
                  <input
                    type="text"
                    aria-label="QR Token"
                    value={qrTokenInput}
                    onChange={(e) => setQrTokenInput(e.target.value)}
                    placeholder="QR Token (optional)"
                    className={`${inputCls} mt-0 font-mono text-xs`}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void lookupQr()}
                    className="flex-1"
                  >
                    <QrCode className="h-4 w-4" />
                    Identify Filter Unit
                  </Button>
                  {user && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void replaceLostQr()}
                    >
                      <RefreshCw className="h-4 w-4" />
                      Lost QR? Issue Replacement
                    </Button>
                  )}
                </div>

                {!user && (
                  <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs">
                    Lost your physical QR sticker? Sign in with your registered email to regenerate
                    a replacement QR token for your unit while revoking the old QR code.
                  </div>
                )}

                {qrLookup && (
                  <div className="rounded-2xl border border-white/15 bg-black/20 p-4 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-sm font-bold">
                        {qrLookup.filterId ?? "Unknown Unit"}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            qrLookup.environment === "TEST"
                              ? "border-amber-400/50 bg-amber-500/15 text-amber-300"
                              : "border-cyan-400/40 bg-cyan-500/10 text-cyan-300"
                          }`}
                        >
                          {qrLookup.environment === "TEST" ? "TEST" : "PRODUCTION"}
                        </span>
                        <span className="rounded-full border px-2.5 py-0.5 font-semibold uppercase">
                          {qrLookup.qrRevoked || qrLookup.validationStatus === "revoked"
                            ? "QR REVOKED"
                            : qrLookup.qrExpired || qrLookup.validationStatus === "expired"
                              ? "QR EXPIRED"
                              : qrLookup.validationStatus === "invalid"
                                ? "INVALID QR"
                                : !qrLookup.found || qrLookup.validationStatus === "unregistered"
                                  ? "UNREGISTERED QR"
                                  : qrLookup.ownershipStatus}
                        </span>
                      </div>
                    </div>
                    {qrLookup.modelName && (
                      <p className="opacity-80">
                        Model: {qrLookup.modelName} · State: {qrLookup.installationStatus}
                      </p>
                    )}

                    {qrLookup.qrRevoked || qrLookup.validationStatus === "revoked" ? (
                      <p className="text-red-400">
                        {qrLookup.message ??
                          "This QR code was revoked after replacement. Scan the latest sticker on the unit or sign in to view your unit."}
                      </p>
                    ) : qrLookup.qrExpired || qrLookup.validationStatus === "expired" ? (
                      <p className="text-red-400">
                        {qrLookup.message ??
                          "This QR code has expired. Issue a replacement QR sticker for the filter unit."}
                      </p>
                    ) : qrLookup.validationStatus === "invalid" ? (
                      <p className="text-red-400">
                        {qrLookup.message ??
                          "Invalid QR payload or claim code. Check the sticker details and try again."}
                      </p>
                    ) : !qrLookup.found || qrLookup.validationStatus === "unregistered" ? (
                      <p className="text-red-400">
                        {qrLookup.message ??
                          "Unregistered QR code: No registered MicroTrap filter matched this QR."}
                      </p>
                    ) : !user ? (
                      <div className="flex flex-wrap gap-2 pt-2">
                        <Button size="sm" onClick={() => setMode("login")}>
                          Sign In to Link
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setMode("register")}>
                          Register &amp; Link
                        </Button>
                      </div>
                    ) : qrLookup.ownershipStatus === "owned_by_other" ? (
                      <div className="space-y-2 pt-2">
                        <p className="text-amber-400 font-medium">
                          This unit is already linked to another account. Ownership cannot be
                          silently overwritten.
                        </p>
                        <input
                          type="text"
                          value={transferReason}
                          onChange={(e) => setTransferReason(e.target.value)}
                          placeholder="Reason for ownership verification / transfer"
                          className={inputCls}
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void requestOwnershipTransfer()}
                          disabled={busy}
                        >
                          Request Ownership Verification
                        </Button>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        onClick={() => void claimPendingQrNow()}
                        disabled={busy}
                        className="mt-1"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        {qrLookup.ownershipStatus === "owned_by_you"
                          ? "Open Linked Filter"
                          : "Claim & Link to My Account"}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
