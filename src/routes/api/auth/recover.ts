import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/auth/recover")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const [
            { db },
            { accountRecoveryLogs, users },
            { buildSessionCookie },
            {
              createUserSession,
              getGovernmentMembershipForUser,
              getManufacturerMembershipForUser,
              recordAuditLog,
              revokeOtherUserSessions,
            },
            {
              checkRateLimit,
              generateOtpCode,
              hashPassword,
              hashSecretToken,
              isAllowedMutationOrigin,
              isValidEmail,
              normalizeEmail,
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
            action?: "request_otp" | "reset_password";
            email?: string;
            otp?: string;
            recoveryCode?: string;
            newPassword?: string;
            confirmPassword?: string;
            recoveryReason?: "forgot_password" | "lost_mobile";
            revokeOtherSessions?: boolean;
            deviceLabel?: string;
          };

          if (!body.email || !isValidEmail(body.email)) {
            return Response.json({ error: "Valid email address is required." }, { status: 400 });
          }

          const email = normalizeEmail(body.email);
          if (!checkRateLimit(`recover:${email}`, 8, 60_000)) {
            return Response.json(
              { error: "Too many recovery attempts. Please wait a minute." },
              { status: 429 },
            );
          }

          const genericMessage =
            "If an account exists for this email, a 6-digit recovery OTP has been prepared.";

          if (body.action === "request_otp") {
            const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
            const u = rows[0];
            if (!u) {
              return Response.json({ ok: true, message: genericMessage }, { status: 200 });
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
              purpose: "recovery",
              accountCode: u.accountCode,
            });

            return Response.json(
              {
                ok: true,
                emailDelivered: mailRes.ok,
                deliveryMode: mailRes.deliveryMode,
                message: mailRes.ok
                  ? `A 6-digit recovery OTP was sent to ${email} via Brevo.`
                  : genericMessage,
                ...(mailRes.deliveryMode === "dev_preview" ? { previewOtp: otp } : {}),
              },
              { status: 200 },
            );
          }

          if (body.action === "reset_password") {
            if (!body.newPassword || body.newPassword.length < 8) {
              return Response.json(
                { error: "New password must be at least 8 characters long." },
                { status: 400 },
              );
            }
            if (body.confirmPassword !== undefined && body.newPassword !== body.confirmPassword) {
              return Response.json(
                { error: "New password and confirmation do not match." },
                { status: 400 },
              );
            }
            if (!body.otp && !body.recoveryCode) {
              return Response.json(
                { error: "Provide either the 6-digit OTP or your permanent recovery code." },
                { status: 400 },
              );
            }

            const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
            const u = rows[0];
            if (!u) {
              return Response.json(
                { error: "Invalid recovery credentials or OTP." },
                { status: 400 },
              );
            }

            if (u.otpAttempts >= 5) {
              return Response.json(
                { error: "Maximum OTP attempts exceeded. Request a new recovery OTP." },
                { status: 429 },
              );
            }

            let authorized = false;
            if (body.otp && u.otpHash) {
              if (u.otpExpiresAt && u.otpExpiresAt.getTime() < Date.now()) {
                return Response.json(
                  { error: "OTP has expired. Request a fresh recovery code." },
                  { status: 400 },
                );
              }
              authorized = hashSecretToken(body.otp.trim()) === u.otpHash;
            } else if (body.recoveryCode && u.recoveryCodeHash) {
              authorized =
                hashSecretToken(body.recoveryCode.trim().toUpperCase()) === u.recoveryCodeHash;
            }

            if (!authorized) {
              await db
                .update(users)
                .set({ otpAttempts: u.otpAttempts + 1 })
                .where(eq(users.id, u.id));
              return Response.json(
                { error: "Invalid recovery credentials or OTP." },
                { status: 400 },
              );
            }

            const [updated] = await db
              .update(users)
              .set({
                passwordHash: hashPassword(body.newPassword),
                emailVerified: true,
                accountStatus: "active",
                otpHash: null,
                otpExpiresAt: null,
                otpAttempts: 0,
              })
              .where(eq(users.id, u.id))
              .returning();

            if (body.revokeOtherSessions !== false) {
              await revokeOtherUserSessions(u.id);
            }

            const { sessionToken } = await createUserSession(
              u.id,
              body.deviceLabel || "Recovered Session",
            );

            await db.insert(accountRecoveryLogs).values({
              userId: u.id,
              recoveryType: body.recoveryReason || "forgot_password",
              status: "completed",
              notes: `Account ${updated!.accountCode} restored via ${body.otp ? "Email OTP" : "Backup Recovery Code"}.`,
            });

            await recordAuditLog({
              userId: u.id,
              actorRole: updated!.role,
              action: "PASSWORD_RECOVERY",
              resource: "/api/auth/recover",
              metadata: { recoveryType: body.recoveryReason || "forgot_password" },
            });

            const [mfgMembership, govMembership] = await Promise.all([
              updated!.role === "manufacturer"
                ? getManufacturerMembershipForUser(updated!.id)
                : Promise.resolve(null),
              updated!.role === "government"
                ? getGovernmentMembershipForUser(updated!.id)
                : Promise.resolve(null),
            ]);

            return Response.json(
              {
                ok: true,
                sessionToken,
                user: {
                  id: updated!.id,
                  uid: updated!.uid,
                  email: updated!.email,
                  role: updated!.role,
                  accountCode: updated!.accountCode,
                  fullName: updated!.fullName,
                  phone: updated!.phone,
                  address: updated!.address,
                  city: updated!.city,
                  state: updated!.state,
                  emailVerified: updated!.emailVerified,
                },
                organisation: mfgMembership?.organisation ?? null,
                employeeProfile: mfgMembership?.employee ?? null,
                governmentOrg: govMembership?.organisation ?? null,
                governmentOfficer: govMembership?.officer ?? null,
                message: `Account ${updated!.accountCode} restored and linked filters preserved.`,
              },
              {
                status: 200,
                headers: {
                  "Set-Cookie": buildSessionCookie(sessionToken),
                },
              },
            );
          }

          return Response.json({ error: "Unsupported recovery action." }, { status: 400 });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Account recovery failed.";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
