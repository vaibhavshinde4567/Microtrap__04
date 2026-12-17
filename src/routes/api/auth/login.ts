import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/auth/login")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const [
            { db },
            { users },
            { buildSessionCookie },
            {
              claimFilterForUser,
              createUserSession,
              getGovernmentMembershipForUser,
              getManufacturerMembershipForUser,
              recordAuditLog,
            },
            {
              checkRateLimit,
              generateOtpCode,
              hashSecretToken,
              isAllowedMutationOrigin,
              isValidEmail,
              normalizeEmail,
              verifyPassword,
            },
            { sendOtpEmail },
            { eq },
          ] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("@/lib/auth-server"),
            import("@/lib/portal-data"),
            import("@/lib/security"),
            import("@/lib/brevo-email"),
            import("drizzle-orm"),
          ]);

          if (!isAllowedMutationOrigin(request)) {
            return Response.json({ error: "Invalid request origin." }, { status: 403 });
          }

          const body = (await request.json()) as {
            action?: "password" | "request_login_otp" | "verify_login_otp";
            email?: string;
            password?: string;
            otp?: string;
            expectedCategory?: "user" | "manager" | "partner" | "manufacturer" | "government";
            deviceLabel?: string;
            pendingQrToken?: string;
            pendingDeviceId?: string;
            pendingClaimCode?: string;
          };

          const action = body.action ?? "password";
          if (!body.email || !isValidEmail(body.email)) {
            return Response.json({ error: "A valid email address is required." }, { status: 400 });
          }

          const email = normalizeEmail(body.email);

          const validateRoleIsolation = async (u: typeof users.$inferSelect) => {
            const [mfgMembership, govMembership] = await Promise.all([
              getManufacturerMembershipForUser(u.id),
              getGovernmentMembershipForUser(u.id),
            ]);

            if (
              body.expectedCategory === "manufacturer" &&
              u.role !== "manufacturer" &&
              !mfgMembership
            ) {
              await recordAuditLog({
                userId: u.id,
                actorRole: u.role,
                action: "ROLE_LOGIN_DENIED",
                resource: "/api/auth/login",
                metadata: { expectedCategory: "manufacturer", actualRole: u.role },
              });
              return {
                errorResponse: Response.json(
                  { error: "This email is not registered as a Manufacturer Organisation." },
                  { status: 403 },
                ),
              };
            }

            if (
              body.expectedCategory === "government" &&
              u.role !== "government" &&
              !govMembership
            ) {
              await recordAuditLog({
                userId: u.id,
                actorRole: u.role,
                action: "ROLE_LOGIN_DENIED",
                resource: "/api/auth/login",
                metadata: { expectedCategory: "government", actualRole: u.role },
              });
              return {
                errorResponse: Response.json(
                  {
                    error: "This email is not registered as an authorised Government Organisation.",
                  },
                  { status: 403 },
                ),
              };
            }

            if (
              body.expectedCategory === "user" &&
              (u.role === "manufacturer" || u.role === "government")
            ) {
              await recordAuditLog({
                userId: u.id,
                actorRole: u.role,
                action: "ROLE_LOGIN_DENIED",
                resource: "/api/auth/login",
                metadata: { expectedCategory: "user", actualRole: u.role },
              });
              return {
                errorResponse: Response.json(
                  {
                    error:
                      u.role === "government"
                        ? "This account belongs to a Government Organisation. Please use the Government Organisation portal card."
                        : "This account belongs to a Manufacturer Organisation. Please use the Manufacturer portal card.",
                  },
                  { status: 403 },
                ),
              };
            }

            if (
              body.expectedCategory === "manager" &&
              u.role !== "manager" &&
              u.role !== "manufacturer"
            ) {
              return {
                errorResponse: Response.json(
                  { error: "This email is not registered as a Hostel / Laundromat Manager." },
                  { status: 403 },
                ),
              };
            }

            if (body.expectedCategory === "partner" && u.role !== "partner") {
              return {
                errorResponse: Response.json(
                  { error: "This email is not registered as a Collection Partner." },
                  { status: 403 },
                ),
              };
            }

            return { mfgMembership, govMembership };
          };

          if (action === "request_login_otp") {
            if (!checkRateLimit(`login_otp:${email}`, 6, 60_000)) {
              return Response.json(
                { error: "Too many OTP requests. Please wait a minute." },
                { status: 429 },
              );
            }

            const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
            const u = rows[0];
            if (!u) {
              return Response.json(
                {
                  ok: true,
                  message:
                    "If a verified account matches this email, a 6-digit sign-in OTP has been prepared.",
                },
                { status: 200 },
              );
            }

            if (u.accountStatus === "suspended") {
              return Response.json(
                { error: "This account is suspended. Contact MicroTrap administration." },
                { status: 403 },
              );
            }

            if (!u.emailVerified) {
              return Response.json(
                {
                  error: "Verify your email address first before signing in with Email OTP.",
                  verificationRequired: true,
                  email: u.email,
                },
                { status: 403 },
              );
            }

            const roleCheck = await validateRoleIsolation(u);
            if ("errorResponse" in roleCheck && roleCheck.errorResponse) {
              return roleCheck.errorResponse;
            }

            const otp = generateOtpCode();
            await db
              .update(users)
              .set({
                otpHash: hashSecretToken(otp),
                otpExpiresAt: new Date(Date.now() + 15 * 60_000),
                otpAttempts: 0,
              })
              .where(eq(users.id, u.id));

            const mailRes = await sendOtpEmail({
              toEmail: u.email,
              toName: u.fullName,
              otp,
              purpose: "login",
              accountCode: u.accountCode,
            });

            if (!mailRes.ok && mailRes.deliveryMode === "brevo") {
              return Response.json(
                {
                  error:
                    "Brevo email delivery failed. Please verify sender credentials or sign in with password.",
                },
                { status: 502 },
              );
            }

            await recordAuditLog({
              userId: u.id,
              actorRole: u.role,
              action: "LOGIN_OTP_REQUESTED",
              resource: "/api/auth/login",
              metadata: { deliveryMode: mailRes.deliveryMode },
            });

            return Response.json(
              {
                ok: true,
                emailDelivered: mailRes.ok,
                deliveryMode: mailRes.deliveryMode,
                ...(mailRes.deliveryMode === "dev_preview" ? { previewOtp: otp } : {}),
                message: mailRes.ok
                  ? `A 6-digit login OTP was sent to ${u.email} via Brevo.`
                  : "Sandbox mode (Brevo unconfigured): enter the preview 6-digit login OTP below.",
              },
              { status: 200 },
            );
          }

          let u: typeof users.$inferSelect | undefined;

          if (action === "verify_login_otp") {
            if (!body.otp || body.otp.trim().length < 6) {
              return Response.json(
                { error: "Enter the 6-digit Email OTP sent to your inbox." },
                { status: 400 },
              );
            }
            if (!checkRateLimit(`login_otp_verify:${email}`, 10, 60_000)) {
              return Response.json(
                { error: "Too many OTP attempts. Please wait a minute." },
                { status: 429 },
              );
            }

            const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
            u = rows[0];
            if (!u || !u.otpHash) {
              return Response.json(
                { error: "No active login OTP found. Request a new 6-digit code." },
                { status: 401 },
              );
            }
            if (u.otpAttempts >= 5) {
              return Response.json(
                { error: "Maximum OTP attempts exceeded. Request a fresh sign-in OTP." },
                { status: 429 },
              );
            }
            if (u.otpExpiresAt && u.otpExpiresAt.getTime() < Date.now()) {
              return Response.json(
                { error: "Login OTP expired. Request a new 6-digit code." },
                { status: 401 },
              );
            }
            if (hashSecretToken(body.otp.trim()) !== u.otpHash) {
              await db
                .update(users)
                .set({ otpAttempts: u.otpAttempts + 1 })
                .where(eq(users.id, u.id));
              return Response.json({ error: "Incorrect 6-digit Email OTP." }, { status: 401 });
            }

            await db
              .update(users)
              .set({ otpHash: null, otpExpiresAt: null, otpAttempts: 0 })
              .where(eq(users.id, u.id));
          } else {
            if (!body.password) {
              return Response.json(
                { error: "Email address and password are required." },
                { status: 400 },
              );
            }

            if (!checkRateLimit(`login:${email}`, 12, 60_000)) {
              return Response.json(
                { error: "Too many login attempts. Please wait a minute." },
                { status: 429 },
              );
            }

            const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
            u = rows[0];

            if (!u || !u.passwordHash || !verifyPassword(body.password, u.passwordHash)) {
              return Response.json({ error: "Invalid email or password." }, { status: 401 });
            }
          }

          if (u.accountStatus === "suspended") {
            return Response.json(
              { error: "This account is suspended. Contact MicroTrap administration." },
              { status: 403 },
            );
          }

          if (!u.emailVerified) {
            return Response.json(
              {
                error: "Verify your email address before signing in.",
                verificationRequired: true,
                email: u.email,
              },
              { status: 403 },
            );
          }

          const roleCheck = await validateRoleIsolation(u);
          if ("errorResponse" in roleCheck && roleCheck.errorResponse) {
            return roleCheck.errorResponse;
          }
          const { mfgMembership, govMembership } = roleCheck;

          const { sessionToken } = await createUserSession(u.id, body.deviceLabel || "Web Browser");

          let qrLinkResult: unknown = null;
          if (
            (u.role === "user" || u.role === "manager" || u.role === "partner") &&
            (body.pendingQrToken || body.pendingDeviceId || body.pendingClaimCode)
          ) {
            qrLinkResult = await claimFilterForUser({
              userId: u.id,
              qrToken: body.pendingQrToken,
              deviceId: body.pendingDeviceId,
              claimCode: body.pendingClaimCode,
            });
          }

          if (action === "verify_login_otp") {
            await recordAuditLog({
              userId: u.id,
              actorRole: u.role,
              organisationCode:
                govMembership?.organisation.organisationCode ??
                mfgMembership?.organisation.organisationCode ??
                null,
              action: "EMAIL_OTP_LOGIN",
              resource: "/api/auth/login",
            });
          }

          return Response.json(
            {
              ok: true,
              sessionToken,
              user: {
                id: u.id,
                uid: u.uid,
                email: u.email,
                role: u.role,
                accountCode: u.accountCode,
                fullName: u.fullName,
                phone: u.phone,
                address: u.address,
                city: u.city,
                state: u.state,
                accountStatus: u.accountStatus,
                emailVerified: u.emailVerified,
              },
              organisation: mfgMembership?.organisation ?? null,
              employeeProfile: mfgMembership?.employee ?? null,
              governmentOrg: govMembership?.organisation ?? null,
              governmentOfficer: govMembership?.officer ?? null,
              qrLinkResult,
            },
            {
              status: 200,
              headers: {
                "Set-Cookie": buildSessionCookie(sessionToken),
              },
            },
          );
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Login failed.";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
