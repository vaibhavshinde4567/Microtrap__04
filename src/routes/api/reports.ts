import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/reports")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }

        try {
          const [
            { getGovernmentMembershipForUser, getManufacturerMembershipForUser },
            { getAuthorisedReportForDownload, listAuthorisedReports },
          ] = await Promise.all([import("@/lib/portal-data"), import("@/lib/reports-server")]);

          let organisationId: number | null = null;
          let governmentVerified = false;

          if (decoded.role === "government") {
            const gov = await getGovernmentMembershipForUser(decoded.userId);
            if (!gov) {
              return Response.json(
                { error: "Government organisation membership required." },
                { status: 403 },
              );
            }
            if (gov.organisation.verificationStatus !== "verified") {
              return Response.json(
                {
                  error:
                    "Government organisation is pending administrator verification before cleaning PDF reports unlock.",
                },
                { status: 403 },
              );
            }
            governmentVerified = true;
          } else if (decoded.role === "manufacturer") {
            const mfg = await getManufacturerMembershipForUser(decoded.userId);
            if (!mfg) {
              return Response.json(
                { error: "Manufacturer organisation membership required." },
                { status: 403 },
              );
            }
            organisationId = mfg.organisation.id;
          }

          const url = new URL(request.url);
          const wantDownload = url.searchParams.get("download") === "1";
          const rawId = url.searchParams.get("id");
          const reportCode = url.searchParams.get("reportCode")?.trim() || undefined;
          const reportId = rawId && Number.isFinite(Number(rawId)) ? Number(rawId) : undefined;

          if (wantDownload) {
            if (!reportId && !reportCode) {
              return Response.json(
                { error: "Provide id or reportCode to download a PDF report." },
                { status: 400 },
              );
            }

            const target = await getAuthorisedReportForDownload({
              role: decoded.role,
              userId: decoded.userId,
              organisationId,
              governmentVerified,
              ...(reportId !== undefined ? { reportId } : {}),
              ...(reportCode !== undefined ? { reportCode } : {}),
            });

            if (target === "FORBIDDEN") {
              return Response.json(
                { error: "Forbidden: You are not authorised to access this cleaning report." },
                { status: 403 },
              );
            }
            if (!target) {
              return Response.json({ error: "Cleaning report not found." }, { status: 404 });
            }
            if (!target.pdfBase64 || target.reportStatus !== "generated") {
              return Response.json(
                {
                  error:
                    target.errorMessage ||
                    "PDF report generation failed for this cleaning event. Retry generation first.",
                  reportStatus: target.reportStatus,
                },
                { status: 409 },
              );
            }

            const pdfBuffer = Buffer.from(target.pdfBase64, "base64");
            const safeDevice = target.deviceCode.replace(/[^A-Za-z0-9_-]/g, "_");
            const safeCode = target.reportCode.replace(/[^A-Za-z0-9_-]/g, "_");
            return new Response(pdfBuffer, {
              status: 200,
              headers: {
                "Content-Type": "application/pdf",
                "Content-Disposition": `attachment; filename="${safeCode}_${safeDevice}.pdf"`,
                "Content-Length": String(pdfBuffer.length),
                "Cache-Control": "no-store",
                ...(target.checksumSha256 ? { "X-Report-Sha256": target.checksumSha256 } : {}),
              },
            });
          }

          const reports = await listAuthorisedReports({
            role: decoded.role,
            userId: decoded.userId,
            organisationId,
            governmentVerified,
          });

          return Response.json(
            { reports },
            { status: 200, headers: { "Cache-Control": "no-store" } },
          );
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to load cleaning reports.";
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
          const { isAllowedMutationOrigin } = await import("@/lib/security");
          if (!isAllowedMutationOrigin(request)) {
            return Response.json({ error: "Invalid request origin." }, { status: 403 });
          }

          const body = (await request.json()) as {
            action?: "retry" | "generate";
            reportId?: number;
            filterDbId?: number;
            cleaningEventId?: string;
            eventType?: "filter_cleaning" | "chamber_cleaning";
            cleaningOutcome?: string;
            measuredWeightGrams?: number | null;
            chamberEmptied?: boolean;
            notes?: string | null;
          };

          const [
            { getGovernmentMembershipForUser, getManufacturerMembershipForUser },
            { createAndStoreCleaningReport, getAuthorisedReportForDownload, retryCleaningReport },
            { verifyUserOwnsFilter },
          ] = await Promise.all([
            import("@/lib/portal-data"),
            import("@/lib/reports-server"),
            import("@/lib/maintenance-server"),
          ]);

          let organisationId: number | null = null;
          let governmentVerified = false;

          if (decoded.role === "government") {
            const gov = await getGovernmentMembershipForUser(decoded.userId);
            if (!gov || gov.organisation.verificationStatus !== "verified") {
              return Response.json(
                { error: "Verified government organisation membership required." },
                { status: 403 },
              );
            }
            governmentVerified = true;
          } else if (decoded.role === "manufacturer") {
            const mfg = await getManufacturerMembershipForUser(decoded.userId);
            if (!mfg) {
              return Response.json(
                { error: "Manufacturer organisation membership required." },
                { status: 403 },
              );
            }
            organisationId = mfg.organisation.id;
          }

          if (body.action === "retry") {
            if (!body.reportId || !Number.isFinite(body.reportId)) {
              return Response.json({ error: "Numeric reportId is required." }, { status: 400 });
            }
            const authorised = await getAuthorisedReportForDownload({
              role: decoded.role,
              userId: decoded.userId,
              organisationId,
              governmentVerified,
              reportId: body.reportId,
            });
            if (authorised === "FORBIDDEN") {
              return Response.json(
                { error: "Forbidden: You cannot retry another account's report." },
                { status: 403 },
              );
            }
            if (!authorised) {
              return Response.json({ error: "Report not found." }, { status: 404 });
            }
            const updated = await retryCleaningReport(body.reportId);
            return Response.json({ ok: true, report: updated }, { status: 200 });
          }

          if (body.action === "generate") {
            if (decoded.role === "government" || decoded.role === "manufacturer") {
              return Response.json(
                { error: "Only the filter owner can record new cleaning report events." },
                { status: 403 },
              );
            }
            if (!body.filterDbId || !Number.isFinite(body.filterDbId)) {
              return Response.json({ error: "filterDbId is required." }, { status: 400 });
            }
            const owned = await verifyUserOwnsFilter(decoded.userId, body.filterDbId);
            if (!owned) {
              return Response.json(
                { error: "Forbidden: Filter not found or access denied." },
                { status: 403 },
              );
            }
            const cleaningEventId =
              body.cleaningEventId?.trim() || `MAN-${owned.filterId}-${Date.now()}`;
            const saved = await createAndStoreCleaningReport({
              filterDbId: owned.id,
              cleaningEventId,
              eventType:
                body.eventType === "chamber_cleaning" ? "chamber_cleaning" : "filter_cleaning",
              cleaningTimestamp: new Date(),
              cleaningOutcome: body.cleaningOutcome?.trim() || "completed",
              measuredWeightGrams:
                typeof body.measuredWeightGrams === "number" ? body.measuredWeightGrams : null,
              chamberEmptied: Boolean(body.chamberEmptied),
              notes: body.notes ?? null,
            });
            return Response.json({ ok: true, report: saved }, { status: 201 });
          }

          return Response.json({ error: "Unsupported report action." }, { status: 400 });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to process report request.";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
