export type MaintenanceStatus =
  "cleaning_completed" | "chamber_cleaning_due" | "reminder_pending" | "cleaning_overdue";

export type ReminderStatus =
  "pending" | "postponed" | "dismissed_pending" | "overdue" | "completed";

export interface EscalationIntervalsConfig {
  firstHours: number;
  secondHours: number;
  thirdHours: number;
  overdueHours: number;
}

export const DEFAULT_CHAMBER_THRESHOLD = 5;

export const DEFAULT_ESCALATION_INTERVALS: EscalationIntervalsConfig = {
  firstHours: 0,
  secondHours: 24,
  thirdHours: 72,
  overdueHours: 168,
};

export interface MaintenanceStatusPresentation {
  label: string;
  colorTone: "green" | "yellow" | "orange" | "red";
  badgeClass: string;
  cardClass: string;
  textClass: string;
}

export const MAINTENANCE_STATUS_PRESENTATION: Record<
  MaintenanceStatus,
  MaintenanceStatusPresentation
> = {
  cleaning_completed: {
    label: "Cleaning completed",
    colorTone: "green",
    badgeClass: "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
    cardClass: "border-emerald-500/40",
    textClass: "text-emerald-600 dark:text-emerald-400",
  },
  chamber_cleaning_due: {
    label: "Chamber cleaning due",
    colorTone: "yellow",
    badgeClass: "border-amber-400/50 bg-amber-400/15 text-amber-800 dark:text-amber-300",
    cardClass: "border-amber-400/60",
    textClass: "text-amber-600 dark:text-amber-400",
  },
  reminder_pending: {
    label: "Reminder pending",
    colorTone: "orange",
    badgeClass: "border-orange-500/50 bg-orange-500/15 text-orange-800 dark:text-orange-300",
    cardClass: "border-orange-500/60",
    textClass: "text-orange-600 dark:text-orange-400",
  },
  cleaning_overdue: {
    label: "Cleaning overdue",
    colorTone: "red",
    badgeClass: "border-red-500/50 bg-red-500/15 text-red-700 dark:text-red-300",
    cardClass: "border-red-500/70",
    textClass: "text-red-600 dark:text-red-400",
  },
};

export function normalizeEscalationIntervals(
  raw?: Partial<EscalationIntervalsConfig> | null,
): EscalationIntervalsConfig {
  const firstHours = 0;
  const secondHours =
    typeof raw?.secondHours === "number" && Number.isFinite(raw.secondHours)
      ? Math.max(1, Math.min(168, Math.round(raw.secondHours)))
      : DEFAULT_ESCALATION_INTERVALS.secondHours;
  const thirdHours =
    typeof raw?.thirdHours === "number" && Number.isFinite(raw.thirdHours)
      ? Math.max(secondHours + 1, Math.min(336, Math.round(raw.thirdHours)))
      : Math.max(secondHours + 1, DEFAULT_ESCALATION_INTERVALS.thirdHours);
  const overdueHours =
    typeof raw?.overdueHours === "number" && Number.isFinite(raw.overdueHours)
      ? Math.max(thirdHours + 1, Math.min(720, Math.round(raw.overdueHours)))
      : Math.max(thirdHours + 1, DEFAULT_ESCALATION_INTERVALS.overdueHours);
  return { firstHours, secondHours, thirdHours, overdueHours };
}

export interface MaintenanceEvaluationInput {
  totalFilterCleaningCycles: number;
  cyclesSinceChamberCleaning: number;
  chamberCleaningThreshold: number;
  maxSafeOperatingCapacity?: number | null | undefined;
  thresholdCalibratedFromTesting?: boolean | undefined;
  activeReminder?: {
    reminderStage: number;
    reminderStatus: string;
    reminderCreatedAt: Date | string;
    postponedUntil?: Date | string | null;
  } | null;
  intervals?: EscalationIntervalsConfig | null | undefined;
  nowMs?: number | undefined;
}

export interface MaintenanceEvaluation {
  maintenanceStatus: MaintenanceStatus;
  cyclesRemainingUntilThreshold: number;
  isThresholdReached: boolean;
  isOverdue: boolean;
  nextCleaningRequirement: string;
  safetyNotice: string;
}

