import { and, count, desc, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import {
  accountFilters,
  auditLogs,
  collectionBatches,
  factories,
  fibrePouches,
  filters,
  flowReadings,
  governmentEmployees,
  governmentOrganisations,
  labSamples,
  manufacturerEmployees,
  manufacturerOrganisations,
  recoveryRecords,
  serviceTickets,
  userSessions,
  users,
} from "@/db/schema";
import {
  formatBatchCode,
  formatDeviceCode,
  formatEmployeeCode,
  formatFactoryCode,
  formatGovEmployeeCode,
  formatGovernmentCode,
  formatOrganisationCode,
  formatPouchCode,
  generateClaimCode,
  generateDeviceKey,
  generateQrDeviceToken,
  generateSessionToken,
  getPermissionsForEmployeeRole,
  getPermissionsForGovRole,
  hashSecretToken,
} from "@/lib/security";

export async function createUserSession(userId: number, deviceLabel = "Web Browser") {
  const sessionToken = generateSessionToken();
  const dotIdx = sessionToken.indexOf(".");
  const raw = sessionToken.slice(0, dotIdx);
  const tokenHash = hashSecretToken(raw);
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7); // 7 days

  const [session] = await db
    .insert(userSessions)
    .values({
      userId,
      tokenHash,
      deviceLabel: deviceLabel.slice(0, 80) || "Web Browser",
      expiresAt,
      revoked: false,
    })
    .returning();

  return { sessionToken, session: session! };
}

export async function generateNextOrganisationCode(): Promise<string> {
  const orgCounts = await db.select({ total: count() }).from(manufacturerOrganisations);
  let seq = (orgCounts[0]?.total ?? 0) + 1;
  while (seq < 100000) {
    const code = formatOrganisationCode(seq);
    const existing = await db
      .select({ id: manufacturerOrganisations.id })
      .from(manufacturerOrganisations)
      .where(eq(manufacturerOrganisations.organisationCode, code))
      .limit(1);
    if (existing.length === 0) return code;
    seq += 1;
  }
  return formatOrganisationCode(Date.now() % 100000);
}

export async function generateNextEmployeeCode(): Promise<string> {
  const empCounts = await db.select({ total: count() }).from(manufacturerEmployees);
  let seq = (empCounts[0]?.total ?? 0) + 1;
  while (seq < 100000) {
    const code = formatEmployeeCode(seq);
    const existing = await db
      .select({ id: manufacturerEmployees.id })
      .from(manufacturerEmployees)
      .where(eq(manufacturerEmployees.employeeCode, code))
      .limit(1);
    if (existing.length === 0) return code;
    seq += 1;
  }
  return formatEmployeeCode(Date.now() % 100000);
}

export async function generateNextFactoryCode(): Promise<string> {
  const facCounts = await db.select({ total: count() }).from(factories);
  let seq = (facCounts[0]?.total ?? 0) + 1;
  while (seq < 100000) {
    const code = formatFactoryCode(seq);
    const existing = await db
      .select({ id: factories.id })
      .from(factories)
      .where(eq(factories.factoryCode, code))
      .limit(1);
    if (existing.length === 0) return code;
    seq += 1;
  }
  return formatFactoryCode(Date.now() % 100000);
}

export async function generateNextBatchCode(): Promise<string> {
  const batchCounts = await db.select({ total: count() }).from(collectionBatches);
  let seq = (batchCounts[0]?.total ?? 0) + 1;
  while (seq < 100000) {
    const code = formatBatchCode(seq);
    const existing = await db
      .select({ id: collectionBatches.id })
      .from(collectionBatches)
      .where(eq(collectionBatches.batchCode, code))
      .limit(1);
    if (existing.length === 0) return code;
    seq += 1;
  }
  return formatBatchCode(Date.now() % 100000);
}

export async function generateNextDeviceCode(preferredSeq?: number): Promise<string> {
  if (preferredSeq && preferredSeq > 0) {
    const preferred = formatDeviceCode(preferredSeq);
    const clash = await db
      .select({ id: filters.id })
      .from(filters)
      .where(eq(filters.filterId, preferred))
      .limit(1);
    if (clash.length === 0) return preferred;
  }
  const devCounts = await db.select({ total: count() }).from(filters);
  let seq = (devCounts[0]?.total ?? 0) + 1;
  while (seq < 100000) {
    const code = formatDeviceCode(seq);
    const clash = await db
      .select({ id: filters.id })
      .from(filters)
      .where(eq(filters.filterId, code))
      .limit(1);
    if (clash.length === 0) return code;
    seq += 1;
  }
  return formatDeviceCode(Date.now() % 100000);
}

