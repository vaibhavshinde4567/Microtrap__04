// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  computeAverageCyclesBetweenCleanings,
  DEFAULT_CHAMBER_THRESHOLD,
  DEFAULT_ESCALATION_INTERVALS,
  evaluateMaintenanceState,
  evaluateReminderEscalation,
  formatChamberRecordCode,
  formatCleaningRecordCode,
  formatReminderCode,
  MAINTENANCE_STATUS_PRESENTATION,
  normalizeEscalationIntervals,
  validatePhotoReference,
} from "./maintenance";

describe("MicroTrap filter & chamber maintenance logic", () => {
  it("tracks cleaning cycles below threshold as cleaning_completed (GREEN)", () => {
    const evalState = evaluateMaintenanceState({
      totalFilterCleaningCycles: 4,
      cyclesSinceChamberCleaning: 4,
      chamberCleaningThreshold: 5,
    });
    expect(evalState.isThresholdReached).toBe(false);
    expect(evalState.cyclesRemainingUntilThreshold).toBe(1);
    expect(evalState.maintenanceStatus).toBe("cleaning_completed");
    expect(MAINTENANCE_STATUS_PRESENTATION[evalState.maintenanceStatus].colorTone).toBe("green");
  });

  it("triggers chamber_cleaning_due (YELLOW) immediately when threshold is reached", () => {
    const evalState = evaluateMaintenanceState({
      totalFilterCleaningCycles: 5,
      cyclesSinceChamberCleaning: 5,
      chamberCleaningThreshold: 5,
    });
    expect(evalState.isThresholdReached).toBe(true);
    expect(evalState.cyclesRemainingUntilThreshold).toBe(0);
    expect(evalState.maintenanceStatus).toBe("chamber_cleaning_due");
    expect(MAINTENANCE_STATUS_PRESENTATION[evalState.maintenanceStatus].colorTone).toBe("yellow");
    // Does not claim safe indefinite operation when threshold reached without physical verification
    expect(evalState.safetyNotice.toLowerCase()).toContain("empty the chamber");
  });

  it("sets reminder_pending (ORANGE) when dismissed or postponed before 7-day overdue", () => {
    const now = Date.now();
    const evalState = evaluateMaintenanceState({
      totalFilterCleaningCycles: 6,
      cyclesSinceChamberCleaning: 6,
      chamberCleaningThreshold: 5,
      activeReminder: {
        reminderStage: 2,
        reminderStatus: "dismissed_pending",
        reminderCreatedAt: new Date(now - 26 * 3_600_000),
      },
      nowMs: now,
    });
    expect(evalState.maintenanceStatus).toBe("reminder_pending");
    expect(evalState.isOverdue).toBe(false);
    expect(MAINTENANCE_STATUS_PRESENTATION[evalState.maintenanceStatus].colorTone).toBe("orange");
  });

  it("escalates through 24h (Stage 2), 3d (Stage 3), and 7d Overdue (Stage 4 / RED)", () => {
    const created = new Date("2026-12-01T08:00:00Z");

    const s1 = evaluateReminderEscalation({
      filterCode: "DEV-001",
      cyclesSinceChamberCleaning: 5,
      chamberCleaningThreshold: 5,
      reminderCreatedAt: created,
      currentStage: 0,
      reminderStatus: "pending",
      now: new Date("2026-12-01T08:00:00Z"),
    });
    expect(s1.targetStage).toBe(1);
    expect(s1.shouldDispatch).toBe(true);

    // Within 24h -> no duplicate dispatch for stage 1
    const s1Dup = evaluateReminderEscalation({
      filterCode: "DEV-001",
      cyclesSinceChamberCleaning: 5,
      chamberCleaningThreshold: 5,
      reminderCreatedAt: created,
      currentStage: 1,
      reminderStatus: "pending",
      now: new Date("2026-12-01T20:00:00Z"),
    });
    expect(s1Dup.targetStage).toBe(1);
    expect(s1Dup.shouldDispatch).toBe(false);

    // At 25h -> Stage 2
    const s2 = evaluateReminderEscalation({
      filterCode: "DEV-001",
      cyclesSinceChamberCleaning: 5,
      chamberCleaningThreshold: 5,
      reminderCreatedAt: created,
      currentStage: 1,
      reminderStatus: "pending",
      now: new Date("2026-12-02T09:00:00Z"),
    });
    expect(s2.targetStage).toBe(2);
    expect(s2.shouldDispatch).toBe(true);

    // At 73h (3 days) -> Stage 3 critical
    const s3 = evaluateReminderEscalation({
      filterCode: "DEV-001",
      cyclesSinceChamberCleaning: 5,
      chamberCleaningThreshold: 5,
      reminderCreatedAt: created,
      currentStage: 2,
      reminderStatus: "pending",
      now: new Date("2026-12-04T09:00:00Z"),
    });
    expect(s3.targetStage).toBe(3);
    expect(s3.severity).toBe("critical");
    expect(s3.shouldDispatch).toBe(true);

    // At 170h (>7 days) -> Stage 4 Overdue even if postponed earlier
    const s4 = evaluateReminderEscalation({
      filterCode: "DEV-001",
      cyclesSinceChamberCleaning: 5,
      chamberCleaningThreshold: 5,
      reminderCreatedAt: created,
      postponedUntil: new Date("2026-12-10T00:00:00Z"),
      currentStage: 3,
      reminderStatus: "postponed",
      now: new Date("2026-12-08T10:00:00Z"),
    });
    expect(s4.targetStage).toBe(4);
    expect(s4.nextReminderStatus).toBe("overdue");
    expect(s4.shouldDispatch).toBe(true);

    const evalOverdue = evaluateMaintenanceState({
      totalFilterCleaningCycles: 5,
      cyclesSinceChamberCleaning: 5,
      chamberCleaningThreshold: 5,
      activeReminder: {
        reminderStage: 4,
        reminderStatus: "overdue",
        reminderCreatedAt: created,
      },
      nowMs: new Date("2026-12-08T10:00:00Z").getTime(),
    });
    expect(evalOverdue.maintenanceStatus).toBe("cleaning_overdue");
    expect(evalOverdue.isOverdue).toBe(true);
    expect(MAINTENANCE_STATUS_PRESENTATION[evalOverdue.maintenanceStatus].colorTone).toBe("red");
  });

  it("respects postponement window before 7-day overdue mark", () => {
    const created = new Date("2026-12-01T08:00:00Z");
    const postponeUntil = new Date("2026-12-03T08:00:00Z");
    const check = evaluateReminderEscalation({
      filterCode: "DEV-001",
      cyclesSinceChamberCleaning: 5,
      chamberCleaningThreshold: 5,
      reminderCreatedAt: created,
      postponedUntil: postponeUntil,
      currentStage: 1,
      reminderStatus: "postponed",
      now: new Date("2026-12-02T12:00:00Z"),
    });
    expect(check.targetStage).toBe(2);
    expect(check.shouldDispatch).toBe(false);
    expect(check.nextReminderStatus).toBe("postponed");
    expect(check.nextReminderAt?.toISOString()).toBe(postponeUntil.toISOString());
  });

  it("formats record IDs, averages, intervals, and safely validates photos", () => {
    expect(DEFAULT_CHAMBER_THRESHOLD).toBe(5);
    expect(DEFAULT_ESCALATION_INTERVALS.overdueHours).toBe(168);
    expect(formatCleaningRecordCode(7)).toBe("CLN-0007");
    expect(formatChamberRecordCode(12)).toBe("CHM-0012");
    expect(formatReminderCode(3)).toBe("REM-0003");
    expect(computeAverageCyclesBetweenCleanings(15, 3)).toBe(5);
    expect(computeAverageCyclesBetweenCleanings(4, 0)).toBeNull();

    const norm = normalizeEscalationIntervals({
      secondHours: 12,
      thirdHours: 48,
      overdueHours: 120,
    });
    expect(norm).toEqual({ firstHours: 0, secondHours: 12, thirdHours: 48, overdueHours: 120 });

    expect(validatePhotoReference("chamber-empty.jpg")).toBe("chamber-empty.jpg");
    expect(validatePhotoReference("data:image/png;base64,iVBORw0KGgo=")).toBe(
      "data:image/png;base64,iVBORw0KGgo=",
    );
    expect(() => validatePhotoReference("javascript:alert(1)")).toThrow();
    expect(() => validatePhotoReference("https://evil.example/img.png")).toThrow();
  });
});