export function evaluateMaintenanceState(input: MaintenanceEvaluationInput): MaintenanceEvaluation {
  const nowMs = input.nowMs ?? Date.now();
  const threshold = Math.max(
    1,
    Math.round(input.chamberCleaningThreshold || DEFAULT_CHAMBER_THRESHOLD),
  );
  const sinceLast = Math.max(0, Math.round(input.cyclesSinceChamberCleaning));
  const intervals = normalizeEscalationIntervals(input.intervals);
  const isThresholdReached = sinceLast >= threshold;
  const remaining = Math.max(0, threshold - sinceLast);

  let isOverdue = false;
  let maintenanceStatus: MaintenanceStatus = "cleaning_completed";

  if (isThresholdReached) {
    if (input.activeReminder) {
      const createdMs =
        typeof input.activeReminder.reminderCreatedAt === "string"
          ? Date.parse(input.activeReminder.reminderCreatedAt)
          : input.activeReminder.reminderCreatedAt.getTime();
      const elapsedHours = Number.isFinite(createdMs)
        ? Math.max(0, (nowMs - createdMs) / 3_600_000)
        : 0;

      if (
        input.activeReminder.reminderStatus === "overdue" ||
        input.activeReminder.reminderStage >= 4 ||
        elapsedHours >= intervals.overdueHours
      ) {
        isOverdue = true;
        maintenanceStatus = "cleaning_overdue";
      } else if (
        input.activeReminder.reminderStatus === "postponed" ||
        input.activeReminder.reminderStatus === "dismissed_pending" ||
        input.activeReminder.reminderStage >= 2
      ) {
        maintenanceStatus = "reminder_pending";
      } else {
        maintenanceStatus = "chamber_cleaning_due";
      }
    } else {
      maintenanceStatus = "chamber_cleaning_due";
    }
  }

  const nextCleaningRequirement = isOverdue
    ? `Overdue: empty collection chamber immediately (${sinceLast}/${threshold} filter cycles recorded)`
    : isThresholdReached
      ? `Chamber cleaning required now (${sinceLast}/${threshold} filter cycles reached)`
      : remaining === 1
        ? `1 filter cleaning cycle remaining before chamber emptying`
        : `${remaining} filter cleaning cycles remaining before chamber emptying`;

  let safetyNotice: string;
  const maxSafe = input.maxSafeOperatingCapacity ?? null;
  if (maxSafe !== null && Number.isFinite(maxSafe) && sinceLast >= maxSafe) {
    safetyNotice = `Maximum tested safe capacity (${maxSafe} cycles) reached or exceeded. Empty the collection chamber before running additional washes to prevent overflow or back-pressure fault.`;
  } else if (isOverdue) {
    safetyNotice =
      "Collection chamber cleaning is overdue (7+ days unconfirmed). Continued operation without emptying risks chamber overflow and reduced microfiber capture.";
  } else if (isThresholdReached) {
    safetyNotice = input.thresholdCalibratedFromTesting
      ? `Threshold (${threshold} cycles) reached. Empty the chamber and submit confirmation.`
      : `Threshold (${threshold} cycles) reached. Physical overflow limit is not yet certified for extended operation beyond this threshold — empty the chamber now.`;
  } else if (!input.thresholdCalibratedFromTesting) {
    safetyNotice = `Current threshold is set to ${threshold} cycles. Final maximum safe chamber capacity should be confirmed via physical testing for this unit.`;
  } else {
    safetyNotice = `Operating within calibrated chamber capacity (${sinceLast}/${threshold} cycles used).`;
  }

  return {
    maintenanceStatus,
    cyclesRemainingUntilThreshold: remaining,
    isThresholdReached,
    isOverdue,
    nextCleaningRequirement,
    safetyNotice,
  };
}

export interface EscalationDecision {
  targetStage: 1 | 2 | 3 | 4;
  shouldDispatch: boolean;
  nextReminderStatus: ReminderStatus;
  nextReminderAt: Date | null;
  notificationTitle: string;
  notificationMessage: string;
  severity: "warning" | "critical";
}

