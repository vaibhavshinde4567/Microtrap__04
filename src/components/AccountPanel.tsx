import { useState } from "react";
import {
  CheckCircle2,
  KeyRound,
  LogOut,
  MonitorSmartphone,
  QrCode,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { Panel } from "@/components/dashboard/widgets";
import { Button } from "@/components/ui/button";
import { useTelemetry } from "@/store/telemetry";
import { authFetch } from "@/lib/firebase";

export function AccountPanel() {
  const {
    user,
    accountProfile,
    activeSessions,
    currentSessionId,
    linkedFilters,
    activeFilterDbId,
    setActiveFilterDbId,
    refreshSession,
    signOutAllDevices,
    setAuthModalOpen,
  } = useTelemetry();

  const [fullName, setFullName] = useState(accountProfile?.fullName ?? "");
  const [phone, setPhone] = useState(accountProfile?.phone ?? "");
  const [address, setAddress] = useState(accountProfile?.address ?? "");
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  if (!user) return null;

  const saveProfile = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await authFetch("/api/auth/session", {
        method: "PATCH",
        body: JSON.stringify({
          fullName: fullName || accountProfile?.fullName || "",
          phone: phone || accountProfile?.phone || "",
          address: address || accountProfile?.address || "",
        }),
      });
      if (res.ok) {
        await refreshSession();
        setStatusMsg("Profile details updated.");
      }
    } finally {
      setSaving(false);
    }
  };

  const revokeSession = async (sessionId?: number) => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const qs = sessionId ? `?sessionId=${sessionId}` : "";
      const res = await authFetch(`/api/auth/session${qs}`, { method: "DELETE" });
      if (res.ok) {
        await refreshSession();
        setStatusMsg(
          sessionId ? "Selected device session revoked." : "All other device sessions revoked.",
        );
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel
      title="Account Identity, Linked Filters & Device Security"
      icon={<UserCheck className="h-4 w-4 text-brand" />}
      action={
        accountProfile?.accountCode ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-brand/40 bg-brand/10 px-3 py-1 font-mono text-xs font-bold text-brand">
            <ShieldCheck className="h-3.5 w-3.5" />
            {accountProfile.accountCode}
          </span>
        ) : null
      }
    >
      <div className="grid gap-5 lg:grid-cols-3">
        {/* Profile Summary & Edit */}
        <div className="space-y-3 rounded-2xl border bg-muted/20 p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Verified Identity
            </p>
            {accountProfile?.emailVerified && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-leaf">
                <CheckCircle2 className="h-3.5 w-3.5" /> Verified
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Email: <span className="font-medium text-foreground">{user.email}</span>
          </p>
          <div className="space-y-2">
            <input
              type="text"
              value={fullName || accountProfile?.fullName || ""}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Full Name"
              className="w-full rounded-xl border bg-background px-3 py-1.5 text-xs"
            />
            <input
              type="tel"
              value={phone || accountProfile?.phone || ""}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Phone Number"
              className="w-full rounded-xl border bg-background px-3 py-1.5 text-xs"
            />
            <input
              type="text"
              value={address || accountProfile?.address || ""}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Installation Location"
              className="w-full rounded-xl border bg-background px-3 py-1.5 text-xs"
            />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void saveProfile()} disabled={saving}>
                Save Profile
              </Button>
              <Button size="sm" variant="outline" onClick={() => setAuthModalOpen(true)}>
                <KeyRound className="h-3.5 w-3.5" />
                QR / Recovery
              </Button>
            </div>
          </div>
        </div>

        {/* Linked Filters */}
        <div className="space-y-3 rounded-2xl border bg-muted/20 p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Linked MicroTrap Units ({linkedFilters.length})
            </p>
            <QrCode className="h-4 w-4 text-brand" />
          </div>
          <div className="max-h-40 space-y-2 overflow-auto">
            {linkedFilters.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Open Filter ID in the top bar to view or link a unit via QR.
              </p>
            ) : (
              linkedFilters.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setActiveFilterDbId(f.id)}
                  className={`flex w-full items-center justify-between rounded-xl border p-2.5 text-left text-xs transition ${
                    activeFilterDbId === f.id
                      ? "border-brand bg-brand/10 font-semibold"
                      : "bg-card hover:bg-muted/50"
                  }`}
                >
                  <div>
                    <p className="font-mono font-bold">{f.filterId}</p>
                    <p className="text-[11px] text-muted-foreground">{f.location}</p>
                  </div>
                  <span className="rounded-full bg-leaf/10 px-2 py-0.5 text-[10px] font-semibold text-leaf">
                    {f.status}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Active Sessions & Lost Mobile Protection */}
        <div className="space-y-3 rounded-2xl border bg-muted/20 p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Active Sessions ({activeSessions.length})
            </p>
            <MonitorSmartphone className="h-4 w-4 text-deep" />
          </div>
          <div className="max-h-32 space-y-2 overflow-auto">
            {activeSessions.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Signed in via Google Identity session.
              </p>
            ) : (
              activeSessions.map((sess) => (
                <div
                  key={sess.id}
                  className="flex items-center justify-between rounded-xl border bg-card p-2 text-xs"
                >
                  <div>
                    <p className="font-medium">
                      {sess.deviceLabel}{" "}
                      {sess.id === currentSessionId && (
                        <span className="text-[10px] font-bold text-brand">(Current)</span>
                      )}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      Active {new Date(sess.lastSeenAt).toLocaleDateString()}
                    </p>
                  </div>
                  {sess.id !== currentSessionId && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 px-2 text-[11px]"
                      onClick={() => void revokeSession(sess.id)}
                      disabled={saving}
                    >
                      Revoke
                    </Button>
                  )}
                </div>
              ))
            )}
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            {activeSessions.length > 1 && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void revokeSession()}
                disabled={saving}
              >
                Sign Out Other Devices
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => void signOutAllDevices()}
              className="text-critical border-critical/40 hover:bg-critical/10"
            >
              <LogOut className="h-3.5 w-3.5" />
              Lost Phone: Sign Out All
            </Button>
          </div>
        </div>
      </div>

      {statusMsg && (
        <p className="mt-3 text-xs font-medium text-leaf flex items-center gap-1.5">
          <CheckCircle2 className="h-4 w-4" />
          {statusMsg}
        </p>
      )}
    </Panel>
  );
}
