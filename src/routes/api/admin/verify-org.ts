import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/admin/verify-org")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const [
            { db },
            { governmentOrganisations, manufacturerOrganisations },
            { verifyBearerRequest },
            { getGovernmentMembershipForUser, recordAuditLog },
            { hasGovPermission, isAllowedMutationOrigin, verifyAdminKeyHeader },
            { eq },
          ] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("@/lib/auth-server"),
            import("@/lib/portal-data"),
            import("@/lib/security"),
            import("drizzle-orm"),
          ]);

          if (!isAllowedMutationOrigin(request)) {
            return Response.json({ error: "Invalid request origin." }, { status: 403 });
          }

          const hasAdminKey = verifyAdminKeyHeader(request);
          const decoded = hasAdminKey ? null : await verifyBearerRequest(request);

          const body = (await request.json()) as {
            orgType?: "manufacturer" | "government";
            organisationCode?: string;
            verificationStatus?: "verified" | "pending_verification" | "suspended";
            notes?: string;
          };

          const orgType = body.orgType === "government" ? "government" : "manufacturer";
          const orgCode = String(body.organisationCode ?? "")
            .trim()
            .toUpperCase();
          const nextStatus =
            body.verificationStatus === "suspended"
              ? "suspended"
              : body.verificationStatus === "pending_verification"
                ? "pending_verification"
                : "verified";

          if (!orgCode) {
            return Response.json({ error: "organisationCode is required." }, { status: 400 });
          }

          let authorized = hasAdminKey;
          let actorRole = hasAdminKey ? "platform_admin" : "unknown";
          let actorOrgCode: string | null = null;

          if (!authorized && decoded && decoded.role === "government") {
            const gov = await getGovernmentMembershipForUser(decoded.userId);
            if (
              gov &&
              gov.organisation.verificationStatus === "verified" &&
              hasGovPermission(
                gov.officer.officerRole,
                gov.officer.permissions,
                "gov:verify_orgs",
              ) &&
              orgType === "manufacturer"
            ) {
              authorized = true;
              actorRole = gov.officer.officerRole;
              actorOrgCode = gov.organisation.organisationCode;
            }
          }

          if (!authorized) {
            return Response.json(
              {
                error:
                  "Administrator verification key (x-admin-verification-key) or verified government authority required.",
              },
              { status: 403 },
            );
          }

          if (orgType === "government") {
            const [updated] = await db
              .update(governmentOrganisations)
              .set({
                verificationStatus: nextStatus,
                verificationNotes:
                  body.notes?.trim() || `Verification updated to ${nextStatus} by ${actorRole}`,
              })
              .where(eq(governmentOrganisations.organisationCode, orgCode))
              .returning();
            if (!updated) {
              return Response.json(
                { error: "Government organisation not found." },
                { status: 404 },
              );
            }
            await recordAuditLog({
              userId: decoded?.userId ?? null,
              actorRole,
              organisationCode: updated.organisationCode,
              action: "GOV_ORG_VERIFIED",
              resource: updated.organisationCode,
              metadata: { verificationStatus: nextStatus },
            });
            return Response.json({ ok: true, organisation: updated }, { status: 200 });
          }

          const [updated] = await db
            .update(manufacturerOrganisations)
            .set({
              verificationStatus: nextStatus,
              verificationNotes:
                body.notes?.trim() || `Verification updated to ${nextStatus} by ${actorRole}`,
            })
            .where(eq(manufacturerOrganisations.organisationCode, orgCode))
            .returning();
          if (!updated) {
            return Response.json(
              { error: "Manufacturer organisation not found." },
              { status: 404 },
            );
          }

          await recordAuditLog({
            userId: decoded?.userId ?? null,
            actorRole,
            organisationCode: actorOrgCode ?? updated.organisationCode,
            action: "MFG_ORG_VERIFIED",
            resource: updated.organisationCode,
            metadata: { verificationStatus: nextStatus },
          });

          return Response.json({ ok: true, organisation: updated }, { status: 200 });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Organisation verification failed.";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
