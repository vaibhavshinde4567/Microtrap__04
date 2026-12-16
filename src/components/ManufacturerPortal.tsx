import { useCallback, useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  BarChart3,
  Building2,
  CheckCircle2,
  Cpu,
  Download,
  Factory,
  FlaskConical,
  LogIn,
  PackageCheck,
  Plus,
  Printer,
  ShieldAlert,
  Users,
  Wrench,
} from "lucide-react";
import { useTelemetry } from "@/store/telemetry";
import { authFetch } from "@/lib/firebase";
import { MAINTENANCE_STATUS_PRESENTATION, type MaintenanceStatus } from "@/lib/maintenance";
import { AiInsightsPanel } from "@/components/AiInsightsPanel";
import { CleaningReportsPanel } from "@/components/CleaningReportsPanel";
import { Button } from "@/components/ui/button";

type MfgTab = "overview" | "fleet" | "maintenance" | "ledger" | "lab" | "service" | "team";

interface ManufacturerPayload {
  organisation: {
    id: number;
    organisationCode: string;
    companyName: string;
    industryCategory: string;
    businessEmail: string;
    contactPerson: string;
    designation?: string | null;
    workEmail?: string | null;
    phone: string;
    companyAddress: string;
    registrationDocRef: string;
    verificationStatus: string;
    verificationNotes?: string | null;
    agreementType: string;
    agreementTerms: string;
    serviceCoverage: string;
    contractPeriod: string;
    shareAggregatedWithGov?: boolean;
  };
  currentEmployee: {
    employeeCode: string;
    employeeRole: string;
    permissions: string[];
  };
  stats: {
    totalRegistered: number;
    activeFilters: number;
    avgLoad: number;
    totalFactories: number;
    totalMeasuredWasteKg: number;
    totalEstimatedWasteKg: number;
    totalWasteCapturedKg: number;
    serviceTicketsCount: number;
    labSamplesCount: number;
    collectionBatchesCount: number;
  };
  factories: Array<{
    id: number;
    factoryCode: string;
    name: string;
    address: string;
    processType: string;
    dischargePoints: number;
    operationalStatus: string;
  }>;
  filters: Array<{
    id: number;
    filterId: string;
    factoryId: number | null;
    modelName: string;
    location: string;
    status: string;
    installationStatus: string;
    lastMaintenanceAt: string | null;
    nextMaintenanceDueAt: string | null;
  }>;
  tickets: Array<{
    id: number;
    filterId: number | null;
    factoryId: number | null;
    serviceType: string;
    issueType: string;
    description: string;
    status: string;
    freeServiceEligible: boolean;
    assignedTechnician: string | null;
    resolutionNotes: string | null;
    createdAt: string;
  }>;
  collectionBatches: Array<{
    id: number;
    batchCode: string;
    filterId: number | null;
    factoryId: number | null;
    measuredWeightGrams: number | null;
    estimatedWeightGrams: number | null;
    collectionAgent: string;
    verificationStatus: string;
    transportStatus: string;
    receivingFacility: string;
    treatmentStatus: string;
    containerQrToken: string;
    collectedAt: string;
  }>;
  labSamples: Array<{
    id: number;
    factoryId: number | null;
    filterId: number | null;
    particleCountPerLiter: number;
    particleDimensionsUm: string;
    polymerType: string;
    concentrationMgL: number;
    beforeFiltrationMgL: number;
    afterFiltrationMgL: number;
    labReference: string;
    sampledAt: string;
  }>;
  employees: Array<{
    id: number;
    employeeCode: string;
    employeeRole: string;
    status: string;
    fullName: string | null;
    email: string;
    accountCode: string | null;
  }>;
  insights: Array<{ id: string; title: string; description: string; severity: string }>;
  maintenance?: {
    summary: {
      totalOrgFilters: number;
      filtersDueForChamberCleaning: number;
      filtersReminderPending: number;
      filtersOverdue: number;
      totalFilterCleanings: number;
      totalChamberCleanings: number;
      avgCyclesPerChamberCleaning: number | null;
    };
    filterStatuses: Array<{
      filterDbId: number;
      filterId: string;
      factoryId: number | null;
      modelName: string;
      location: string;
      totalFilterCleaningCycles: number;
      cyclesSinceChamberCleaning: number;
      chamberCleaningThreshold: number;
      maintenanceStatus: MaintenanceStatus;
      lastChamberCleaning: string | null;
      lastFilterCleaning: string | null;
      activeReminderStage: number | null;
      nextReminderAt: string | null;
      safetyNotice: string;
    }>;
    recentChamberCleanings: Array<{
      id: number;
      chamberRecordId: string;
      filterId: number;
      filterCode: string;
      cleaningTimestamp: string;
      chamberEmptiedConfirmed: boolean;
      reportedCollectedWeight: number | null;
      confirmationStatus: string;
      cyclesResetFrom: number;
    }>;
  };
}