export function extractAccountSequence(accountCode: string | null | undefined): number | undefined {
  if (!accountCode) return undefined;
  const match = /(\d+)$/.exec(accountCode.trim());
  if (!match) return undefined;
  const parsed = Number.parseInt(match[1]!, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export async function generateNextPouchCode(): Promise<string> {
  const pouchCounts = await db.select({ total: count() }).from(fibrePouches);
  let seq = (pouchCounts[0]?.total ?? 0) + 1;
  while (seq < 100000) {
    const code = formatPouchCode(seq);
    const clash = await db
      .select({ id: fibrePouches.id })
      .from(fibrePouches)
      .where(eq(fibrePouches.pouchCode, code))
      .limit(1);
    if (clash.length === 0) return code;
    seq += 1;
  }
  return formatPouchCode(Date.now() % 100000);
}

export function sanitizeFilterForClient(f: typeof filters.$inferSelect) {
  const { deviceKeyHash: _omit, ...rest } = f;
  void _omit;
  return rest;
}

export async function getUserLinkedFilters(userId: number) {
  const linked = await db
    .select({
      filter: filters,
      ownershipStatus: accountFilters.ownershipStatus,
      linkedAt: accountFilters.linkedAt,
    })
    .from(accountFilters)
    .innerJoin(filters, eq(accountFilters.filterId, filters.id))
    .where(and(eq(accountFilters.userId, userId), eq(accountFilters.ownershipStatus, "active")))
    .orderBy(desc(filters.registeredAt));

  if (linked.length > 0) {
    return linked.map((r) => ({
      ...sanitizeFilterForClient(r.filter),
      ownershipStatus: r.ownershipStatus,
    }));
  }

  // Fallback for legacy filters rows created before accountFilters table
  const legacy = await db
    .select()
    .from(filters)
    .where(eq(filters.userId, userId))
    .orderBy(desc(filters.registeredAt));

  for (const f of legacy) {
    await db
      .insert(accountFilters)
      .values({ userId, filterId: f.id, ownershipStatus: "active" })
      .onConflictDoNothing();
  }

  return legacy.map((f) => ({ ...sanitizeFilterForClient(f), ownershipStatus: "active" }));
}

export async function ensureUserPrimaryFilter(userId: number, accountCode: string | null) {
  const existing = await getUserLinkedFilters(userId);
  if (existing.length > 0) return existing;

  const preferredSeq = extractAccountSequence(accountCode);
  const filterId = await generateNextDeviceCode(preferredSeq);
  const qrCodeToken = generateQrDeviceToken();
  const deviceKey = generateDeviceKey();

  const [created] = await db
    .insert(filters)
    .values({
      userId,
      filterId,
      qrCodeToken,
      claimCode: null,
      deviceKeyHash: deviceKey.hash,
      deviceKeyLast4: deviceKey.last4,
      modelName: "MicroTrap Pro v2",
      location: "Primary Residential Unit",
      status: "active",
      installationStatus: "installed",
    })
    .returning();

  if (created) {
    await db
      .insert(accountFilters)
      .values({
        userId,
        filterId: created.id,
        ownershipStatus: "active",
      })
      .onConflictDoNothing();
    return [{ ...sanitizeFilterForClient(created), ownershipStatus: "active" }];
  }
  return [];
}

export async function claimFilterForUser(params: {
  userId: number;
  qrToken?: string | undefined;
  deviceId?: string | undefined;
  claimCode?: string | undefined;
  location?: string | undefined;
  modelName?: string | undefined;
}): Promise<
  | {
      ok: true;
      status: "linked" | "already_owned";
      filter: ReturnType<typeof sanitizeFilterForClient>;
    }
  | {
      ok: false;
      code: "NOT_FOUND" | "QR_REVOKED" | "OWNED_BY_OTHER" | "INVALID_CLAIM_CODE";
      message: string;
      filterId?: string;
    }
> {
  const cleanToken = params.qrToken?.trim();
  const cleanDeviceId = params.deviceId?.trim().toUpperCase();
  const cleanClaimCode = params.claimCode?.trim().toUpperCase();

  let foundFilter: typeof filters.$inferSelect | undefined;

  if (cleanToken) {
    const byToken = await db
      .select()
      .from(filters)
      .where(eq(filters.qrCodeToken, cleanToken))
      .limit(1);
    foundFilter = byToken[0];
  }
  if (!foundFilter && cleanClaimCode) {
    const byClaim = await db
      .select()
      .from(filters)
      .where(eq(filters.claimCode, cleanClaimCode))
      .limit(1);
    foundFilter = byClaim[0];
  }
  if (!foundFilter && cleanDeviceId) {
    const byDev = await db
      .select()
      .from(filters)
      .where(eq(filters.filterId, cleanDeviceId))
      .limit(1);
    foundFilter = byDev[0];
  }

  // If QR token was provided and doesn't match current token, check if deviceId exists (revoked QR!)
  if (cleanToken && foundFilter && foundFilter.qrCodeToken !== cleanToken) {
    return {
      ok: false,
      code: "QR_REVOKED",
      message:
        "This QR sticker token has been revoked after replacement. Scan the latest QR code on the unit.",
      filterId: foundFilter.filterId,
    };
  }
  if (foundFilter?.qrRevoked) {
    return {
      ok: false,
      code: "QR_REVOKED",
      message: "This QR identity has been revoked. Please request a replacement QR code.",
      filterId: foundFilter.filterId,
    };
  }

  // Provision a valid physical device code pattern (DEV-XXX or MT-PRO-XXX) if unclaimed & not yet in DB
  if (!foundFilter) {
    if (
      cleanDeviceId &&
      /^(DEV-\d{3,8}|MT-PRO-\d{3,8}|MT-IND-\d{3,8}|MT-\d{3,8})$/.test(cleanDeviceId)
    ) {
      const deviceKey = generateDeviceKey();
      const [inserted] = await db
        .insert(filters)
        .values({
          userId: params.userId,
          filterId: cleanDeviceId,
          qrCodeToken: cleanToken || generateQrDeviceToken(),
          claimCode: null,
          deviceKeyHash: deviceKey.hash,
          deviceKeyLast4: deviceKey.last4,
          modelName: params.modelName?.trim() || "MicroTrap Pro v2",
          location: params.location?.trim() || "Verified QR Installation",
          status: "active",
          installationStatus: "installed",
        })
        .returning();
      if (inserted) {
        await db
          .insert(accountFilters)
          .values({ userId: params.userId, filterId: inserted.id, ownershipStatus: "active" })
          .onConflictDoNothing();
        return { ok: true, status: "linked", filter: sanitizeFilterForClient(inserted) };
      }
    }
    return {
      ok: false,
      code: "NOT_FOUND",
      message: "No Micro Trap filter matched that QR code or one-time claim code.",
    };
  }

  // Check active ownership in accountFilters explicitly
  const activeOwners = await db
    .select()
    .from(accountFilters)
    .where(
      and(
        eq(accountFilters.filterId, foundFilter.id),
        eq(accountFilters.ownershipStatus, "active"),
      ),
    );

  const ownedByRequester =
    activeOwners.some((o) => o.userId === params.userId) ||
    (activeOwners.length === 0 && foundFilter.userId === params.userId);

  if (ownedByRequester) {
    await db
      .insert(accountFilters)
      .values({ userId: params.userId, filterId: foundFilter.id, ownershipStatus: "active" })
      .onConflictDoUpdate({
        target: [accountFilters.userId, accountFilters.filterId],
        set: { ownershipStatus: "active", linkedAt: new Date() },
      });
    return { ok: true, status: "already_owned", filter: sanitizeFilterForClient(foundFilter) };
  }

  const ownedByOther =
    activeOwners.some((o) => o.userId !== params.userId) ||
    (foundFilter.userId !== null && foundFilter.userId !== params.userId);

  if (ownedByOther) {
    return {
      ok: false,
      code: "OWNED_BY_OTHER",
      message:
        "This Micro Trap filter is already claimed by another account. Ask the previous owner to unpair it or submit an ownership check.",
      filterId: foundFilter.filterId,
    };
  }

  // Unclaimed / previously unpaired filter: validate one-time claimCode if the unit has one
  if (foundFilter.claimCode) {
    const matchesClaim = cleanClaimCode && cleanClaimCode === foundFilter.claimCode.toUpperCase();
    const matchesToken = cleanToken && cleanToken === foundFilter.qrCodeToken;
    if (cleanClaimCode && !matchesClaim) {
      return {
        ok: false,
        code: "INVALID_CLAIM_CODE",
        message: "The one-time claim code does not match this filter unit.",
        filterId: foundFilter.filterId,
      };
    }
    if (!matchesClaim && !matchesToken) {
      return {
        ok: false,
        code: "INVALID_CLAIM_CODE",
        message:
          "Enter the one-time claim code printed on this filter (e.g. MT-XXXX-XXXX) or scan its QR sticker.",
        filterId: foundFilter.filterId,
      };
    }
  }

  // Claim unit and invalidate the one-time claimCode
  const deviceKey = foundFilter.deviceKeyHash ? null : generateDeviceKey();
  const [updated] = await db
    .update(filters)
    .set({
      userId: params.userId,
      claimCode: null,
      unpairedAt: null,
      ...(deviceKey ? { deviceKeyHash: deviceKey.hash, deviceKeyLast4: deviceKey.last4 } : {}),
      ...(params.location?.trim() ? { location: params.location.trim() } : {}),
    })
    .where(eq(filters.id, foundFilter.id))
    .returning();

  await db
    .insert(accountFilters)
    .values({ userId: params.userId, filterId: foundFilter.id, ownershipStatus: "active" })
    .onConflictDoUpdate({
      target: [accountFilters.userId, accountFilters.filterId],
      set: { ownershipStatus: "active", linkedAt: new Date() },
    });

  return { ok: true, status: "linked", filter: sanitizeFilterForClient(updated ?? foundFilter) };
}

export async function unpairFilterForUser(params: {
  userId: number;
  filterDbId?: number | undefined;
  deviceId?: string | undefined;
}): Promise<
  | {
      ok: true;
      filterId: string;
      newClaimCode: string;
      filter: ReturnType<typeof sanitizeFilterForClient>;
    }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN"; message: string }
> {
  const cleanDev =
    typeof params.deviceId === "string" ? params.deviceId.trim().toUpperCase() : undefined;
  const rows = params.filterDbId
    ? await db.select().from(filters).where(eq(filters.id, params.filterDbId)).limit(1)
    : cleanDev
      ? await db.select().from(filters).where(eq(filters.filterId, cleanDev)).limit(1)
      : [];
  const target = rows[0];
  if (!target) {
    return { ok: false, code: "NOT_FOUND", message: "Filter not found." };
  }

  const [ownership] = await db
    .select()
    .from(accountFilters)
    .where(
      and(
        eq(accountFilters.filterId, target.id),
        eq(accountFilters.userId, params.userId),
        eq(accountFilters.ownershipStatus, "active"),
      ),
    )
    .limit(1);

  if (!ownership && target.userId !== params.userId) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Only the active owner of this filter can unpair it.",
    };
  }

  const newClaimCode = generateClaimCode();
  const now = new Date();

  await db
    .update(accountFilters)
    .set({ ownershipStatus: "revoked" })
    .where(and(eq(accountFilters.filterId, target.id), eq(accountFilters.userId, params.userId)));

  const [updated] = await db
    .update(filters)
    .set({
      userId: null,
      claimCode: newClaimCode,
      unpairedAt: now,
    })
    .where(eq(filters.id, target.id))
    .returning();

  return {
    ok: true,
    filterId: target.filterId,
    newClaimCode,
    filter: sanitizeFilterForClient(updated ?? target),
  };
}

