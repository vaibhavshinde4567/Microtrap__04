import { GoogleGenAI } from "@google/genai";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  aiAnalyses,
  chamberCleaningEvents,
  cleaningRecords,
  cleaningReports,
  collectionBatches,
  fibrePouches,
  filterCleaningEvents,
  filterMaintenanceStatus,
  filters,
  flowReadings,
  manufacturerOrganisations,
  recoveryRecords,
  serviceTickets,
} from "@/db/schema";

export type AiAnalysisScope = "user" | "manufacturer" | "government";

export const AI_MODEL_NAME = "gemini-4-hydrogen";
export const INSUFFICIENT_DATA_MESSAGE =
  "Insufficient data for reliable AI analysis. Continue collecting device readings and cleaning records.";

const ANALYSIS_JSON_SCHEMA = {
  type: "object",
  properties: {
    summary: {
      type: "string",
      description: "Concise factual summary grounded only in provided records.",
    },
    observations: {
      type: "array",
      items: { type: "string" },
      description: "Observed facts from sensor readings, cleaning cycles, and records.",
    },
    recommendations: {
      type: "array",
      items: { type: "string" },
      description: "Actionable recommendations citing the basis in actual data.",
    },
    predictions: {
      type: "array",
      items: { type: "string" },
      description:
        "Careful predictive trends only when backed by sufficient historical data; never invent exact dates without evidence.",
    },
    dataQualityNotes: {
      type: "string",
      description:
        "Explicit statement of missing fields, sensor gaps, or hardware prototype limits.",
    },
    filterHealthStatus: {
      type: "string",
      description:
        "One of: healthy, attention_required, clogged, cleaning_in_progress, insufficient_data.",
    },
    cloggingCondition: {
      type: "string",
      description: "One of: normal, moderate_buildup, high_clogging_risk, insufficient_data.",
    },
    confidenceScore: {
      type: ["number", "null"],
      description:
        "Optional numeric confidence 0-100 ONLY if backed by repeated multi-sample evidence; otherwise null. Never invent a number.",
    },
  },
  required: ["summary", "observations", "recommendations", "predictions", "dataQualityNotes"],
} as const;

interface StructuredAiPayload {
  summary: string;
  observations: string[];
  recommendations: string[];
  predictions: string[];
  dataQualityNotes: string;
  filterHealthStatus?: string | null;
  cloggingCondition?: string | null;
  confidenceScore?: number | null;
}

export function computeFlowRateDelta(readings: Array<{ flow: number }>): number | null {
  if (readings.length < 2) return null;
  // readings are ordered newest -> oldest
  const latest = readings[0]!.flow;
  const baseline = readings[readings.length - 1]!.flow;
  if (!Number.isFinite(latest) || !Number.isFinite(baseline)) return null;
  return Number((latest - baseline).toFixed(2));
}

export function deriveFilterHealthFromReadings(
  readings: Array<{ flow: number; filterLoad: number | null; brushActive: boolean }>,
): { filterHealthStatus: string; cloggingCondition: string } {
  if (readings.length < 3) {
    return {
      filterHealthStatus: "insufficient_data",
      cloggingCondition: "insufficient_data",
    };
  }
  const latest = readings[0]!;
  const load = latest.filterLoad ?? 0;
  if (latest.brushActive) {
    return {
      filterHealthStatus: "cleaning_in_progress",
      cloggingCondition: load >= 75 ? "high_clogging_risk" : "moderate_buildup",
    };
  }
  if (load > 75 || (latest.flow > 0 && latest.flow < 3.0)) {
    return {
      filterHealthStatus: "clogged",
      cloggingCondition: "high_clogging_risk",
    };
  }
  if (load >= 40) {
    return {
      filterHealthStatus: "attention_required",
      cloggingCondition: "moderate_buildup",
    };
  }
  return {
    filterHealthStatus: "healthy",
    cloggingCondition: "normal",
  };
}

