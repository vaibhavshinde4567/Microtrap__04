import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/manufacturer")({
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
            { getManufacturerDashboardPayload, getManufacturerMembershipForUser },
            { getPermissionsForEmployeeRole, hasEmployeePermission },
          ] = await Promise.all([import("@/lib/portal-data"), import("@/lib/security")]);

          const membership = await getManufacturerMembershipForUser(decoded.userId);
          if (!membership) {
            return Response.json(
              {
                error: "Manufacturer organisation membership required.",
                requiresOrgRegistration: true,
              },
              { status: 403 },
            );
          }

          const { employee, organisation } = membership;
          if (!hasEmployeePermission(employee.employeeRole, employee.permissions, "org:read")) {
            return Response.json(
              { error: "You do not have permission to view organisation telemetry." },
              { status: 403 },
            );
          }

          const payload = await getManufacturerDashboardPayload(organisation.id);
          if (!payload) {
            return Response.json({ error: "Organisation record not found." }, { status: 404 });
          }

          const effectivePermissions =
            employee.permissions && employee.permissions.length > 0
              ? employee.permissions
              : getPermissionsForEmployeeRole(employee.employeeRole);

          return Response.json(
            {
              ...payload,
              currentEmployee: {
                employeeCode: employee.employeeCode,
                employeeRole: employee.employeeRole,
                permissions: effectivePermissions,
              },
            },
            { status: 200, headers: { "Cache-Control": "no-store" } },
          );
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to load manufacturer data";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