export async function rotateFilterDeviceKey(params: {
  userId: number;
  filterDbId?: number | undefined;
  deviceId?: string | undefined;
}): Promise<
  | { ok: true; filterId: string; deviceKey: string; last4: string }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN"; message: string }
> {
  const cleanDev =
    typeof params.deviceId === "string" ? params.deviceId.trim().toUpperCase() : undefined;
  const rows = params.filterDbId
    ? await db.select().from(filters).where(eq(filters.id, params.filterDbId)).limit(1)
    : cleanDev
      ? await db.select().from(filters).where(eq(filters.filterId, cleanDev)).limit(1)
      : [];
  const target = rows[0];
  if (!target) {
    return { ok: false, code: "NOT_FOUND", message: "Filter not found." };
  }

  const [ownership] = await db
    .select()
    .from(accountFilters)
    .where(
      and(
        eq(accountFilters.filterId, target.id),
        eq(accountFilters.userId, params.userId),
        eq(accountFilters.ownershipStatus, "active"),
      ),
    )
    .limit(1);

  if (!ownership && target.userId !== params.userId) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Only the active owner can rotate the ESP32 device key.",
    };
  }

  const nextKey = generateDeviceKey();
  await db
    .update(filters)
    .set({
      deviceKeyHash: nextKey.hash,
      deviceKeyLast4: nextKey.last4,
    })
    .where(eq(filters.id, target.id));

  return {
    ok: true,
    filterId: target.filterId,
    deviceKey: nextKey.rawKey,
    last4: nextKey.last4,
  };
}