async function generateNextAnalysisCode(): Promise<string> {
  const rows = await db.select({ total: count() }).from(aiAnalyses);
  let seq = (rows[0]?.total ?? 0) + 1;
  while (seq < 100000) {
    const code = `AI-${String(seq).padStart(4, "0")}`;
    const clash = await db
      .select({ id: aiAnalyses.id })
      .from(aiAnalyses)
      .where(eq(aiAnalyses.analysisCode, code))
      .limit(1);
    if (clash.length === 0) return code;
    seq += 1;
  }
  return `AI-${Date.now() % 100000}`;
}

async function callGeminiStructured(
  systemInstruction: string,
  userPrompt: string,
): Promise<{ ok: true; data: StructuredAiPayload } | { ok: false; error: string }> {
  const apiKey = process.env["GEMINI_API_KEY"]?.trim();
  if (!apiKey) {
    return {
      ok: false,
      error:
        "GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.",
    };
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });

    const interaction = await ai.interactions.create({
      model: AI_MODEL_NAME,
      system_instruction: systemInstruction,
      input: userPrompt,
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: ANALYSIS_JSON_SCHEMA as unknown as Record<string, unknown>,
      },
    });

    const raw = interaction.output_text?.trim();
    if (!raw) {
      return { ok: false, error: "AI model returned an empty response." };
    }

    const parsed = JSON.parse(raw) as Partial<StructuredAiPayload>;
    if (!parsed.summary || !Array.isArray(parsed.observations)) {
      return { ok: false, error: "AI model returned malformed structured output." };
    }

    const parsedConfidence =
      typeof parsed.confidenceScore === "number" &&
      Number.isFinite(parsed.confidenceScore) &&
      parsed.confidenceScore >= 0 &&
      parsed.confidenceScore <= 100
        ? Number(parsed.confidenceScore.toFixed(1))
        : null;

    return {
      ok: true,
      data: {
        summary: String(parsed.summary),
        observations: parsed.observations.map(String),
        recommendations: Array.isArray(parsed.recommendations)
          ? parsed.recommendations.map(String)
          : [],
        predictions: Array.isArray(parsed.predictions) ? parsed.predictions.map(String) : [],
        dataQualityNotes: String(
          parsed.dataQualityNotes ?? "Generated strictly from stored database records.",
        ),
        filterHealthStatus:
          typeof parsed.filterHealthStatus === "string" && parsed.filterHealthStatus.trim()
            ? parsed.filterHealthStatus.trim()
            : null,
        cloggingCondition:
          typeof parsed.cloggingCondition === "string" && parsed.cloggingCondition.trim()
            ? parsed.cloggingCondition.trim()
            : null,
        confidenceScore: parsedConfidence,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gemini AI request failed.";
    return { ok: false, error: msg };
  }
}

