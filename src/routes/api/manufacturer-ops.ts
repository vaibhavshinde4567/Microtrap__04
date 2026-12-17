import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/manufacturer-ops")({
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
            { db, ensureFilterSensorModeColumn },
            {
              collectionBatches,
              factories,
              filters,
              labSamples,
              manufacturerEmployees,
              manufacturerOrganisations,
              serviceTickets,
              users,
            },
            {
              generateNextBatchCode,
              generateNextDeviceCode,
              generateNextFactoryCode,
              generateNextOrganisationCode,
              getGovernmentMembershipForUser,
              getManufacturerMembershipForUser,
              linkEmployeeToOrganisation,
              recordAuditLog,
              sanitizeFilterForClient,
            },
            {
              EMPLOYEE_ROLES,
              generateClaimCode,
              generateDeviceKey,
              generateOtpCode,
              generateQrDeviceToken,
              generateRecoveryCode,
              getPermissionsForEmployeeRole,
              hashPassword,
              hashSecretToken,
              hasEmployeePermission,
              hasGovPermission,
              isAllowedMutationOrigin,
              isValidEmail,
              normalizeEmail,
              verifyAdminKeyHeader,
            },
            { buildCompanyFilterQrJson },
            { and, eq },
          ] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("@/lib/portal-data"),
            import("@/lib/security"),
            import("@/lib/qr-parser"),
            import("drizzle-orm"),
          ]);

          await ensureFilterSensorModeColumn();

          if (!isAllowedMutationOrigin(request)) {
            return Response.json({ error: "Invalid request origin." }, { status: 403 });
          }

          const body = (await request.json()) as Record<string, unknown>;
          const action = String(body["action"] ?? "");

          // Onboarding action for an already-authenticated user without an org
          if (action === "register_organisation") {
            const existingMembership = await getManufacturerMembershipForUser(decoded.userId);
            if (existingMembership) {
              return Response.json(
                { error: "Your account is already linked to a manufacturer organisation." },
                { status: 409 },
              );
            }

            const companyName = String(body["companyName"] ?? "").trim();
            const industryCategory = String(body["industryCategory"] ?? "").trim();
            const contactPerson = String(body["contactPerson"] ?? decoded.fullName ?? "").trim();
            const designation = String(body["designation"] ?? "Authorised Representative").trim();
            const workEmailRaw = String(body["workEmail"] ?? "").trim();
            const phone = String(body["phone"] ?? "").trim() || "Not specified";
            const companyAddress = String(body["companyAddress"] ?? "").trim();
            const registrationDocRef = String(body["registrationDocRef"] ?? "").trim();
            const factorySummary = String(body["factorySummary"] ?? "").trim() || null;
            const agreementType =
              String(body["agreementType"] ?? "Free Pilot Programme").trim() ||
              "Free Pilot Programme";

            if (
              !companyName ||
              !industryCategory ||
              !contactPerson ||
              !companyAddress ||
              !registrationDocRef
            ) {
              return Response.json(
                {
                  error:
                    "Company name, industry category, contact person, address, and registration reference are required.",
                },
                { status: 400 },
              );
            }

            const orgCode = await generateNextOrganisationCode();
            const [org] = await db
              .insert(manufacturerOrganisations)
              .values({
                organisationCode: orgCode,
                companyName,
                industryCategory,
                businessEmail: decoded.email,
                contactPerson,
                designation,
                workEmail:
                  workEmailRaw && isValidEmail(workEmailRaw)
                    ? normalizeEmail(workEmailRaw)
                    : decoded.email,
                phone,
                companyAddress,
                registrationDocRef,
                factorySummary,
                verificationStatus: "pending_verification",
                agreementType,
              })
              .returning();

            if (!org) {
              return Response.json({ error: "Failed to create organisation." }, { status: 500 });
            }

            await db
              .update(users)
              .set({ role: "manufacturer" })
              .where(eq(users.id, decoded.userId));

            const emp = await linkEmployeeToOrganisation({
              organisationId: org.id,
              userId: decoded.userId,
              employeeRole: "org_admin",
              designation,
            });

            const factoryCode = await generateNextFactoryCode();
            await db.insert(factories).values({
              factoryCode,
              organisationId: org.id,
              name: `${org.companyName} · Primary Plant`,
              address: org.companyAddress,
              processType: org.industryCategory,
              dischargePoints: 1,
              operationalStatus: "active",
            });

            return Response.json({ ok: true, organisation: org, employee: emp }, { status: 201 });
          }

          // All subsequent actions require active membership in a manufacturer org
          const membership = await getManufacturerMembershipForUser(decoded.userId);
          if (!membership) {
            return Response.json(
              { error: "Manufacturer organisation membership required." },
              { status: 403 },
            );
          }

          const { employee, organisation } = membership;
          const can = (perm: string) =>
            hasEmployeePermission(employee.employeeRole, employee.permissions, perm);

          if (action === "verify_organisation") {
            const hasAdminKey = verifyAdminKeyHeader(request);
            const gov =
              !hasAdminKey && decoded.role === "government"
                ? await getGovernmentMembershipForUser(decoded.userId)
                : null;
            const govAuthorized = Boolean(
              gov &&
              gov.organisation.verificationStatus === "verified" &&
              hasGovPermission(gov.officer.officerRole, gov.officer.permissions, "gov:verify_orgs"),
            );
            if (!hasAdminKey && !govAuthorized) {
              return Response.json(
                {
                  error:
                    "Organisation verification requires MicroTrap administrator approval or a verified Government authority.",
                },
                { status: 403 },
              );
            }
            const [updated] = await db
              .update(manufacturerOrganisations)
              .set({ verificationStatus: "verified" })
              .where(eq(manufacturerOrganisations.id, organisation.id))
              .returning();
            await recordAuditLog({
              userId: decoded.userId,
              actorRole: hasAdminKey ? "platform_admin" : gov!.officer.officerRole,
              organisationCode: organisation.organisationCode,
              action: "MFG_ORG_VERIFIED",
              resource: organisation.organisationCode,
            });
            return Response.json({ ok: true, organisation: updated }, { status: 200 });
          }

          if (action === "update_agreement") {
            if (!can("org:manage")) {
              return Response.json({ error: "Permission org:manage required." }, { status: 403 });
            }
            const agreementType = String(body["agreementType"] ?? "").trim();
            const agreementTerms = String(body["agreementTerms"] ?? "").trim();
            const serviceCoverage = String(body["serviceCoverage"] ?? "").trim();
            const contractPeriod = String(body["contractPeriod"] ?? "").trim();
            const shareGov =
              typeof body["shareAggregatedWithGov"] === "boolean"
                ? body["shareAggregatedWithGov"]
                : undefined;

            const [updated] = await db
              .update(manufacturerOrganisations)
              .set({
                ...(agreementType ? { agreementType } : {}),
                ...(agreementTerms ? { agreementTerms } : {}),
                ...(serviceCoverage ? { serviceCoverage } : {}),
                ...(contractPeriod ? { contractPeriod } : {}),
                ...(shareGov !== undefined && organisation.verificationStatus === "verified"
                  ? { shareAggregatedWithGov: shareGov }
                  : {}),
              })
              .where(eq(manufacturerOrganisations.id, organisation.id))
              .returning();
            return Response.json({ ok: true, organisation: updated }, { status: 200 });
          }

          if (action === "toggle_gov_sharing") {
            if (!can("org:manage")) {
              return Response.json({ error: "Permission org:manage required." }, { status: 403 });
            }
            const share = Boolean(body["shareAggregatedWithGov"]);
            if (share && organisation.verificationStatus !== "verified") {
              return Response.json(
                {
                  error:
                    "Complete administrator organisation verification before sharing aggregated statistics with the Government portal.",
                },
                { status: 403 },
              );
            }
            const [updated] = await db
              .update(manufacturerOrganisations)
              .set({ shareAggregatedWithGov: share })
              .where(eq(manufacturerOrganisations.id, organisation.id))
              .returning();
            return Response.json({ ok: true, organisation: updated }, { status: 200 });
          }

          if (action === "add_factory") {
            if (!can("factory:manage")) {
              return Response.json(
                { error: "Permission factory:manage required." },
                { status: 403 },
              );
            }
            const name = String(body["name"] ?? "").trim();
            const address = String(body["address"] ?? "").trim();
            const processType = String(body["processType"] ?? "").trim();
            const dischargePoints = Number(body["dischargePoints"] ?? 1);
            if (!name || !address || !processType) {
              return Response.json(
                { error: "Factory name, address, and process type are required." },
                { status: 400 },
              );
            }
            const factoryCode = await generateNextFactoryCode();
            const [created] = await db
              .insert(factories)
              .values({
                factoryCode,
                organisationId: organisation.id,
                name,
                address,
                processType,
                dischargePoints:
                  Number.isFinite(dischargePoints) && dischargePoints > 0
                    ? Math.round(dischargePoints)
                    : 1,
                operationalStatus: "active",
              })
              .returning();
            return Response.json({ ok: true, factory: created }, { status: 201 });
          }

          if (action === "register_filter") {
            if (!can("fleet:manage")) {
              return Response.json({ error: "Permission fleet:manage required." }, { status: 403 });
            }
            const factoryIdNum = Number(body["factoryId"]);
            const modelName = String(body["modelName"] ?? "MicroTrap Industrial Pro").trim();
            const location = String(body["location"] ?? "").trim();
            if (!Number.isFinite(factoryIdNum) || !location) {
              return Response.json(
                { error: "Select a factory and specify outlet/drain location." },
                { status: 400 },
              );
            }
            const [factory] = await db
              .select()
              .from(factories)
              .where(
                and(eq(factories.id, factoryIdNum), eq(factories.organisationId, organisation.id)),
              )
              .limit(1);
            if (!factory) {
              return Response.json(
                { error: "Factory does not belong to your organisation." },
                { status: 403 },
              );
            }

            const filterId = await generateNextDeviceCode();
            const qrCodeToken = generateQrDeviceToken();
            const claimCode = generateClaimCode();
            const deviceKey = generateDeviceKey();
            const sensorMode = body["sensorMode"] === "multi_sensor" ? "multi_sensor" : "flow_only";
            const nextDue = new Date(Date.now() + 30 * 24 * 60 * 60_000);
            const [created] = await db
              .insert(filters)
              .values({
                userId: null,
                organisationId: organisation.id,
                factoryId: factory.id,
                filterId,
                qrCodeToken,
                claimCode,
                deviceKeyHash: deviceKey.hash,
                deviceKeyLast4: deviceKey.last4,
                modelName,
                sensorMode,
                location,
                status: "active",
                installationStatus: "installed",
                nextMaintenanceDueAt: nextDue,
              })
              .returning();

            const companyQrJson = buildCompanyFilterQrJson({
              filterId,
              qrToken: qrCodeToken,
              claimCode,
              sensorMode,
              modelName,
              mfgCode: organisation.organisationCode,
              environment: "PRODUCTION",
            });

            return Response.json(
              {
                ok: true,
                filter: created ? sanitizeFilterForClient(created) : null,
                companyQrJson,
                issuedDeviceKey: deviceKey.rawKey,
              },
              { status: 201 },
            );
          }

          if (action === "update_filter_maintenance") {
            if (!can("fleet:manage")) {
              return Response.json({ error: "Permission fleet:manage required." }, { status: 403 });
            }
            const filterDbId = Number(body["filterDbId"]);
            const status = String(body["status"] ?? "active").trim();
            const [existing] = await db
              .select()
              .from(filters)
              .where(and(eq(filters.id, filterDbId), eq(filters.organisationId, organisation.id)))
              .limit(1);
            if (!existing) {
              return Response.json(
                { error: "Filter not found in your organisation." },
                { status: 404 },
              );
            }
            const now = new Date();
            const [updated] = await db
              .update(filters)
              .set({
                status: status || existing.status,
                lastMaintenanceAt: now,
                nextMaintenanceDueAt: new Date(now.getTime() + 30 * 24 * 60 * 60_000),
              })
              .where(eq(filters.id, existing.id))
              .returning();
            return Response.json({ ok: true, filter: updated }, { status: 200 });
          }

          if (action === "record_collection_batch") {
            if (!can("ledger:manage")) {
              return Response.json(
                { error: "Permission ledger:manage required." },
                { status: 403 },
              );
            }
            const filterDbId = body["filterDbId"] ? Number(body["filterDbId"]) : null;
            const factoryIdNum = body["factoryId"] ? Number(body["factoryId"]) : null;
            const measuredRaw = body["measuredWeightGrams"];
            const estimatedRaw = body["estimatedWeightGrams"];
            const measuredWeightGrams =
              typeof measuredRaw === "number" && Number.isFinite(measuredRaw) && measuredRaw >= 0
                ? measuredRaw
                : null;
            const estimatedWeightGrams =
              typeof estimatedRaw === "number" && Number.isFinite(estimatedRaw) && estimatedRaw >= 0
                ? estimatedRaw
                : null;

            if (measuredWeightGrams === null && estimatedWeightGrams === null) {
              return Response.json(
                { error: "Provide physically measured grams or sensor-estimated grams." },
                { status: 400 },
              );
            }

            if (factoryIdNum) {
              const [fac] = await db
                .select()
                .from(factories)
                .where(
                  and(
                    eq(factories.id, factoryIdNum),
                    eq(factories.organisationId, organisation.id),
                  ),
                )
                .limit(1);
              if (!fac) {
                return Response.json(
                  { error: "Invalid factory for organisation." },
                  { status: 403 },
                );
              }
            }
            if (filterDbId) {
              const [flt] = await db
                .select()
                .from(filters)
                .where(and(eq(filters.id, filterDbId), eq(filters.organisationId, organisation.id)))
                .limit(1);
              if (!flt) {
                return Response.json(
                  { error: "Invalid filter for organisation." },
                  { status: 403 },
                );
              }
            }

            const batchCode = await generateNextBatchCode();
            const [created] = await db
              .insert(collectionBatches)
              .values({
                batchCode,
                organisationId: organisation.id,
                factoryId: factoryIdNum,
                filterId: filterDbId,
                measuredWeightGrams,
                estimatedWeightGrams,
                collectionAgent:
                  String(body["collectionAgent"] ?? "MicroTrap Recovery Team").trim() ||
                  "MicroTrap Recovery Team",
                verificationStatus:
                  measuredWeightGrams !== null ? "Verified Weight" : "Pending Physical Weigh-In",
                transportStatus:
                  String(body["transportStatus"] ?? "Collected").trim() || "Collected",
                receivingFacility:
                  String(body["receivingFacility"] ?? "AquaRecycle Hub Bengaluru").trim() ||
                  "AquaRecycle Hub Bengaluru",
                treatmentStatus:
                  String(body["treatmentStatus"] ?? "Awaiting Assessment").trim() ||
                  "Awaiting Assessment",
                containerQrToken: generateQrDeviceToken(),
              })
              .returning();

            return Response.json({ ok: true, batch: created }, { status: 201 });
          }

          if (action === "update_collection_batch") {
            if (!can("ledger:manage")) {
              return Response.json(
                { error: "Permission ledger:manage required." },
                { status: 403 },
              );
            }
            const batchId = Number(body["batchId"]);
            const [existing] = await db
              .select()
              .from(collectionBatches)
              .where(
                and(
                  eq(collectionBatches.id, batchId),
                  eq(collectionBatches.organisationId, organisation.id),
                ),
              )
              .limit(1);
            if (!existing) {
              return Response.json({ error: "Collection batch not found." }, { status: 404 });
            }

            const measuredRaw = body["measuredWeightGrams"];
            const [updated] = await db
              .update(collectionBatches)
              .set({
                ...(typeof measuredRaw === "number" && Number.isFinite(measuredRaw)
                  ? { measuredWeightGrams: measuredRaw, verificationStatus: "Verified Weight" }
                  : {}),
                ...(typeof body["verificationStatus"] === "string"
                  ? { verificationStatus: body["verificationStatus"].trim() }
                  : {}),
                ...(typeof body["transportStatus"] === "string"
                  ? { transportStatus: body["transportStatus"].trim() }
                  : {}),
                ...(typeof body["treatmentStatus"] === "string"
                  ? { treatmentStatus: body["treatmentStatus"].trim() }
                  : {}),
                updatedAt: new Date(),
              })
              .where(eq(collectionBatches.id, existing.id))
              .returning();

            return Response.json({ ok: true, batch: updated }, { status: 200 });
          }

          if (action === "record_lab_sample") {
            if (!can("fleet:manage")) {
              return Response.json({ error: "Permission fleet:manage required." }, { status: 403 });
            }
            const particleCountPerLiter = Number(body["particleCountPerLiter"]);
            const particleDimensionsUm = String(body["particleDimensionsUm"] ?? "").trim();
            const polymerType = String(body["polymerType"] ?? "").trim();
            const concentrationMgL = Number(body["concentrationMgL"]);
            const beforeFiltrationMgL = Number(body["beforeFiltrationMgL"]);
            const afterFiltrationMgL = Number(body["afterFiltrationMgL"]);
            const labReference = String(body["labReference"] ?? "").trim();

            if (
              !Number.isFinite(particleCountPerLiter) ||
              !particleDimensionsUm ||
              !polymerType ||
              !Number.isFinite(concentrationMgL) ||
              !Number.isFinite(beforeFiltrationMgL) ||
              !Number.isFinite(afterFiltrationMgL) ||
              !labReference
            ) {
              return Response.json(
                { error: "All verified laboratory sample fields are required." },
                { status: 400 },
              );
            }

            const factoryId = body["factoryId"] ? Number(body["factoryId"]) : null;
            const filterId = body["filterId"] ? Number(body["filterId"]) : null;

            if (factoryId) {
              const [fac] = await db
                .select({ id: factories.id })
                .from(factories)
                .where(
                  and(eq(factories.id, factoryId), eq(factories.organisationId, organisation.id)),
                )
                .limit(1);
              if (!fac) {
                return Response.json(
                  { error: "Selected factory does not belong to your organisation." },
                  { status: 403 },
                );
              }
            }
            if (filterId) {
              const [flt] = await db
                .select({ id: filters.id })
                .from(filters)
                .where(and(eq(filters.id, filterId), eq(filters.organisationId, organisation.id)))
                .limit(1);
              if (!flt) {
                return Response.json(
                  { error: "Selected filter does not belong to your organisation." },
                  { status: 403 },
                );
              }
            }

            const [created] = await db
              .insert(labSamples)
              .values({
                organisationId: organisation.id,
                factoryId,
                filterId,
                particleCountPerLiter,
                particleDimensionsUm,
                polymerType,
                concentrationMgL,
                beforeFiltrationMgL,
                afterFiltrationMgL,
                labReference,
              })
              .returning();

            return Response.json({ ok: true, labSample: created }, { status: 201 });
          }

          if (action === "create_service_ticket") {
            if (!can("service:manage")) {
              return Response.json(
                { error: "Permission service:manage required." },
                { status: 403 },
              );
            }
            const serviceType = String(body["serviceType"] ?? "Maintenance").trim();
            const issueType = String(body["issueType"] ?? "").trim();
            const description = String(body["description"] ?? "").trim();
            const factoryId = body["factoryId"] ? Number(body["factoryId"]) : null;
            const filterId = body["filterId"] ? Number(body["filterId"]) : null;
            if (!issueType || !description) {
              return Response.json(
                { error: "Service issue title and description are required." },
                { status: 400 },
              );
            }

            if (factoryId) {
              const [fac] = await db
                .select({ id: factories.id })
                .from(factories)
                .where(
                  and(eq(factories.id, factoryId), eq(factories.organisationId, organisation.id)),
                )
                .limit(1);
              if (!fac) {
                return Response.json(
                  { error: "Selected factory does not belong to your organisation." },
                  { status: 403 },
                );
              }
            }
            if (filterId) {
              const [flt] = await db
                .select({ id: filters.id })
                .from(filters)
                .where(and(eq(filters.id, filterId), eq(filters.organisationId, organisation.id)))
                .limit(1);
              if (!flt) {
                return Response.json(
                  { error: "Selected filter does not belong to your organisation." },
                  { status: 403 },
                );
              }
            }

            const [ticket] = await db
              .insert(serviceTickets)
              .values({
                userId: decoded.userId,
                organisationId: organisation.id,
                factoryId,
                filterId,
                serviceType,
                issueType,
                description,
                status: "Open",
                freeServiceEligible: true,
              })
              .returning();
            return Response.json({ ok: true, ticket }, { status: 201 });
          }

          if (action === "update_service_ticket") {
            if (!can("service:manage")) {
              return Response.json(
                { error: "Permission service:manage required." },
                { status: 403 },
              );
            }
            const ticketId = Number(body["ticketId"]);
            const [existing] = await db
              .select()
              .from(serviceTickets)
              .where(
                and(
                  eq(serviceTickets.id, ticketId),
                  eq(serviceTickets.organisationId, organisation.id),
                ),
              )
              .limit(1);
            if (!existing) {
              return Response.json({ error: "Ticket not found." }, { status: 404 });
            }
            const [updated] = await db
              .update(serviceTickets)
              .set({
                ...(typeof body["status"] === "string" ? { status: body["status"].trim() } : {}),
                ...(typeof body["assignedTechnician"] === "string"
                  ? { assignedTechnician: body["assignedTechnician"].trim() }
                  : {}),
                ...(typeof body["resolutionNotes"] === "string"
                  ? { resolutionNotes: body["resolutionNotes"].trim() }
                  : {}),
              })
              .where(eq(serviceTickets.id, existing.id))
              .returning();
            return Response.json({ ok: true, ticket: updated }, { status: 200 });
          }

          if (action === "add_employee") {
            if (!can("employees:manage")) {
              return Response.json(
                { error: "Permission employees:manage required." },
                { status: 403 },
              );
            }
            const rawEmail = String(body["email"] ?? "");
            const fullName = String(body["fullName"] ?? "").trim();
            const employeeRole = String(body["employeeRole"] ?? "read_only_analyst").trim();
            const tempPassword = String(body["password"] ?? "");

            if (!isValidEmail(rawEmail) || !fullName) {
              return Response.json(
                { error: "Valid employee email and full name are required." },
                { status: 400 },
              );
            }
            if (!(EMPLOYEE_ROLES as readonly string[]).includes(employeeRole)) {
              return Response.json({ error: "Invalid employee role." }, { status: 400 });
            }
            const email = normalizeEmail(rawEmail);

            let [targetUser] = await db.select().from(users).where(eq(users.email, email)).limit(1);
            if (!targetUser) {
              if (!tempPassword || tempPassword.length < 8) {
                return Response.json(
                  { error: "Provide an initial password (8+ chars) for the new employee account." },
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
                  role: "manufacturer",
                  accountCode,
                  fullName,
                  passwordHash: hashPassword(tempPassword),
                  emailVerified: true,
                  recoveryCodeHash: hashSecretToken(generateRecoveryCode()),
                  verificationCodeHash: hashSecretToken(generateOtpCode()),
                })
                .returning();
              targetUser = createdUser!;
            }

            const existingEmp = await db
              .select()
              .from(manufacturerEmployees)
              .where(
                and(
                  eq(manufacturerEmployees.organisationId, organisation.id),
                  eq(manufacturerEmployees.userId, targetUser.id),
                ),
              )
              .limit(1);
            if (existingEmp.length > 0) {
              return Response.json(
                { error: "This user is already an employee of your organisation." },
                { status: 409 },
              );
            }

            const createdEmp = await linkEmployeeToOrganisation({
              organisationId: organisation.id,
              userId: targetUser.id,
              employeeRole,
            });
            return Response.json({ ok: true, employee: createdEmp }, { status: 201 });
          }

          if (action === "update_employee_role") {
            if (!can("employees:manage")) {
              return Response.json(
                { error: "Permission employees:manage required." },
                { status: 403 },
              );
            }
            const empId = Number(body["employeeId"]);
            const employeeRole = String(body["employeeRole"] ?? "").trim();
            if (!(EMPLOYEE_ROLES as readonly string[]).includes(employeeRole)) {
              return Response.json({ error: "Invalid employee role." }, { status: 400 });
            }
            const [updated] = await db
              .update(manufacturerEmployees)
              .set({
                employeeRole,
                permissions: getPermissionsForEmployeeRole(employeeRole),
              })
              .where(
                and(
                  eq(manufacturerEmployees.id, empId),
                  eq(manufacturerEmployees.organisationId, organisation.id),
                ),
              )
              .returning();
            if (!updated) {
              return Response.json({ error: "Employee not found." }, { status: 404 });
            }
            return Response.json({ ok: true, employee: updated }, { status: 200 });
          }

          if (action === "schedule_chamber_maintenance") {
            if (!can("service:manage")) {
              return Response.json(
                { error: "Permission service:manage required." },
                { status: 403 },
              );
            }
            const filterDbId = Number(body["filterDbId"]);
            const notes = String(body["notes"] ?? "").trim();
            const [targetFilter] = await db
              .select()
              .from(filters)
              .where(and(eq(filters.id, filterDbId), eq(filters.organisationId, organisation.id)))
              .limit(1);
            if (!targetFilter) {
              return Response.json(
                { error: "Filter not found in your organisation." },
                { status: 404 },
              );
            }
            const coverageText =
              `${organisation.agreementType} ${organisation.serviceCoverage}`.toLowerCase();
            const coveredByAgreement =
              coverageText.includes("maintenance") ||
              coverageText.includes("pilot") ||
              coverageText.includes("service") ||
              coverageText.includes("hybrid");

            const [ticket] = await db
              .insert(serviceTickets)
              .values({
                userId: decoded.userId,
                organisationId: organisation.id,
                factoryId: targetFilter.factoryId,
                filterId: targetFilter.id,
                serviceType: "Chamber Maintenance Assistance",
                issueType: `Chamber Cleaning Assistance (${targetFilter.filterId})`,
                description:
                  notes ||
                  `Scheduled chamber cleaning and fiber collection pickup under ${organisation.agreementType}.`,
                status: "Scheduled",
                freeServiceEligible: coveredByAgreement,
                assignedTechnician: coveredByAgreement
                  ? "MicroTrap Field Maintenance Team"
                  : "Standard Service Dispatch",
              })
              .returning();

            await recordAuditLog({
              userId: decoded.userId,
              actorRole: employee.employeeRole,
              organisationCode: organisation.organisationCode,
              action: "CHAMBER_MAINTENANCE_SCHEDULED",
              resource: targetFilter.filterId,
              metadata: { ticketId: ticket?.id, coveredByAgreement },
            });
            return Response.json({ ok: true, ticket, coveredByAgreement }, { status: 201 });
          }

          if (action === "update_filter_chamber_config") {
            if (!can("fleet:manage")) {
              return Response.json({ error: "Permission fleet:manage required." }, { status: 403 });
            }
            const filterDbId = Number(body["filterDbId"]);
            const [targetFilter] = await db
              .select()
              .from(filters)
              .where(and(eq(filters.id, filterDbId), eq(filters.organisationId, organisation.id)))
              .limit(1);
            if (!targetFilter) {
              return Response.json(
                { error: "Filter not found in your organisation." },
                { status: 404 },
              );
            }
            const { filterMaintenanceStatus } = await import("@/db/schema");
            const { ensureFilterMaintenanceStatus } = await import("@/lib/maintenance-server");
            await ensureFilterMaintenanceStatus(targetFilter.id);
            const rawThreshold = Number(body["chamberCleaningThreshold"]);
            const threshold =
              Number.isFinite(rawThreshold) && rawThreshold >= 1
                ? Math.min(50, Math.round(rawThreshold))
                : 5;
            const [updated] = await db
              .update(filterMaintenanceStatus)
              .set({
                chamberCleaningThreshold: threshold,
                updatedAt: new Date(),
              })
              .where(eq(filterMaintenanceStatus.filterId, targetFilter.id))
              .returning();
            return Response.json({ ok: true, maintenanceStatus: updated }, { status: 200 });
          }

          return Response.json({ error: "Unsupported operation." }, { status: 400 });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Manufacturer operation failed.";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
