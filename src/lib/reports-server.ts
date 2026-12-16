import { and, count, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  aiAnalyses,
  cleaningReports,
  filterMaintenanceStatus,
  filters,
  flowReadings,
  governmentOrganisations,
} from "@/db/schema";
import { generateCleaningPdfReport, type CleaningPdfReportInput } from "@/lib/pdf";
import { dispatchAutomationEvent } from "@/lib/automation";

async function generateNextReportCode(): Promise<string> {
  const year = new Date().getUTCFullYear();
  const rows = await db.select({ total: count() }).from(cleaningReports);
  let seq = (rows[0]?.total ?? 0) + 1;
  while (seq < 100000) {
    const code = `REP-${year}-${String(seq).padStart(4, "0")}`;
    const clash = await db
      .select({ id: cleaningReports.id })
      .from(cleaningReports)
      .where(eq(cleaningReports.reportCode, code))
      .limit(1);
    if (clash.length === 0) return code;
    seq += 1;
  }
  return `REP-${year}-${Date.now() % 100000}`;
}

export async function createAndStoreCleaningReport(params: {
  filterDbId: number;
  cleaningEventId: string;
  eventType: "filter_cleaning" | "chamber_cleaning";
  cleaningTimestamp: Date;
  cleaningOutcome: string;
  measuredWeightGrams?: number | null;
  chamberEmptied?: boolean;
  notes?: string | null;
  regenerate?: boolean;
}) {
  // Prevent duplicate reports for the same cleaning event unless intentionally regenerated
  if (!params.regenerate) {
    const existing = await db
      .select()
      .from(cleaningReports)
      .where(eq(cleaningReports.cleaningEventId, params.cleaningEventId))
      .limit(1);
    if (existing[0]) {
      return existing[0];
    }
  }

  const [filterRow] = await db
    .select()
    .from(filters)
    .where(eq(filters.id, params.filterDbId))
    .limit(1);

  if (!filterRow) {
    throw new Error(`Filter ${params.filterDbId} not found for PDF report generation.`);
  }

  const [maintRows, recentReadings, latestAiRows, verifiedGovRows] = await Promise.all([
    db
      .select()
      .from(filterMaintenanceStatus)
      .where(eq(filterMaintenanceStatus.filterId, filterRow.id))
      .limit(1),
    db
      .select()
      .from(flowReadings)
      .where(eq(flowReadings.filterId, filterRow.id))
      .orderBy(desc(flowReadings.recordedAt), desc(flowReadings.id))
      .limit(25),
    db
      .select()
      .from(aiAnalyses)
      .where(and(eq(aiAnalyses.filterId, filterRow.id), eq(aiAnalyses.status, "completed")))
      .orderBy(desc(aiAnalyses.createdAt))
      .limit(1),
    db
      .select({ id: governmentOrganisations.id })
      .from(governmentOrganisations)
      .where(eq(governmentOrganisations.verificationStatus, "verified"))
      .limit(1),
  ]);

  const maint = maintRows[0];
  const latestReading = recentReadings[0] ?? null;
  const beforeReading =
    recentReadings.find((r) => r.recordedAt <= params.cleaningTimestamp) ?? null;
  const afterReading =
    recentReadings.find((r) => r.recordedAt > params.cleaningTimestamp) ?? latestReading;

  const dataAvailabilityNotes: string[] = [];
  if (recentReadings.length === 0) {
    dataAvailabilityNotes.push(
      "No ESP8266 YF-S201 flow sensor readings recorded for this device yet.",
    );
  } else {
    dataAvailabilityNotes.push(
      `Flow sensor metrics derived from ${recentReadings.length} stored reading(s).`,
    );
  }
  dataAvailabilityNotes.push(
    "Prototype hardware uses ESP8266 + YF-S201 flow sensor (GPIO4 / D2). Turbidity and solenoid valve are not installed.",
  );
  if (params.measuredWeightGrams === null || params.measuredWeightGrams === undefined) {
    dataAvailabilityNotes.push(
      "Collected microfiber mass not measured or entered for this event; excluded rather than estimated.",
    );
  }

  const reportCode = await generateNextReportCode();
  const generatedAt = new Date();

  const input: CleaningPdfReportInput = {
    reportCode,
    deviceId: filterRow.filterId,
    cleaningEventId: params.cleaningEventId,
    eventType: params.eventType,
    cleaningTimestampIso: params.cleaningTimestamp.toISOString(),
    cleaningCycleCount: maint?.totalFilterCleaningCycles ?? filterRow.washCyclesCount ?? 0,
    cyclesSinceChamberCleaning: maint?.cyclesSinceChamberCleaning ?? 0,
    chamberThreshold: maint?.chamberCleaningThreshold ?? 5,
    cleaningOutcome: params.cleaningOutcome,
    sensorReadings: {
      beforeFlowLpm: beforeReading ? beforeReading.flow : null,
      afterFlowLpm: afterReading ? afterReading.flow : null,
      latestFlowLpm: latestReading ? latestReading.flow : null,
      filterLoadPercent:
        latestReading?.filterLoad !== null && latestReading?.filterLoad !== undefined
          ? latestReading.filterLoad
          : null,
      readingCount: recentReadings.length,
      lastReadingAtIso: latestReading ? latestReading.recordedAt.toISOString() : null,
    },
    microfiberCollection: {
      measuredWeightGrams:
        typeof params.measuredWeightGrams === "number" &&
        Number.isFinite(params.measuredWeightGrams)
          ? params.measuredWeightGrams
          : null,
      chamberEmptied: Boolean(params.chamberEmptied),
      notes: params.notes ?? null,
    },
    aiObservation: latestAiRows[0]?.summary ?? null,
    dataAvailabilityNotes,
    generatedAtIso: generatedAt.toISOString(),
  };

  // Strip base64 from summaryData; store strictly non-PII environmental/maintenance summary
  const summaryData: Record<string, unknown> = {
    reportCode,
    deviceId: filterRow.filterId,
    cleaningEventId: params.cleaningEventId,
    eventType: params.eventType,
    cleaningTimestamp: input.cleaningTimestampIso,
    cleaningCycleCount: input.cleaningCycleCount,
    cyclesSinceChamberCleaning: input.cyclesSinceChamberCleaning,
    chamberThreshold: input.chamberThreshold,
    cleaningOutcome: input.cleaningOutcome,
    sensorReadings: input.sensorReadings,
    microfiberCollection: input.microfiberCollection,
    hasAiObservation: Boolean(input.aiObservation),
    dataAvailabilityNotes,
  };

  try {
    const { base64, checksumSha256 } = generateCleaningPdfReport(input);
    const [saved] = await db
      .insert(cleaningReports)
      .values({
        reportCode,
        cleaningEventId: params.cleaningEventId,
        eventType: params.eventType,
        filterId: filterRow.id,
        deviceCode: filterRow.filterId,
        accountId: filterRow.userId,
        organisationId: filterRow.organisationId,
        governmentOrgId: verifiedGovRows[0]?.id ?? null,
        reportStatus: "generated",
        checksumSha256,
        pdfBase64: base64,
        storageRef: `/api/reports?reportCode=${reportCode}&download=1`,
        summaryData,
        errorMessage: null,
        retryCount: 0,
        version: 1,
        generatedAt,
      })
      .returning();

    void dispatchAutomationEvent({
      eventType: "cleaning_pdf_generated",
      accountId: filterRow.userId,
      organisationId: filterRow.organisationId,
      filterId: filterRow.id,
      deviceId: filterRow.filterId,
      payload: {
        reportCode,
        cleaningEventId: params.cleaningEventId,
        checksumSha256,
        reportStatus: "generated",
      },
    }).catch(() => {});

    return saved!;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "PDF generation failed";
    const [failed] = await db
      .insert(cleaningReports)
      .values({
        reportCode,
        cleaningEventId: params.cleaningEventId,
        eventType: params.eventType,
        filterId: filterRow.id,
        deviceCode: filterRow.filterId,
        accountId: filterRow.userId,
        organisationId: filterRow.organisationId,
        governmentOrgId: verifiedGovRows[0]?.id ?? null,
        reportStatus: "failed",
        checksumSha256: null,
        pdfBase64: null,
        storageRef: null,
        summaryData,
        errorMessage: errMsg,
        retryCount: 0,
        version: 1,
        generatedAt: null,
      })
      .returning();

    return failed!;
  }
}