export async function runScopedAiAnalysis(params: {
  scope: AiAnalysisScope;
  userId: number;
  filterDbId?: number | null;
  organisationId?: number | null;
  governmentOrgId?: number | null;
}) {
  const analysisCode = await generateNextAnalysisCode();

  if (params.scope === "user") {
    const readings = params.filterDbId
      ? await db
          .select()
          .from(flowReadings)
          .where(
            and(
              eq(flowReadings.userId, params.userId),
              eq(flowReadings.filterId, params.filterDbId),
            ),
          )
          .orderBy(desc(flowReadings.recordedAt))
          .limit(60)
      : await db
          .select()
          .from(flowReadings)
          .where(eq(flowReadings.userId, params.userId))
          .orderBy(desc(flowReadings.recordedAt))
          .limit(60);

    const [cleanEvents, chamberEvents, legacyCleanings] = await Promise.all([
      db
        .select()
        .from(filterCleaningEvents)
        .where(eq(filterCleaningEvents.accountId, params.userId))
        .orderBy(desc(filterCleaningEvents.cleaningTimestamp))
        .limit(20),
      db
        .select()
        .from(chamberCleaningEvents)
        .where(eq(chamberCleaningEvents.accountId, params.userId))
        .orderBy(desc(chamberCleaningEvents.cleaningTimestamp))
        .limit(20),
      db
        .select()
        .from(cleaningRecords)
        .where(eq(cleaningRecords.userId, params.userId))
        .orderBy(desc(cleaningRecords.confirmedAt))
        .limit(20),
    ]);

    const totalCleanings = cleanEvents.length + chamberEvents.length + legacyCleanings.length;
    const sourceRecordRefs = {
      readingCount: readings.length,
      filterCleaningCount: cleanEvents.length,
      chamberCleaningCount: chamberEvents.length,
      legacyCleaningCount: legacyCleanings.length,
      filterDbId: params.filterDbId ?? null,
    };

    const flowRateDelta = computeFlowRateDelta(readings);
    const derivedHealth = deriveFilterHealthFromReadings(readings);

    if (readings.length < 3 || totalCleanings < 1) {
      const [saved] = await db
        .insert(aiAnalyses)
        .values({
          analysisCode,
          scope: "user",
          accountId: params.userId,
          filterId: params.filterDbId ?? null,
          status: "insufficient_data",
          modelName: AI_MODEL_NAME,
          modelVersion: "interactions-v1",
          filterHealthStatus: derivedHealth.filterHealthStatus,
          cloggingCondition: derivedHealth.cloggingCondition,
          flowRateDelta,
          confidenceScore: null,
          observations: [],
          recommendations: [],
          predictions: [],
          summary: INSUFFICIENT_DATA_MESSAGE,
          dataQualityNotes: `Found ${readings.length} flow reading(s) and ${totalCleanings} cleaning record(s). Need at least 3 flow readings and 1 cleaning record.`,
          sourceRecordRefs,
        })
        .returning();
      return saved!;
    }

    const systemInstruction =
      "You are the MicroTrap engineering diagnostic analyst. Analyze ONLY the real sensor readings and cleaning logs provided. Never fabricate readings, weights, confidence percentages, or exact future dates without strong evidence. Note that the prototype uses ESP8266 + YF-S201 flow sensor (no turbidity sensor or solenoid valve). Leave confidenceScore null unless explicitly justified by multi-sample data.";

    const promptData = {
      flowRateDeltaLpm: flowRateDelta,
      readings: readings.slice(0, 30).map((r) => ({
        flowLpm: r.flow,
        filterLoadPercent: r.filterLoad,
        brushActive: r.brushActive,
        state: r.state,
        recordedAt: r.recordedAt.toISOString(),
      })),
      filterCleanings: cleanEvents.slice(0, 10).map((c) => ({
        id: c.cleaningRecordId,
        source: c.eventSource,
        timestamp: c.cleaningTimestamp.toISOString(),
      })),
      chamberCleanings: chamberEvents.slice(0, 10).map((c) => ({
        id: c.chamberRecordId,
        reportedWeightGrams: c.reportedCollectedWeight,
        timestamp: c.cleaningTimestamp.toISOString(),
      })),
    };

    const aiRes = await callGeminiStructured(
      systemInstruction,
      `Analyze this personal MicroTrap unit dataset and return observations, maintenance recommendations, cautious predictions, filterHealthStatus, cloggingCondition, nullable confidenceScore, and data quality notes:\n${JSON.stringify(promptData)}`,
    );

    if (!aiRes.ok) {
      const [failed] = await db
        .insert(aiAnalyses)
        .values({
          analysisCode,
          scope: "user",
          accountId: params.userId,
          filterId: params.filterDbId ?? null,
          status: "failed",
          modelName: AI_MODEL_NAME,
          modelVersion: "interactions-v1",
          filterHealthStatus: derivedHealth.filterHealthStatus,
          cloggingCondition: derivedHealth.cloggingCondition,
          flowRateDelta,
          confidenceScore: null,
          observations: [],
          recommendations: [],
          predictions: [],
          summary: "AI analysis could not be completed.",
          dataQualityNotes: "AI service error; prior verified analyses are preserved.",
          sourceRecordRefs,
          errorMessage: aiRes.error,
        })
        .returning();
      return failed!;
    }

    const [saved] = await db
      .insert(aiAnalyses)
      .values({
        analysisCode,
        scope: "user",
        accountId: params.userId,
        filterId: params.filterDbId ?? null,
        status: "completed",
        modelName: AI_MODEL_NAME,
        modelVersion: "interactions-v1",
        filterHealthStatus: aiRes.data.filterHealthStatus ?? derivedHealth.filterHealthStatus,
        cloggingCondition: aiRes.data.cloggingCondition ?? derivedHealth.cloggingCondition,
        flowRateDelta,
        confidenceScore: aiRes.data.confidenceScore ?? null,
        observations: aiRes.data.observations,
        recommendations: aiRes.data.recommendations,
        predictions: aiRes.data.predictions,
        summary: aiRes.data.summary,
        dataQualityNotes: aiRes.data.dataQualityNotes,
        sourceRecordRefs,
      })
      .returning();
    return saved!;
  }

  if (params.scope === "manufacturer" && params.organisationId) {
    const orgFilters = await db
      .select({
        id: filters.id,
        filterId: filters.filterId,
        modelName: filters.modelName,
        status: filters.status,
        washCyclesCount: filters.washCyclesCount,
      })
      .from(filters)
      .where(eq(filters.organisationId, params.organisationId));

    const filterDbIds = orgFilters.map((f) => f.id);
    const [orgReadings, orgTickets, orgMaint, orgBatches] = await Promise.all([
      filterDbIds.length > 0
        ? db
            .select({
              filterId: flowReadings.filterId,
              flow: flowReadings.flow,
              filterLoad: flowReadings.filterLoad,
              state: flowReadings.state,
              recordedAt: flowReadings.recordedAt,
            })
            .from(flowReadings)
            .where(inArray(flowReadings.filterId, filterDbIds))
            .orderBy(desc(flowReadings.recordedAt))
            .limit(80)
        : Promise.resolve([]),
      db
        .select({
          serviceType: serviceTickets.serviceType,
          issueType: serviceTickets.issueType,
          status: serviceTickets.status,
          freeServiceEligible: serviceTickets.freeServiceEligible,
        })
        .from(serviceTickets)
        .where(eq(serviceTickets.organisationId, params.organisationId)),
      filterDbIds.length > 0
        ? db
            .select()
            .from(filterMaintenanceStatus)
            .where(inArray(filterMaintenanceStatus.filterId, filterDbIds))
        : Promise.resolve([]),
      db
        .select({
          measuredWeightGrams: collectionBatches.measuredWeightGrams,
          estimatedWeightGrams: collectionBatches.estimatedWeightGrams,
          verificationStatus: collectionBatches.verificationStatus,
        })
        .from(collectionBatches)
        .where(eq(collectionBatches.organisationId, params.organisationId)),
    ]);

    const sourceRecordRefs = {
      filterCount: orgFilters.length,
      readingCount: orgReadings.length,
      ticketCount: orgTickets.length,
      batchCount: orgBatches.length,
    };

    if (
      orgFilters.length === 0 ||
      (orgReadings.length < 3 && orgTickets.length === 0 && orgBatches.length === 0)
    ) {
      const [saved] = await db
        .insert(aiAnalyses)
        .values({
          analysisCode,
          scope: "manufacturer",
          organisationId: params.organisationId,
          status: "insufficient_data",
          modelName: AI_MODEL_NAME,
          modelVersion: "interactions-v1",
          observations: [],
          recommendations: [],
          predictions: [],
          summary: INSUFFICIENT_DATA_MESSAGE,
          dataQualityNotes: `Found ${orgFilters.length} device(s), ${orgReadings.length} reading(s), ${orgTickets.length} service ticket(s).`,
          sourceRecordRefs,
        })
        .returning();
      return saved!;
    }

    const systemInstruction =
      "You are the MicroTrap industrial reliability analyst for a Manufacturer portal. Analyze ONLY anonymized fleet, model, maintenance, and service records. Never reference or infer personal user identities.";

    const aiRes = await callGeminiStructured(
      systemInstruction,
      `Analyze this manufacturer fleet dataset:\n${JSON.stringify({
        models: orgFilters,
        recentReadings: orgReadings.slice(0, 40),
        serviceTickets: orgTickets,
        maintenanceStatuses: orgMaint.map((m) => ({
          filterId: m.filterId,
          totalCycles: m.totalFilterCleaningCycles,
          cyclesSinceChamber: m.cyclesSinceChamberCleaning,
          status: m.maintenanceStatus,
        })),
        batches: orgBatches,
      })}`,
    );

    if (!aiRes.ok) {
      const [failed] = await db
        .insert(aiAnalyses)
        .values({
          analysisCode,
          scope: "manufacturer",
          organisationId: params.organisationId,
          status: "failed",
          modelName: AI_MODEL_NAME,
          modelVersion: "interactions-v1",
          observations: [],
          recommendations: [],
          predictions: [],
          summary: "Manufacturer AI analysis could not be completed.",
          dataQualityNotes: "AI service error; prior verified analyses are preserved.",
          sourceRecordRefs,
          errorMessage: aiRes.error,
        })
        .returning();
      return failed!;
    }

    const [saved] = await db
      .insert(aiAnalyses)
      .values({
        analysisCode,
        scope: "manufacturer",
        organisationId: params.organisationId,
        status: "completed",
        modelName: AI_MODEL_NAME,
        modelVersion: "interactions-v1",
        observations: aiRes.data.observations,
        recommendations: aiRes.data.recommendations,
        predictions: aiRes.data.predictions,
        summary: aiRes.data.summary,
        dataQualityNotes: aiRes.data.dataQualityNotes,
        sourceRecordRefs,
      })
      .returning();
    return saved!;
  }

  if (params.scope === "government" && params.governmentOrgId) {
    const [reports, recoveries, pouches, optedInBatches] = await Promise.all([
      db
        .select({
          reportCode: cleaningReports.reportCode,
          deviceCode: cleaningReports.deviceCode,
          eventType: cleaningReports.eventType,
          reportStatus: cleaningReports.reportStatus,
          summaryData: cleaningReports.summaryData,
        })
        .from(cleaningReports)
        .orderBy(desc(cleaningReports.createdAt))
        .limit(50),
      db
        .select({
          weightGrams: recoveryRecords.weightGrams,
          status: recoveryRecords.status,
          updatedAt: recoveryRecords.updatedAt,
        })
        .from(recoveryRecords),
      db
        .select({
          userWeightGrams: fibrePouches.userWeightGrams,
          partnerWeightGrams: fibrePouches.partnerWeightGrams,
          traceStage: fibrePouches.traceStage,
          collectionPoint: fibrePouches.collectionPoint,
        })
        .from(fibrePouches),
      db
        .select({
          measuredWeightGrams: collectionBatches.measuredWeightGrams,
          estimatedWeightGrams: collectionBatches.estimatedWeightGrams,
          collectedAt: collectionBatches.collectedAt,
        })
        .from(collectionBatches)
        .innerJoin(
          manufacturerOrganisations,
          eq(collectionBatches.organisationId, manufacturerOrganisations.id),
        )
        .where(eq(manufacturerOrganisations.shareAggregatedWithGov, true)),
    ]);

    const totalRecords =
      reports.length + recoveries.length + pouches.length + optedInBatches.length;
    const sourceRecordRefs = {
      cleaningReportsCount: reports.length,
      recoveryCount: recoveries.length,
      pouchCount: pouches.length,
      sharedBatchCount: optedInBatches.length,
    };

    if (totalRecords < 1) {
      const [saved] = await db
        .insert(aiAnalyses)
        .values({
          analysisCode,
          scope: "government",
          governmentOrgId: params.governmentOrgId,
          status: "insufficient_data",
          modelName: AI_MODEL_NAME,
          modelVersion: "interactions-v1",
          observations: [],
          recommendations: [],
          predictions: [],
          summary: INSUFFICIENT_DATA_MESSAGE,
          dataQualityNotes: "No authorised cleaning reports or recovery batches available yet.",
          sourceRecordRefs,
        })
        .returning();
      return saved!;
    }

    const systemInstruction =
      "You are the MicroTrap environmental policy analyst for an authorised Government portal. Analyze ONLY aggregated non-PII cleaning reports and recovery records. Explicitly note that MicroTrap data reflects registered devices and opted-in manufacturers, NOT total municipal sewage pollution.";

    const aiRes = await callGeminiStructured(
      systemInstruction,
      `Analyze this aggregated environmental dataset:\n${JSON.stringify({
        cleaningReports: reports.slice(0, 25),
        recoverySummary: {
          count: recoveries.length,
          totalGrams: recoveries.reduce((s, r) => s + r.weightGrams, 0),
        },
        pouchesSummary: {
          count: pouches.length,
          verifiedGrams: pouches.reduce((s, p) => s + (p.partnerWeightGrams ?? 0), 0),
        },
        sharedBatchesCount: optedInBatches.length,
      })}`,
    );

    if (!aiRes.ok) {
      const [failed] = await db
        .insert(aiAnalyses)
        .values({
          analysisCode,
          scope: "government",
          governmentOrgId: params.governmentOrgId,
          status: "failed",
          modelName: AI_MODEL_NAME,
          modelVersion: "interactions-v1",
          observations: [],
          recommendations: [],
          predictions: [],
          summary: "Government environmental AI analysis could not be completed.",
          dataQualityNotes: "AI service error; prior verified analyses are preserved.",
          sourceRecordRefs,
          errorMessage: aiRes.error,
        })
        .returning();
      return failed!;
    }

    const [saved] = await db
      .insert(aiAnalyses)
      .values({
        analysisCode,
        scope: "government",
        governmentOrgId: params.governmentOrgId,
        status: "completed",
        modelName: AI_MODEL_NAME,
        modelVersion: "interactions-v1",
        observations: aiRes.data.observations,
        recommendations: aiRes.data.recommendations,
        predictions: aiRes.data.predictions,
        summary: aiRes.data.summary,
        dataQualityNotes: aiRes.data.dataQualityNotes,
        sourceRecordRefs,
      })
      .returning();
    return saved!;
  }

  throw new Error("Invalid AI analysis scope or missing organisation context.");
}

