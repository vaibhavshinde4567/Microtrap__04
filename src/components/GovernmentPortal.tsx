import { useCallback, useEffect, useState } from "react";
import { BarChart, Bar, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  Building2,
  CheckCircle2,
  Download,
  FileCheck2,
  FileText,
  Globe,
  Landmark,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useTelemetry } from "@/store/telemetry";
import { authFetch } from "@/lib/firebase";
import { AiInsightsPanel } from "@/components/AiInsightsPanel";
import { CleaningReportsPanel } from "@/components/CleaningReportsPanel";
import { Button } from "@/components/ui/button";

type GovTab = "overview" | "reports" | "manufacturers" | "officers" | "audit";

interface GovernmentPayload {
  organisation: {
    id: number;
    organisationCode: string;
    organisationName: string;
    departmentName: string;
    departmentCategory: string;
    govEmail: string;
    officeAddress: string;
    stateCity: string;
    officerName: string;
    officerDesignation: string;
    officerEmail: string;
    officerPhone: string;
    authorisationDocRef: string;
    verificationStatus: string;
  };
  currentOfficer: {
    employeeCode: string;
    officerRole: string;
    designation?: string | null;
    permissions: string[];
  };
  overview: {
    totalRegisteredInstallations: number;
    activeInstallations?: number;
    totalEstimatedCollectionKg: number;
    participatingMunicipalZones: number;
    estimatedMicrofibersCapturedCount: string;
    optedInManufacturersCount: number;
  };
  regions: Array<{ region: string; installations: number; collectionKg: number; status: string }>;
  monthlyTrends: Array<{
    month: string;
    collectionKg: number;
    filtersActive: number;
    batchesCount?: number;
  }>;
  optedInManufacturers: Array<{
    organisationCode: string;
    companyName: string;
    industryCategory: string;
    verificationStatus: string;
    sharedBatches: number;
    sharedCollectionKg: number;
  }>;
  pendingManufacturerOrgs: Array<{
    id: number;
    organisationCode: string;
    companyName: string;
    industryCategory: string;
    verificationStatus: string;
    createdAt: string;
  }>;
  officers: Array<{
    id: number;
    employeeCode: string;
    officerRole: string;
    designation: string | null;
    status: string;
    fullName: string | null;
    email: string;
    accountCode: string | null;
  }>;
  auditLogs: Array<{
    id: number;
    actorRole: string;
    organisationCode: string | null;
    action: string;
    resource: string;
    createdAt: string;
  }>;
  disclaimer: string;
}

