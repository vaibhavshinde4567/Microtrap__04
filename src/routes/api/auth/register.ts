import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/auth/register")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const [
            { db },
            { factories, governmentOrganisations, manufacturerOrganisations, users },
            { generateNextAccountCode },
            {
              generateNextFactoryCode,
              generateNextGovOrganisationCode,
              generateNextOrganisationCode,
              linkEmployeeToOrganisation,
              linkOfficerToGovOrganisation,
              recordAuditLog,
            },
            {
              checkRateLimit,
              generateOtpCode,
              generateRecoveryCode,
              hashPassword,
              hashSecretToken,
              isAllowedMutationOrigin,
              isValidEmail,
              normalizeEmail,
            },
            { eq },
          ] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("@/db/readings"),
            import("@/lib/portal-data"),
            import("@/lib/security"),
            import("drizzle-orm"),
          ]);

          if (!isAllowedMutationOrigin(request)) {
            return Response.json({ error: "Invalid request origin." }, { status: 403 });
          }

          const body = (await request.json()) as {
            accountCategory?: "user" | "manager" | "partner" | "manufacturer" | "government";
            role?: "user" | "manager" | "partner" | "manufacturer" | "government";
            fullName?: string;
            email?: string;
            phone?: string;
            password?: string;
            confirmPassword?: string;
            address?: string;
            city?: string;
            state?: string;
            // Manufacturer org fields
            companyName?: string;
            industryCategory?: string;
            businessEmail?: string;
            contactPerson?: string;
            designation?: string;
            workEmail?: string;
            companyAddress?: string;
            registrationDocRef?: string;
            factorySummary?: string;
            agreementType?: string;
            // Government org fields
            organisationName?: string;
            departmentName?: string;
            departmentCategory?: string;
            govEmail?: string;
            officeAddress?: string;
            stateCity?: string;
            officerName?: string;
            officerDesignation?: string;
            officerEmail?: string;
            officerPhone?: string;
            authorisationDocRef?: string;
            // Resend OTP action
            action?: "register" | "resend_otp";
          };

          const rawRole = body.accountCategory ?? body.role;
          const rawEmail =
            rawRole === "manufacturer" && body.businessEmail
              ? body.businessEmail
              : rawRole === "government" && (body.govEmail || body.officerEmail)
                ? body.govEmail || body.officerEmail
                : body.email;

          if (!rawEmail || !isValidEmail(rawEmail)) {
            return Response.json({ error: "A valid email address is required." }, { status: 400 });
          }
          const email = normalizeEmail(rawEmail);

          if (!checkRateLimit(`reg:${email}`, 8, 60_000)) {
            return Response.json(
              { error: "Too many attempts. Please wait a minute before trying again." },
              { status: 429 },
            );
          }

          if (body.action === "resend_otp") {
            const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
            const u = existing[0];
            if (!u || u.emailVerified) {
              return Response.json(
                {
                  ok: true,
                  message:
                    "If this email has a pending verification, a new verification code has been issued.",
                },
                { status: 200 },
              );
            }
            const otp = generateOtpCode();
            await db
              .update(users)
              .set({
                verificationCodeHash: hashSecretToken(otp),
                verificationExpiresAt: new Date(Date.now() + 15 * 60_000),
              })
              .where(eq(users.id, u.id));

            return Response.json(
              {
                ok: true,
                verificationRequired: true,
                email,
                previewOtp: otp,
                message: "A fresh 6-digit verification code has been prepared.",
              },
              { status: 200 },
            );
          }

          if (!body.password || body.password.length < 8) {
            return Response.json(
              { error: "Password must be at least 8 characters long." },
              { status: 400 },
            );
          }
          if (body.confirmPassword !== undefined && body.password !== body.confirmPassword) {
            return Response.json(
              { error: "Password and Confirm Password do not match." },
              { status: 400 },
            );
          }

          const category: "user" | "manager" | "partner" | "manufacturer" | "government" =
            rawRole === "government"
              ? "government"
              : rawRole === "manufacturer"
                ? "manufacturer"
                : rawRole === "manager"
                  ? "manager"
                  : rawRole === "partner"
                    ? "partner"
                    : "user";

          if (
            category !== "manufacturer" &&
            category !== "government" &&
            (!body.fullName || body.fullName.trim().length < 2)
          ) {
            return Response.json({ error: "Full name is required." }, { status: 400 });
          }

          if (
            category === "manufacturer" &&
            (!body.companyName?.trim() ||
              !body.industryCategory?.trim() ||
              !body.contactPerson?.trim() ||
              !body.companyAddress?.trim() ||
              !body.registrationDocRef?.trim())
          ) {
            return Response.json(
              {
                error:
                  "Company name, industry category, contact person, address, and registration reference are required.",
              },
              { status: 400 },
            );
          }

          if (
            category === "government" &&
            (!body.organisationName?.trim() ||
              !body.departmentName?.trim() ||
              !body.departmentCategory?.trim() ||
              !body.officeAddress?.trim() ||
              !body.stateCity?.trim() ||
              !body.officerName?.trim() ||
              !body.officerDesignation?.trim() ||
              !body.authorisationDocRef?.trim())
          ) {
            return Response.json(
              {
                error:
                  "Organisation name, department, category, office address, state/city, officer name/designation, and authorisation letter reference are required.",
              },
              { status: 400 },
            );
          }

          const existingUser = await db.select().from(users).where(eq(users.email, email)).limit(1);
          if (existingUser[0]?.emailVerified) {
            return Response.json(
              { error: "An account with this verified email already exists. Please sign in." },
              { status: 409 },
            );
          }

          if (category === "manufacturer") {
            const existingOrg = await db
              .select()
              .from(manufacturerOrganisations)
              .where(eq(manufacturerOrganisations.businessEmail, email))
              .limit(1);
            if (existingOrg.length > 0 && existingUser[0]?.emailVerified) {
              return Response.json(
                { error: "A manufacturer organisation is already registered with this email." },
                { status: 409 },
              );
            }
          }

          if (category === "government") {
            const existingGov = await db
              .select()
              .from(governmentOrganisations)
              .where(eq(governmentOrganisations.govEmail, email))
              .limit(1);
            if (existingGov.length > 0 && existingUser[0]?.emailVerified) {
              return Response.json(
                { error: "A government organisation is already registered with this email." },
                { status: 409 },
              );
            }
          }

          const passwordHash = hashPassword(body.password);
          const otp = generateOtpCode();
          const recoveryCode = generateRecoveryCode();
          const verificationExpiresAt = new Date(Date.now() + 15 * 60_000);

          const resolvedFullName =
            category === "manufacturer"
              ? body.contactPerson?.trim()
              : category === "government"
                ? body.officerName?.trim()
                : body.fullName?.trim();
          const resolvedPhone =
            category === "government"
              ? body.officerPhone?.trim() || body.phone?.trim()
              : body.phone?.trim();
          const resolvedAddress =
            category === "manufacturer"
              ? body.companyAddress?.trim()
              : category === "government"
                ? body.officeAddress?.trim()
                : body.address?.trim();

          let savedUser: typeof users.$inferSelect;

          if (existingUser[0] && !existingUser[0].emailVerified) {
            const accountCode = existingUser[0].accountCode ?? (await generateNextAccountCode());
            const [updated] = await db
              .update(users)
              .set({
                role: category,
                accountCode,
                fullName: resolvedFullName ?? null,
                phone: resolvedPhone ?? null,
                address: resolvedAddress ?? null,
                city: body.city?.trim() ?? null,
                state: body.state?.trim() ?? null,
                accountStatus: "pending_verification",
                passwordHash,
                verificationCodeHash: hashSecretToken(otp),
                verificationExpiresAt,
                recoveryCodeHash: hashSecretToken(recoveryCode),
              })
              .where(eq(users.id, existingUser[0].id))
              .returning();
            savedUser = updated!;
          } else {
            const accountCode = await generateNextAccountCode();
            const uid = `mt_${crypto.randomUUID().replace(/-/g, "")}`;
            const [inserted] = await db
              .insert(users)
              .values({
                uid,
                email,
                role: category,
                accountCode,
                fullName: resolvedFullName ?? null,
                phone: resolvedPhone ?? null,
                address: resolvedAddress ?? null,
                city: body.city?.trim() ?? null,
                state: body.state?.trim() ?? null,
                accountStatus: "pending_verification",
                passwordHash,
                emailVerified: false,
                verificationCodeHash: hashSecretToken(otp),
                verificationExpiresAt,
                recoveryCodeHash: hashSecretToken(recoveryCode),
              })
              .returning();
            savedUser = inserted!;
          }

          let organisationCode: string | null = null;
          if (category === "manufacturer") {
            const existingOrg = await db
              .select()
              .from(manufacturerOrganisations)
              .where(eq(manufacturerOrganisations.businessEmail, email))
              .limit(1);

            if (existingOrg[0]) {
              organisationCode = existingOrg[0].organisationCode;
            } else {
              organisationCode = await generateNextOrganisationCode();
              const [org] = await db
                .insert(manufacturerOrganisations)
                .values({
                  organisationCode,
                  companyName: body.companyName!.trim(),
                  industryCategory: body.industryCategory!.trim(),
                  businessEmail: email,
                  contactPerson: body.contactPerson!.trim(),
                  designation: body.designation?.trim() || "Authorised Partner Contact",
                  workEmail:
                    body.workEmail && isValidEmail(body.workEmail)
                      ? normalizeEmail(body.workEmail)
                      : email,
                  phone: resolvedPhone || "Not specified",
                  companyAddress: body.companyAddress!.trim(),
                  registrationDocRef: body.registrationDocRef!.trim(),
                  factorySummary: body.factorySummary?.trim() || null,
                  verificationStatus: "pending_verification",
                  agreementType: body.agreementType?.trim() || "Free Pilot Programme",
                })
                .returning();

              if (org) {
                await linkEmployeeToOrganisation({
                  organisationId: org.id,
                  userId: savedUser.id,
                  employeeRole: "org_admin",
                  designation: body.designation?.trim() || "Authorised Admin",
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
              }
            }
          } else if (category === "government") {
            const existingGov = await db
              .select()
              .from(governmentOrganisations)
              .where(eq(governmentOrganisations.govEmail, email))
              .limit(1);

            if (existingGov[0]) {
              organisationCode = existingGov[0].organisationCode;
            } else {
              organisationCode = await generateNextGovOrganisationCode();
              const [govOrg] = await db
                .insert(governmentOrganisations)
                .values({
                  organisationCode,
                  organisationName: body.organisationName!.trim(),
                  departmentName: body.departmentName!.trim(),
                  departmentCategory: body.departmentCategory!.trim(),
                  govEmail: email,
                  officeAddress: body.officeAddress!.trim(),
                  stateCity: body.stateCity!.trim(),
                  officerName: body.officerName!.trim(),
                  officerDesignation: body.officerDesignation!.trim(),
                  officerEmail:
                    body.officerEmail && isValidEmail(body.officerEmail)
                      ? normalizeEmail(body.officerEmail)
                      : email,
                  officerPhone: resolvedPhone || "Not specified",
                  authorisationDocRef: body.authorisationDocRef!.trim(),
                  verificationStatus: "pending_verification",
                })
                .returning();

              if (govOrg) {
                await linkOfficerToGovOrganisation({
                  organisationId: govOrg.id,
                  userId: savedUser.id,
                  officerRole: "gov_admin",
                  designation: body.officerDesignation!.trim(),
                });
              }
            }
          }

          await recordAuditLog({
            userId: savedUser.id,
            actorRole: category,
            organisationCode,
            action: "ACCOUNT_REGISTERED",
            resource: `/api/auth/register`,
            metadata: { accountCode: savedUser.accountCode, category },
          });

          const { dispatchAutomationEvent } = await import("@/lib/automation");
          void dispatchAutomationEvent({
            eventType: "account_registered",
            accountId: savedUser.id,
            accountCode: savedUser.accountCode,
            organisationCode,
            payload: { role: category, verificationStatus: "pending_email_verification" },
          }).catch(() => {});

          return Response.json(
            {
              ok: true,
              verificationRequired: true,
              email,
              role: category,
              accountCode: savedUser.accountCode,
              organisationCode,
              previewOtp: otp,
              previewRecoveryCode: recoveryCode,
              message:
                category === "government"
                  ? "Government department registered. Verify your official email and await administrator verification before regional analytics unlock."
                  : category === "manufacturer"
                    ? "Manufacturer organisation registered. Verify your corporate email and save your permanent recovery code."
                    : "Registration saved. Verify your email with the 6-digit code and save your permanent recovery code.",
            },
            { status: 201 },
          );
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Registration failed.";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