export function evaluateReminderEscalation(params: {
  filterCode: string;
  cyclesSinceChamberCleaning: number;
  chamberCleaningThreshold: number;
  reminderCreatedAt: Date;
  postponedUntil?: Date | null | undefined;
  currentStage: number;
  reminderStatus: string;
  intervals?: EscalationIntervalsConfig | null | undefined;
  now?: Date | undefined;
}): EscalationDecision {
  const now = params.now ?? new Date();
  const nowMs = now.getTime();
  const createdMs = params.reminderCreatedAt.getTime();
  const intervals = normalizeEscalationIntervals(params.intervals);
  const elapsedHours = Math.max(0, (nowMs - createdMs) / 3_600_000);

  let targetStage: 1 | 2 | 3 | 4 = 1;
  if (elapsedHours >= intervals.overdueHours) {
    targetStage = 4;
  } else if (elapsedHours >= intervals.thirdHours) {
    targetStage = 3;
  } else if (elapsedHours >= intervals.secondHours) {
    targetStage = 2;
  }

  const postponedUntilMs = params.postponedUntil ? params.postponedUntil.getTime() : null;
  const isPostponeActive = postponedUntilMs !== null && nowMs < postponedUntilMs;

  // Stage 4 (7-day overdue) overrides postpone silently in status so overdue warning remains visible,
  // while scheduled reminder respect avoids continuous spam.
  const shouldDispatch =
    targetStage > params.currentStage && (!isPostponeActive || targetStage === 4);

  let nextReminderStatus: ReminderStatus =
    targetStage === 4
      ? "overdue"
      : params.reminderStatus === "postponed" && isPostponeActive
        ? "postponed"
        : params.reminderStatus === "dismissed_pending"
          ? "dismissed_pending"
          : "pending";

  if (targetStage === 4) {
    nextReminderStatus = "overdue";
  }

  const computeStageTime = (hours: number) => new Date(createdMs + hours * 3_600_000);

  let nextReminderAt: Date | null = null;
  if (isPostponeActive && targetStage < 4) {
    nextReminderAt = params.postponedUntil!;
  } else if (targetStage === 1) {
    nextReminderAt = computeStageTime(intervals.secondHours);
  } else if (targetStage === 2) {
    nextReminderAt = computeStageTime(intervals.thirdHours);
  } else if (targetStage === 3) {
    nextReminderAt = computeStageTime(intervals.overdueHours);
  } else {
    // Once overdue, check/re-surface every 24h until confirmed without spamming continuously
    nextReminderAt = new Date(nowMs + 24 * 3_600_000);
  }

  const { filterCode, cyclesSinceChamberCleaning, chamberCleaningThreshold } = params;

  let notificationTitle = "MICROTRAP MAINTENANCE ALERT";
  let notificationMessage = `Your filter ${filterCode} has completed ${cyclesSinceChamberCleaning} of ${chamberCleaningThreshold} cleaning cycles. Your microfiber collection chamber now requires cleaning.`;
  let severity: "warning" | "critical" = "warning";

  if (targetStage === 2) {
    notificationTitle = `24-Hour Reminder: Empty ${filterCode} Chamber`;
    notificationMessage = `Collection chamber cleaning for ${filterCode} has been pending for 24+ hours (${cyclesSinceChamberCleaning} filter cleanings recorded). Please empty the chamber and submit confirmation.`;
  } else if (targetStage === 3) {
    notificationTitle = `Urgent 3-Day Maintenance Notice: ${filterCode}`;
    notificationMessage = `Prominent alert: ${filterCode} chamber cleaning remains unconfirmed after 3 days. Please empty the collection chamber to avoid overflow or back-pressure issues.`;
    severity = "critical";
  } else if (targetStage === 4) {
    notificationTitle = `Cleaning Overdue (7+ Days): ${filterCode}`;
    notificationMessage = `CLEANING OVERDUE: ${filterCode} collection chamber has remained unconfirmed for over 7 days. Empty the collection chamber and confirm immediately.`;
    severity = "critical";
  }

  return {
    targetStage,
    shouldDispatch,
    nextReminderStatus,
    nextReminderAt,
    notificationTitle,
    notificationMessage,
    severity,
  };
}

export function computeAverageCyclesBetweenCleanings(
  totalFilterCleanings: number,
  totalChamberCleanings: number,
): number | null {
  if (totalChamberCleanings <= 0) return null;
  return Number((totalFilterCleanings / totalChamberCleanings).toFixed(1));
}

export function formatCleaningRecordCode(seq: number): string {
  return `CLN-${String(Math.max(1, seq)).padStart(4, "0")}`;
}

export function formatChamberRecordCode(seq: number): string {
  return `CHM-${String(Math.max(1, seq)).padStart(4, "0")}`;
}

export function formatReminderCode(seq: number): string {
  return `REM-${String(Math.max(1, seq)).padStart(4, "0")}`;
}

const MAX_PHOTO_DATA_URL_LENGTH = 550_000; // ~400KB base64 image payload cap

export function validatePhotoReference(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_PHOTO_DATA_URL_LENGTH) {
    throw new Error("Uploaded photo exceeds maximum 400 KB limit. Please choose a smaller image.");
  }
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  // Allow clean filename / internal upload reference string only (no URL schemes or markup)
  if (
    trimmed.length <= 160 &&
    !/[<>:"'`]/.test(trimmed) &&
    !/^(javascript|data|vbscript|http|https|file):/i.test(trimmed)
  ) {
    return trimmed;
  }
  throw new Error(
    "Invalid photo format. Upload a PNG/JPEG/WebP image or enter a plain filename reference.",
  );
}