export async function getManufacturerMembershipForUser(userId: number) {
  const rows = await db
    .select({
      employee: manufacturerEmployees,
      organisation: manufacturerOrganisations,
    })
    .from(manufacturerEmployees)
    .innerJoin(
      manufacturerOrganisations,
      eq(manufacturerEmployees.organisationId, manufacturerOrganisations.id),
    )
    .where(
      and(eq(manufacturerEmployees.userId, userId), eq(manufacturerEmployees.status, "active")),
    )
    .limit(1);

  return rows[0] ?? null;
}

export async function getManufacturerDashboardPayload(organisationId: number) {
  const [orgRows, orgFactories, orgFilters, orgTickets, orgBatches, orgLabSamples, orgEmployees] =
    await Promise.all([
      db
        .select()
        .from(manufacturerOrganisations)
        .where(eq(manufacturerOrganisations.id, organisationId))
        .limit(1),
      db
        .select()
        .from(factories)
        .where(eq(factories.organisationId, organisationId))
        .orderBy(desc(factories.createdAt)),
      db
        .select({
          id: filters.id,
          filterId: filters.filterId,
          factoryId: filters.factoryId,
          modelName: filters.modelName,
          location: filters.location,
          status: filters.status,
          installationStatus: filters.installationStatus,
          lastMaintenanceAt: filters.lastMaintenanceAt,
          nextMaintenanceDueAt: filters.nextMaintenanceDueAt,
          registeredAt: filters.registeredAt,
        })
        .from(filters)
        .where(eq(filters.organisationId, organisationId))
        .orderBy(desc(filters.registeredAt)),
      db
        .select({
          id: serviceTickets.id,
          filterId: serviceTickets.filterId,
          factoryId: serviceTickets.factoryId,
          serviceType: serviceTickets.serviceType,
          issueType: serviceTickets.issueType,
          description: serviceTickets.description,
          status: serviceTickets.status,
          freeServiceEligible: serviceTickets.freeServiceEligible,
          assignedTechnician: serviceTickets.assignedTechnician,
          resolutionNotes: serviceTickets.resolutionNotes,
          createdAt: serviceTickets.createdAt,
        })
        .from(serviceTickets)
        .where(eq(serviceTickets.organisationId, organisationId))
        .orderBy(desc(serviceTickets.createdAt)),
      db
        .select()
        .from(collectionBatches)
        .where(eq(collectionBatches.organisationId, organisationId))
        .orderBy(desc(collectionBatches.collectedAt)),
      db
        .select()
        .from(labSamples)
        .where(eq(labSamples.organisationId, organisationId))
        .orderBy(desc(labSamples.sampledAt)),
      db
        .select({
          id: manufacturerEmployees.id,
          employeeCode: manufacturerEmployees.employeeCode,
          employeeRole: manufacturerEmployees.employeeRole,
          permissions: manufacturerEmployees.permissions,
          status: manufacturerEmployees.status,
          createdAt: manufacturerEmployees.createdAt,
          fullName: users.fullName,
          email: users.email,
          accountCode: users.accountCode,
        })
        .from(manufacturerEmployees)
        .innerJoin(users, eq(manufacturerEmployees.userId, users.id))
        .where(eq(manufacturerEmployees.organisationId, organisationId))
        .orderBy(desc(manufacturerEmployees.createdAt)),
    ]);

  const org = orgRows[0];
  if (!org) return null;

  const filterDbIds = orgFilters.map((f) => f.id);
  const orgReadings =
    filterDbIds.length > 0
      ? await db
          .select()
          .from(flowReadings)
          .where(inArray(flowReadings.filterId, filterDbIds))
          .orderBy(desc(flowReadings.recordedAt))
          .limit(200)
      : [];

  const totalRegistered = orgFilters.length;
  const activeFilters = orgFilters.filter((f) => f.status === "active").length;
  const avgLoad =
    orgReadings.length > 0
      ? Math.round(
          orgReadings.reduce((acc, r) => acc + (r.filterLoad ?? 0), 0) / orgReadings.length,
        )
      : 0;

  const totalMeasuredGrams = orgBatches.reduce((acc, b) => acc + (b.measuredWeightGrams ?? 0), 0);
  const totalEstimatedGrams = orgBatches.reduce((acc, b) => acc + (b.estimatedWeightGrams ?? 0), 0);

  const highLoadCount = orgReadings.filter((r) => (r.filterLoad ?? 0) >= 75).length;
  const insights = [
    {
      id: "ins-telemetry",
      title: "Organisation Fleet Sensor Summary",
      description:
        orgReadings.length > 0
          ? `Evaluated ${orgReadings.length} real sensor packet(s) across ${totalRegistered} unit(s) in ${orgFactories.length} factory site(s). Average filter load is ${avgLoad}%.`
          : `Monitoring ${totalRegistered} industrial unit(s) across ${orgFactories.length} factory site(s). Connect ESP32/ESP8266 units or log telemetry packets to populate live load metrics.`,
      severity: avgLoad > 70 ? "warning" : "info",
    },
    {
      id: "ins-recovery",
      title: "Verified Collection vs Sensor Estimation",
      description:
        orgBatches.length > 0
          ? `${orgBatches.length} recovery batch(es) logged: ${(totalMeasuredGrams / 1000).toFixed(3)} kg physically weighed, ${(totalEstimatedGrams / 1000).toFixed(3)} kg sensor-estimated.`
          : "No recovery batches logged yet. Record physical container weights in the Collection & Recovery Ledger after chamber pickup.",
      severity: "info",
    },
    ...(highLoadCount > 0
      ? [
          {
            id: "ins-maintenance",
            title: "High Filter Load Alert",
            description: `${highLoadCount} recent reading(s) exceeded 75% filter load. Schedule brush cleaning or replacement inspection.`,
            severity: "warning",
          },
        ]
      : []),
  ];

  const { getManufacturerMaintenanceSummary } = await import("@/lib/maintenance-server");
  const maintenance = await getManufacturerMaintenanceSummary(organisationId);

  return {
    organisation: org,
    stats: {
      totalRegistered,
      activeFilters,
      avgLoad,
      totalFactories: orgFactories.length,
      totalMeasuredWasteKg: Number((totalMeasuredGrams / 1000).toFixed(3)),
      totalEstimatedWasteKg: Number((totalEstimatedGrams / 1000).toFixed(3)),
      totalWasteCapturedKg: Number(
        ((totalMeasuredGrams > 0 ? totalMeasuredGrams : totalEstimatedGrams) / 1000).toFixed(3),
      ),
      serviceTicketsCount: orgTickets.filter((t) => t.status !== "Completed").length,
      labSamplesCount: orgLabSamples.length,
      collectionBatchesCount: orgBatches.length,
    },
    factories: orgFactories,
    filters: orgFilters,
    tickets: orgTickets,
    collectionBatches: orgBatches,
    labSamples: orgLabSamples,
    employees: orgEmployees,
    insights,
    maintenance,
  };
}

