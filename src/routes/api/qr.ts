import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/qr")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const [{ db }, { accountFilters, filters }, { verifyBearerRequest }, { and, eq }] =
            await Promise.all([
              import("@/db"),
              import("@/db/schema"),
              import("@/lib/auth-server"),
              import("drizzle-orm"),
            ]);

          const url = new URL(request.url);
          const token = url.searchParams.get("token")?.trim() ?? "";
          const deviceId = url.searchParams.get("deviceId")?.trim().toUpperCase() ?? "";
          const claimCode = url.searchParams.get("claimCode")?.trim().toUpperCase() ?? "";

          if (!token && !deviceId && !claimCode) {
            return Response.json(
              { error: "Provide a QR token, claim code, or Device ID (e.g. DEV-001)." },
              { status: 400 },
            );
          }

          const authCtx = await verifyBearerRequest(request);

          let found: typeof filters.$inferSelect | undefined;
          if (token) {
            const byToken = await db
              .select()
              .from(filters)
              .where(eq(filters.qrCodeToken, token))
              .limit(1);
            found = byToken[0];
          }
          if (!found && claimCode) {
            const byClaim = await db
              .select()
              .from(filters)
              .where(eq(filters.claimCode, claimCode))
              .limit(1);
            found = byClaim[0];
          }
          if (!found && deviceId) {
            const byDevice = await db
              .select()
              .from(filters)
              .where(eq(filters.filterId, deviceId))
              .limit(1);
            found = byDevice[0];
          }

          if (!found) {
            const canPreProvision = /^(DEV-\d{3,8}|MT-PRO-\d{3,8}|MT-IND-\d{3,8}|MT-\d{3,8})$/.test(
              deviceId,
            );
            return Response.json(
              {
                found: canPreProvision,
                preProvisioned: canPreProvision,
                filterId: canPreProvision ? deviceId : null,
                modelName: canPreProvision ? "MicroTrap Pro v2" : null,
                installationStatus: canPreProvision ? "awaiting_claim" : null,
                qrRevoked: false,
                claimCodeRequired: false,
                ownershipStatus: "unclaimed",
              },
              { status: 200 },
            );
          }

          // Check if token provided was revoked (mismatch on known device)
          const tokenMismatch = Boolean(token && found.qrCodeToken !== token);
          const activeOwners = await db
            .select({ userId: accountFilters.userId })
            .from(accountFilters)
            .where(
              and(
                eq(accountFilters.filterId, found.id),
                eq(accountFilters.ownershipStatus, "active"),
              ),
            );

          const hasOwner = activeOwners.length > 0 || found.userId !== null;
          let ownershipStatus: "unclaimed" | "claimed" | "owned_by_you" | "owned_by_other" =
            "unclaimed";
          if (hasOwner) {
            if (authCtx) {
              const isMine =
                activeOwners.some((o) => o.userId === authCtx.userId) ||
                found.userId === authCtx.userId;
              ownershipStatus = isMine ? "owned_by_you" : "owned_by_other";
            } else {
              ownershipStatus = "claimed";
            }
          }

          return Response.json(
            {
              found: true,
              preProvisioned: false,
              filterId: found.filterId,
              modelName: found.modelName,
              installationStatus: found.installationStatus,
              qrRevoked: found.qrRevoked || tokenMismatch,
              claimCodeRequired: Boolean(found.claimCode) && !hasOwner,
              ownershipStatus,
            },
            { status: 200, headers: { "Cache-Control": "no-store" } },
          );
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to lookup QR filter";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
      POST: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json(
            { error: "Authentication required to link or manage filters." },
            { status: 401 },
          );
        }
        try {
          const body = (await request.json()) as {
            action?: "claim" | "unpair" | "request_transfer" | "replace_qr";
            qrToken?: string;
            deviceId?: string;
            claimCode?: string;
            filterDbId?: number;
            location?: string;
            modelName?: string;
            reason?: string;
          };

          const [
            { db },
            { accountFilters, accountRecoveryLogs, filters, serviceTickets },
            { claimFilterForUser, recordAuditLog, sanitizeFilterForClient, unpairFilterForUser },
            { generateQrDeviceToken, isAllowedMutationOrigin },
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

          const action = body.action || "claim";

          if (action === "claim") {
            const result = await claimFilterForUser({
              userId: decoded.userId,
              qrToken: body.qrToken,
              deviceId: body.deviceId,
              claimCode: body.claimCode,
              location: body.location,
              modelName: body.modelName,
            });
            if (!result.ok) {
              const status =
                result.code === "OWNED_BY_OTHER"
                  ? 409
                  : result.code === "QR_REVOKED" || result.code === "INVALID_CLAIM_CODE"
                    ? 403
                    : 404;
              return Response.json(result, { status });
            }
            const { dispatchAutomationEvent } = await import("@/lib/automation");
            void dispatchAutomationEvent({
              eventType: "qr_device_claimed",
              accountId: decoded.userId,
              accountCode: decoded.accountCode,
              filterId: result.filter.id,
              deviceId: result.filter.filterId,
              payload: { status: result.status, modelName: result.filter.modelName },
            }).catch(() => {});
            return Response.json(result, { status: 200 });
          }

          if (action === "unpair") {
            const res = await unpairFilterForUser({
              userId: decoded.userId,
              filterDbId: body.filterDbId,
              deviceId: body.deviceId,
            });
            if (!res.ok) {
              return Response.json(res, { status: res.code === "FORBIDDEN" ? 403 : 404 });
            }
            return Response.json(
              {
                ...res,
                message: `Filter ${res.filterId} unpaired. One-time re-claim code issued: ${res.newClaimCode}`,
              },
              { status: 200 },
            );
          }

          if (action === "request_transfer") {
            const cleanDev = body.deviceId?.trim().toUpperCase();
            if (!cleanDev) {
              return Response.json({ error: "Device ID is required." }, { status: 400 });
            }
            const [target] = await db
              .select()
              .from(filters)
              .where(eq(filters.filterId, cleanDev))
              .limit(1);

            const [ticket] = await db
              .insert(serviceTickets)
              .values({
                userId: decoded.userId,
                filterId: target?.id ?? null,
                serviceType: "Ownership Transfer",
                issueType: `Ownership Verification (${cleanDev})`,
                description:
                  body.reason?.trim() ||
                  `Account ${decoded.accountCode} requested ownership verification/transfer for unit ${cleanDev}.`,
                status: "Pending Verification",
                freeServiceEligible: true,
              })
              .returning();

            await db.insert(accountRecoveryLogs).values({
              userId: decoded.userId,
              recoveryType: "lost_qr",
              status: "pending_verification",
              notes: `Ownership verification requested for unit ${cleanDev}.`,
            });

            return Response.json(
              {
                ok: true,
                ticket,
                message:
                  "Ownership verification request submitted. Existing owner data remains protected.",
              },
              { status: 201 },
            );
          }

          if (action === "replace_qr") {
            const cleanDev = body.deviceId?.trim().toUpperCase();
            if (!cleanDev) {
              return Response.json({ error: "Device ID is required." }, { status: 400 });
            }
            const [target] = await db
              .select()
              .from(filters)
              .where(eq(filters.filterId, cleanDev))
              .limit(1);
            if (!target) {
              return Response.json({ error: "Filter not found." }, { status: 404 });
            }

            const [ownership] = await db
              .select()
              .from(accountFilters)
              .where(
                and(
                  eq(accountFilters.filterId, target.id),
                  eq(accountFilters.userId, decoded.userId),
                  eq(accountFilters.ownershipStatus, "active"),
                ),
              )
              .limit(1);

            if (!ownership && target.userId !== decoded.userId) {
              return Response.json(
                { error: "Only the verified filter owner can replace its QR identity." },
                { status: 403 },
              );
            }

            const nextQrToken = generateQrDeviceToken();
            const [updated] = await db
              .update(filters)
              .set({
                qrCodeToken: nextQrToken,
                qrRevoked: false,
              })
              .where(eq(filters.id, target.id))
              .returning();

            await db.insert(accountRecoveryLogs).values({
              userId: decoded.userId,
              recoveryType: "lost_qr",
              status: "completed",
              notes: `Issued replacement QR code for ${target.filterId} and revoked previous QR token.`,
            });
            await recordAuditLog({
              userId: decoded.userId,
              actorRole: decoded.role,
              action: "QR_REPLACEMENT",
              resource: target.filterId,
            });

            return Response.json(
              {
                ok: true,
                filter: sanitizeFilterForClient(updated!),
                message: `Previous QR token revoked. New QR issued for ${target.filterId} with telemetry & history intact.`,
              },
              { status: 200 },
            );
          }

          return Response.json({ error: "Unsupported QR action." }, { status: 400 });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "QR workflow failed";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
