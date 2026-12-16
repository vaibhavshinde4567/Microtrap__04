// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { accountFilters, filters, flowReadings, notificationDeliveries, users } from "@/db/schema";
import {
  computeFlowRateDelta,
  deriveFilterHealthFromReadings,
  runScopedAiAnalysis,
} from "./ai-server";
import {
  confirmChamberCleaningEvent,
  createInAppNotification,
  ensureUserNotificationPreferences,
  getUserMaintenancePayload,
} from "./maintenance-server";
import { resolvePublicSupabaseConfig } from "./supabase-client";
import { getSupabasePublicConfig, isServiceRoleJwt } from "./supabase-sync";

function buildMockJwt(role: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ role, iss: "supabase" })).toString("base64url");
  return `${header}.${payload}.test_signature`;
}

describe("Supabase security & public configuration guards", () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
  });

  it("detects service_role JWTs and blocks them from public config", () => {
    const serviceJwt = buildMockJwt("service_role");
    const anonJwt = buildMockJwt("anon");

    expect(isServiceRoleJwt(serviceJwt)).toBe(true);
    expect(isServiceRoleJwt(anonJwt)).toBe(false);
    expect(isServiceRoleJwt("not-a-jwt")).toBe(false);

    process.env["SUPABASE_URL"] = "https://example.supabase.co";
    process.env["SUPABASE_SERVICE_ROLE_KEY"] = serviceJwt;
    process.env["SUPABASE_ANON_KEY"] = serviceJwt;

    const blocked = getSupabasePublicConfig();
    expect(blocked.configured).toBe(false);
    expect(blocked.anonKey).toBeNull();
    expect("serviceRoleKey" in blocked).toBe(false);

    process.env["SUPABASE_ANON_KEY"] = anonJwt;
    const allowed = getSupabasePublicConfig();
    expect(allowed.configured).toBe(true);
    expect(allowed.url).toBe("https://example.supabase.co");
    expect(allowed.anonKey).toBe(anonJwt);
  });

  it("rejects service_role tokens in browser config resolver", () => {
    const serviceJwt = buildMockJwt("service_role");
    const anonJwt = buildMockJwt("anon");

    expect(
      resolvePublicSupabaseConfig({ url: "https://example.supabase.co", anonKey: serviceJwt }),
    ).toEqual({
      configured: false,
      url: null,
      anonKey: null,
    });

    expect(
      resolvePublicSupabaseConfig({ url: "https://example.supabase.co", anonKey: anonJwt }),
    ).toEqual({
      configured: true,
      url: "https://example.supabase.co",
      anonKey: anonJwt,
    });
  });
});

