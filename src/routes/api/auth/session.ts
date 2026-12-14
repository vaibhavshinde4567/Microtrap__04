import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/auth/session")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json({ authenticated: false, user: null }, { status: 200 });
        }
        try {
          const [
            { db },
            { userSessions, users },
            {
              getGovernmentMembershipForUser,
              getManufacturerMembershipForUser,
              getUserLinkedFilters,
            },
            { and, desc, eq, gt },
          ] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("@/lib/portal-data"),
            import("drizzle-orm"),
          ]);

          const [u] = await db.select().from(users).where(eq(users.id, decoded.userId)).limit(1);
          if (!u || u.accountStatus === "suspended") {
            return Response.json({ authenticated: false, user: null }, { status: 200 });
          }

          const [sessions, linkedFilters, mfgMembership, govMembership] = await Promise.all([
            db
              .select({
                id: userSessions.id,
                deviceLabel: userSessions.deviceLabel,
                createdAt: userSessions.createdAt,
                lastSeenAt: userSessions.lastSeenAt,
                expiresAt: userSessions.expiresAt,
              })
              .from(userSessions)
              .where(
                and(
                  eq(userSessions.userId, u.id),
                  eq(userSessions.revoked, false),
                  gt(userSessions.expiresAt, new Date()),
                ),
              )
              .orderBy(desc(userSessions.lastSeenAt)),
            getUserLinkedFilters(u.id),
            getManufacturerMembershipForUser(u.id),
            getGovernmentMembershipForUser(u.id),
          ]);

          return Response.json(
            {
              authenticated: true,
              authType: decoded.authType,
              currentSessionId: decoded.sessionId ?? null,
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
                createdAt: u.createdAt,
              },
              filters: linkedFilters,
              sessions,
              organisation: mfgMembership?.organisation ?? null,
              employeeProfile: mfgMembership?.employee ?? null,
              governmentOrg: govMembership?.organisation ?? null,
              governmentOfficer: govMembership?.officer ?? null,
            },
            { status: 200, headers: { "Cache-Control": "no-store" } },
          );
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to load session";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
      PATCH: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        try {
          const body = (await request.json()) as {
            fullName?: string;
            phone?: string;
            address?: string;
            city?: string;
            state?: string;
          };
          const [{ db }, { users }, { eq }] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("drizzle-orm"),
          ]);

          const [updated] = await db
            .update(users)
            .set({
              ...(typeof body.fullName === "string" && body.fullName.trim()
                ? { fullName: body.fullName.trim().slice(0, 120) }
                : {}),
              ...(typeof body.phone === "string" ? { phone: body.phone.trim().slice(0, 40) } : {}),
              ...(typeof body.address === "string"
                ? { address: body.address.trim().slice(0, 240) }
                : {}),
              ...(typeof body.city === "string" ? { city: body.city.trim().slice(0, 80) } : {}),
              ...(typeof body.state === "string" ? { state: body.state.trim().slice(0, 80) } : {}),
            })
            .where(eq(users.id, decoded.userId))
            .returning();

          return Response.json(
            {
              ok: true,
              user: updated
                ? {
                    id: updated.id,
                    uid: updated.uid,
                    email: updated.email,
                    role: updated.role,
                    accountCode: updated.accountCode,
                    fullName: updated.fullName,
                    phone: updated.phone,
                    address: updated.address,
                    city: updated.city,
                    state: updated.state,
                    accountStatus: updated.accountStatus,
                    emailVerified: updated.emailVerified,
                  }
                : null,
            },
            { status: 200 },
          );
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to update profile";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
      DELETE: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        try {
          const [{ db }, { userSessions }, { revokeOtherUserSessions }, { and, eq }] =
            await Promise.all([
              import("@/db"),
              import("@/db/schema"),
              import("@/lib/portal-data"),
              import("drizzle-orm"),
            ]);

          const url = new URL(request.url);
          const sessionIdParam = url.searchParams.get("sessionId");
          if (sessionIdParam) {
            const targetId = Number.parseInt(sessionIdParam, 10);
            if (Number.isFinite(targetId)) {
              await db
                .update(userSessions)
                .set({ revoked: true })
                .where(and(eq(userSessions.id, targetId), eq(userSessions.userId, decoded.userId)));
            }
          } else {
            await revokeOtherUserSessions(decoded.userId, decoded.sessionId);
          }

          return Response.json({ ok: true }, { status: 200 });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to revoke sessions";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