export function GovernmentPortal() {
  const { user, governmentOrg, setAuthModalOpen, refreshSession } = useTelemetry();
  const [data, setData] = useState<GovernmentPayload | null>(null);
  const [tab, setTab] = useState<GovTab>("overview");
  const [loading, setLoading] = useState(false);
  const [blockedReason, setBlockedReason] = useState<{
    error: string;
    verificationStatus?: string | undefined;
    organisationCode?: string | undefined;
  } | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  // Admin verification key input when org is pending verification
  const [adminKeyInput, setAdminKeyInput] = useState("");

  // Officer invite form
  const [offName, setOffName] = useState("");
  const [offEmail, setOffEmail] = useState("");
  const [offDesignation, setOffDesignation] = useState("Regional Inspector");
  const [offRole, setOffRole] = useState("regional_inspector");
  const [offPassword, setOffPassword] = useState("");

  const loadGovData = useCallback(async () => {
    if (!user) {
      setData(null);
      setBlockedReason(null);
      return;
    }
    setLoading(true);
    setBlockedReason(null);
    try {
      const res = await authFetch("/api/government", { cache: "no-store" });
      const resData = (await res.json()) as GovernmentPayload & {
        error?: string;
        verificationStatus?: string;
        organisationCode?: string;
      };
      if (!res.ok) {
        setData(null);
        setBlockedReason({
          error: resData.error ?? "Access denied.",
          verificationStatus: resData.verificationStatus,
          organisationCode: resData.organisationCode,
        });
        return;
      }
      if (resData.overview) {
        setData(resData);
      }
    } catch {
      setBlockedReason({ error: "Unable to connect to government analytics service." });
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadGovData();
  }, [loadGovData]);

  const runGovOp = async (payload: Record<string, unknown>, okMessage: string) => {
    setFeedback(null);
    try {
      const res = await authFetch("/api/government-ops", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const resData = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ tone: "err", text: resData.error ?? "Operation failed." });
        return false;
      }
      setFeedback({ tone: "ok", text: okMessage });
      await loadGovData();
      return true;
    } catch {
      setFeedback({ tone: "err", text: "Network error during government operation." });
      return false;
    }
  };

  const submitAdminVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCode = blockedReason?.organisationCode ?? governmentOrg?.organisationCode;
    if (!targetCode || !adminKeyInput.trim()) return;
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/verify-org", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "x-admin-verification-key": adminKeyInput.trim(),
        },
        body: JSON.stringify({
          orgType: "government",
          organisationCode: targetCode,
          verificationStatus: "verified",
        }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ tone: "err", text: body.error ?? "Administrator verification failed." });
        return;
      }
      setAdminKeyInput("");
      setFeedback({ tone: "ok", text: `Department ${targetCode} verified.` });
      await refreshSession();
      await loadGovData();
    } catch {
      setFeedback({ tone: "err", text: "Network error submitting verification." });
    }
  };

  const downloadReport = async (format: "JSON" | "CSV") => {
    if (!data) return;
    void authFetch("/api/government-ops", {
      method: "POST",
      body: JSON.stringify({ action: "record_report_download", format }),
    }).then(() => loadGovData());

    if (format === "CSV") {
      const rows = [
        ["Department Code", data.organisation.organisationCode],
        ["Organisation", data.organisation.organisationName],
        ["Registered Installations", String(data.overview.totalRegisteredInstallations)],
        ["Total Recovered Waste (kg)", String(data.overview.totalEstimatedCollectionKg)],
        [],
        ["Municipal Zone", "Installations", "Collection (kg)", "Status"],
        ...data.regions.map((r) => [
          r.region,
          String(r.installations),
          String(r.collectionKg),
          r.status,
        ]),
      ];
      const csv = rows
        .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
        .join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${data.organisation.organisationCode}_Environmental_Report.csv`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }

    const jsonStr = JSON.stringify(data, null, 2);
    const blob = new Blob([jsonStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${data.organisation.organisationCode}_Government_Report.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12">
        <div className="rounded-3xl border bg-card p-8 text-center shadow-soft space-y-4">
          <Landmark className="mx-auto h-10 w-10 text-brand" />
          <h1 className="text-2xl font-bold">Government &amp; Sewage Stakeholder Portal</h1>
          <p className="mx-auto max-w-lg text-sm text-muted-foreground">
            Restricted to verified municipal corporations, pollution control boards, and sewage
            authorities. Sign in with your verified government officer credentials.
          </p>
          <Button onClick={() => setAuthModalOpen(true)}>Sign In as Government Officer</Button>
        </div>
      </div>
    );
  }

  if (blockedReason) {
    const isPending = blockedReason.verificationStatus === "pending_verification";
    const orgCode = blockedReason.organisationCode ?? governmentOrg?.organisationCode;
    return (
      <div className="mx-auto max-w-3xl px-4 py-10 space-y-5">
        <div className="rounded-3xl border bg-card p-8 shadow-soft space-y-4">
          <div className="flex items-center gap-3">
            <ShieldAlert className="h-8 w-8 text-warn" />
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-warn">
                {isPending ? "Pending Administrator Verification" : "Restricted Government Access"}
              </p>
              <h1 className="text-xl font-bold">
                {governmentOrg?.organisationName ?? "Government Environmental Portal"}
              </h1>
            </div>
          </div>

          <p className="text-sm text-muted-foreground">{blockedReason.error}</p>

          {orgCode && (
            <div className="rounded-2xl border bg-muted/30 p-4 text-xs space-y-1">
              <p>
                Department ID: <span className="font-mono font-bold text-brand">{orgCode}</span>
              </p>
              {governmentOrg && (
                <>
                  <p>
                    Department: {governmentOrg.departmentName} ({governmentOrg.departmentCategory})
                  </p>
                  <p>
                    Authorised Officer: {governmentOrg.officerName} ·{" "}
                    {governmentOrg.officerDesignation}
                  </p>
                  <p>Authorisation Ref: {governmentOrg.authorisationDocRef}</p>
                </>
              )}
            </div>
          )}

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

          {isPending && (
            <form
              onSubmit={(e) => void submitAdminVerification(e)}
              className="space-y-3 border-t pt-4"
            >
              <p className="text-xs font-semibold text-foreground">
                Administrator Verification Key Approval
              </p>
              <p className="text-xs text-muted-foreground">
                Platform administrators can activate regional analytics for {orgCode} by entering
                the server verification key (`ADMIN_VERIFICATION_KEY`).
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  type="password"
                  required
                  value={adminKeyInput}
                  onChange={(e) => setAdminKeyInput(e.target.value)}
                  placeholder="Enter administrator verification key"
                  className="flex-1 rounded-xl border bg-background px-3 py-2 text-xs"
                />
                <Button type="submit" size="sm">
                  <ShieldCheck className="h-4 w-4" />
                  Verify &amp; Activate
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  const org = data?.organisation;
  const overview = data?.overview ?? {
    totalRegisteredInstallations: 0,
    totalEstimatedCollectionKg: 0,
    participatingMunicipalZones: 0,
    estimatedMicrofibersCapturedCount: "0 verified batches",
    optedInManufacturersCount: 0,
  };
  const regions = data?.regions ?? [];
  const perms = data?.currentOfficer?.permissions ?? [];
  const hasPerm = (p: string) => perms.includes(p);

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8">
      {/* Header */}
      <div className="rounded-3xl border bg-card p-6 shadow-soft">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand">
                Government &amp; Sewage Stakeholder Portal
              </p>
              {org && (
                <span className="rounded-full border border-brand/30 bg-brand/10 px-2.5 py-0.5 font-mono text-xs font-bold text-brand">
                  {org.organisationCode}
                </span>
              )}
              {org && (
                <span className="rounded-full bg-leaf/10 px-2.5 py-0.5 text-[11px] font-semibold text-leaf">
                  Verified Authority
                </span>
              )}
            </div>
            <h1 className="mt-1 text-2xl font-bold">
              {org
                ? `${org.organisationName} — ${org.departmentName}`
                : "Regional Microfiber Collection & Environmental Monitoring"}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {org
                ? `${org.departmentCategory} · ${org.stateCity} · Officer: ${org.officerName} (${data?.currentOfficer?.employeeCode} · ${data?.currentOfficer?.officerRole})`
                : "Loading verified municipal environmental metrics…"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {hasPerm("gov:export_reports") && (
              <>
                <Button
                  variant="outline"
                  onClick={() => void downloadReport("CSV")}
                  disabled={!data}
                  className="gap-2"
                >
                  <Download className="h-4 w-4" />
                  Export CSV
                </Button>
                <Button
                  onClick={() => void downloadReport("JSON")}
                  disabled={!data}
                  className="gap-2 bg-brand text-white hover:bg-brand/90"
                >
                  <Download className="h-4 w-4" />
                  Download Official Report
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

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
          <p className="text-xs font-semibold uppercase text-muted-foreground">
            Registered Installations
          </p>
          <p className="mt-2 font-display text-2xl font-bold">
            {overview.totalRegisteredInstallations}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Across {overview.participatingMunicipalZones} zones ·{" "}
            {overview.optedInManufacturersCount ?? 0} opted-in partner(s)
          </p>
        </div>
        <div className="rounded-2xl border bg-card p-4 shadow-soft">
          <p className="text-xs font-semibold uppercase text-muted-foreground">
            Total Recovered Waste
          </p>
          <p className="mt-2 font-display text-2xl font-bold text-brand">
            {overview.totalEstimatedCollectionKg} kg
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Verified &amp; opted-in recovery records
          </p>
        </div>
        <div className="rounded-2xl border bg-card p-4 shadow-soft">
          <p className="text-xs font-semibold uppercase text-muted-foreground">
            Particles Intercepted
          </p>
          <p className="mt-2 font-display text-xl font-bold text-deep">
            {overview.estimatedMicrofibersCapturedCount}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">Aggregated non-PII batch count</p>
        </div>
        <div className="rounded-2xl border bg-card p-4 shadow-soft">
          <p className="text-xs font-semibold uppercase text-muted-foreground">Municipal Status</p>
          <p className="mt-2 font-display text-xl font-bold text-leaf">Authorised Active</p>
          <p className="mt-1 text-[11px] text-muted-foreground">Audit logging enforced</p>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      {(() => {
        const govTabs = [
          ["overview", "Regional Analytics", Globe],
          ["reports", "Official PDF Reports", FileText],
          ["manufacturers", "Industrial Partners & Verification", Building2],
          ["officers", "Department Officers (RBAC)", Users],
          ["audit", "Compliance Audit Trail", FileCheck2],
        ] as const;
        return (
          <div
            role="tablist"
            aria-label="Government portal sections"
            className="flex items-center gap-1 overflow-x-auto rounded-2xl border bg-card p-1.5 shadow-soft"
            onKeyDown={(e) => {
              const idx = govTabs.findIndex(([id]) => id === tab);
              if (e.key === "ArrowRight") {
                e.preventDefault();
                setTab(govTabs[(idx + 1) % govTabs.length]![0]);
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                setTab(govTabs[(idx - 1 + govTabs.length) % govTabs.length]![0]);
              }
            }}
          >
            {govTabs.map(([id, label, Icon]) => {
              const active = tab === id;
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
                </button>
              );
            })}
          </div>
        );
      })()}

      {loading && !data && (
        <div className="rounded-3xl border bg-card p-8 text-center text-sm text-muted-foreground">
          Loading verified regional environmental analytics…
        </div>
      )}

      {/* TAB: OVERVIEW */}
      {data && tab === "overview" && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="rounded-3xl border bg-card p-6 shadow-soft lg:col-span-2 space-y-4">
              <h2 className="text-lg font-bold flex items-center gap-2">
                <Globe className="h-5 w-5 text-brand" />
                Regional Collection Overview by Zone
              </h2>
              <div className="overflow-auto">
                <table className="w-full text-sm">
                  <thead className="border-b text-left text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="pb-3">Municipal Zone</th>
                      <th className="pb-3">Installations</th>
                      <th className="pb-3">Recovery (kg)</th>
                      <th className="pb-3">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {regions.map((reg) => (
                      <tr key={reg.region} className="border-b">
                        <td className="py-3 font-medium">{reg.region}</td>
                        <td className="py-3 text-muted-foreground">{reg.installations}</td>
                        <td className="py-3 font-mono font-bold text-brand">
                          {reg.collectionKg} kg
                        </td>
                        <td className="py-3">
                          <span className="rounded-full bg-leaf/10 px-2.5 py-0.5 text-xs font-semibold text-leaf">
                            {reg.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {regions.length > 0 && (
                <div className="h-56 pt-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={regions.slice(0, 6)}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                      <XAxis dataKey="region" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar
                        dataKey="collectionKg"
                        name="Recovered (kg)"
                        fill="#0F766E"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="rounded-3xl border bg-card p-6 shadow-soft space-y-4">
              <h2 className="text-lg font-bold flex items-center gap-2">
                <Building2 className="h-5 w-5 text-brand" />
                Data Integrity &amp; Privacy Boundaries
              </h2>
              <div className="space-y-3 text-xs text-muted-foreground">
                <div className="rounded-2xl border p-4 bg-muted/40 space-y-1">
                  <p className="font-semibold text-foreground">Zero Household PII Exposed</p>
                  <p>
                    Individual household names, emails, and private addresses are strictly excluded
                    from municipal dashboards.
                  </p>
                </div>
                <div className="rounded-2xl border p-4 bg-muted/40 space-y-1">
                  <p className="font-semibold text-foreground">Sewage Treatment Interface</p>
                  <p>{data.disclaimer}</p>
                </div>
                {data.monthlyTrends.length > 0 && (
                  <div className="rounded-2xl border p-4 bg-muted/40 space-y-1">
                    <p className="font-semibold text-foreground">Monthly Recovery Trend</p>
                    {data.monthlyTrends.map((m) => (
                      <p key={m.month} className="font-mono text-[11px]">
                        {m.month}: {m.collectionKg} kg ({m.batchesCount ?? 0} batch/records)
                      </p>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <AiInsightsPanel scope="government" />
        </div>
      )}

      {/* TAB: OFFICIAL PDF REPORTS */}
      {data && tab === "reports" && (
        <div className="space-y-6">
          <CleaningReportsPanel
            showIntegrationStatus
            title="Official Cleaning & Recovery PDF Reports"
            description="Authorised non-PII cleaning event PDF reports from registered MicroTrap units. Personal user PII is strictly excluded."
          />
        </div>
      )}

      {/* TAB: MANUFACTURERS */}
      {data && tab === "manufacturers" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-3xl border bg-card p-6 shadow-soft space-y-4">
            <h2 className="text-lg font-bold">
              Opted-In Industrial Partners ({data.optedInManufacturers.length})
            </h2>
            <div className="space-y-2">
              {data.optedInManufacturers.map((m) => (
                <div key={m.organisationCode} className="rounded-2xl border p-4 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-brand">{m.organisationCode}</span>
                    <span className="rounded-full bg-leaf/10 px-2 py-0.5 font-semibold text-leaf">
                      {m.verificationStatus}
                    </span>
                  </div>
                  <p className="text-sm font-semibold">{m.companyName}</p>
                  <p className="text-muted-foreground">
                    {m.industryCategory} · {m.sharedBatches} shared batch(es) ·{" "}
                    <span className="font-mono font-bold text-foreground">
                      {m.sharedCollectionKg} kg
                    </span>
                  </p>
                </div>
              ))}
              {data.optedInManufacturers.length === 0 && (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  No manufacturer organisations have opted into authorised government aggregate
                  sharing yet.
                </p>
              )}
            </div>
          </div>

          <div className="rounded-3xl border bg-card p-6 shadow-soft space-y-4">
            <h2 className="text-lg font-bold">
              Pending Manufacturer Approvals ({data.pendingManufacturerOrgs.length})
            </h2>
            <div className="space-y-2">
              {data.pendingManufacturerOrgs.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-4 text-xs"
                >
                  <div>
                    <p className="font-mono font-bold text-brand">{p.organisationCode}</p>
                    <p className="text-sm font-semibold">{p.companyName}</p>
                    <p className="text-muted-foreground">{p.industryCategory}</p>
                  </div>
                  {hasPerm("gov:verify_orgs") && (
                    <Button
                      size="sm"
                      onClick={() =>
                        void runGovOp(
                          {
                            action: "verify_manufacturer_org",
                            organisationCode: p.organisationCode,
                            verificationStatus: "verified",
                          },
                          `Verified manufacturer ${p.organisationCode}.`,
                        )
                      }
                    >
                      <ShieldCheck className="h-4 w-4" />
                      Approve
                    </Button>
                  )}
                </div>
              ))}
              {data.pendingManufacturerOrgs.length === 0 && (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  No pending manufacturer applications require verification.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB: OFFICERS */}
      {data && tab === "officers" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-3xl border bg-card p-6 shadow-soft space-y-3">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <Users className="h-5 w-5 text-brand" />
              Authorise Department Officer
            </h2>
            {hasPerm("gov:manage_officers") ? (
              <>
                <input
                  type="text"
                  placeholder="Officer Full Name"
                  value={offName}
                  onChange={(e) => setOffName(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                />
                <input
                  type="email"
                  placeholder="Official Government Email"
                  value={offEmail}
                  onChange={(e) => setOffEmail(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  placeholder="Designation"
                  value={offDesignation}
                  onChange={(e) => setOffDesignation(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                />
                <select
                  value={offRole}
                  onChange={(e) => setOffRole(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                >
                  <option value="gov_admin">Government Admin</option>
                  <option value="regional_inspector">Regional Inspector</option>
                  <option value="data_analyst">Environmental Data Analyst</option>
                  <option value="policy_reviewer">Policy Reviewer (Read-Only)</option>
                </select>
                <input
                  type="password"
                  placeholder="Initial Password (8+ chars)"
                  value={offPassword}
                  onChange={(e) => setOffPassword(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-xs"
                />
                <Button
                  size="sm"
                  onClick={() =>
                    void runGovOp(
                      {
                        action: "add_officer",
                        fullName: offName,
                        email: offEmail,
                        designation: offDesignation,
                        officerRole: offRole,
                        password: offPassword,
                      },
                      "Department officer authorised.",
                    ).then((ok) => {
                      if (ok) {
                        setOffName("");
                        setOffEmail("");
                        setOffPassword("");
                      }
                    })
                  }
                >
                  <Plus className="h-4 w-4" /> Add Officer
                </Button>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                Only Government Admins can add or update officer roles.
              </p>
            )}
          </div>

          <div className="rounded-3xl border bg-card p-6 shadow-soft lg:col-span-2 space-y-3">
            <h2 className="text-lg font-bold">Authorised Officers ({data.officers.length})</h2>
            <div className="space-y-2">
              {data.officers.map((off) => (
                <div
                  key={off.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-3 text-xs"
                >
                  <div>
                    <p className="font-semibold">
                      {off.fullName || off.email}{" "}
                      <span className="font-mono text-brand">({off.employeeCode})</span>
                    </p>
                    <p className="text-muted-foreground">
                      {off.email} · {off.designation || "Officer"}
                    </p>
                  </div>
                  {hasPerm("gov:manage_officers") ? (
                    <select
                      value={off.officerRole}
                      onChange={(e) =>
                        void runGovOp(
                          {
                            action: "update_officer_role",
                            officerId: off.id,
                            officerRole: e.target.value,
                          },
                          `Updated role for ${off.employeeCode}.`,
                        )
                      }
                      className="rounded-xl border bg-background px-2.5 py-1 text-xs"
                    >
                      <option value="gov_admin">gov_admin</option>
                      <option value="regional_inspector">regional_inspector</option>
                      <option value="data_analyst">data_analyst</option>
                      <option value="policy_reviewer">policy_reviewer</option>
                    </select>
                  ) : (
                    <span className="rounded-full bg-brand/10 px-2.5 py-0.5 font-semibold text-brand">
                      {off.officerRole}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: AUDIT TRAIL */}
      {data && tab === "audit" && (
        <div className="rounded-3xl border bg-card p-6 shadow-soft space-y-4">
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <FileCheck2 className="h-5 w-5 text-brand" />
            Security &amp; Environmental Access Audit Trail ({data.auditLogs.length})
          </h2>
          <div className="overflow-auto">
            <table className="w-full text-xs">
              <thead className="border-b text-left uppercase text-muted-foreground">
                <tr>
                  <th className="pb-2">Timestamp</th>
                  <th className="pb-2">Action</th>
                  <th className="pb-2">Actor Role</th>
                  <th className="pb-2">Org / Resource</th>
                </tr>
              </thead>
              <tbody>
                {data.auditLogs.map((log) => (
                  <tr key={log.id} className="border-b">
                    <td className="py-2.5 text-muted-foreground">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 font-mono font-semibold text-brand">{log.action}</td>
                    <td className="py-2.5">{log.actorRole}</td>
                    <td className="py-2.5 font-mono">
                      {log.organisationCode ? `${log.organisationCode} · ` : ""}
                      {log.resource}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