export async function linkEmployeeToOrganisation(params: {
  organisationId: number;
  userId: number;
  employeeRole: string;
  designation?: string | null;
}) {
  const employeeCode = await generateNextEmployeeCode();
  const permissions = getPermissionsForEmployeeRole(params.employeeRole);
  const [emp] = await db
    .insert(manufacturerEmployees)
    .values({
      employeeCode,
      organisationId: params.organisationId,
      userId: params.userId,
      employeeRole: params.employeeRole,
      designation: params.designation?.trim() || null,
      permissions,
      status: "active",
    })
    .returning();
  return emp!;
}

export async function generateNextGovOrganisationCode(): Promise<string> {
  const orgCounts = await db.select({ total: count() }).from(governmentOrganisations);
  let seq = (orgCounts[0]?.total ?? 0) + 1;
  while (seq < 100000) {
    const code = formatGovernmentCode(seq);
    const existing = await db
      .select({ id: governmentOrganisations.id })
      .from(governmentOrganisations)
      .where(eq(governmentOrganisations.organisationCode, code))
      .limit(1);
    if (existing.length === 0) return code;
    seq += 1;
  }
  return formatGovernmentCode(Date.now() % 100000);
}

export async function generateNextGovEmployeeCode(): Promise<string> {
  const empCounts = await db.select({ total: count() }).from(governmentEmployees);
  let seq = (empCounts[0]?.total ?? 0) + 1;
  while (seq < 100000) {
    const code = formatGovEmployeeCode(seq);
    const existing = await db
      .select({ id: governmentEmployees.id })
      .from(governmentEmployees)
      .where(eq(governmentEmployees.employeeCode, code))
      .limit(1);
    if (existing.length === 0) return code;
    seq += 1;
  }
  return formatGovEmployeeCode(Date.now() % 100000);
}