export function ManufacturerPortal() {
  const { user, authReady, setAuthModalOpen, refreshSession } = useTelemetry();
  const [data, setData] = useState<ManufacturerPayload | null>(null);
  const [requiresOrg, setRequiresOrg] = useState(false);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<MfgTab>("overview");
  const [feedback, setFeedback] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  // Onboarding form for logged-in user without org
  const [companyName, setCompanyName] = useState("");
  const [industryCategory, setIndustryCategory] = useState("Textile & Apparel Manufacturing");
  const [contactPerson, setContactPerson] = useState("");
  const [phone, setPhone] = useState("");
  const [companyAddress, setCompanyAddress] = useState("");
  const [registrationDocRef, setRegistrationDocRef] = useState("");
  const [agreementType, setAgreementType] = useState("Free Pilot Programme");

  // Factory form
  const [facName, setFacName] = useState("");
  const [facAddress, setFacAddress] = useState("");
  const [facProcess, setFacProcess] = useState("Dyeing & Washing Effluent");
  const [facOutlets, setFacOutlets] = useState("2");

  // Filter form
  const [fltFactoryId, setFltFactoryId] = useState("");
  const [fltModel, setFltModel] = useState("MicroTrap Industrial Pro");
  const [fltLocation, setFltLocation] = useState("");

  // Collection batch form
  const [batchFilterId, setBatchFilterId] = useState("");
  const [batchFactoryId, setBatchFactoryId] = useState("");
  const [batchMeasuredG, setBatchMeasuredG] = useState("");
  const [batchEstimatedG, setBatchEstimatedG] = useState("");
  const [batchFacility, setBatchFacility] = useState("AquaRecycle Hub Bengaluru");
  const [selectedBatchQr, setSelectedBatchQr] = useState<string | null>(null);

  // Lab sample form
  const [labFactoryId, setLabFactoryId] = useState("");
  const [labParticles, setLabParticles] = useState("");
  const [labDimensions, setLabDimensions] = useState("50-250 µm");
  const [labPolymer, setLabPolymer] = useState("Polyester (PET) / Nylon");
  const [labConc, setLabConc] = useState("");
  const [labBefore, setLabBefore] = useState("");
  const [labAfter, setLabAfter] = useState("");
  const [labRef, setLabRef] = useState("");

  // Service ticket form
  const [svcType, setSvcType] = useState("Maintenance");
  const [svcIssue, setSvcIssue] = useState("");
  const [svcDesc, setSvcDesc] = useState("");

  // Employee invite form
  const [empName, setEmpName] = useState("");
  const [empEmail, setEmpEmail] = useState("");
  const [empRole, setEmpRole] = useState("factory_manager");
  const [empPassword, setEmpPassword] = useState("");

  // Agreement edit
  const [editAgreementType, setEditAgreementType] = useState("Free Pilot Programme");
  const [editContractPeriod, setEditContractPeriod] = useState("12 Months Pilot");
  const [editAgreementTerms, setEditAgreementTerms] = useState("");

  const loadPortalData = useCallback(async () => {
    if (!user) {
      setData(null);
      setRequiresOrg(false);
      return;
    }
    setLoading(true);
    try {
      const res = await authFetch("/api/manufacturer", { cache: "no-store" });
      const resData = (await res.json()) as ManufacturerPayload & {
        requiresOrgRegistration?: boolean;
        error?: string;
      };
      if (res.status === 403 && resData.requiresOrgRegistration) {
        setRequiresOrg(true);
        setData(null);
        return;
      }
      if (res.ok && resData.organisation) {
        setRequiresOrg(false);
        setData(resData);
        setEditAgreementType(resData.organisation.agreementType);
        setEditContractPeriod(resData.organisation.contractPeriod);
        setEditAgreementTerms(resData.organisation.agreementTerms);
        if (resData.factories.length > 0 && !fltFactoryId) {
          setFltFactoryId(String(resData.factories[0]!.id));
          setBatchFactoryId(String(resData.factories[0]!.id));
        }
      }
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  }, [user, fltFactoryId]);

  useEffect(() => {
    void loadPortalData();
  }, [loadPortalData]);

  const runOp = async (payload: Record<string, unknown>, okMessage: string) => {
    setFeedback(null);
    try {
      const res = await authFetch("/api/manufacturer-ops", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const resData = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ tone: "err", text: resData.error ?? "Operation failed." });
        return false;
      }
      setFeedback({ tone: "ok", text: okMessage });
      await loadPortalData();
      await refreshSession();
      return true;
    } catch {
      setFeedback({ tone: "err", text: "Network error while saving operation." });
      return false;
    }
  };

  const exportCsvReport = () => {
    if (!data) return;
    const rows = [
      ["Organisation Code", data.organisation.organisationCode],
      ["Company", data.organisation.companyName],
      ["Agreement Type", data.organisation.agreementType],
      ["Registered Filters", String(data.stats.totalRegistered)],
      ["Measured Microfiber Weight (kg)", String(data.stats.totalMeasuredWasteKg)],
      ["Sensor-Estimated Weight (kg)", String(data.stats.totalEstimatedWasteKg)],
      [],
      [
        "Batch Code",
        "Measured (g)",
        "Estimated (g)",
        "Verification",
        "Transport",
        "Treatment",
        "Facility",
      ],
      ...data.collectionBatches.map((b) => [
        b.batchCode,
        b.measuredWeightGrams !== null ? String(b.measuredWeightGrams) : "Not weighed",
        b.estimatedWeightGrams !== null ? String(b.estimatedWeightGrams) : "N/A",
        b.verificationStatus,
        b.transportStatus,
        b.treatmentStatus,
        b.receivingFacility,
      ]),
    ];
    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${data.organisation.organisationCode}_Environmental_Report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (authReady && !user) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12">
        <div className="rounded-3xl border bg-card p-8 text-center shadow-soft space-y-4">
          <Building2 className="mx-auto h-10 w-10 text-brand" />
          <h1 className="text-2xl font-bold">Manufacturer Partner Portal</h1>
          <p className="mx-auto max-w-lg text-sm text-muted-foreground">
            Sign in with your verified manufacturer partner account or register your organisation to
            monitor factory effluent traps, verified recovery batches, and lab samples.
          </p>
          <Button
            onClick={() => setAuthModalOpen(true)}
            className="bg-brand text-white hover:bg-brand/90"
          >
            <LogIn className="h-4 w-4" />
            Sign In / Register Manufacturer Organisation
          </Button>
        </div>
      </div>
    );
  }

  if (requiresOrg && user) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <div className="rounded-3xl border bg-card p-6 shadow-soft space-y-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand">
              Manufacturer Partner Onboarding
            </p>
            <h1 className="mt-1 text-2xl font-bold">Register Your Organisation</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Your current account ({user.email}) is not linked to a manufacturer organisation.
              Register your company below to receive a permanent organisation ID (`MT-MFG-XXX`) with
              strict multi-tenant data isolation.
            </p>
          </div>

          {feedback && (
            <div
              className={`rounded-xl border p-3 text-xs ${
                feedback.tone === "ok"
                  ? "border-leaf/40 bg-leaf/10 text-leaf"
                  : "border-critical/40 bg-critical/10 text-critical"
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              placeholder="Company Name"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="rounded-xl border bg-background px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Industry Category"
              value={industryCategory}
              onChange={(e) => setIndustryCategory(e.target.value)}
              className="rounded-xl border bg-background px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Contact Person"
              value={contactPerson}
              onChange={(e) => setContactPerson(e.target.value)}
              className="rounded-xl border bg-background px-3 py-2 text-sm"
            />
            <input
              type="tel"
              placeholder="Phone Number"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="rounded-xl border bg-background px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="GST / CIN / Registration Reference"
              value={registrationDocRef}
              onChange={(e) => setRegistrationDocRef(e.target.value)}
              className="rounded-xl border bg-background px-3 py-2 text-sm"
            />
            <select
              value={agreementType}
              onChange={(e) => setAgreementType(e.target.value)}
              className="rounded-xl border bg-background px-3 py-2 text-sm"
            >
              <option value="Free Pilot Programme">Free Pilot Programme</option>
              <option value="Collection-Based Service">Collection-Based Service</option>
              <option value="Monthly Service Agreement">Monthly Service Agreement</option>
              <option value="Hybrid Agreement">Hybrid Agreement</option>
              <option value="Material Recovery Agreement">Material Recovery Agreement</option>
            </select>
          </div>
          <input
            type="text"
            placeholder="Company Industrial Address"
            value={companyAddress}
            onChange={(e) => setCompanyAddress(e.target.value)}
            className="w-full rounded-xl border bg-background px-3 py-2 text-sm"
          />
          <Button
            onClick={() =>
              void runOp(
                {
                  action: "register_organisation",
                  companyName,
                  industryCategory,
                  contactPerson,
                  phone,
                  companyAddress,
                  registrationDocRef,
                  agreementType,
                },
                "Manufacturer organisation created and linked.",
              )
            }
            className="bg-brand text-white hover:bg-brand/90"
          >
            Create Organisation Portal
          </Button>
        </div>
      </div>
    );
  }

  const org = data?.organisation;
  const stats = data?.stats ?? {
    totalRegistered: 0,
    activeFilters: 0,
    avgLoad: 0,
    totalFactories: 0,
    totalMeasuredWasteKg: 0,
    totalEstimatedWasteKg: 0,
    totalWasteCapturedKg: 0,
    serviceTicketsCount: 0,
    labSamplesCount: 0,
    collectionBatchesCount: 0,
  };
  const perms = data?.currentEmployee?.permissions ?? [];
  const hasPerm = (p: string) => perms.includes(p);

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8">
      {/* Header */}
      <div className="rounded-3xl border bg-card p-6 shadow-soft">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-[0.2em] text-brand">
                Manufacturer Portal
              </span>
              {org && (
                <span className="rounded-full border border-brand/30 bg-brand/10 px-2.5 py-0.5 font-mono text-xs font-bold text-brand">
                  {org.organisationCode}
                </span>
              )}
              {org && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    org.verificationStatus === "verified"
                      ? "bg-leaf/10 text-leaf"
                      : "bg-warn/10 text-warn"
                  }`}
                >
                  {org.verificationStatus === "verified"
                    ? "Verified Partner"
                    : "Pending Verification"}
                </span>
              )}
            </div>
            <h1 className="mt-1 text-2xl font-bold">
              {org?.companyName ?? "Team Aqua Nova · Industrial Intelligence"}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {org
                ? `${org.industryCategory} · ${org.companyAddress} · Contact: ${org.contactPerson}${org.designation ? ` (${org.designation})` : ""} · Role: ${data?.currentEmployee?.employeeRole} (${data?.currentEmployee?.employeeCode})`
                : "Loading isolated organisation telemetry…"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={exportCsvReport} disabled={!data}>
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => window.print()}
              disabled={!data}
              className="print:hidden"
            >
              <Printer className="h-4 w-4" />
              Print / PDF Report
            </Button>
          </div>
        </div>
      </div>

      {org && org.verificationStatus !== "verified" && (
        <div className="flex items-start gap-2 rounded-2xl border border-warn/40 bg-warn/10 p-4 text-xs">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
          <div>
            <p className="font-semibold text-foreground">
              Organisation Verification Pending ({org.organisationCode})
            </p>
            <p className="mt-0.5 text-muted-foreground">
              Your corporate profile is awaiting MicroTrap administrator or government authority
              verification. Factory, fleet, service, and collection ledger tools remain accessible;
              authorised government data sharing unlocks after verification.
            </p>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-2xl border p-3 text-xs font-medium ${
            feedback.tone === "ok"
              ? "border-leaf/40 bg-leaf/10 text-leaf"
              : "border-critical/40 bg-critical/10 text-critical"
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="rounded-2xl border bg-card p-4 shadow-soft">
          <p className="text-xs font-semibold uppercase text-muted-foreground">Industrial Units</p>
          <p className="mt-2 font-display text-2xl font-bold">{stats.totalRegistered}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {stats.activeFilters} active across {stats.totalFactories} factory site(s)
          </p>
        </div>
        <div className="rounded-2xl border bg-card p-4 shadow-soft">
          <p className="text-xs font-semibold uppercase text-muted-foreground">
            Fleet Avg Filter Load
          </p>
          <p className="mt-2 font-display text-2xl font-bold text-brand">{stats.avgLoad}%</p>
          <p className="mt-1 text-[11px] text-muted-foreground">Live inline sensor packets</p>
        </div>
        <div className="rounded-2xl border bg-card p-4 shadow-soft">
          <p className="text-xs font-semibold uppercase text-muted-foreground">
            Verified Recovery Weight
          </p>
          <p className="mt-2 font-display text-2xl font-bold text-deep">
            {stats.totalMeasuredWasteKg} kg
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Sensor est: {stats.totalEstimatedWasteKg} kg · {stats.collectionBatchesCount} batch(es)
          </p>
        </div>
        <div className="rounded-2xl border bg-card p-4 shadow-soft">
          <p className="text-xs font-semibold uppercase text-muted-foreground">
            Tickets & Lab Samples
          </p>
          <p className="mt-2 font-display text-2xl font-bold text-warn">
            {stats.serviceTicketsCount}{" "}
            <span className="text-sm font-normal text-muted-foreground">open</span>
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {stats.labSamplesCount} verified lab sample(s)
          </p>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      {(() => {
        const mfgTabs = [
          ["overview", "Overview & Agreement", Cpu],
          ["fleet", "Factories & Fleet", Factory],
          ["maintenance", "Maintenance & Chambers", ShieldAlert],
          ["ledger", "Collection Ledger", PackageCheck],
          ["lab", "Lab Samples", FlaskConical],
          ["service", "Service Requests", Wrench],
          ["team", "Team & RBAC", Users],
        ] as const;
        return (
          <div
            role="tablist"
            aria-label="Manufacturer portal sections"
            className="flex items-center gap-1 overflow-x-auto rounded-2xl border bg-card p-1.5 shadow-soft print:hidden"
            onKeyDown={(e) => {
              const idx = mfgTabs.findIndex(([id]) => id === tab);
              if (e.key === "ArrowRight") {
                e.preventDefault();
                setTab(mfgTabs[(idx + 1) % mfgTabs.length]![0]);
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                setTab(mfgTabs[(idx - 1 + mfgTabs.length) % mfgTabs.length]![0]);
              }
            }}
          >
            {mfgTabs.map(([id, label, Icon]) => {
              const active = tab === id;
              const dueCount = data?.maintenance?.summary.filtersDueForChamberCleaning ?? 0;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(id)}
                  className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition ${
                    active
                      ? "bg-primary text-primary-foreground shadow-soft"
                      : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{label}</span>
                  {id === "maintenance" && dueCount > 0 && (
                    <span
                      className={`ml-1 font-mono text-[11px] font-bold tabular-nums ${
                        active ? "text-primary-foreground" : "text-warn"
                      }`}
                    >
                      ({dueCount})
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        );
      })()}

      {loading && !data && (
        <div className="rounded-3xl border bg-card p-8 text-center text-sm text-muted-foreground">
          Loading isolated organisation telemetry…
        </div>
      )}

      {/* TAB: OVERVIEW */}
      {data && tab === "overview" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-3xl border bg-card p-6 shadow-soft space-y-4">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <ShieldAlert className="h-5 w-5 text-brand" />
              AI Manufacturer Insights & Telemetry Boundaries
            </h2>
            <div className="space-y-3">
              {data.insights.map((ins) => (
                <div key={ins.id} className="rounded-2xl border bg-muted/40 p-4 space-y-1">
                  <div className="flex items-center justify-between">
                    <p className="font-display text-sm font-bold">{ins.title}</p>
                    <span className="rounded-full border bg-brand/10 px-2 py-0.5 text-[10px] font-bold uppercase text-brand">
                      {ins.severity}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">{ins.description}</p>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Telemetry estimations are strictly separated from physically weighed collection
              batches and certified lab microplastic counts. Household user PII is never exposed in
              the manufacturer portal.
            </p>
          </div>

          <div className="lg:col-span-2 grid gap-6 lg:grid-cols-2">
            <AiInsightsPanel scope="manufacturer" />
            <CleaningReportsPanel
              showIntegrationStatus
              title="Fleet Cleaning & Maintenance PDF Reports"
              description="Automated non-PII maintenance and chamber-cleaning PDF reports for your industrial units."
            />
          </div>

          <div className="rounded-3xl border bg-card p-6 shadow-soft space-y-4">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <Building2 className="h-5 w-5 text-brand" />
              Commercial Partnership Agreement
            </h2>
            <div className="rounded-2xl border bg-muted/30 p-4 text-xs space-y-1.5">
              <p>
                Agreement Type:{" "}
                <span className="font-semibold text-foreground">
                  {data.organisation.agreementType}
                </span>
              </p>
              <p>
                Contract Period:{" "}
                <span className="font-semibold text-foreground">
                  {data.organisation.contractPeriod}
                </span>
              </p>
              <p>
                Coverage:{" "}
                <span className="text-muted-foreground">{data.organisation.serviceCoverage}</span>
              </p>
              <p className="text-muted-foreground">{data.organisation.agreementTerms}</p>
            </div>
            <div className="rounded-2xl border bg-muted/20 p-3 text-xs flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-foreground">Authorised Government Data Sharing</p>
                <p className="text-[11px] text-muted-foreground">
                  {data.organisation.shareAggregatedWithGov
                    ? "Enabled: Aggregated non-PII recovery kg are shared with the Government & Sewage portal."
                    : "Disabled: Your organisation metrics remain strictly private to your portal."}
                </p>
              </div>
              {hasPerm("org:manage") && (
                <Button
                  size="sm"
                  disabled={data.organisation.verificationStatus !== "verified"}
                  variant={data.organisation.shareAggregatedWithGov ? "default" : "outline"}
                  onClick={() =>
                    void runOp(
                      {
                        action: "toggle_gov_sharing",
                        shareAggregatedWithGov: !data.organisation.shareAggregatedWithGov,
                      },
                      !data.organisation.shareAggregatedWithGov
                        ? "Authorised government aggregate sharing enabled."
                        : "Government aggregate sharing disabled.",
                    )
                  }
                >
                  {data.organisation.verificationStatus !== "verified"
                    ? "Requires Verification"
                    : data.organisation.shareAggregatedWithGov
                      ? "Sharing Enabled (Opt Out)"
                      : "Opt In to Gov Sharing"}
                </Button>
              )}
            </div>
            {hasPerm("org:manage") && (
              <div className="space-y-2 border-t pt-3">
                <div className="grid gap-2 sm:grid-cols-2">
                  <select
                    value={editAgreementType}
                    onChange={(e) => setEditAgreementType(e.target.value)}
                    className="rounded-xl border bg-background px-3 py-2 text-xs"
                  >
                    <option value="Free Pilot Programme">Free Pilot Programme</option>
                    <option value="Collection-Based Service">Collection-Based Service</option>
                    <option value="Monthly Service Agreement">Monthly Service Agreement</option>
                    <option value="Hybrid Agreement">Hybrid Agreement</option>
                    <option value="Material Recovery Agreement">Material Recovery Agreement</option>
                  </select>
                  <input
                    type="text"
                    value={editContractPeriod}
                    onChange={(e) => setEditContractPeriod(e.target.value)}
                    placeholder="Contract Period"
                    className="rounded-xl border bg-background px-3 py-2 text-xs"
                  />
                </div>
                <textarea
                  rows={2}
                  value={editAgreementTerms}
                  onChange={(e) => setEditAgreementTerms(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                />
                <Button
                  size="sm"
                  onClick={() =>
                    void runOp(
                      {
                        action: "update_agreement",
                        agreementType: editAgreementType,
                        contractPeriod: editContractPeriod,
                        agreementTerms: editAgreementTerms,
                      },
                      "Partnership agreement updated.",
                    )
                  }
                >
                  Update Agreement Terms
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: FACTORIES & FLEET */}
      {data && tab === "fleet" && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-3xl border bg-card p-6 shadow-soft space-y-4">
              <h2 className="flex items-center gap-2 text-lg font-bold">
                <Factory className="h-5 w-5 text-brand" />
                Factory Sites ({data.factories.length})
              </h2>
              <div className="space-y-2 max-h-60 overflow-auto">
                {data.factories.map((fac) => (
                  <div key={fac.id} className="rounded-2xl border p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-brand">{fac.factoryCode}</span>
                      <span className="rounded-full bg-leaf/10 px-2 py-0.5 font-semibold text-leaf">
                        {fac.operationalStatus}
                      </span>
                    </div>
                    <p className="font-semibold text-sm">{fac.name}</p>
                    <p className="text-muted-foreground">
                      {fac.processType} · {fac.dischargePoints} outlet(s) · {fac.address}
                    </p>
                  </div>
                ))}
              </div>
              {hasPerm("factory:manage") && (
                <div className="space-y-2 border-t pt-3">
                  <p className="text-xs font-semibold uppercase text-muted-foreground">
                    Add Factory / Plant Location
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      placeholder="Factory Name"
                      value={facName}
                      onChange={(e) => setFacName(e.target.value)}
                      className="rounded-xl border bg-background px-3 py-2 text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Process Type"
                      value={facProcess}
                      onChange={(e) => setFacProcess(e.target.value)}
                      className="rounded-xl border bg-background px-3 py-2 text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Factory Address"
                      value={facAddress}
                      onChange={(e) => setFacAddress(e.target.value)}
                      className="rounded-xl border bg-background px-3 py-2 text-xs"
                    />
                    <input
                      type="number"
                      min={1}
                      placeholder="Discharge Points"
                      value={facOutlets}
                      onChange={(e) => setFacOutlets(e.target.value)}
                      className="rounded-xl border bg-background px-3 py-2 text-xs"
                    />
                  </div>
                  <Button
                    size="sm"
                    onClick={() =>
                      void runOp(
                        {
                          action: "add_factory",
                          name: facName,
                          address: facAddress,
                          processType: facProcess,
                          dischargePoints: Number(facOutlets || 1),
                        },
                        "Factory site registered.",
                      ).then((ok) => {
                        if (ok) {
                          setFacName("");
                          setFacAddress("");
                        }
                      })
                    }
                  >
                    <Plus className="h-4 w-4" /> Register Factory
                  </Button>
                </div>
              )}
            </div>

            <div className="rounded-3xl border bg-card p-6 shadow-soft space-y-4">
              <h2 className="flex items-center gap-2 text-lg font-bold">
                <BarChart3 className="h-5 w-5 text-brand" />
                Register Industrial Filter Unit
              </h2>
              {hasPerm("fleet:manage") ? (
                <div className="space-y-3">
                  <select
                    value={fltFactoryId}
                    onChange={(e) => setFltFactoryId(e.target.value)}
                    className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                  >
                    <option value="">Select Factory Site</option>
                    {data.factories.map((fac) => (
                      <option key={fac.id} value={fac.id}>
                        {fac.factoryCode} · {fac.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={fltModel}
                    onChange={(e) => setFltModel(e.target.value)}
                    placeholder="Filter Model"
                    className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    value={fltLocation}
                    onChange={(e) => setFltLocation(e.target.value)}
                    placeholder="Outlet / Drain Point (e.g. Dyeing Line #2 Discharge)"
                    className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                  />
                  <Button
                    size="sm"
                    onClick={() =>
                      void runOp(
                        {
                          action: "register_filter",
                          factoryId: Number(fltFactoryId),
                          modelName: fltModel,
                          location: fltLocation,
                        },
                        "Industrial MicroTrap filter registered.",
                      ).then((ok) => {
                        if (ok) setFltLocation("");
                      })
                    }
                  >
                    <Plus className="h-4 w-4" /> Add Industrial Filter
                  </Button>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Your RBAC role ({data.currentEmployee.employeeRole}) has read-only fleet access.
                </p>
              )}
            </div>
          </div>

          <div className="rounded-3xl border bg-card p-6 shadow-soft space-y-4">
            <h2 className="text-lg font-bold">Registered Filter Fleet ({data.filters.length})</h2>
            <div className="overflow-auto">
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="pb-3">Filter ID</th>
                    <th className="pb-3">Model</th>
                    <th className="pb-3">Location / Outlet</th>
                    <th className="pb-3">Status</th>
                    <th className="pb-3">Next Maintenance</th>
                    <th className="pb-3">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {data.filters.map((f) => (
                    <tr key={f.id} className="border-b">
                      <td className="py-3 font-mono font-semibold">{f.filterId}</td>
                      <td className="py-3 text-muted-foreground">{f.modelName}</td>
                      <td className="py-3 text-muted-foreground">{f.location}</td>
                      <td className="py-3">
                        <span className="rounded-full bg-leaf/10 px-2.5 py-0.5 text-xs font-semibold text-leaf">
                          {f.status}
                        </span>
                      </td>
                      <td className="py-3 text-xs text-muted-foreground">
                        {f.nextMaintenanceDueAt
                          ? new Date(f.nextMaintenanceDueAt).toLocaleDateString()
                          : "Scheduled"}
                      </td>
                      <td className="py-3">
                        {hasPerm("fleet:manage") && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs"
                            onClick={() =>
                              void runOp(
                                {
                                  action: "update_filter_maintenance",
                                  filterDbId: f.id,
                                  status: "active",
                                },
                                `Maintenance logged for ${f.filterId}.`,
                              )
                            }
                          >
                            Log Maintenance
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {data.filters.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-xs text-muted-foreground">
                        No industrial filters registered yet. Add one above to begin monitoring.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB: MAINTENANCE & CHAMBERS (NON-PII AGGREGATE & UNIT VISIBILITY) */}
      {data && tab === "maintenance" && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <div className="rounded-2xl border bg-card p-4 shadow-soft">
              <p className="text-xs font-semibold uppercase text-muted-foreground">
                Requiring Chamber Clean
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-amber-500">
                {data.maintenance?.summary.filtersDueForChamberCleaning ?? 0}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Out of {data.maintenance?.summary.totalOrgFilters ?? 0} unit(s)
              </p>
            </div>
            <div className="rounded-2xl border bg-card p-4 shadow-soft">
              <p className="text-xs font-semibold uppercase text-muted-foreground">
                Overdue Maintenance (7d+)
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-red-500">
                {data.maintenance?.summary.filtersOverdue ?? 0}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {data.maintenance?.summary.filtersReminderPending ?? 0} reminder pending
              </p>
            </div>
            <div className="rounded-2xl border bg-card p-4 shadow-soft">
              <p className="text-xs font-semibold uppercase text-muted-foreground">
                Total Filter Cleanings
              </p>
              <p className="mt-2 font-display text-2xl font-bold">
                {data.maintenance?.summary.totalFilterCleanings ?? 0}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Avg {data.maintenance?.summary.avgCyclesPerChamberCleaning ?? "—"} cycles/chamber
              </p>
            </div>
            <div className="rounded-2xl border bg-card p-4 shadow-soft">
              <p className="text-xs font-semibold uppercase text-muted-foreground">
                Confirmed Chamber Cleans
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-emerald-500">
                {data.maintenance?.summary.totalChamberCleanings ?? 0}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Non-PII operational records only
              </p>
            </div>
          </div>

          <div className="rounded-3xl border bg-card p-6 shadow-soft space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold">
                  Filter-Wise Chamber Maintenance Status (Non-PII)
                </h2>
                <p className="text-xs text-muted-foreground">
                  Isolated strictly to {data.organisation.organisationCode}. Agreement:{" "}
                  {data.organisation.agreementType} · {data.organisation.serviceCoverage}
                </p>
              </div>
            </div>

            <div className="overflow-auto">
              <table className="w-full text-xs">
                <thead className="border-b text-left uppercase text-muted-foreground">
                  <tr>
                    <th className="pb-3 pr-3">Filter ID</th>
                    <th className="pb-3 pr-3">Location</th>
                    <th className="pb-3 pr-3">Cycles (Since / Total)</th>
                    <th className="pb-3 pr-3">Status</th>
                    <th className="pb-3 pr-3">Last Chamber Clean</th>
                    <th className="pb-3">Assistance</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.maintenance?.filterStatuses ?? []).map((f) => {
                    const pres = MAINTENANCE_STATUS_PRESENTATION[f.maintenanceStatus];
                    return (
                      <tr key={f.filterDbId} className="border-b last:border-b-0">
                        <td className="py-3 pr-3 font-mono font-bold text-foreground">
                          {f.filterId}
                        </td>
                        <td className="py-3 pr-3 text-muted-foreground">{f.location}</td>
                        <td className="py-3 pr-3 font-mono">
                          {f.cyclesSinceChamberCleaning}/{f.chamberCleaningThreshold} (total{" "}
                          {f.totalFilterCleaningCycles})
                        </td>
                        <td className="py-3 pr-3">
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${pres.badgeClass}`}
                          >
                            {pres.label}
                          </span>
                        </td>
                        <td className="py-3 pr-3 text-muted-foreground">
                          {f.lastChamberCleaning
                            ? new Date(f.lastChamberCleaning).toLocaleDateString()
                            : "Not recorded"}
                        </td>
                        <td className="py-3">
                          {hasPerm("service:manage") && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              onClick={() =>
                                void runOp(
                                  {
                                    action: "schedule_chamber_maintenance",
                                    filterDbId: f.filterDbId,
                                    notes: `Chamber maintenance assistance requested for ${f.filterId} (${f.cyclesSinceChamberCleaning}/${f.chamberCleaningThreshold} cycles).`,
                                  },
                                  `Scheduled chamber maintenance assistance for ${f.filterId}.`,
                                )
                              }
                            >
                              Schedule Assistance
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {(data.maintenance?.filterStatuses ?? []).length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-muted-foreground">
                        No industrial filters registered in your organisation yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-3xl border bg-card p-6 shadow-soft space-y-3">
            <h2 className="text-lg font-bold">
              Recent Non-PII Chamber Cleaning History (
              {data.maintenance?.recentChamberCleanings.length ?? 0})
            </h2>
            <div className="overflow-auto">
              <table className="w-full text-xs">
                <thead className="border-b text-left uppercase text-muted-foreground">
                  <tr>
                    <th className="pb-2 pr-3">Record</th>
                    <th className="pb-2 pr-3">Filter</th>
                    <th className="pb-2 pr-3">Confirmed At</th>
                    <th className="pb-2 pr-3">Cycles Reset</th>
                    <th className="pb-2">Reported Weight</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.maintenance?.recentChamberCleanings ?? []).map((c) => (
                    <tr key={c.id} className="border-b last:border-b-0">
                      <td className="py-2.5 pr-3 font-mono font-bold text-brand">
                        {c.chamberRecordId}
                      </td>
                      <td className="py-2.5 pr-3 font-mono">{c.filterCode}</td>
                      <td className="py-2.5 pr-3 text-muted-foreground">
                        {new Date(c.cleaningTimestamp).toLocaleString()}
                      </td>
                      <td className="py-2.5 pr-3 font-mono">{c.cyclesResetFrom} cycles</td>
                      <td className="py-2.5 font-mono">
                        {c.reportedCollectedWeight !== null
                          ? `${c.reportedCollectedWeight} g (self-reported)`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                  {(data.maintenance?.recentChamberCleanings ?? []).length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-5 text-center text-muted-foreground">
                        No chamber cleanings recorded across your organisation units yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB: COLLECTION & RECOVERY LEDGER */}
      {data && tab === "ledger" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-3xl border bg-card p-6 shadow-soft space-y-4">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <PackageCheck className="h-5 w-5 text-brand" />
              Record Recovery Batch
            </h2>
            {hasPerm("ledger:manage") ? (
              <div className="space-y-3">
                <select
                  value={batchFactoryId}
                  onChange={(e) => setBatchFactoryId(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                >
                  <option value="">Factory Site (optional)</option>
                  {data.factories.map((fac) => (
                    <option key={fac.id} value={fac.id}>
                      {fac.factoryCode} · {fac.name}
                    </option>
                  ))}
                </select>
                <select
                  value={batchFilterId}
                  onChange={(e) => setBatchFilterId(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                >
                  <option value="">Filter Unit (optional)</option>
                  {data.filters.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.filterId} · {f.location}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.1"
                  placeholder="Physically Measured Weight (grams)"
                  value={batchMeasuredG}
                  onChange={(e) => setBatchMeasuredG(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                />
                <input
                  type="number"
                  step="0.1"
                  placeholder="Sensor-Estimated Weight (grams)"
                  value={batchEstimatedG}
                  onChange={(e) => setBatchEstimatedG(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  placeholder="Receiving Treatment Facility"
                  value={batchFacility}
                  onChange={(e) => setBatchFacility(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                />
                <Button
                  size="sm"
                  onClick={() =>
                    void runOp(
                      {
                        action: "record_collection_batch",
                        ...(batchFactoryId ? { factoryId: Number(batchFactoryId) } : {}),
                        ...(batchFilterId ? { filterDbId: Number(batchFilterId) } : {}),
                        ...(batchMeasuredG ? { measuredWeightGrams: Number(batchMeasuredG) } : {}),
                        ...(batchEstimatedG
                          ? { estimatedWeightGrams: Number(batchEstimatedG) }
                          : {}),
                        receivingFacility: batchFacility,
                      },
                      "Collection batch recorded with container QR.",
                    ).then((ok) => {
                      if (ok) {
                        setBatchMeasuredG("");
                        setBatchEstimatedG("");
                      }
                    })
                  }
                >
                  <Plus className="h-4 w-4" /> Log Collection Batch
                </Button>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Requires collection coordinator or admin role.
              </p>
            )}

            {selectedBatchQr && (
              <div className="flex flex-col items-center rounded-2xl border bg-muted/30 p-4 text-center">
                <QRCodeSVG value={selectedBatchQr} size={110} />
                <p className="mt-2 font-mono text-[11px]">{selectedBatchQr}</p>
              </div>
            )}
          </div>

          <div className="rounded-3xl border bg-card p-6 shadow-soft lg:col-span-2 space-y-4">
            <h2 className="text-lg font-bold">
              MicroTrap Collection & Recovery Ledger ({data.collectionBatches.length})
            </h2>
            <div className="overflow-auto">
              <table className="w-full text-xs">
                <thead className="border-b text-left uppercase text-muted-foreground">
                  <tr>
                    <th className="pb-2">Batch</th>
                    <th className="pb-2">Measured (g)</th>
                    <th className="pb-2">Estimated (g)</th>
                    <th className="pb-2">Verification</th>
                    <th className="pb-2">Transport / Treatment</th>
                    <th className="pb-2">QR</th>
                  </tr>
                </thead>
                <tbody>
                  {data.collectionBatches.map((b) => (
                    <tr key={b.id} className="border-b">
                      <td className="py-3 font-mono font-bold">{b.batchCode}</td>
                      <td className="py-3 font-mono font-semibold text-brand">
                        {b.measuredWeightGrams !== null
                          ? `${b.measuredWeightGrams} g`
                          : "Not weighed"}
                      </td>
                      <td className="py-3 font-mono text-muted-foreground">
                        {b.estimatedWeightGrams !== null ? `${b.estimatedWeightGrams} g` : "—"}
                      </td>
                      <td className="py-3">{b.verificationStatus}</td>
                      <td className="py-3">
                        <div className="space-y-1">
                          <p>
                            <span className="font-medium">{b.transportStatus}</span> ·{" "}
                            {b.treatmentStatus}
                          </p>
                          {hasPerm("ledger:manage") && (
                            <div className="flex flex-wrap gap-1">
                              {b.transportStatus !== "In Transit" &&
                                b.transportStatus !== "Delivered" && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void runOp(
                                        {
                                          action: "update_collection_batch",
                                          batchId: b.id,
                                          transportStatus: "In Transit",
                                        },
                                        `${b.batchCode} marked In Transit.`,
                                      )
                                    }
                                    className="rounded border px-1.5 py-0.5 text-[10px] hover:bg-muted"
                                  >
                                    Dispatch
                                  </button>
                                )}
                              {b.treatmentStatus !== "Recycled / Treated" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void runOp(
                                      {
                                        action: "update_collection_batch",
                                        batchId: b.id,
                                        transportStatus: "Delivered",
                                        treatmentStatus: "Recycled / Treated",
                                      },
                                      `${b.batchCode} delivered & treated.`,
                                    )
                                  }
                                  className="rounded border px-1.5 py-0.5 text-[10px] text-leaf hover:bg-leaf/10"
                                >
                                  Complete Treatment
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="py-3">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-[11px]"
                          onClick={() => setSelectedBatchQr(b.containerQrToken)}
                        >
                          View QR
                        </Button>
                      </td>
                    </tr>
                  ))}
                  {data.collectionBatches.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-muted-foreground">
                        No collection batches logged yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB: LAB MICROPLASTIC SAMPLES */}
      {data && tab === "lab" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-3xl border bg-card p-6 shadow-soft space-y-3">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <FlaskConical className="h-5 w-5 text-brand" />
              Log Lab Microplastic Sample
            </h2>
            {hasPerm("fleet:manage") ? (
              <>
                <select
                  value={labFactoryId}
                  onChange={(e) => setLabFactoryId(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                >
                  <option value="">Factory Site (optional)</option>
                  {data.factories.map((fac) => (
                    <option key={fac.id} value={fac.id}>
                      {fac.factoryCode} · {fac.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.1"
                  placeholder="Particle Count / Liter"
                  value={labParticles}
                  onChange={(e) => setLabParticles(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  placeholder="Particle Dimensions (e.g. 50-250 µm)"
                  value={labDimensions}
                  onChange={(e) => setLabDimensions(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  placeholder="Polymer Type (PET / Nylon)"
                  value={labPolymer}
                  onChange={(e) => setLabPolymer(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                />
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="number"
                    step="0.01"
                    placeholder="Conc mg/L"
                    value={labConc}
                    onChange={(e) => setLabConc(e.target.value)}
                    className="rounded-xl border bg-background px-2 py-2 text-xs"
                  />
                  <input
                    type="number"
                    step="0.01"
                    placeholder="Before mg/L"
                    value={labBefore}
                    onChange={(e) => setLabBefore(e.target.value)}
                    className="rounded-xl border bg-background px-2 py-2 text-xs"
                  />
                  <input
                    type="number"
                    step="0.01"
                    placeholder="After mg/L"
                    value={labAfter}
                    onChange={(e) => setLabAfter(e.target.value)}
                    className="rounded-xl border bg-background px-2 py-2 text-xs"
                  />
                </div>
                <input
                  type="text"
                  placeholder="Certified Lab Reference ID"
                  value={labRef}
                  onChange={(e) => setLabRef(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                />
                <Button
                  size="sm"
                  onClick={() =>
                    void runOp(
                      {
                        action: "record_lab_sample",
                        ...(labFactoryId ? { factoryId: Number(labFactoryId) } : {}),
                        particleCountPerLiter: Number(labParticles),
                        particleDimensionsUm: labDimensions,
                        polymerType: labPolymer,
                        concentrationMgL: Number(labConc),
                        beforeFiltrationMgL: Number(labBefore),
                        afterFiltrationMgL: Number(labAfter),
                        labReference: labRef,
                      },
                      "Verified laboratory sample recorded.",
                    ).then((ok) => {
                      if (ok) {
                        setLabParticles("");
                        setLabConc("");
                        setLabBefore("");
                        setLabAfter("");
                        setLabRef("");
                      }
                    })
                  }
                >
                  Save Lab Sample
                </Button>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Read-only access for your role.</p>
            )}
          </div>

          <div className="rounded-3xl border bg-card p-6 shadow-soft lg:col-span-2 space-y-4">
            <h2 className="text-lg font-bold">
              Verified Lab Microplastic Results ({data.labSamples.length})
            </h2>
            <div className="space-y-2 max-h-80 overflow-auto">
              {data.labSamples.map((s) => (
                <div key={s.id} className="rounded-2xl border p-4 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-brand">{s.labReference}</span>
                    <span className="text-muted-foreground">
                      {new Date(s.sampledAt).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="font-semibold">
                    {s.polymerType} · {s.particleCountPerLiter} particles/L (
                    {s.particleDimensionsUm})
                  </p>
                  <p className="text-muted-foreground">
                    Before filtration: {s.beforeFiltrationMgL} mg/L → After filtration:{" "}
                    <span className="font-bold text-leaf">{s.afterFiltrationMgL} mg/L</span>
                  </p>
                </div>
              ))}
              {data.labSamples.length === 0 && (
                <p className="text-center py-6 text-xs text-muted-foreground">
                  No verified laboratory samples recorded yet. Sensor turbidity/flow estimates are
                  never mixed into verified lab measurements.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB: SERVICE & MAINTENANCE */}
      {data && tab === "service" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-3xl border bg-card p-6 shadow-soft space-y-3">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <Wrench className="h-5 w-5 text-brand" />
              Request MicroTrap Support
            </h2>
            {hasPerm("service:manage") ? (
              <>
                <select
                  value={svcType}
                  onChange={(e) => setSvcType(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                >
                  <option value="Maintenance">Scheduled Maintenance</option>
                  <option value="Collection Pickup">Microfiber Pickup</option>
                  <option value="Filter Replacement">Filter Cartridge Replacement</option>
                  <option value="Calibration">Sensor Calibration</option>
                </select>
                <input
                  type="text"
                  placeholder="Request Title"
                  value={svcIssue}
                  onChange={(e) => setSvcIssue(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                />
                <textarea
                  rows={3}
                  placeholder="Describe plant outlet, urgency, or servicing need"
                  value={svcDesc}
                  onChange={(e) => setSvcDesc(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                />
                <Button
                  size="sm"
                  onClick={() =>
                    void runOp(
                      {
                        action: "create_service_ticket",
                        serviceType: svcType,
                        issueType: svcIssue,
                        description: svcDesc,
                      },
                      "Service request logged.",
                    ).then((ok) => {
                      if (ok) {
                        setSvcIssue("");
                        setSvcDesc("");
                      }
                    })
                  }
                >
                  Submit Request
                </Button>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Read-only access for your role.</p>
            )}
          </div>

          <div className="rounded-3xl border bg-card p-6 shadow-soft lg:col-span-2 space-y-3">
            <h2 className="text-lg font-bold">
              Organisation Service Tickets ({data.tickets.length})
            </h2>
            <div className="space-y-3 max-h-80 overflow-auto">
              {data.tickets.map((t) => (
                <div key={t.id} className="rounded-2xl border p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold">
                      {t.serviceType} · #{t.id}
                    </span>
                    <span className="rounded-full bg-leaf/10 px-2.5 py-0.5 font-semibold text-leaf">
                      {t.status}
                    </span>
                  </div>
                  <p className="text-sm font-medium">
                    {t.issueType}: {t.description}
                  </p>
                  {hasPerm("service:manage") && t.status !== "Completed" && (
                    <div className="flex gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px]"
                        onClick={() =>
                          void runOp(
                            {
                              action: "update_service_ticket",
                              ticketId: t.id,
                              status: "Scheduled",
                              assignedTechnician: "Aqua Nova Field Team",
                            },
                            `Ticket #${t.id} scheduled.`,
                          )
                        }
                      >
                        Assign Technician
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px]"
                        onClick={() =>
                          void runOp(
                            {
                              action: "update_service_ticket",
                              ticketId: t.id,
                              status: "Completed",
                              resolutionNotes: "Completed on-site verification.",
                            },
                            `Ticket #${t.id} marked completed.`,
                          )
                        }
                      >
                        Mark Completed
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              {data.tickets.length === 0 && (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  No active service requests for your organisation.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB: TEAM & RBAC */}
      {data && tab === "team" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-3xl border bg-card p-6 shadow-soft space-y-3">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <Users className="h-5 w-5 text-brand" />
              Add Organisation Employee
            </h2>
            {hasPerm("employees:manage") ? (
              <>
                <input
                  type="text"
                  placeholder="Full Name"
                  value={empName}
                  onChange={(e) => setEmpName(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                />
                <input
                  type="email"
                  placeholder="Corporate Email"
                  value={empEmail}
                  onChange={(e) => setEmpEmail(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                />
                <select
                  value={empRole}
                  onChange={(e) => setEmpRole(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                >
                  <option value="org_admin">Organisation Admin</option>
                  <option value="factory_manager">Factory Manager</option>
                  <option value="maintenance_engineer">Maintenance Engineer</option>
                  <option value="collection_coordinator">Collection Coordinator</option>
                  <option value="read_only_analyst">Read-Only Analyst</option>
                </select>
                <input
                  type="password"
                  placeholder="Initial Password (8+ chars)"
                  value={empPassword}
                  onChange={(e) => setEmpPassword(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                />
                <Button
                  size="sm"
                  onClick={() =>
                    void runOp(
                      {
                        action: "add_employee",
                        fullName: empName,
                        email: empEmail,
                        employeeRole: empRole,
                        password: empPassword,
                      },
                      "Employee added with RBAC role.",
                    ).then((ok) => {
                      if (ok) {
                        setEmpName("");
                        setEmpEmail("");
                        setEmpPassword("");
                      }
                    })
                  }
                >
                  <Plus className="h-4 w-4" /> Add Team Member
                </Button>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                Only Organisation Admins can manage employee roles.
              </p>
            )}
          </div>

          <div className="rounded-3xl border bg-card p-6 shadow-soft lg:col-span-2 space-y-3">
            <h2 className="text-lg font-bold">Organisation Staff ({data.employees.length})</h2>
            <div className="space-y-2">
              {data.employees.map((emp) => (
                <div
                  key={emp.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-3 text-xs"
                >
                  <div>
                    <p className="font-semibold">
                      {emp.fullName || emp.email}{" "}
                      <span className="font-mono text-brand">({emp.employeeCode})</span>
                    </p>
                    <p className="text-muted-foreground">
                      {emp.email} · Account: {emp.accountCode ?? "—"}
                    </p>
                  </div>
                  {hasPerm("employees:manage") ? (
                    <select
                      value={emp.employeeRole}
                      onChange={(e) =>
                        void runOp(
                          {
                            action: "update_employee_role",
                            employeeId: emp.id,
                            employeeRole: e.target.value,
                          },
                          `Updated role for ${emp.employeeCode}.`,
                        )
                      }
                      className="rounded-xl border bg-background px-2.5 py-1 text-xs"
                    >
                      <option value="org_admin">org_admin</option>
                      <option value="factory_manager">factory_manager</option>
                      <option value="maintenance_engineer">maintenance_engineer</option>
                      <option value="collection_coordinator">collection_coordinator</option>
                      <option value="read_only_analyst">read_only_analyst</option>
                    </select>
                  ) : (
                    <span className="rounded-full bg-brand/10 px-2.5 py-0.5 font-semibold text-brand">
                      {emp.employeeRole}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
