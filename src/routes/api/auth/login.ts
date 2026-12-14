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
            { checkRateLimit, isAllowedMutationOrigin, normalizeEmail, verifyPassword },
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
            password?: string;
            expectedCategory?: "user" | "manager" | "partner" | "manufacturer" | "government";
            deviceLabel?: string;
            pendingQrToken?: string;
            pendingDeviceId?: string;
            pendingClaimCode?: string;
          };

          if (!body.email || !body.password) {
            return Response.json(
              { error: "Email address and password are required." },
              { status: 400 },
            );
          }

          const email = normalizeEmail(body.email);
          if (!checkRateLimit(`login:${email}`, 12, 60_000)) {
            return Response.json(
              { error: "Too many login attempts. Please wait a minute." },
              { status: 429 },
            );
          }

          const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
          const u = rows[0];

          if (!u || !u.passwordHash || !verifyPassword(body.password, u.passwordHash)) {
            return Response.json({ error: "Invalid email or password." }, { status: 401 });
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

          // Backend verifies true account role — never trust client category selection!
          const mfgMembership = await getManufacturerMembershipForUser(u.id);
          const govMembership = await getGovernmentMembershipForUser(u.id);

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
            return Response.json(
              { error: "This email is not registered as a Manufacturer Organisation." },
              { status: 403 },
            );
          }

          if (body.expectedCategory === "government" && u.role !== "government" && !govMembership) {
            await recordAuditLog({
              userId: u.id,
              actorRole: u.role,
              action: "ROLE_LOGIN_DENIED",
              resource: "/api/auth/login",
              metadata: { expectedCategory: "government", actualRole: u.role },
            });
            return Response.json(
              { error: "This email is not registered as an authorised Government Organisation." },
              { status: 403 },
            );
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
            return Response.json(
              {
                error:
                  u.role === "government"
                    ? "This account belongs to a Government Organisation. Please use the Government Organisation portal card."
                    : "This account belongs to a Manufacturer Organisation. Please use the Manufacturer portal card.",
              },
              { status: 403 },
            );
          }

          if (
            body.expectedCategory === "manager" &&
            u.role !== "manager" &&
            u.role !== "manufacturer"
          ) {
            return Response.json(
              { error: "This email is not registered as a Hostel / Laundromat Manager." },
              { status: 403 },
            );
          }

          if (body.expectedCategory === "partner" && u.role !== "partner") {
            return Response.json(
              { error: "This email is not registered as a Collection Partner." },
              { status: 403 },
            );
          }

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