export async function listScopedAiAnalyses(params: {
  scope: AiAnalysisScope;
  userId: number;
  filterDbId?: number | null;
  organisationId?: number | null;
  governmentOrgId?: number | null;
}) {
  if (params.scope === "user") {
    const cond = params.filterDbId
      ? and(
          eq(aiAnalyses.scope, "user"),
          eq(aiAnalyses.accountId, params.userId),
          eq(aiAnalyses.filterId, params.filterDbId),
        )
      : and(eq(aiAnalyses.scope, "user"), eq(aiAnalyses.accountId, params.userId));
    const rows = await db
      .select()
      .from(aiAnalyses)
      .where(cond)
      .orderBy(desc(aiAnalyses.createdAt), desc(aiAnalyses.id))
      .limit(10);
    // If filter-specific analyses are empty, fall back to user-wide analyses without failing
    if (params.filterDbId && rows.length === 0) {
      return db
        .select()
        .from(aiAnalyses)
        .where(and(eq(aiAnalyses.scope, "user"), eq(aiAnalyses.accountId, params.userId)))
        .orderBy(desc(aiAnalyses.createdAt), desc(aiAnalyses.id))
        .limit(10);
    }
    return rows;
  }
  if (params.scope === "manufacturer" && params.organisationId) {
    return db
      .select()
      .from(aiAnalyses)
      .where(
        and(
          eq(aiAnalyses.scope, "manufacturer"),
          eq(aiAnalyses.organisationId, params.organisationId),
        ),
      )
      .orderBy(desc(aiAnalyses.createdAt), desc(aiAnalyses.id))
      .limit(10);
  }
  if (params.scope === "government" && params.governmentOrgId) {
    return db
      .select()
      .from(aiAnalyses)
      .where(
        and(
          eq(aiAnalyses.scope, "government"),
          eq(aiAnalyses.governmentOrgId, params.governmentOrgId),
        ),
      )
      .orderBy(desc(aiAnalyses.createdAt), desc(aiAnalyses.id))
      .limit(10);
  }
  return [];
}
