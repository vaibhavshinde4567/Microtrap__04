import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/government-ops")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        try {
          const [
            { db },
            { governmentEmployees, manufacturerOrganisations, users },
            { getGovernmentMembershipForUser, linkOfficerToGovOrganisation, recordAuditLog },
            {
              GOVERNMENT_ROLES,
              generateOtpCode,
              generateRecoveryCode,
              getPermissionsForGovRole,
              hasGovPermission,
              hashPassword,
              hashSecretToken,
              isAllowedMutationOrigin,
              isValidEmail,
              normalizeEmail,
            },
            { and, eq },
          ] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("@/lib/portal-data"),
            import("@/lib/security"),
            import("drizzle-orm"),
          ]);

          if (!isAllowedMutationOrigin(request)) {
            return Response.json({ error: "Invalid request origin." }, { status: 403 });
          }

          if (decoded.role !== "government") {
            return Response.json(
              { error: "Restricted to verified Government accounts." },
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
              { error: "Government organisation must be verified before performing actions." },
              { status: 403 },
            );
          }

          const can = (perm: string) =>
            hasGovPermission(officer.officerRole, officer.permissions, perm);

          const body = (await request.json()) as Record<string, unknown>;
          const action = String(body["action"] ?? "");

          if (action === "record_report_download") {
            if (!can("gov:export_reports")) {
              return Response.json(
                { error: "Permission gov:export_reports required." },
                { status: 403 },
              );
            }
            const format = String(body["format"] ?? "JSON").toUpperCase();
            await recordAuditLog({
              userId: decoded.userId,
              actorRole: officer.officerRole,
              organisationCode: organisation.organisationCode,
              action: "GOV_REPORT_DOWNLOAD",
              resource: "/api/government-ops",
              metadata: { format, employeeCode: officer.employeeCode },
            });
            return Response.json({ ok: true }, { status: 200 });
          }

          if (action === "verify_manufacturer_org") {
            if (!can("gov:verify_orgs")) {
              return Response.json(
                { error: "Permission gov:verify_orgs required." },
                { status: 403 },
              );
            }
            const organisationCode = String(body["organisationCode"] ?? "")
              .trim()
              .toUpperCase();
            const status =
              String(body["verificationStatus"] ?? "verified").trim() === "suspended"
                ? "suspended"
                : "verified";
            if (!organisationCode) {
              return Response.json({ error: "organisationCode is required." }, { status: 400 });
            }
            const [updated] = await db
              .update(manufacturerOrganisations)
              .set({
                verificationStatus: status,
                verificationNotes: `Verified by ${organisation.organisationCode} (${officer.employeeCode})`,
              })
              .where(eq(manufacturerOrganisations.organisationCode, organisationCode))
              .returning();
            if (!updated) {
              return Response.json(
                { error: "Manufacturer organisation not found." },
                { status: 404 },
              );
            }
            await recordAuditLog({
              userId: decoded.userId,
              actorRole: officer.officerRole,
              organisationCode: organisation.organisationCode,
              action: "MFG_ORG_VERIFIED",
              resource: organisationCode,
              metadata: { status, verifiedBy: officer.employeeCode },
            });
            return Response.json({ ok: true, organisation: updated }, { status: 200 });
          }

          if (action === "add_officer") {
            if (!can("gov:manage_officers")) {
              return Response.json(
                { error: "Permission gov:manage_officers required." },
                { status: 403 },
              );
            }
            const rawEmail = String(body["email"] ?? "");
            const fullName = String(body["fullName"] ?? "").trim();
            const officerRole = String(body["officerRole"] ?? "data_analyst").trim();
            const designation = String(body["designation"] ?? "Environmental Officer").trim();
            const tempPassword = String(body["password"] ?? "");

            if (!isValidEmail(rawEmail) || !fullName) {
              return Response.json(
                { error: "Valid official email and officer full name are required." },
                { status: 400 },
              );
            }
            if (!(GOVERNMENT_ROLES as readonly string[]).includes(officerRole)) {
              return Response.json({ error: "Invalid officer role." }, { status: 400 });
            }
            const email = normalizeEmail(rawEmail);

            let [targetUser] = await db.select().from(users).where(eq(users.email, email)).limit(1);
            if (!targetUser) {
              if (!tempPassword || tempPassword.length < 8) {
                return Response.json(
                  { error: "Provide an initial password (8+ chars) for the new officer." },
                  { status: 400 },
                );
              }
              const { generateNextAccountCode } = await import("@/db/readings");
              const accountCode = await generateNextAccountCode();
              const [createdUser] = await db
                .insert(users)
                .values({
                  uid: `mt_${crypto.randomUUID().replace(/-/g, "")}`,
                  email,
                  role: "government",
                  accountCode,
                  fullName,
                  passwordHash: hashPassword(tempPassword),
                  emailVerified: true,
                  accountStatus: "active",
                  recoveryCodeHash: hashSecretToken(generateRecoveryCode()),
                  verificationCodeHash: hashSecretToken(generateOtpCode()),
                })
                .returning();
              targetUser = createdUser!;
            }

            const existingOfficer = await db
              .select()
              .from(governmentEmployees)
              .where(
                and(
                  eq(governmentEmployees.organisationId, organisation.id),
                  eq(governmentEmployees.userId, targetUser.id),
                ),
              )
              .limit(1);
            if (existingOfficer.length > 0) {
              return Response.json(
                { error: "This user is already registered in your government department." },
                { status: 409 },
              );
            }

            const created = await linkOfficerToGovOrganisation({
              organisationId: organisation.id,
              userId: targetUser.id,
              officerRole,
              designation,
            });

            await recordAuditLog({
              userId: decoded.userId,
              actorRole: officer.officerRole,
              organisationCode: organisation.organisationCode,
              action: "GOV_OFFICER_ADDED",
              resource: created.employeeCode,
              metadata: { officerRole, targetEmail: email },
            });

            return Response.json({ ok: true, officer: created }, { status: 201 });
          }

          if (action === "update_officer_role") {
            if (!can("gov:manage_officers")) {
              return Response.json(
                { error: "Permission gov:manage_officers required." },
                { status: 403 },
              );
            }
            const officerId = Number(body["officerId"]);
            const officerRole = String(body["officerRole"] ?? "").trim();
            if (!(GOVERNMENT_ROLES as readonly string[]).includes(officerRole)) {
              return Response.json({ error: "Invalid officer role." }, { status: 400 });
            }
            const [updated] = await db
              .update(governmentEmployees)
              .set({
                officerRole,
                permissions: getPermissionsForGovRole(officerRole),
              })
              .where(
                and(
                  eq(governmentEmployees.id, officerId),
                  eq(governmentEmployees.organisationId, organisation.id),
                ),
              )
              .returning();
            if (!updated) {
              return Response.json({ error: "Officer not found." }, { status: 404 });
            }
            return Response.json({ ok: true, officer: updated }, { status: 200 });
          }

          return Response.json({ error: "Unsupported government operation." }, { status: 400 });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Government operation failed.";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