export async function retryCleaningReport(reportId: number) {
  const [existing] = await db
    .select()
    .from(cleaningReports)
    .where(eq(cleaningReports.id, reportId))
    .limit(1);
  if (!existing) return null;

  const summary = (existing.summaryData ?? {}) as {
    cleaningTimestamp?: string;
    cleaningCycleCount?: number;
    cyclesSinceChamberCleaning?: number;
    chamberThreshold?: number;
    cleaningOutcome?: string;
    sensorReadings?: CleaningPdfReportInput["sensorReadings"];
    microfiberCollection?: CleaningPdfReportInput["microfiberCollection"];
    dataAvailabilityNotes?: string[];
  };

  const now = new Date();
  try {
    const input: CleaningPdfReportInput = {
      reportCode: existing.reportCode,
      deviceId: existing.deviceCode,
      cleaningEventId: existing.cleaningEventId ?? `EVT-${existing.id}`,
      eventType: existing.eventType === "chamber_cleaning" ? "chamber_cleaning" : "filter_cleaning",
      cleaningTimestampIso: summary.cleaningTimestamp ?? existing.createdAt.toISOString(),
      cleaningCycleCount: summary.cleaningCycleCount ?? 0,
      cyclesSinceChamberCleaning: summary.cyclesSinceChamberCleaning ?? 0,
      chamberThreshold: summary.chamberThreshold ?? 5,
      cleaningOutcome: summary.cleaningOutcome ?? "completed",
      sensorReadings: summary.sensorReadings ?? {
        beforeFlowLpm: null,
        afterFlowLpm: null,
        latestFlowLpm: null,
        filterLoadPercent: null,
        readingCount: 0,
        lastReadingAtIso: null,
      },
      microfiberCollection: summary.microfiberCollection ?? {
        measuredWeightGrams: null,
        chamberEmptied: existing.eventType === "chamber_cleaning",
        notes: null,
      },
      aiObservation: null,
      dataAvailabilityNotes: summary.dataAvailabilityNotes ?? [
        "Regenerated from stored cleaning event summary.",
      ],
      generatedAtIso: now.toISOString(),
    };
    const { base64, checksumSha256 } = generateCleaningPdfReport(input);
    const [updated] = await db
      .update(cleaningReports)
      .set({
        reportStatus: "generated",
        checksumSha256,
        pdfBase64: base64,
        storageRef: `/api/reports?reportCode=${existing.reportCode}&download=1`,
        errorMessage: null,
        retryCount: existing.retryCount + 1,
        version: existing.version + 1,
        generatedAt: now,
      })
      .where(eq(cleaningReports.id, existing.id))
      .returning();
    return updated ?? null;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "PDF retry failed";
    const [updated] = await db
      .update(cleaningReports)
      .set({
        reportStatus: "failed",
        errorMessage: errMsg,
        retryCount: existing.retryCount + 1,
      })
      .where(eq(cleaningReports.id, existing.id))
      .returning();
    return updated ?? null;
  }
}

