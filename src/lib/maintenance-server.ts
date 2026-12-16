import { and, count, desc, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import {
  accountFilters,
  chamberCleaningEvents,
  cleaningReminders,
  filterAlerts,
  filterCleaningEvents,
  filterMaintenanceStatus,
  filters,
  manufacturerEmployees,
  notificationDeliveries,
  notificationPreferences,
  userRewards,
  users,
} from "@/db/schema";
import {
  computeAverageCyclesBetweenCleanings,
  DEFAULT_CHAMBER_THRESHOLD,
  DEFAULT_ESCALATION_INTERVALS,
  evaluateMaintenanceState,
  evaluateReminderEscalation,
  formatChamberRecordCode,
  formatCleaningRecordCode,
  formatReminderCode,
  normalizeEscalationIntervals,
  validatePhotoReference,
  type EscalationIntervalsConfig,
  type MaintenanceEvaluation,
  type MaintenanceStatus,
} from "@/lib/maintenance";
import { createAndStoreCleaningReport } from "@/lib/reports-server";
import { dispatchAutomationEvent } from "@/lib/automation";

export type CleaningEventSource =
  "user_manual_confirmation" | "cleaning_guide" | "hardware_brush_cycle" | "admin_maintenance";

const ALLOWED_SOURCES = new Set<CleaningEventSource>([
  "user_manual_confirmation",
  "cleaning_guide",
  "hardware_brush_cycle",
  "admin_maintenance",
]);

export function sanitizeCleaningSource(raw: unknown): CleaningEventSource {
  if (typeof raw === "string" && ALLOWED_SOURCES.has(raw as CleaningEventSource)) {
    return raw as CleaningEventSource;
  }
  return "user_manual_confirmation";
}

async function generateNextCleaningRecordId(): Promise<string> {
  const rows = await db.select({ total: count() }).from(filterCleaningEvents);
  let seq = (rows[0]?.total ?? 0) + 1;
  while (seq < 100000) {
    const code = formatCleaningRecordCode(seq);
    const clash = await db
      .select({ id: filterCleaningEvents.id })
      .from(filterCleaningEvents)
      .where(eq(filterCleaningEvents.cleaningRecordId, code))
      .limit(1);
    if (clash.length === 0) return code;
    seq += 1;
  }
  return formatCleaningRecordCode(Date.now() % 100000);
}

async function generateNextChamberRecordId(): Promise<string> {
  const rows = await db.select({ total: count() }).from(chamberCleaningEvents);
  let seq = (rows[0]?.total ?? 0) + 1;
  while (seq < 100000) {
    const code = formatChamberRecordCode(seq);
    const clash = await db
      .select({ id: chamberCleaningEvents.id })
      .from(chamberCleaningEvents)
      .where(eq(chamberCleaningEvents.chamberRecordId, code))
      .limit(1);
    if (clash.length === 0) return code;
    seq += 1;
  }
  return formatChamberRecordCode(Date.now() % 100000);
}

async function generateNextReminderCode(): Promise<string> {
  const rows = await db.select({ total: count() }).from(cleaningReminders);
  let seq = (rows[0]?.total ?? 0) + 1;
  while (seq < 100000) {
    const code = formatReminderCode(seq);
    const clash = await db
      .select({ id: cleaningReminders.id })
      .from(cleaningReminders)
      .where(eq(cleaningReminders.reminderId, code))
      .limit(1);
    if (clash.length === 0) return code;
    seq += 1;
  }
  return formatReminderCode(Date.now() % 100000);
}

export async function verifyUserOwnsFilter(userId: number, filterDbId: number) {
  const [filterRow] = await db.select().from(filters).where(eq(filters.id, filterDbId)).limit(1);
  if (!filterRow) return null;

  const [membership] = await db
    .select({ id: accountFilters.id })
    .from(accountFilters)
    .where(
      and(
        eq(accountFilters.filterId, filterDbId),
        eq(accountFilters.userId, userId),
        eq(accountFilters.ownershipStatus, "active"),
      ),
    )
    .limit(1);

  if (membership || filterRow.userId === userId) {
    return filterRow;
  }

  if (filterRow.organisationId) {
    const [emp] = await db
      .select({ id: manufacturerEmployees.id })
      .from(manufacturerEmployees)
      .where(
        and(
          eq(manufacturerEmployees.organisationId, filterRow.organisationId),
          eq(manufacturerEmployees.userId, userId),
          eq(manufacturerEmployees.status, "active"),
        ),
      )
      .limit(1);
    if (emp) {
      return filterRow;
    }
  }
  return null;
}

export async function ensureFilterMaintenanceStatus(filterDbId: number) {
  const existing = await db
    .select()
    .from(filterMaintenanceStatus)
    .where(eq(filterMaintenanceStatus.filterId, filterDbId))
    .limit(1);
  if (existing[0]) return existing[0];

  const [created] = await db
    .insert(filterMaintenanceStatus)
    .values({
      filterId: filterDbId,
      totalFilterCleaningCycles: 0,
      cyclesSinceChamberCleaning: 0,
      chamberCleaningThreshold: DEFAULT_CHAMBER_THRESHOLD,
      thresholdCalibratedFromTesting: false,
      reminderIntervalsHours: DEFAULT_ESCALATION_INTERVALS,
      maintenanceStatus: "cleaning_completed",
    })
    .onConflictDoNothing()
    .returning();

  if (created) return created;

  const [fallback] = await db
    .select()
    .from(filterMaintenanceStatus)
    .where(eq(filterMaintenanceStatus.filterId, filterDbId))
    .limit(1);
  return fallback!;
}

export type InAppNotificationCategory =
  "filter_clogging_warning" | "chamber_cleaning_reminder" | "microfibre_collection_reminder";

export async function ensureUserNotificationPreferences(userId: number) {
  const existing = await db
    .select()
    .from(notificationPreferences)
    .where(eq(notificationPreferences.accountId, userId))
    .limit(1);
  if (existing[0]) return existing[0];

  const [created] = await db
    .insert(notificationPreferences)
    .values({
      accountId: userId,
      emailNotifications: false,
      pushNotifications: false,
      inDashboardNotifications: true,
      reminderPreferences: { defaultPostponeHours: 24, quietHoursEnabled: false },
    })
    .onConflictDoNothing()
    .returning();

  if (created) return created;

  const [fallback] = await db
    .select()
    .from(notificationPreferences)
    .where(eq(notificationPreferences.accountId, userId))
    .limit(1);
  return fallback!;
}

export async function createInAppNotification(params: {
  accountId: number;
  filterId: number;
  category: InAppNotificationCategory;
  notificationType: string;
  title: string;
  message: string;
  reminderDbId?: number | null;
  reminderStage?: number;
  reminderStatus?: string;
  nextReminderAt?: Date | null;
  deduplicateOpenType?: boolean;
}) {
  if (params.deduplicateOpenType) {
    const existing = await db
      .select()
      .from(notificationDeliveries)
      .where(
        and(
          eq(notificationDeliveries.accountId, params.accountId),
          eq(notificationDeliveries.filterId, params.filterId),
          eq(notificationDeliveries.notificationType, params.notificationType),
          eq(notificationDeliveries.channel, "in_dashboard"),
        ),
      )
      .orderBy(desc(notificationDeliveries.createdAt))
      .limit(1);
    const latest = existing[0];
    if (latest && !latest.resolvedAt && latest.deliveryStatus !== "resolved") {
      return latest;
    }
  }

  const [inserted] = await db
    .insert(notificationDeliveries)
    .values({
      accountId: params.accountId,
      filterId: params.filterId,
      reminderId: params.reminderDbId ?? null,
      notificationType: params.notificationType,
      notificationCategory: params.category,
      channel: "in_dashboard",
      recipient: `account:${params.accountId}`,
      title: params.title,
      message: params.message,
      reminderStage: params.reminderStage ?? 1,
      reminderStatus: params.reminderStatus ?? "pending",
      deliveryStatus: "delivered",
      nextReminderAt: params.nextReminderAt ?? null,
    })
    .returning();

  return inserted ?? null;
}

async function dispatchStageDeliveries(params: {
  accountId: number;
  userEmail: string;
  filterId: number;
  reminderDbId: number;
  stage: 1 | 2 | 3 | 4;
  notificationType: string;
  category?: InAppNotificationCategory;
  title: string;
  message: string;
  reminderStatus: string;
  nextReminderAt: Date | null;
}) {
  void params.userEmail;
  const prefs = await ensureUserNotificationPreferences(params.accountId);
  const category: InAppNotificationCategory = params.category ?? "chamber_cleaning_reminder";

  const channels: Array<{
    channel: "in_dashboard" | "push";
    enabled: boolean;
    recipient: string | null;
    deliveryStatus: string;
  }> = [
    {
      channel: "in_dashboard",
      enabled: prefs.inDashboardNotifications,
      recipient: `account:${params.accountId}`,
      deliveryStatus: "delivered",
    },
    {
      channel: "push",
      enabled: prefs.pushNotifications,
      recipient: prefs.pushSubscription ? "web_push_registered" : "browser_notification_channel",
      deliveryStatus: prefs.pushSubscription ? "delivered" : "client_permission_channel",
    },
  ];

  const existingDeliveries = await db
    .select({ channel: notificationDeliveries.channel })
    .from(notificationDeliveries)
    .where(
      and(
        eq(notificationDeliveries.reminderId, params.reminderDbId),
        eq(notificationDeliveries.reminderStage, params.stage),
      ),
    );
  const existingSet = new Set(existingDeliveries.map((d) => d.channel));

  const createdChannels: string[] = [];

  for (const ch of channels) {
    if (!ch.enabled || existingSet.has(ch.channel)) continue;

    await db.insert(notificationDeliveries).values({
      accountId: params.accountId,
      filterId: params.filterId,
      reminderId: params.reminderDbId,
      notificationType: params.notificationType,
      notificationCategory: category,
      channel: ch.channel,
      recipient: ch.recipient,
      title: params.title,
      message: params.message,
      reminderStage: params.stage,
      reminderStatus: params.reminderStatus,
      deliveryStatus: ch.deliveryStatus,
      nextReminderAt: params.nextReminderAt,
    });
    createdChannels.push(ch.channel);
  }

  return createdChannels;
}

async function ensureThresholdReminderIfNeeded(params: {
  accountId: number;
  userEmail: string;
  filterDbId: number;
  filterCode: string;
  cyclesSinceChamberCleaning: number;
  chamberCleaningThreshold: number;
  intervals: EscalationIntervalsConfig;
  now?: Date | undefined;
}) {
  const now = params.now ?? new Date();
  if (params.cyclesSinceChamberCleaning < params.chamberCleaningThreshold) {
    return null;
  }

  const [chamberCountRow] = await db
    .select({ total: count() })
    .from(chamberCleaningEvents)
    .where(eq(chamberCleaningEvents.filterId, params.filterDbId));
  const chamberEpoch = chamberCountRow?.total ?? 0;

  // Check if a reminder already exists for this chamber cleaning epoch
  const existingRows = await db
    .select()
    .from(cleaningReminders)
    .where(
      and(
        eq(cleaningReminders.filterId, params.filterDbId),
        eq(cleaningReminders.thresholdCycleStart, chamberEpoch),
      ),
    )
    .limit(1);

  if (existingRows[0]) {
    return existingRows[0];
  }

  const decision = evaluateReminderEscalation({
    filterCode: params.filterCode,
    cyclesSinceChamberCleaning: params.cyclesSinceChamberCleaning,
    chamberCleaningThreshold: params.chamberCleaningThreshold,
    reminderCreatedAt: now,
    currentStage: 0,
    reminderStatus: "pending",
    intervals: params.intervals,
    now,
  });

  const reminderCode = await generateNextReminderCode();
  const [inserted] = await db
    .insert(cleaningReminders)
    .values({
      reminderId: reminderCode,
      accountId: params.accountId,
      filterId: params.filterDbId,
      thresholdCycleStart: chamberEpoch,
      reminderCreatedAt: now,
      lastSentAt: now,
      nextReminderAt: decision.nextReminderAt,
      reminderStage: 1,
      reminderStatus: "pending",
      channelsDelivered: ["in_dashboard"],
      updatedAt: now,
    })
    .onConflictDoNothing()
    .returning();

  const reminder =
    inserted ??
    (
      await db
        .select()
        .from(cleaningReminders)
        .where(
          and(
            eq(cleaningReminders.filterId, params.filterDbId),
            eq(cleaningReminders.thresholdCycleStart, chamberEpoch),
          ),
        )
        .limit(1)
    )[0];

  if (!reminder) return null;

  if (inserted) {
    const channels = await dispatchStageDeliveries({
      accountId: params.accountId,
      userEmail: params.userEmail,
      filterId: params.filterDbId,
      reminderDbId: reminder.id,
      stage: 1,
      notificationType: "chamber_cleaning_due",
      title: decision.notificationTitle,
      message: decision.notificationMessage,
      reminderStatus: "pending",
      nextReminderAt: decision.nextReminderAt,
    });
    if (channels.length > 0) {
      await db
        .update(cleaningReminders)
        .set({ channelsDelivered: channels })
        .where(eq(cleaningReminders.id, reminder.id));
    }

    // Create an alert card in filterAlerts if none is currently open for clean_soon / chamber due
    const openAlert = await db
      .select({ id: filterAlerts.id })
      .from(filterAlerts)
      .where(
        and(
          eq(filterAlerts.filterId, params.filterDbId),
          eq(filterAlerts.alertType, "clean_soon"),
          eq(filterAlerts.resolved, false),
        ),
      )
      .limit(1);
    if (openAlert.length === 0) {
      await db.insert(filterAlerts).values({
        userId: params.accountId,
        filterId: params.filterDbId,
        alertType: "clean_soon",
        severity: "warning",
        title: `Collection chamber cleaning due (${params.filterCode})`,
        message: decision.notificationMessage,
      });
    }
  }

  return reminder;
}

export async function recordFilterCleaningEvent(params: {
  userId: number;
  userEmail: string;
  filterDbId: number;
  eventSource?: unknown;
  idempotencyKey?: string | undefined;
  notes?: string | undefined;
  cleaningTimestamp?: Date | undefined;
}) {
  const owned = await verifyUserOwnsFilter(params.userId, params.filterDbId);
  if (!owned) {
    throw new Error("Filter not found or access denied.");
  }

  const cleanKey = params.idempotencyKey?.trim() || undefined;
  if (cleanKey) {
    const existing = await db
      .select()
      .from(filterCleaningEvents)
      .where(eq(filterCleaningEvents.idempotencyKey, cleanKey))
      .limit(1);
    if (existing[0]) {
      const currentStatus = await ensureFilterMaintenanceStatus(owned.id);
      return { event: existing[0], status: currentStatus, deduplicated: true };
    }
  }

  await ensureFilterMaintenanceStatus(owned.id);
  const cleaningRecordId = await generateNextCleaningRecordId();
  const cleaningTs = params.cleaningTimestamp ?? new Date();
  const eventSource = sanitizeCleaningSource(params.eventSource);

  const txResult = await db.transaction(async (tx) => {
    const [insertedEvent] = await tx
      .insert(filterCleaningEvents)
      .values({
        cleaningRecordId,
        accountId: params.userId,
        filterId: owned.id,
        cleaningTimestamp: cleaningTs,
        eventSource,
        cleaningStatus: "completed",
        ...(cleanKey ? { idempotencyKey: cleanKey } : {}),
        notes: params.notes?.trim() || null,
      })
      .returning();

    const [current] = await tx
      .select()
      .from(filterMaintenanceStatus)
      .where(eq(filterMaintenanceStatus.filterId, owned.id))
      .limit(1);

    const nextTotal = (current?.totalFilterCleaningCycles ?? 0) + 1;
    const nextSince = (current?.cyclesSinceChamberCleaning ?? 0) + 1;

    const [updatedStatus] = await tx
      .update(filterMaintenanceStatus)
      .set({
        totalFilterCleaningCycles: nextTotal,
        cyclesSinceChamberCleaning: nextSince,
        lastFilterCleaning: cleaningTs,
        updatedAt: new Date(),
      })
      .where(eq(filterMaintenanceStatus.filterId, owned.id))
      .returning();

    return { event: insertedEvent!, status: updatedStatus! };
  });

  const intervals = normalizeEscalationIntervals(txResult.status.reminderIntervalsHours);
  const reminder = await ensureThresholdReminderIfNeeded({
    accountId: params.userId,
    userEmail: params.userEmail,
    filterDbId: owned.id,
    filterCode: owned.filterId,
    cyclesSinceChamberCleaning: txResult.status.cyclesSinceChamberCleaning,
    chamberCleaningThreshold: txResult.status.chamberCleaningThreshold,
    intervals,
    now: cleaningTs,
  });

  const evalState = evaluateMaintenanceState({
    totalFilterCleaningCycles: txResult.status.totalFilterCleaningCycles,
    cyclesSinceChamberCleaning: txResult.status.cyclesSinceChamberCleaning,
    chamberCleaningThreshold: txResult.status.chamberCleaningThreshold,
    maxSafeOperatingCapacity: txResult.status.maxSafeOperatingCapacity,
    thresholdCalibratedFromTesting: txResult.status.thresholdCalibratedFromTesting,
    activeReminder: reminder,
    intervals,
  });

  const [finalStatus] = await db
    .update(filterMaintenanceStatus)
    .set({ maintenanceStatus: evalState.maintenanceStatus, updatedAt: new Date() })
    .where(eq(filterMaintenanceStatus.filterId, owned.id))
    .returning();

  let report: Awaited<ReturnType<typeof createAndStoreCleaningReport>> | null = null;
  try {
    report = await createAndStoreCleaningReport({
      filterDbId: owned.id,
      cleaningEventId: txResult.event.cleaningRecordId,
      eventType: "filter_cleaning",
      cleaningTimestamp: cleaningTs,
      cleaningOutcome: txResult.event.cleaningStatus,
      measuredWeightGrams: null,
      chamberEmptied: false,
      notes: txResult.event.notes,
    });
  } catch {
    report = null;
  }

  void dispatchAutomationEvent({
    eventType: "filter_cleaning_recorded",
    accountId: params.userId,
    organisationId: owned.organisationId,
    filterId: owned.id,
    deviceId: owned.filterId,
    payload: {
      cleaningRecordId: txResult.event.cleaningRecordId,
      eventSource,
      totalCycles: (finalStatus ?? txResult.status).totalFilterCleaningCycles,
      cyclesSinceChamber: (finalStatus ?? txResult.status).cyclesSinceChamberCleaning,
      reportCode: report?.reportCode ?? null,
      reportStatus: report?.reportStatus ?? "failed",
    },
  }).catch(() => {});

  return {
    event: txResult.event,
    status: finalStatus ?? txResult.status,
    reminder,
    evaluation: evalState,
    report,
    deduplicated: false,
  };
}

export async function confirmChamberCleaningEvent(params: {
  userId: number;
  userEmail: string;
  filterDbId: number;
  cleaningTimestamp?: Date | undefined;
  chamberEmptiedConfirmed: boolean;
  reportedCollectedWeight?: number | null | undefined;
  photoReference?: unknown;
  emptiedChamberPhotoRef?: unknown;
  notes?: string | undefined;
}) {
  if (!params.chamberEmptiedConfirmed) {
    throw new Error("Please confirm that the microfiber collection chamber has been emptied.");
  }

  const owned = await verifyUserOwnsFilter(params.userId, params.filterDbId);
  if (!owned) {
    throw new Error("Filter not found or access denied.");
  }

  const photoRef = validatePhotoReference(params.photoReference);
  const emptiedPhotoRef = validatePhotoReference(params.emptiedChamberPhotoRef);

  let reportedWeight: number | null = null;
  if (
    typeof params.reportedCollectedWeight === "number" &&
    Number.isFinite(params.reportedCollectedWeight)
  ) {
    if (params.reportedCollectedWeight < 0 || params.reportedCollectedWeight > 10000) {
      throw new Error("Self-reported collected weight must be between 0 and 10,000 grams.");
    }
    reportedWeight = Number(params.reportedCollectedWeight.toFixed(2));
  }

  await ensureFilterMaintenanceStatus(owned.id);
  const chamberRecordId = await generateNextChamberRecordId();
  const confirmedAt = params.cleaningTimestamp ?? new Date();

  const txResult = await db.transaction(async (tx) => {
    const [curStatus] = await tx
      .select()
      .from(filterMaintenanceStatus)
      .where(eq(filterMaintenanceStatus.filterId, owned.id))
      .limit(1);

    const cyclesResetFrom = curStatus?.cyclesSinceChamberCleaning ?? 0;

    const [chamberEvent] = await tx
      .insert(chamberCleaningEvents)
      .values({
        chamberRecordId,
        accountId: params.userId,
        filterId: owned.id,
        cleaningTimestamp: confirmedAt,
        chamberEmptiedConfirmed: true,
        reportedCollectedWeight: reportedWeight,
        photoReference: photoRef,
        emptiedChamberPhotoRef: emptiedPhotoRef,
        confirmationStatus: "confirmed",
        cyclesResetFrom,
        notes: params.notes?.trim() || null,
      })
      .returning();

    const [updatedStatus] = await tx
      .update(filterMaintenanceStatus)
      .set({
        cyclesSinceChamberCleaning: 0,
        lastChamberCleaning: confirmedAt,
        maintenanceStatus: "cleaning_completed",
        updatedAt: new Date(),
      })
      .where(eq(filterMaintenanceStatus.filterId, owned.id))
      .returning();

    await tx
      .update(cleaningReminders)
      .set({
        reminderStatus: "completed",
        nextReminderAt: null,
        postponedUntil: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(cleaningReminders.filterId, owned.id),
          ne(cleaningReminders.reminderStatus, "completed"),
        ),
      );

    await tx
      .update(filters)
      .set({
        lastMaintenanceAt: confirmedAt,
      })
      .where(eq(filters.id, owned.id));

    await tx
      .update(filterAlerts)
      .set({ resolved: true, acknowledged: true, resolvedAt: confirmedAt })
      .where(
        and(
          eq(filterAlerts.filterId, owned.id),
          inArray(filterAlerts.alertType, ["clean_soon", "clogged"]),
          eq(filterAlerts.resolved, false),
        ),
      );

    const [existingReward] = await tx
      .select()
      .from(userRewards)
      .where(eq(userRewards.userId, params.userId))
      .limit(1);
    if (existingReward) {
      await tx
        .update(userRewards)
        .set({
          points: existingReward.points + 25,
          maintenanceStreak: existingReward.maintenanceStreak + 1,
          updatedAt: new Date(),
        })
        .where(eq(userRewards.userId, params.userId));
    } else {
      await tx.insert(userRewards).values({
        userId: params.userId,
        points: 25,
        maintenanceStreak: 1,
      });
    }

    return { chamberEvent: chamberEvent!, status: updatedStatus! };
  });

  await db
    .update(notificationDeliveries)
    .set({
      reminderStatus: "completed",
      deliveryStatus: "resolved",
      resolvedAt: confirmedAt,
      readAt: confirmedAt,
    })
    .where(
      and(
        eq(notificationDeliveries.filterId, owned.id),
        eq(notificationDeliveries.accountId, params.userId),
      ),
    );

  await db.insert(notificationDeliveries).values({
    accountId: params.userId,
    filterId: owned.id,
    notificationType: "chamber_cleaning_confirmed",
    notificationCategory: "chamber_cleaning_reminder",
    channel: "in_dashboard",
    recipient: `account:${params.userId}`,
    title: `Chamber Cleaning Confirmed (${owned.filterId})`,
    message: `Collection chamber emptying recorded (${chamberRecordId}). Cycles since chamber cleaning reset to 0.`,
    reminderStage: 0,
    reminderStatus: "completed",
    deliveryStatus: "resolved",
    resolvedAt: confirmedAt,
  });

  let report: Awaited<ReturnType<typeof createAndStoreCleaningReport>> | null = null;
  try {
    report = await createAndStoreCleaningReport({
      filterDbId: owned.id,
      cleaningEventId: chamberRecordId,
      eventType: "chamber_cleaning",
      cleaningTimestamp: confirmedAt,
      cleaningOutcome: "confirmed",
      measuredWeightGrams: reportedWeight,
      chamberEmptied: true,
      notes: txResult.chamberEvent.notes,
    });
  } catch {
    report = null;
  }

  void dispatchAutomationEvent({
    eventType: "chamber_cleaning_confirmed",
    accountId: params.userId,
    organisationId: owned.organisationId,
    filterId: owned.id,
    deviceId: owned.filterId,
    payload: {
      chamberRecordId,
      reportedCollectedWeight: reportedWeight,
      cyclesResetFrom: txResult.chamberEvent.cyclesResetFrom,
      reportCode: report?.reportCode ?? null,
      reportStatus: report?.reportStatus ?? "failed",
    },
  }).catch(() => {});

  return { ...txResult, report };
}

export async function postponeCleaningReminder(params: {
  userId: number;
  filterDbId: number;
  hours?: number | undefined;
}) {
  const owned = await verifyUserOwnsFilter(params.userId, params.filterDbId);
  if (!owned) {
    throw new Error("Filter not found or access denied.");
  }

  const hours =
    typeof params.hours === "number" && Number.isFinite(params.hours)
      ? Math.max(1, Math.min(72, Math.round(params.hours)))
      : 24;

  const [activeReminder] = await db
    .select()
    .from(cleaningReminders)
    .where(
      and(
        eq(cleaningReminders.filterId, owned.id),
        ne(cleaningReminders.reminderStatus, "completed"),
      ),
    )
    .orderBy(desc(cleaningReminders.reminderCreatedAt))
    .limit(1);

  if (!activeReminder) {
    throw new Error("No active chamber cleaning reminder found for this filter.");
  }

  const now = new Date();
  const postponedUntil = new Date(now.getTime() + hours * 3_600_000);
  const nextStatus = activeReminder.reminderStage >= 4 ? "overdue" : "postponed";

  const [updatedReminder] = await db
    .update(cleaningReminders)
    .set({
      postponedUntil,
      nextReminderAt: postponedUntil,
      reminderStatus: nextStatus,
      updatedAt: now,
    })
    .where(eq(cleaningReminders.id, activeReminder.id))
    .returning();

  const statusRow = await ensureFilterMaintenanceStatus(owned.id);
  const evalState = evaluateMaintenanceState({
    totalFilterCleaningCycles: statusRow.totalFilterCleaningCycles,
    cyclesSinceChamberCleaning: statusRow.cyclesSinceChamberCleaning,
    chamberCleaningThreshold: statusRow.chamberCleaningThreshold,
    maxSafeOperatingCapacity: statusRow.maxSafeOperatingCapacity,
    thresholdCalibratedFromTesting: statusRow.thresholdCalibratedFromTesting,
    activeReminder: updatedReminder!,
    intervals: statusRow.reminderIntervalsHours,
    nowMs: now.getTime(),
  });

  // Never reset cyclesSinceChamberCleaning on postpone!
  await db
    .update(filterMaintenanceStatus)
    .set({ maintenanceStatus: evalState.maintenanceStatus, updatedAt: now })
    .where(eq(filterMaintenanceStatus.filterId, owned.id));

  return { reminder: updatedReminder!, evaluation: evalState };
}

export async function dismissCleaningReminder(params: { userId: number; filterDbId: number }) {
  const owned = await verifyUserOwnsFilter(params.userId, params.filterDbId);
  if (!owned) {
    throw new Error("Filter not found or access denied.");
  }

  const [activeReminder] = await db
    .select()
    .from(cleaningReminders)
    .where(
      and(
        eq(cleaningReminders.filterId, owned.id),
        ne(cleaningReminders.reminderStatus, "completed"),
      ),
    )
    .orderBy(desc(cleaningReminders.reminderCreatedAt))
    .limit(1);

  if (!activeReminder) {
    throw new Error("No active chamber cleaning reminder found for this filter.");
  }

  const now = new Date();
  const nextStatus = activeReminder.reminderStage >= 4 ? "overdue" : "dismissed_pending";

  const [updatedReminder] = await db
    .update(cleaningReminders)
    .set({
      reminderStatus: nextStatus,
      updatedAt: now,
    })
    .where(eq(cleaningReminders.id, activeReminder.id))
    .returning();

  const statusRow = await ensureFilterMaintenanceStatus(owned.id);
  const evalState = evaluateMaintenanceState({
    totalFilterCleaningCycles: statusRow.totalFilterCleaningCycles,
    cyclesSinceChamberCleaning: statusRow.cyclesSinceChamberCleaning,
    chamberCleaningThreshold: statusRow.chamberCleaningThreshold,
    maxSafeOperatingCapacity: statusRow.maxSafeOperatingCapacity,
    thresholdCalibratedFromTesting: statusRow.thresholdCalibratedFromTesting,
    activeReminder: updatedReminder!,
    intervals: statusRow.reminderIntervalsHours,
    nowMs: now.getTime(),
  });

  // Dismissing NEVER resets cycles or clears the cleaning requirement
  await db
    .update(filterMaintenanceStatus)
    .set({ maintenanceStatus: evalState.maintenanceStatus, updatedAt: now })
    .where(eq(filterMaintenanceStatus.filterId, owned.id));

  return { reminder: updatedReminder!, evaluation: evalState };
}

export async function updateMaintenanceConfig(params: {
  userId: number;
  userEmail: string;
  filterDbId: number;
  chamberCleaningThreshold?: number | undefined;
  maxSafeOperatingCapacity?: number | null | undefined;
  thresholdCalibratedFromTesting?: boolean | undefined;
  reminderIntervalsHours?: Partial<EscalationIntervalsConfig> | undefined;
}) {
  const owned = await verifyUserOwnsFilter(params.userId, params.filterDbId);
  if (!owned) {
    throw new Error("Filter not found or access denied.");
  }

  const current = await ensureFilterMaintenanceStatus(owned.id);
  const nextThreshold =
    typeof params.chamberCleaningThreshold === "number" &&
    Number.isFinite(params.chamberCleaningThreshold)
      ? Math.max(1, Math.min(50, Math.round(params.chamberCleaningThreshold)))
      : current.chamberCleaningThreshold;

  const nextMaxSafe =
    params.maxSafeOperatingCapacity === null
      ? null
      : typeof params.maxSafeOperatingCapacity === "number" &&
          Number.isFinite(params.maxSafeOperatingCapacity)
        ? Math.max(nextThreshold, Math.min(100, Math.round(params.maxSafeOperatingCapacity)))
        : current.maxSafeOperatingCapacity;

  const nextCalibrated =
    typeof params.thresholdCalibratedFromTesting === "boolean"
      ? params.thresholdCalibratedFromTesting
      : current.thresholdCalibratedFromTesting;

  const nextIntervals = params.reminderIntervalsHours
    ? normalizeEscalationIntervals({
        ...current.reminderIntervalsHours,
        ...params.reminderIntervalsHours,
      })
    : normalizeEscalationIntervals(current.reminderIntervalsHours);

  const [updated] = await db
    .update(filterMaintenanceStatus)
    .set({
      chamberCleaningThreshold: nextThreshold,
      maxSafeOperatingCapacity: nextMaxSafe,
      thresholdCalibratedFromTesting: nextCalibrated,
      reminderIntervalsHours: nextIntervals,
      updatedAt: new Date(),
    })
    .where(eq(filterMaintenanceStatus.filterId, owned.id))
    .returning();

  const reminder = await ensureThresholdReminderIfNeeded({
    accountId: params.userId,
    userEmail: params.userEmail,
    filterDbId: owned.id,
    filterCode: owned.filterId,
    cyclesSinceChamberCleaning: updated!.cyclesSinceChamberCleaning,
    chamberCleaningThreshold: nextThreshold,
    intervals: nextIntervals,
  });

  const evalState = evaluateMaintenanceState({
    totalFilterCleaningCycles: updated!.totalFilterCleaningCycles,
    cyclesSinceChamberCleaning: updated!.cyclesSinceChamberCleaning,
    chamberCleaningThreshold: nextThreshold,
    maxSafeOperatingCapacity: nextMaxSafe,
    thresholdCalibratedFromTesting: nextCalibrated,
    activeReminder: reminder,
    intervals: nextIntervals,
  });

  const [finalRow] = await db
    .update(filterMaintenanceStatus)
    .set({ maintenanceStatus: evalState.maintenanceStatus, updatedAt: new Date() })
    .where(eq(filterMaintenanceStatus.filterId, owned.id))
    .returning();

  return { status: finalRow ?? updated!, evaluation: evalState };
}

export async function processScheduledMaintenanceReminders(options?: {
  filterIds?: number[] | undefined;
  now?: Date | undefined;
}) {
  const now = options?.now ?? new Date();
  const baseCond = ne(cleaningReminders.reminderStatus, "completed");
  const whereCond =
    options?.filterIds && options.filterIds.length > 0
      ? and(baseCond, inArray(cleaningReminders.filterId, options.filterIds))
      : baseCond;

  const activeRows = await db
    .select({
      reminder: cleaningReminders,
      filterCode: filters.filterId,
      cyclesSince: filterMaintenanceStatus.cyclesSinceChamberCleaning,
      threshold: filterMaintenanceStatus.chamberCleaningThreshold,
      totalCycles: filterMaintenanceStatus.totalFilterCleaningCycles,
      maxSafe: filterMaintenanceStatus.maxSafeOperatingCapacity,
      calibrated: filterMaintenanceStatus.thresholdCalibratedFromTesting,
      intervals: filterMaintenanceStatus.reminderIntervalsHours,
      userEmail: users.email,
    })
    .from(cleaningReminders)
    .innerJoin(filters, eq(cleaningReminders.filterId, filters.id))
    .innerJoin(filterMaintenanceStatus, eq(filters.id, filterMaintenanceStatus.filterId))
    .innerJoin(users, eq(cleaningReminders.accountId, users.id))
    .where(whereCond);

  let escalatedCount = 0;
  let overdueCount = 0;

  for (const row of activeRows) {
    const decision = evaluateReminderEscalation({
      filterCode: row.filterCode,
      cyclesSinceChamberCleaning: row.cyclesSince,
      chamberCleaningThreshold: row.threshold,
      reminderCreatedAt: row.reminder.reminderCreatedAt,
      postponedUntil: row.reminder.postponedUntil,
      currentStage: row.reminder.reminderStage,
      reminderStatus: row.reminder.reminderStatus,
      intervals: row.intervals,
      now,
    });

    if (decision.targetStage === 4) {
      overdueCount += 1;
    }

    let nextChannels = row.reminder.channelsDelivered ?? [];
    if (decision.shouldDispatch) {
      escalatedCount += 1;
      const notifType =
        decision.targetStage === 4
          ? "cleaning_overdue"
          : decision.targetStage === 3
            ? "reminder_3d"
            : decision.targetStage === 2
              ? "reminder_24h"
              : "chamber_cleaning_due";

      const dispatched = await dispatchStageDeliveries({
        accountId: row.reminder.accountId,
        userEmail: row.userEmail,
        filterId: row.reminder.filterId,
        reminderDbId: row.reminder.id,
        stage: decision.targetStage,
        notificationType: notifType,
        title: decision.notificationTitle,
        message: decision.notificationMessage,
        reminderStatus: decision.nextReminderStatus,
        nextReminderAt: decision.nextReminderAt,
      });
      nextChannels = Array.from(new Set([...nextChannels, ...dispatched]));

      if (decision.targetStage >= 3) {
        await db.insert(filterAlerts).values({
          userId: row.reminder.accountId,
          filterId: row.reminder.filterId,
          alertType: "clean_soon",
          severity: "critical",
          title: decision.notificationTitle,
          message: decision.notificationMessage,
        });
      }
    }

    const updatedReminder = {
      ...row.reminder,
      reminderStage: Math.max(row.reminder.reminderStage, decision.targetStage),
      reminderStatus: decision.nextReminderStatus,
      nextReminderAt: decision.nextReminderAt,
      ...(decision.shouldDispatch ? { lastSentAt: now } : {}),
      channelsDelivered: nextChannels,
    };

    if (
      decision.shouldDispatch ||
      updatedReminder.reminderStatus !== row.reminder.reminderStatus ||
      updatedReminder.reminderStage !== row.reminder.reminderStage
    ) {
      await db
        .update(cleaningReminders)
        .set({
          reminderStage: updatedReminder.reminderStage,
          reminderStatus: updatedReminder.reminderStatus,
          nextReminderAt: updatedReminder.nextReminderAt,
          ...(decision.shouldDispatch ? { lastSentAt: now } : {}),
          channelsDelivered: nextChannels,
          updatedAt: now,
        })
        .where(eq(cleaningReminders.id, row.reminder.id));
    }

    const evalState = evaluateMaintenanceState({
      totalFilterCleaningCycles: row.totalCycles,
      cyclesSinceChamberCleaning: row.cyclesSince,
      chamberCleaningThreshold: row.threshold,
      maxSafeOperatingCapacity: row.maxSafe,
      thresholdCalibratedFromTesting: row.calibrated,
      activeReminder: updatedReminder,
      intervals: row.intervals,
      nowMs: now.getTime(),
    });

    await db
      .update(filterMaintenanceStatus)
      .set({ maintenanceStatus: evalState.maintenanceStatus, updatedAt: now })
      .where(eq(filterMaintenanceStatus.filterId, row.reminder.filterId));
  }

  return {
    processedCount: activeRows.length,
    escalatedCount,
    overdueCount,
  };
}

export function startMaintenanceScheduler() {
  const g = globalThis as typeof globalThis & {
    __microtrapMaintenanceSchedulerStarted?: boolean;
  };
  if (g.__microtrapMaintenanceSchedulerStarted) return;
  g.__microtrapMaintenanceSchedulerStarted = true;
  if (typeof setInterval === "function" && process.env["NODE_ENV"] !== "test") {
    const timer = setInterval(() => {
      void processScheduledMaintenanceReminders().catch(() => {});
    }, 60_000);
    if (typeof timer.unref === "function") {
      timer.unref();
    }
  }
}

export async function getUserMaintenancePayload(
  userId: number,
  selectedFilterDbId?: number | null,
) {
  startMaintenanceScheduler();

  const linkedRows = await db
    .select({ filter: filters })
    .from(accountFilters)
    .innerJoin(filters, eq(accountFilters.filterId, filters.id))
    .where(and(eq(accountFilters.userId, userId), eq(accountFilters.ownershipStatus, "active")))
    .orderBy(desc(filters.registeredAt));

  let userFilters = linkedRows.map((r) => r.filter);
  if (userFilters.length === 0) {
    userFilters = await db
      .select()
      .from(filters)
      .where(eq(filters.userId, userId))
      .orderBy(desc(filters.registeredAt));
  }

  const filterIds = userFilters.map((f) => f.id);
  for (const fId of filterIds) {
    await ensureFilterMaintenanceStatus(fId);
  }

  if (filterIds.length > 0) {
    await processScheduledMaintenanceReminders({ filterIds });
  }

  const [prefs, statusRows, activeReminderRows, filterEvents, chamberEvents, deliveries] =
    await Promise.all([
      ensureUserNotificationPreferences(userId),
      filterIds.length > 0
        ? db
            .select()
            .from(filterMaintenanceStatus)
            .where(inArray(filterMaintenanceStatus.filterId, filterIds))
        : Promise.resolve([]),
      filterIds.length > 0
        ? db
            .select()
            .from(cleaningReminders)
            .where(
              and(
                inArray(cleaningReminders.filterId, filterIds),
                ne(cleaningReminders.reminderStatus, "completed"),
              ),
            )
            .orderBy(desc(cleaningReminders.reminderCreatedAt))
        : Promise.resolve([]),
      filterIds.length > 0
        ? db
            .select()
            .from(filterCleaningEvents)
            .where(inArray(filterCleaningEvents.filterId, filterIds))
            .orderBy(desc(filterCleaningEvents.cleaningTimestamp), desc(filterCleaningEvents.id))
            .limit(80)
        : Promise.resolve([]),
      filterIds.length > 0
        ? db
            .select()
            .from(chamberCleaningEvents)
            .where(inArray(chamberCleaningEvents.filterId, filterIds))
            .orderBy(desc(chamberCleaningEvents.cleaningTimestamp), desc(chamberCleaningEvents.id))
            .limit(80)
        : Promise.resolve([]),
      db
        .select()
        .from(notificationDeliveries)
        .where(eq(notificationDeliveries.accountId, userId))
        .orderBy(desc(notificationDeliveries.createdAt), desc(notificationDeliveries.id))
        .limit(60),
    ]);

  const filterCodeMap = new Map(userFilters.map((f) => [f.id, f.filterId]));
  const statusMap = new Map(statusRows.map((s) => [s.filterId, s]));
  const activeReminderMap = new Map<number, typeof cleaningReminders.$inferSelect>();
  for (const r of activeReminderRows) {
    if (!activeReminderMap.has(r.filterId)) {
      activeReminderMap.set(r.filterId, r);
    }
  }

  const filterSummaries = userFilters.map((f) => {
    const st = statusMap.get(f.id)!;
    const rem = activeReminderMap.get(f.id) ?? null;
    const evaluation: MaintenanceEvaluation = evaluateMaintenanceState({
      totalFilterCleaningCycles: st.totalFilterCleaningCycles,
      cyclesSinceChamberCleaning: st.cyclesSinceChamberCleaning,
      chamberCleaningThreshold: st.chamberCleaningThreshold,
      maxSafeOperatingCapacity: st.maxSafeOperatingCapacity,
      thresholdCalibratedFromTesting: st.thresholdCalibratedFromTesting,
      activeReminder: rem,
      intervals: st.reminderIntervalsHours,
    });
    return {
      filterDbId: f.id,
      filterId: f.filterId,
      modelName: f.modelName,
      location: f.location,
      totalFilterCleaningCycles: st.totalFilterCleaningCycles,
      cyclesSinceChamberCleaning: st.cyclesSinceChamberCleaning,
      chamberCleaningThreshold: st.chamberCleaningThreshold,
      maxSafeOperatingCapacity: st.maxSafeOperatingCapacity,
      thresholdCalibratedFromTesting: st.thresholdCalibratedFromTesting,
      reminderIntervalsHours: normalizeEscalationIntervals(st.reminderIntervalsHours),
      lastChamberCleaning: st.lastChamberCleaning?.toISOString() ?? null,
      lastFilterCleaning: st.lastFilterCleaning?.toISOString() ?? null,
      maintenanceStatus: evaluation.maintenanceStatus,
      evaluation,
      collectionMonitoring: {
        accumulationCalibrated: Boolean(st.accumulationCalibrated),
        calibratedAccumulationRateGPerHour: st.calibratedAccumulationRateGPerHour ?? null,
        collectionReminderThresholdGrams: st.collectionReminderThresholdGrams ?? null,
        estimatedAccumulationGrams: null as number | null,
        estimationStatus: st.accumulationCalibrated
          ? "calibrated"
          : ("uncalibrated_disabled" as const),
        calibrationNote: st.accumulationCalibrated
          ? "Hardware accumulation rate calibrated."
          : "Microfibre accumulation estimation disabled — calibration rate & collection threshold not yet configured.",
      },
      activeReminder: rem
        ? {
            id: rem.id,
            reminderId: rem.reminderId,
            reminderCreatedAt: rem.reminderCreatedAt.toISOString(),
            lastSentAt: rem.lastSentAt?.toISOString() ?? null,
            nextReminderAt: rem.nextReminderAt?.toISOString() ?? null,
            postponedUntil: rem.postponedUntil?.toISOString() ?? null,
            reminderStage: rem.reminderStage,
            reminderStatus: rem.reminderStatus,
            channelsDelivered: rem.channelsDelivered,
          }
        : null,
    };
  });

  const resolvedSelectedFilterId =
    selectedFilterDbId && filterSummaries.some((f) => f.filterDbId === selectedFilterDbId)
      ? selectedFilterDbId
      : (filterSummaries[0]?.filterDbId ?? null);

  const selectedFilterSummary =
    filterSummaries.find((f) => f.filterDbId === resolvedSelectedFilterId) ?? null;

  const scopedFilterEvents = resolvedSelectedFilterId
    ? filterEvents.filter((e) => e.filterId === resolvedSelectedFilterId)
    : filterEvents;
  const scopedChamberEvents = resolvedSelectedFilterId
    ? chamberEvents.filter((e) => e.filterId === resolvedSelectedFilterId)
    : chamberEvents;
  const scopedDeliveries = resolvedSelectedFilterId
    ? deliveries.filter((d) => d.filterId === resolvedSelectedFilterId)
    : deliveries;

  const history = [
    ...scopedFilterEvents.map((e) => ({
      id: `cln-${e.id}`,
      recordCode: e.cleaningRecordId,
      filterDbId: e.filterId,
      filterCode: filterCodeMap.get(e.filterId) ?? `DEV-${e.filterId}`,
      category: "filter_cleaning" as const,
      eventLabel: "Filter cleaning",
      source: e.eventSource,
      status: e.cleaningStatus,
      timestamp: e.cleaningTimestamp.toISOString(),
      detail: e.notes || "Filter mesh cleaning recorded",
      reportedWeightGrams: null as number | null,
    })),
    ...scopedChamberEvents.map((c) => ({
      id: `chm-${c.id}`,
      recordCode: c.chamberRecordId,
      filterDbId: c.filterId,
      filterCode: filterCodeMap.get(c.filterId) ?? `DEV-${c.filterId}`,
      category: "chamber_cleaning" as const,
      eventLabel: "Chamber cleaning",
      source: "user_confirmation",
      status: c.confirmationStatus,
      timestamp: c.cleaningTimestamp.toISOString(),
      detail:
        c.notes ||
        `Collection chamber emptied (reset from ${c.cyclesResetFrom} filter cycle${c.cyclesResetFrom === 1 ? "" : "s"})`,
      reportedWeightGrams: c.reportedCollectedWeight ?? null,
    })),
    ...scopedDeliveries
      .filter(
        (d) => d.channel === "in_dashboard" && d.notificationType !== "chamber_cleaning_confirmed",
      )
      .map((d) => ({
        id: `not-${d.id}`,
        recordCode: `NTF-${String(d.id).padStart(4, "0")}`,
        filterDbId: d.filterId,
        filterCode: filterCodeMap.get(d.filterId) ?? `DEV-${d.filterId}`,
        category: "reminder" as const,
        eventLabel: d.title,
        source: `stage_${d.reminderStage}`,
        status: d.reminderStatus,
        timestamp: d.createdAt.toISOString(),
        detail: d.message,
        reportedWeightGrams: null as number | null,
      })),
  ].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));

  const totalFilterCleanings = selectedFilterSummary
    ? selectedFilterSummary.totalFilterCleaningCycles
    : filterSummaries.reduce((acc, f) => acc + f.totalFilterCleaningCycles, 0);
  const totalChamberCleanings = scopedChamberEvents.length;
  const latestCleaningDate = history.find((h) => h.category !== "reminder")?.timestamp ?? null;
  const pendingMaintenanceAlerts = filterSummaries.filter(
    (f) => f.maintenanceStatus !== "cleaning_completed",
  ).length;

  return {
    selectedFilterDbId: resolvedSelectedFilterId,
    filters: filterSummaries,
    filterCleaningEvents: scopedFilterEvents.map((e) => ({
      ...e,
      filterCode: filterCodeMap.get(e.filterId) ?? `DEV-${e.filterId}`,
      cleaningTimestamp: e.cleaningTimestamp.toISOString(),
      createdAt: e.createdAt.toISOString(),
    })),
    chamberCleaningEvents: scopedChamberEvents.map((c) => ({
      ...c,
      filterCode: filterCodeMap.get(c.filterId) ?? `DEV-${c.filterId}`,
      cleaningTimestamp: c.cleaningTimestamp.toISOString(),
      createdAt: c.createdAt.toISOString(),
    })),
    history,
    summary: {
      totalFilterCleanings,
      totalChamberCleanings,
      averageCyclesBetweenCleanings: computeAverageCyclesBetweenCleanings(
        totalFilterCleanings,
        totalChamberCleanings,
      ),
      latestCleaningDate,
      pendingMaintenanceAlerts,
    },
    notifications: deliveries
      .filter((d) => d.channel !== "email")
      .map((d) => ({
        ...d,
        filterCode: filterCodeMap.get(d.filterId) ?? `DEV-${d.filterId}`,
        notificationCategory: d.notificationCategory ?? "chamber_cleaning_reminder",
        isResolved: Boolean(
          d.resolvedAt || d.reminderStatus === "completed" || d.deliveryStatus === "resolved",
        ),
        nextReminderAt: d.nextReminderAt?.toISOString() ?? null,
        readAt: d.readAt?.toISOString() ?? null,
        resolvedAt: d.resolvedAt?.toISOString() ?? null,
        createdAt: d.createdAt.toISOString(),
      })),
    unreadCount: deliveries.filter(
      (d) =>
        d.channel === "in_dashboard" &&
        !d.readAt &&
        !d.resolvedAt &&
        d.deliveryStatus !== "resolved",
    ).length,
    preferences: {
      emailNotifications: false,
      pushNotifications: prefs.pushNotifications,
      inDashboardNotifications: prefs.inDashboardNotifications,
      reminderPreferences: prefs.reminderPreferences,
    },
  };
}

