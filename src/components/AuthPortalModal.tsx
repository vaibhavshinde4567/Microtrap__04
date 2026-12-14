import { ShieldCheck } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTelemetry } from "@/store/telemetry";
import { UnifiedAuthPortal } from "@/components/UnifiedAuthPortal";

export function AuthPortalModal() {
  const { authModalOpen, setAuthModalOpen } = useTelemetry();

  return (
    <Dialog open={authModalOpen} onOpenChange={setAuthModalOpen}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto rounded-3xl p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-bold">
            <ShieldCheck className="h-5 w-5 text-primary" />
            MicroTrap — Unified Account, QR &amp; Recovery Portal
          </DialogTitle>
          <p className="text-xs text-muted-foreground">
            Sign in, register, scan or replace your filter QR, or recover your account. Backend
            verification strictly enforces role-based access.
          </p>
        </DialogHeader>
        <UnifiedAuthPortal variant="modal" onSuccessClose={() => setAuthModalOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