export async function linkOfficerToGovOrganisation(params: {
  organisationId: number;
  userId: number;
  officerRole: string;
  designation?: string | null;
}) {
  const employeeCode = await generateNextGovEmployeeCode();
  const permissions = getPermissionsForGovRole(params.officerRole);
  const [officer] = await db
    .insert(governmentEmployees)
    .values({
      employeeCode,
      organisationId: params.organisationId,
      userId: params.userId,
      officerRole: params.officerRole,
      designation: params.designation?.trim() || null,
      permissions,
      status: "active",
    })
    .returning();
  return officer!;
}

export async function getGovernmentMembershipForUser(userId: number) {
  const rows = await db
    .select({
      officer: governmentEmployees,
      organisation: governmentOrganisations,
    })
    .from(governmentEmployees)
    .innerJoin(
      governmentOrganisations,
      eq(governmentEmployees.organisationId, governmentOrganisations.id),
    )
    .where(and(eq(governmentEmployees.userId, userId), eq(governmentEmployees.status, "active")))
    .limit(1);

  return rows[0] ?? null;
}

export async function recordAuditLog(params: {
  userId?: number | null;
  actorRole: string;
  organisationCode?: string | null;
  action: string;
  resource: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    await db.insert(auditLogs).values({
      userId: params.userId ?? null,
      actorRole: params.actorRole,
      organisationCode: params.organisationCode ?? null,
      action: params.action,
      resource: params.resource,
      metadata: params.metadata ?? null,
    });
  } catch {
    // Non-blocking audit insert fallback
  }
}

