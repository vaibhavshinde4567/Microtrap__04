import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/filters")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        try {
          const [{ ensureUserPrimaryFilter, getUserLinkedFilters }] = await Promise.all([
            import("@/lib/portal-data"),
          ]);

          const linked =
            decoded.role === "user"
              ? await ensureUserPrimaryFilter(decoded.userId, decoded.accountCode)
              : await getUserLinkedFilters(decoded.userId);

          return Response.json({ filters: linked }, { status: 200 });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to load filters";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
      POST: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        try {
          const body = (await request.json()) as {
            action?: "create" | "claim" | "unpair" | "rotate_device_key";
            filterId?: string | number;
            filterDbId?: number;
            claimCode?: string;
            modelName?: string;
            sensorMode?: string;
            location?: string;
            qrToken?: string;
            environment?: string;
          };
          const parsedDbId =
            typeof body.filterDbId === "number"
              ? body.filterDbId
              : typeof body.filterId === "number"
                ? body.filterId
                : undefined;
          const parsedDeviceCode = typeof body.filterId === "string" ? body.filterId : undefined;
          const [
            { db, ensureFilterSensorModeColumn },
            { accountFilters, filters },
            {
              claimFilterForUser,
              generateNextDeviceCode,
              rotateFilterDeviceKey,
              sanitizeFilterForClient,
              unpairFilterForUser,
            },
            { generateDeviceKey, generateQrDeviceToken },
          ] = await Promise.all([
            import("@/db"),
            import("@/db/schema"),
            import("@/lib/portal-data"),
            import("@/lib/security"),
          ]);

          await ensureFilterSensorModeColumn();

          if (body.action === "unpair") {
            const res = await unpairFilterForUser({
              userId: decoded.userId,
              filterDbId: parsedDbId,
              deviceId: parsedDeviceCode,
            });
            if (!res.ok) {
              return Response.json(res, { status: res.code === "FORBIDDEN" ? 403 : 404 });
            }
            return Response.json(res, { status: 200 });
          }

          if (body.action === "rotate_device_key") {
            const res = await rotateFilterDeviceKey({
              userId: decoded.userId,
              filterDbId: parsedDbId,
              deviceId: parsedDeviceCode,
            });
            if (!res.ok) {
              return Response.json(res, { status: res.code === "FORBIDDEN" ? 403 : 404 });
            }
            return Response.json(res, { status: 200 });
          }

          if (parsedDeviceCode?.trim() || body.qrToken?.trim() || body.claimCode?.trim()) {
            const claimRes = await claimFilterForUser({
              userId: decoded.userId,
              deviceId: parsedDeviceCode,
              qrToken: body.qrToken,
              claimCode: body.claimCode,
              environment: body.environment,
              location: body.location,
              modelName: body.modelName,
              sensorMode: body.sensorMode,
            });
            if (!claimRes.ok) {
              const status =
                claimRes.code === "OWNED_BY_OTHER"
                  ? 409
                  : claimRes.code === "QR_REVOKED" ||
                      claimRes.code === "QR_EXPIRED" ||
                      claimRes.code === "INVALID_CLAIM_CODE"
                    ? 403
                    : claimRes.code === "INVALID_QR"
                      ? 400
                      : 404;
              return Response.json(claimRes, { status });
            }
            return Response.json({ filter: claimRes.filter }, { status: 201 });
          }

          const filterId = await generateNextDeviceCode();
          const qrCodeToken = generateQrDeviceToken();
          const deviceKey = generateDeviceKey();

          const [inserted] = await db
            .insert(filters)
            .values({
              userId: decoded.userId,
              filterId,
              qrCodeToken,
              claimCode: null,
              deviceKeyHash: deviceKey.hash,
              deviceKeyLast4: deviceKey.last4,
              modelName: body.modelName?.trim() || "MicroTrap Pro v2",
              sensorMode: body.sensorMode === "multi_sensor" ? "multi_sensor" : "flow_only",
              location: body.location?.trim() || "Residential Household",
              status: "active",
              installationStatus: "installed",
            })
            .returning();

          if (inserted) {
            await db
              .insert(accountFilters)
              .values({
                userId: decoded.userId,
                filterId: inserted.id,
                ownershipStatus: "active",
              })
              .onConflictDoNothing();
          }

          return Response.json(
            {
              filter: inserted ? sanitizeFilterForClient(inserted) : null,
              issuedDeviceKey: deviceKey.rawKey,
            },
            { status: 201 },
          );
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to register filter";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