describe("AI clogging & health computation honesty", () => {
  it("computes flow rate delta and derives filter health from real readings only", () => {
    expect(computeFlowRateDelta([])).toBeNull();
    expect(computeFlowRateDelta([{ flow: 10.5 }])).toBeNull();
    expect(computeFlowRateDelta([{ flow: 4.2 }, { flow: 11.2 }])).toBe(-7);

    expect(
      deriveFilterHealthFromReadings([{ flow: 2.0, filterLoad: 80, brushActive: false }]),
    ).toEqual({
      filterHealthStatus: "insufficient_data",
      cloggingCondition: "insufficient_data",
    });

    expect(
      deriveFilterHealthFromReadings([
        { flow: 2.1, filterLoad: 82, brushActive: false },
        { flow: 5.5, filterLoad: 54, brushActive: false },
        { flow: 11.4, filterLoad: 5, brushActive: false },
      ]),
    ).toEqual({
      filterHealthStatus: "clogged",
      cloggingCondition: "high_clogging_risk",
    });

    expect(
      deriveFilterHealthFromReadings([
        { flow: 6.4, filterLoad: 47, brushActive: false },
        { flow: 8.0, filterLoad: 33, brushActive: false },
        { flow: 11.4, filterLoad: 5, brushActive: false },
      ]),
    ).toEqual({
      filterHealthStatus: "attention_required",
      cloggingCondition: "moderate_buildup",
    });
  });

  it("keeps confidenceScore null and marks insufficient_data when readings/cleanings are missing", async () => {
    const [user] = await db
      .insert(users)
      .values({
        accountCode: "MT-U-901",
        email: "sync-ai-test@microtrap.test",
        name: "Sync Test User",
        passwordHash: "hash",
        role: "user",
        isEmailVerified: true,
      })
      .returning();

    const [filter] = await db
      .insert(filters)
      .values({
        filterId: "DEV-901",
        userId: user!.id,
        modelName: "MicroTrap v1",
      })
      .returning();

    const earlier = new Date("2026-12-16T08:00:00Z");
    const later = new Date("2026-12-16T08:05:00Z");
    await db.insert(flowReadings).values([
      {
        userId: user!.id,
        filterId: filter!.id,
        flow: 10.5,
        filterLoad: 12,
        state: "normal",
        recordedAt: earlier,
      },
      {
        userId: user!.id,
        filterId: filter!.id,
        flow: 8.0,
        filterLoad: 33,
        state: "normal",
        recordedAt: later,
      },
    ]);

    const analysis = await runScopedAiAnalysis({
      scope: "user",
      userId: user!.id,
      filterDbId: filter!.id,
    });

    expect(analysis.status).toBe("insufficient_data");
    expect(analysis.confidenceScore).toBeNull();
    expect(analysis.flowRateDelta).toBe(-2.5);
  });
});

describe("Inbound n8n webhook callback enforcement", () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    globalThis.__microtrapMockDbStore = undefined;
  });

  afterEach(() => {
    process.env = { ...origEnv };
  });

  it("rejects external messaging channels and persists in-app notifications + AI predictions", async () => {
    process.env["N8N_SHARED_SECRET"] = "test-n8n-secret-123";
    const { Route } = await import("@/routes/api/webhooks/n8n");
    const postHandler = (
      Route as unknown as {
        options: {
          server: { handlers: { POST: (ctx: { request: Request }) => Promise<Response> } };
        };
      }
    ).options.server.handlers.POST;

    const [user] = await db
      .insert(users)
      .values({
        accountCode: "MT-U-903",
        email: "n8n-sync@microtrap.test",
        name: "n8n Sync User",
        passwordHash: "hash",
        role: "user",
        isEmailVerified: true,
      })
      .returning();

    await db.insert(filters).values({
      filterId: "DEV-903",
      userId: user!.id,
      modelName: "MicroTrap v1",
    });

    // Reject email/whatsapp channel callbacks
    const badReq = new Request("http://localhost:3000/api/webhooks/n8n", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-n8n-shared-secret": "test-n8n-secret-123",
      },
      body: JSON.stringify({
        eventType: "in_app_notification",
        deviceId: "DEV-903",
        payload: { channel: "email", title: "Blocked Email" },
      }),
    });
    const badRes = await postHandler({ request: badReq });
    expect(badRes.status).toBe(400);

    // Accept AI clogging prediction callback
    const aiReq = new Request("http://localhost:3000/api/webhooks/n8n", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-n8n-shared-secret": "test-n8n-secret-123",
      },
      body: JSON.stringify({
        eventType: "ai_analysis_completed",
        deviceId: "DEV-903",
        payload: {
          filterHealthStatus: "attention_required",
          cloggingCondition: "moderate_buildup",
          flowRateDelta: -3.2,
          summary: "Flow rate dropped by 3.2 L/min over the last 3 cycles.",
        },
      }),
    });
    const aiRes = await postHandler({ request: aiReq });
    expect(aiRes.status).toBe(200);
    const aiJson = (await aiRes.json()) as { createdAiId: number | null };
    expect(aiJson.createdAiId).not.toBeNull();

    // Accept in-app notification callback
    const notifReq = new Request("http://localhost:3000/api/webhooks/n8n", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-n8n-shared-secret": "test-n8n-secret-123",
      },
      body: JSON.stringify({
        eventType: "cleaning_reminder",
        deviceId: "DEV-903",
        payload: {
          category: "chamber_cleaning_reminder",
          title: "Chamber Cleaning Reminder (DEV-903)",
          message: "Collection chamber has reached 5 cleaning cycles.",
        },
      }),
    });
    const notifRes = await postHandler({ request: notifReq });
    expect(notifRes.status).toBe(200);
    const notifJson = (await notifRes.json()) as { createdNotifId: number | null };
    expect(notifJson.createdNotifId).not.toBeNull();
  });
});

