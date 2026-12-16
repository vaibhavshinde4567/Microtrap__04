import { createFileRoute } from "@tanstack/react-router";
import type { AiAnalysisScope } from "@/lib/ai-server";

function resolveAuthorisedScope(
  role: string,
  requested?: string | null,
): AiAnalysisScope | "FORBIDDEN" {
  const defaultScope: AiAnalysisScope =
    role === "manufacturer" ? "manufacturer" : role === "government" ? "government" : "user";

  if (!requested) return defaultScope;
  if (requested !== "user" && requested !== "manufacturer" && requested !== "government") {
    return "FORBIDDEN";
  }
  if (requested !== defaultScope) {
    return "FORBIDDEN";
  }
  return requested;
}

export const Route = createFileRoute("/api/ai/analyze")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { verifyBearerRequest } = await import("@/lib/auth-server");
        const decoded = await verifyBearerRequest(request);
        if (!decoded) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }

        try {
          const url = new URL(request.url);
          const scope = resolveAuthorisedScope(decoded.role, url.searchParams.get("scope"));
          if (scope === "FORBIDDEN") {
            return Response.json(
              { error: "Forbidden: Portal AI scope does not match your account role." },
              { status: 403 },
            );
          }

          const [
            { AI_MODEL_NAME, INSUFFICIENT_DATA_MESSAGE, listScopedAiAnalyses },
            { getGovernmentMembershipForUser, getManufacturerMembershipForUser },
          ] = await Promise.all([import("@/lib/ai-server"), import("@/lib/portal-data")]);

          let organisationId: number | null = null;
          let governmentOrgId: number | null = null;

          if (scope === "manufacturer") {
            const mfg = await getManufacturerMembershipForUser(decoded.userId);
            if (!mfg) {
              return Response.json(
                { error: "Manufacturer organisation membership required." },
                { status: 403 },
              );
            }
            organisationId = mfg.organisation.id;
          } else if (scope === "government") {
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
                    "Government organisation is pending administrator verification before environmental AI analysis unlocks.",
                },
                { status: 403 },
              );
            }
            governmentOrgId = gov.organisation.id;
          }

          const filterParam = url.searchParams.get("filterId");
          const filterDbId =
            scope === "user" && filterParam && Number.isFinite(Number(filterParam))
              ? Number(filterParam)
              : null;

          const analyses = await listScopedAiAnalyses({
            scope,
            userId: decoded.userId,
            filterDbId,
            organisationId,
            governmentOrgId,
          });

          const latestCompleted = analyses.find((a) => a.status === "completed") ?? null;
          const latestAttempt = analyses[0] ?? null;

          return Response.json(
            {
              scope,
              modelName: AI_MODEL_NAME,
              geminiConfigured: Boolean(process.env["GEMINI_API_KEY"]?.trim()),
              insufficientDataMessage: INSUFFICIENT_DATA_MESSAGE,
              analyses,
              latestCompleted,
              latestAttempt,
            },
            { status: 200, headers: { "Cache-Control": "no-store" } },
          );
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to load AI analyses.";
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

          const body = (await request.json().catch(() => ({}))) as {
            scope?: string;
            filterDbId?: number;
          };

          const scope = resolveAuthorisedScope(decoded.role, body.scope);
          if (scope === "FORBIDDEN") {
            return Response.json(
              { error: "Forbidden: Cannot trigger AI analysis for another portal role." },
              { status: 403 },
            );
          }

          const [
            { AI_MODEL_NAME, INSUFFICIENT_DATA_MESSAGE, listScopedAiAnalyses, runScopedAiAnalysis },
            { getGovernmentMembershipForUser, getManufacturerMembershipForUser },
            { verifyUserOwnsFilter },
          ] = await Promise.all([
            import("@/lib/ai-server"),
            import("@/lib/portal-data"),
            import("@/lib/maintenance-server"),
          ]);

          let organisationId: number | null = null;
          let governmentOrgId: number | null = null;
          let verifiedFilterDbId: number | null = null;

          if (
            scope === "user" &&
            typeof body.filterDbId === "number" &&
            Number.isFinite(body.filterDbId)
          ) {
            const owned = await verifyUserOwnsFilter(decoded.userId, body.filterDbId);
            if (!owned) {
              return Response.json(
                { error: "Forbidden: You do not own this filter unit." },
                { status: 403 },
              );
            }
            verifiedFilterDbId = owned.id;
          } else if (scope === "manufacturer") {
            const mfg = await getManufacturerMembershipForUser(decoded.userId);
            if (!mfg) {
              return Response.json(
                { error: "Manufacturer organisation membership required." },
                { status: 403 },
              );
            }
            organisationId = mfg.organisation.id;
          } else if (scope === "government") {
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
                    "Government organisation is pending administrator verification before environmental AI analysis unlocks.",
                },
                { status: 403 },
              );
            }
            governmentOrgId = gov.organisation.id;
          }

          const result = await runScopedAiAnalysis({
            scope,
            userId: decoded.userId,
            filterDbId: verifiedFilterDbId,
            organisationId,
            governmentOrgId,
          });

          const history = await listScopedAiAnalyses({
            scope,
            userId: decoded.userId,
            organisationId,
            governmentOrgId,
          });
          const latestCompleted = history.find((a) => a.status === "completed") ?? null;

          if (result.status === "failed") {
            return Response.json(
              {
                ok: false,
                error: result.errorMessage ?? "Gemini AI analysis failed.",
                modelName: AI_MODEL_NAME,
                analysis: result,
                latestCompleted,
                analyses: history,
              },
              { status: 503 },
            );
          }

          return Response.json(
            {
              ok: true,
              modelName: AI_MODEL_NAME,
              insufficientDataMessage: INSUFFICIENT_DATA_MESSAGE,
              analysis: result,
              latestCompleted,
              analyses: history,
            },
            { status: 200 },
          );
        } catch (error) {
          const msg = error instanceof Error ? error.message : "Failed to run AI analysis.";
          return Response.json({ error: msg }, { status: 500 });
        }
      },
    },
  },
});