export async function listAuthorisedReports(params: {
  role: string;
  userId: number;
  organisationId?: number | null;
  governmentVerified?: boolean;
}) {
  let rows: Array<typeof cleaningReports.$inferSelect> = [];
  if (params.role === "government") {
    if (!params.governmentVerified) return [];
    rows = await db
      .select()
      .from(cleaningReports)
      .orderBy(desc(cleaningReports.createdAt), desc(cleaningReports.id))
      .limit(50);
  } else if (params.role === "manufacturer" && params.organisationId) {
    rows = await db
      .select()
      .from(cleaningReports)
      .where(eq(cleaningReports.organisationId, params.organisationId))
      .orderBy(desc(cleaningReports.createdAt), desc(cleaningReports.id))
      .limit(50);
  } else {
    rows = await db
      .select()
      .from(cleaningReports)
      .where(eq(cleaningReports.accountId, params.userId))
      .orderBy(desc(cleaningReports.createdAt), desc(cleaningReports.id))
      .limit(50);
  }

  return rows.map((r) => ({
    id: r.id,
    reportCode: r.reportCode,
    cleaningEventId: r.cleaningEventId,
    eventType: r.eventType,
    filterId: r.filterId,
    deviceCode: r.deviceCode,
    reportStatus: r.reportStatus,
    checksumSha256: r.checksumSha256,
    storageRef: r.storageRef,
    summaryData: r.summaryData,
    errorMessage: r.errorMessage,
    retryCount: r.retryCount,
    version: r.version,
    generatedAt: r.generatedAt,
    createdAt: r.createdAt,
  }));
}

export async function getAuthorisedReportForDownload(params: {
  role: string;
  userId: number;
  organisationId?: number | null;
  governmentVerified?: boolean;
  reportId?: number;
  reportCode?: string;
}) {
  const rows = params.reportId
    ? await db
        .select()
        .from(cleaningReports)
        .where(eq(cleaningReports.id, params.reportId))
        .limit(1)
    : params.reportCode
      ? await db
          .select()
          .from(cleaningReports)
          .where(eq(cleaningReports.reportCode, params.reportCode))
          .limit(1)
      : [];

  const row = rows[0];
  if (!row) return null;

  if (params.role === "government") {
    if (!params.governmentVerified) return "FORBIDDEN";
    return row;
  }
  if (params.role === "manufacturer") {
    if (!params.organisationId || row.organisationId !== params.organisationId) {
      return "FORBIDDEN";
    }
    return row;
  }
  if (row.accountId !== params.userId) {
    return "FORBIDDEN";
  }
  return row;
}
