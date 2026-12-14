import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/government")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        try {
          const [
            { getGovernmentDashboardPayload, getGovernmentMembershipForUser, recordAuditLog },
            { getPermissionsForGovRole, hasGovPermission },
          ] = await Promise.all([import("@/lib/portal-data"), import("@/lib/security")]);

          if (decoded.role !== "government") {
            await recordAuditLog({
              userId: decoded.userId,
              actorRole: decoded.role,
              action: "GOV_PORTAL_DENIED",
              resource: "/api/government",
            });
            return Response.json(
              {
                error:
                  "Restricted: Only verified Government Organisation accounts can access regional environmental analytics.",
              },
              { status: 403 },
            );
          }

          const membership = await getGovernmentMembershipForUser(decoded.userId);
          if (!membership) {
            return Response.json(
              { error: "Government organisation membership required." },
              { status: 403 },
            );
          }

          const { officer, organisation } = membership;
          if (organisation.verificationStatus !== "verified") {
            return Response.json(
              {
                error:
                  organisation.verificationStatus === "suspended"
                    ? "Government organisation access is suspended."
                    : "Government organisation is pending administrator verification. Regional analytics unlock after verification.",
                verificationStatus: organisation.verificationStatus,
                organisationCode: organisation.organisationCode,
                organisationName: organisation.organisationName,
              },
              { status: 403 },
            );
          }

          if (!hasGovPermission(officer.officerRole, officer.permissions, "gov:read")) {
            return Response.json(
              { error: "You do not have permission to read government analytics." },
              { status: 403 },
            );
          }

          const payload = await getGovernmentDashboardPayload(organisation.id);
          if (!payload) {
            return Response.json(
              { error: "Government organisation record not found." },
              { status: 404 },
            );
          }

          await recordAuditLog({
            userId: decoded.userId,
            actorRole: officer.officerRole,
            organisationCode: organisation.organisationCode,
            action: "GOV_PORTAL_VIEW",
            resource: "/api/government",
            metadata: { employeeCode: officer.employeeCode },
          });

          const effectivePermissions =
            officer.permissions && officer.permissions.length > 0
              ? officer.permissions
              : getPermissionsForGovRole(officer.officerRole);

          return Response.json(
            {
              ...payload,
              currentOfficer: {
                employeeCode: officer.employeeCode,
                officerRole: officer.officerRole,
                designation: officer.designation,
                permissions: effectivePermissions,
              },
            },
            { status: 200, headers: { "Cache-Control": "no-store" } },
          );
        } catch (error) {
          const msg =
            error instanceof Error ? error.message : "Failed to load government statistics";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