export async function getGovernmentDashboardPayload(organisationId: number) {
  const [
    orgRows,
    officers,
    allFilters,
    allRecovery,
    allPouches,
    sharedBatches,
    optedInOrgs,
    pendingOrgs,
    recentAudits,
  ] = await Promise.all([
    db
      .select()
      .from(governmentOrganisations)
      .where(eq(governmentOrganisations.id, organisationId))
      .limit(1),
    db
      .select({
        id: governmentEmployees.id,
        employeeCode: governmentEmployees.employeeCode,
        officerRole: governmentEmployees.officerRole,
        designation: governmentEmployees.designation,
        permissions: governmentEmployees.permissions,
        status: governmentEmployees.status,
        createdAt: governmentEmployees.createdAt,
        fullName: users.fullName,
        email: users.email,
        accountCode: users.accountCode,
      })
      .from(governmentEmployees)
      .innerJoin(users, eq(governmentEmployees.userId, users.id))
      .where(eq(governmentEmployees.organisationId, organisationId))
      .orderBy(desc(governmentEmployees.createdAt)),
    db
      .select({
        id: filters.id,
        location: filters.location,
        status: filters.status,
        organisationId: filters.organisationId,
      })
      .from(filters),
    db
      .select({
        weightGrams: recoveryRecords.weightGrams,
        status: recoveryRecords.status,
        updatedAt: recoveryRecords.updatedAt,
        filterId: recoveryRecords.filterId,
      })
      .from(recoveryRecords),
    db
      .select({
        userWeightGrams: fibrePouches.userWeightGrams,
        partnerWeightGrams: fibrePouches.partnerWeightGrams,
        traceStage: fibrePouches.traceStage,
        collectionPoint: fibrePouches.collectionPoint,
        createdAt: fibrePouches.createdAt,
      })
      .from(fibrePouches),
    db
      .select({
        measuredWeightGrams: collectionBatches.measuredWeightGrams,
        estimatedWeightGrams: collectionBatches.estimatedWeightGrams,
        collectedAt: collectionBatches.collectedAt,
        organisationId: collectionBatches.organisationId,
        companyName: manufacturerOrganisations.companyName,
        organisationCode: manufacturerOrganisations.organisationCode,
      })
      .from(collectionBatches)
      .innerJoin(
        manufacturerOrganisations,
        eq(collectionBatches.organisationId, manufacturerOrganisations.id),
      )
      .where(eq(manufacturerOrganisations.shareAggregatedWithGov, true)),
    db
      .select({
        id: manufacturerOrganisations.id,
        organisationCode: manufacturerOrganisations.organisationCode,
        companyName: manufacturerOrganisations.companyName,
        industryCategory: manufacturerOrganisations.industryCategory,
        verificationStatus: manufacturerOrganisations.verificationStatus,
      })
      .from(manufacturerOrganisations)
      .where(eq(manufacturerOrganisations.shareAggregatedWithGov, true)),
    db
      .select({
        id: manufacturerOrganisations.id,
        organisationCode: manufacturerOrganisations.organisationCode,
        companyName: manufacturerOrganisations.companyName,
        industryCategory: manufacturerOrganisations.industryCategory,
        verificationStatus: manufacturerOrganisations.verificationStatus,
        createdAt: manufacturerOrganisations.createdAt,
      })
      .from(manufacturerOrganisations)
      .where(eq(manufacturerOrganisations.verificationStatus, "pending_verification"))
      .orderBy(desc(manufacturerOrganisations.createdAt))
      .limit(20),
    db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(25),
  ]);

  const org = orgRows[0];
  if (!org) return null;

  const recoveryGrams = allRecovery.reduce((acc, r) => acc + r.weightGrams, 0);
  const verifiedPouchGrams = allPouches.reduce(
    (acc, p) => acc + (p.partnerWeightGrams ?? p.userWeightGrams ?? 0),
    0,
  );
  const batchGrams = sharedBatches.reduce(
    (acc, b) => acc + (b.measuredWeightGrams ?? b.estimatedWeightGrams ?? 0),
    0,
  );
  const totalWeightKg = Number(
    ((recoveryGrams + verifiedPouchGrams + batchGrams) / 1000).toFixed(3),
  );

  // Build non-PII regional breakdown
  const filterById = new Map(allFilters.map((f) => [f.id, f]));
  const regionMap = new Map<string, { installations: number; collectionGrams: number }>();
  for (const f of allFilters) {
    const loc = f.location || "Unspecified Municipal Zone";
    const entry = regionMap.get(loc) ?? { installations: 0, collectionGrams: 0 };
    entry.installations += 1;
    regionMap.set(loc, entry);
  }
  for (const r of allRecovery) {
    const loc = (r.filterId ? filterById.get(r.filterId)?.location : null) || "Residential Program";
    const entry = regionMap.get(loc) ?? { installations: 0, collectionGrams: 0 };
    entry.collectionGrams += r.weightGrams;
    regionMap.set(loc, entry);
  }
  for (const p of allPouches) {
    const loc = p.collectionPoint || "Collection Partner Drop-Off";
    const entry = regionMap.get(loc) ?? { installations: 0, collectionGrams: 0 };
    entry.collectionGrams += p.partnerWeightGrams ?? p.userWeightGrams ?? 0;
    regionMap.set(loc, entry);
  }

  const regions = Array.from(regionMap.entries())
    .map(([region, info]) => ({
      region,
      installations: info.installations,
      collectionKg: Number((info.collectionGrams / 1000).toFixed(3)),
      status: info.installations > 0 ? "Active" : "Collection Hub",
    }))
    .sort((a, b) => b.collectionKg - a.collectionKg || b.installations - a.installations);

  // Build real monthly trends from timestamps (never fabricated)
  const monthMap = new Map<string, { grams: number; count: number }>();
  for (const r of allRecovery) {
    const key = r.updatedAt.toISOString().slice(0, 7);
    const cur = monthMap.get(key) ?? { grams: 0, count: 0 };
    cur.grams += r.weightGrams;
    cur.count += 1;
    monthMap.set(key, cur);
  }
  for (const b of sharedBatches) {
    const key = b.collectedAt.toISOString().slice(0, 7);
    const cur = monthMap.get(key) ?? { grams: 0, count: 0 };
    cur.grams += b.measuredWeightGrams ?? b.estimatedWeightGrams ?? 0;
    cur.count += 1;
    monthMap.set(key, cur);
  }
  const monthlyTrends = Array.from(monthMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, v]) => ({
      month,
      collectionKg: Number((v.grams / 1000).toFixed(3)),
      filtersActive: allFilters.filter((f) => f.status === "active").length,
      batchesCount: v.count,
    }));

  const optedInManufacturers = optedInOrgs.map((m) => {
    const orgBatches = sharedBatches.filter((b) => b.organisationId === m.id);
    const kg = Number(
      (
        orgBatches.reduce(
          (acc, b) => acc + (b.measuredWeightGrams ?? b.estimatedWeightGrams ?? 0),
          0,
        ) / 1000
      ).toFixed(3),
    );
    return {
      organisationCode: m.organisationCode,
      companyName: m.companyName,
      industryCategory: m.industryCategory,
      verificationStatus: m.verificationStatus,
      sharedBatches: orgBatches.length,
      sharedCollectionKg: kg,
    };
  });

  return {
    organisation: org,
    officers,
    overview: {
      totalRegisteredInstallations: allFilters.length,
      activeInstallations: allFilters.filter((f) => f.status === "active").length,
      totalEstimatedCollectionKg: totalWeightKg,
      participatingMunicipalZones: Math.max(1, regionMap.size),
      estimatedMicrofibersCapturedCount: `${allRecovery.length + allPouches.length + sharedBatches.length} verified/shared batch(es)`,
      optedInManufacturersCount: optedInOrgs.length,
    },
    regions,
    monthlyTrends,
    optedInManufacturers,
    pendingManufacturerOrgs: pendingOrgs,
    auditLogs: recentAudits,
    disclaimer:
      "Data collected exclusively from verified MICRO TRAP filters and manufacturers who enabled authorised government sharing. Does not represent total municipal sewage pollution.",
  };
}

export async function revokeOtherUserSessions(userId: number, keepSessionId?: number) {
  if (keepSessionId) {
    await db
      .update(userSessions)
      .set({ revoked: true })
      .where(and(eq(userSessions.userId, userId), ne(userSessions.id, keepSessionId)));
  } else {
    await db.update(userSessions).set({ revoked: true }).where(eq(userSessions.userId, userId));
  }
}
