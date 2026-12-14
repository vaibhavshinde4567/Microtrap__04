import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/auth/logout")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const [
            { db },
            { userSessions },
            { clearSessionCookie, verifyBearerRequest },
            { isAllowedMutationOrigin },
            { eq },
          ] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("@/lib/auth-server"),
            import("@/lib/security"),
            import("drizzle-orm"),
          ]);

          if (!isAllowedMutationOrigin(request)) {
            return Response.json({ error: "Invalid request origin." }, { status: 403 });
          }

          const authCtx = await verifyBearerRequest(request);
          let revokeAll = false;
          try {
            const body = (await request.json()) as { revokeAll?: boolean };
            revokeAll = Boolean(body?.revokeAll);
          } catch {
            // empty body ok
          }

          if (authCtx?.userId) {
            if (revokeAll) {
              await db
                .update(userSessions)
                .set({ revoked: true })
                .where(eq(userSessions.userId, authCtx.userId));
            } else if (authCtx.sessionId) {
              await db
                .update(userSessions)
                .set({ revoked: true })
                .where(eq(userSessions.id, authCtx.sessionId));
            }
          }

          return Response.json(
            { ok: true },
            {
              status: 200,
              headers: {
                "Set-Cookie": clearSessionCookie(),
              },
            },
          );
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Logout failed.";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