describe("In-app notifications & uncalibrated collection monitoring", () => {
  beforeEach(() => {
    globalThis.__microtrapMockDbStore = undefined;
  });

  it("enforces in-app notifications only, deduplicates open warnings, and resolves on chamber cleaning", async () => {
    const [user] = await db
      .insert(users)
      .values({
        accountCode: "MT-U-902",
        email: "sync-maint-test@microtrap.test",
        name: "Maintenance Sync User",
        passwordHash: "hash",
        role: "user",
        isEmailVerified: true,
      })
      .returning();

    const [filter] = await db
      .insert(filters)
      .values({
        filterId: "DEV-902",
        userId: user!.id,
        modelName: "MicroTrap v1",
      })
      .returning();

    await db.insert(accountFilters).values({
      userId: user!.id,
      filterId: filter!.id,
      ownershipStatus: "active",
    });

    const prefs = await ensureUserNotificationPreferences(user!.id);
    expect(prefs.emailNotifications).toBe(false);
    expect(prefs.inDashboardNotifications).toBe(true);

    const first = await createInAppNotification({
      accountId: user!.id,
      filterId: filter!.id,
      category: "filter_clogging_warning",
      notificationType: "filter_clogging_warning",
      title: "High clogging warning (DEV-902)",
      message: "Flow rate dropped below threshold.",
      deduplicateOpenType: true,
    });
    const duplicate = await createInAppNotification({
      accountId: user!.id,
      filterId: filter!.id,
      category: "filter_clogging_warning",
      notificationType: "filter_clogging_warning",
      title: "High clogging warning (DEV-902)",
      message: "Flow rate dropped below threshold.",
      deduplicateOpenType: true,
    });
    expect(duplicate?.id).toBe(first?.id);

    // Confirm no email channel notifications appear in maintenance payload
    await db.insert(notificationDeliveries).values({
      accountId: user!.id,
      filterId: filter!.id,
      notificationType: "legacy_email",
      channel: "email",
      title: "Legacy email",
      message: "Should be hidden",
      reminderStage: 1,
      reminderStatus: "pending",
      deliveryStatus: "skipped",
    });

    const beforeConfirm = await getUserMaintenancePayload(user!.id, filter!.id);
    expect(beforeConfirm.preferences.emailNotifications).toBe(false);
    expect(beforeConfirm.notifications.some((n) => n.channel === "email")).toBe(false);
    expect(beforeConfirm.notifications.some((n) => !n.isResolved)).toBe(true);
    expect(beforeConfirm.filters[0]?.collectionMonitoring).toEqual({
      accumulationCalibrated: false,
      calibratedAccumulationRateGPerHour: null,
      collectionReminderThresholdGrams: null,
      estimatedAccumulationGrams: null,
      estimationStatus: "uncalibrated_disabled",
      calibrationNote:
        "Microfibre accumulation estimation disabled — calibration rate & collection threshold not yet configured.",
    });

    await confirmChamberCleaningEvent({
      userId: user!.id,
      userEmail: user!.email,
      filterDbId: filter!.id,
      chamberEmptiedConfirmed: true,
      reportedCollectedWeight: 18.5,
      notes: "Emptied after verification test.",
    });

    const afterConfirm = await getUserMaintenancePayload(user!.id, filter!.id);
    const unresolved = afterConfirm.notifications.filter((n) => !n.isResolved);
    expect(unresolved).toHaveLength(0);
    expect(afterConfirm.chamberCleaningEvents[0]?.reportedCollectedWeight).toBe(18.5);
  });
});