export async function getManufacturerMaintenanceSummary(organisationId: number) {
  startMaintenanceScheduler();

  const orgFilters = await db
    .select({
      id: filters.id,
      filterId: filters.filterId,
      factoryId: filters.factoryId,
      modelName: filters.modelName,
      location: filters.location,
      status: filters.status,
    })
    .from(filters)
    .where(eq(filters.organisationId, organisationId))
    .orderBy(desc(filters.registeredAt));

  const filterIds = orgFilters.map((f) => f.id);
  for (const fId of filterIds) {
    await ensureFilterMaintenanceStatus(fId);
  }
  if (filterIds.length > 0) {
    await processScheduledMaintenanceReminders({ filterIds });
  }

  const [statusRows, activeReminders, recentChambers] =
    filterIds.length > 0
      ? await Promise.all([
          db
            .select()
            .from(filterMaintenanceStatus)
            .where(inArray(filterMaintenanceStatus.filterId, filterIds)),
          db
            .select()
            .from(cleaningReminders)
            .where(
              and(
                inArray(cleaningReminders.filterId, filterIds),
                ne(cleaningReminders.reminderStatus, "completed"),
              ),
            ),
          db
            .select({
              id: chamberCleaningEvents.id,
              chamberRecordId: chamberCleaningEvents.chamberRecordId,
              filterId: chamberCleaningEvents.filterId,
              cleaningTimestamp: chamberCleaningEvents.cleaningTimestamp,
              chamberEmptiedConfirmed: chamberCleaningEvents.chamberEmptiedConfirmed,
              reportedCollectedWeight: chamberCleaningEvents.reportedCollectedWeight,
              confirmationStatus: chamberCleaningEvents.confirmationStatus,
              cyclesResetFrom: chamberCleaningEvents.cyclesResetFrom,
            })
            .from(chamberCleaningEvents)
            .where(inArray(chamberCleaningEvents.filterId, filterIds))
            .orderBy(desc(chamberCleaningEvents.cleaningTimestamp))
            .limit(40),
        ])
      : [[], [], []];

  const statusMap = new Map(statusRows.map((s) => [s.filterId, s]));
  const reminderMap = new Map(activeReminders.map((r) => [r.filterId, r]));
  const filterCodeMap = new Map(orgFilters.map((f) => [f.id, f.filterId]));

  const filterStatuses = orgFilters.map((f) => {
    const st = statusMap.get(f.id)!;
    const rem = reminderMap.get(f.id) ?? null;
    const evaluation = evaluateMaintenanceState({
      totalFilterCleaningCycles: st.totalFilterCleaningCycles,
      cyclesSinceChamberCleaning: st.cyclesSinceChamberCleaning,
      chamberCleaningThreshold: st.chamberCleaningThreshold,
      maxSafeOperatingCapacity: st.maxSafeOperatingCapacity,
      thresholdCalibratedFromTesting: st.thresholdCalibratedFromTesting,
      activeReminder: rem,
      intervals: st.reminderIntervalsHours,
    });
    return {
      filterDbId: f.id,
      filterId: f.filterId,
      factoryId: f.factoryId,
      modelName: f.modelName,
      location: f.location,
      totalFilterCleaningCycles: st.totalFilterCleaningCycles,
      cyclesSinceChamberCleaning: st.cyclesSinceChamberCleaning,
      chamberCleaningThreshold: st.chamberCleaningThreshold,
      maintenanceStatus: evaluation.maintenanceStatus as MaintenanceStatus,
      lastChamberCleaning: st.lastChamberCleaning?.toISOString() ?? null,
      lastFilterCleaning: st.lastFilterCleaning?.toISOString() ?? null,
      activeReminderStage: rem?.reminderStage ?? null,
      nextReminderAt: rem?.nextReminderAt?.toISOString() ?? null,
      safetyNotice: evaluation.safetyNotice,
    };
  });

  const filtersDueForChamberCleaning = filterStatuses.filter(
    (f) => f.maintenanceStatus !== "cleaning_completed",
  ).length;
  const filtersReminderPending = filterStatuses.filter(
    (f) => f.maintenanceStatus === "reminder_pending",
  ).length;
  const filtersOverdue = filterStatuses.filter(
    (f) => f.maintenanceStatus === "cleaning_overdue",
  ).length;
  const totalFilterCleanings = filterStatuses.reduce(
    (acc, f) => acc + f.totalFilterCleaningCycles,
    0,
  );
  const totalChamberCleanings = recentChambers.length;

  return {
    summary: {
      totalOrgFilters: orgFilters.length,
      filtersDueForChamberCleaning,
      filtersReminderPending,
      filtersOverdue,
      totalFilterCleanings,
      totalChamberCleanings,
      avgCyclesPerChamberCleaning: computeAverageCyclesBetweenCleanings(
        totalFilterCleanings,
        totalChamberCleanings,
      ),
    },
    filterStatuses,
    recentChamberCleanings: recentChambers.map((c) => ({
      ...c,
      filterCode: filterCodeMap.get(c.filterId) ?? `DEV-${c.filterId}`,
      cleaningTimestamp: c.cleaningTimestamp.toISOString(),
    })),
  };
}
