import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/auth/verify-email")({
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
              ensureUserPrimaryFilter,
              getGovernmentMembershipForUser,
              getManufacturerMembershipForUser,
              recordAuditLog,
            },
            { checkRateLimit, hashSecretToken, isAllowedMutationOrigin, normalizeEmail },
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

          const body = (await request.json()) as {
            email?: string;
            code?: string;
            deviceLabel?: string;
            pendingQrToken?: string;
            pendingDeviceId?: string;
            pendingClaimCode?: string;
            pendingSensorMode?: string;
            location?: string;
          };

          if (!body.email || !body.code) {
            return Response.json(
              { error: "Email address and 6-digit verification code are required." },
              { status: 400 },
            );
          }
          const email = normalizeEmail(body.email);

          if (!checkRateLimit(`verify:${email}`, 10, 60_000)) {
            return Response.json(
              { error: "Too many verification attempts. Wait a minute." },
              { status: 429 },
            );
          }

          const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
          const u = rows[0];
          if (!u || !u.verificationCodeHash) {
            return Response.json(
              { error: "Verification code is invalid or expired." },
              { status: 400 },
            );
          }

          if (u.verificationExpiresAt && u.verificationExpiresAt.getTime() < Date.now()) {
            return Response.json(
              { error: "Verification code expired. Request a new code." },
              { status: 400 },
            );
          }

          const providedHash = hashSecretToken(body.code.trim());
          if (providedHash !== u.verificationCodeHash) {
            return Response.json({ error: "Incorrect verification code." }, { status: 400 });
          }

          const [verifiedUser] = await db
            .update(users)
            .set({
              emailVerified: true,
              accountStatus: "active",
              verificationCodeHash: null,
              verificationExpiresAt: null,
            })
            .where(eq(users.id, u.id))
            .returning();

          const { sessionToken } = await createUserSession(
            verifiedUser!.id,
            body.deviceLabel || "Web Browser",
          );

          let qrLinkResult: unknown = null;
          if (
            (verifiedUser!.role === "user" ||
              verifiedUser!.role === "manager" ||
              verifiedUser!.role === "partner") &&
            (body.pendingQrToken || body.pendingDeviceId || body.pendingClaimCode)
          ) {
            qrLinkResult = await claimFilterForUser({
              userId: verifiedUser!.id,
              qrToken: body.pendingQrToken,
              deviceId: body.pendingDeviceId,
              claimCode: body.pendingClaimCode,
              sensorMode: body.pendingSensorMode,
              location: body.location || verifiedUser!.address || undefined,
            });
          } else if (verifiedUser!.role === "user") {
            await ensureUserPrimaryFilter(verifiedUser!.id, verifiedUser!.accountCode);
          }

          const [mfgMembership, govMembership] = await Promise.all([
            verifiedUser!.role === "manufacturer"
              ? getManufacturerMembershipForUser(verifiedUser!.id)
              : Promise.resolve(null),
            verifiedUser!.role === "government"
              ? getGovernmentMembershipForUser(verifiedUser!.id)
              : Promise.resolve(null),
          ]);

          await recordAuditLog({
            userId: verifiedUser!.id,
            actorRole: verifiedUser!.role,
            organisationCode:
              govMembership?.organisation.organisationCode ??
              mfgMembership?.organisation.organisationCode ??
              null,
            action: "EMAIL_VERIFIED",
            resource: "/api/auth/verify-email",
          });

          return Response.json(
            {
              ok: true,
              sessionToken,
              user: {
                id: verifiedUser!.id,
                uid: verifiedUser!.uid,
                email: verifiedUser!.email,
                role: verifiedUser!.role,
                accountCode: verifiedUser!.accountCode,
                fullName: verifiedUser!.fullName,
                phone: verifiedUser!.phone,
                address: verifiedUser!.address,
                city: verifiedUser!.city,
                state: verifiedUser!.state,
                emailVerified: verifiedUser!.emailVerified,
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
          const msg = error instanceof Error ? error.message : "Email verification failed.";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
