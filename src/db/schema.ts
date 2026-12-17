import { relations } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  index,
  integer,
  json,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  uid: text("uid").notNull().unique(),
  email: text("email").notNull(),
  role: text("role").default("user").notNull(), // 'user' | 'manufacturer' | 'government'
  accountCode: text("account_code"), // Permanent ID e.g. MT-U-001 (generated once)
  fullName: text("full_name"),
  phone: text("phone"),
  address: text("address"),
  city: text("city"),
  state: text("state"),
  accountStatus: text("account_status").default("active").notNull(), // 'active' | 'pending_verification' | 'suspended'
  passwordHash: text("password_hash"),
  emailVerified: boolean("email_verified").default(false).notNull(),
  verificationCodeHash: text("verification_code_hash"),
  verificationExpiresAt: timestamp("verification_expires_at"),
  recoveryCodeHash: text("recovery_code_hash"),
  otpHash: text("otp_hash"),
  otpExpiresAt: timestamp("otp_expires_at"),
  otpAttempts: integer("otp_attempts").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const userSessions = pgTable("user_sessions", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id)
    .notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  deviceLabel: text("device_label").default("Web Session").notNull(),
  revoked: boolean("revoked").default(false).notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
});

export const manufacturerOrganisations = pgTable("manufacturer_organisations", {
  id: serial("id").primaryKey(),
  organisationCode: text("organisation_code").notNull().unique(), // e.g. MT-MFG-001
  companyName: text("company_name").notNull(),
  industryCategory: text("industry_category").notNull(),
  businessEmail: text("business_email").notNull().unique(),
  contactPerson: text("contact_person").notNull(),
  designation: text("designation"),
  workEmail: text("work_email"),
  phone: text("phone").notNull(),
  companyAddress: text("company_address").notNull(),
  registrationDocRef: text("registration_doc_ref").notNull(),
  factorySummary: text("factory_summary"),
  verificationStatus: text("verification_status").default("pending_verification").notNull(), // 'pending_verification' | 'verified' | 'suspended'
  verificationNotes: text("verification_notes"),
  agreementType: text("agreement_type").default("Free Pilot Programme").notNull(),
  agreementTerms: text("agreement_terms")
    .default(
      "Pilot installation and real-time monitoring covered under MicroTrap industrial waste recovery agreement. Collected microfibres are weighed and transported to verified treatment facilities.",
    )
    .notNull(),
  serviceCoverage: text("service_coverage")
    .default("Inline monitoring, scheduled brush maintenance & verified waste pickup")
    .notNull(),
  contractPeriod: text("contract_period").default("12 Months Pilot").notNull(),
  shareAggregatedWithGov: boolean("share_aggregated_with_gov").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const manufacturerEmployees = pgTable(
  "manufacturer_employees",
  {
    id: serial("id").primaryKey(),
    employeeCode: text("employee_code").notNull().unique(), // e.g. EMP-001
    organisationId: integer("organisation_id")
      .references(() => manufacturerOrganisations.id)
      .notNull(),
    userId: integer("user_id")
      .references(() => users.id)
      .notNull(),
    employeeRole: text("employee_role").default("org_admin").notNull(), // 'org_admin' | 'factory_manager' | 'maintenance_engineer' | 'collection_coordinator' | 'read_only_analyst'
    designation: text("designation"),
    permissions: json("permissions").$type<string[]>().default([]).notNull(),
    status: text("status").default("active").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [uniqueIndex("mfg_emp_org_user_idx").on(table.organisationId, table.userId)],
);

export const governmentOrganisations = pgTable("government_organisations", {
  id: serial("id").primaryKey(),
  organisationCode: text("organisation_code").notNull().unique(), // e.g. MT-GOV-001
  organisationName: text("organisation_name").notNull(),
  departmentName: text("department_name").notNull(),
  departmentCategory: text("department_category").notNull(), // Municipal Corporation | Sewage Treatment Board | Environmental Agency | Pollution Control Authority | Smart City / Urban Development Authority
  govEmail: text("gov_email").notNull().unique(),
  officeAddress: text("office_address").notNull(),
  stateCity: text("state_city").notNull(),
  officerName: text("officer_name").notNull(),
  officerDesignation: text("officer_designation").notNull(),
  officerEmail: text("officer_email").notNull(),
  officerPhone: text("officer_phone").notNull(),
  authorisationDocRef: text("authorisation_doc_ref").notNull(),
  verificationStatus: text("verification_status").default("pending_verification").notNull(), // 'pending_verification' | 'verified' | 'suspended'
  verificationNotes: text("verification_notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const governmentEmployees = pgTable(
  "government_employees",
  {
    id: serial("id").primaryKey(),
    employeeCode: text("employee_code").notNull().unique(), // e.g. GOV-EMP-001
    organisationId: integer("organisation_id")
      .references(() => governmentOrganisations.id)
      .notNull(),
    userId: integer("user_id")
      .references(() => users.id)
      .notNull(),
    officerRole: text("officer_role").default("gov_admin").notNull(), // 'gov_admin' | 'regional_inspector' | 'data_analyst' | 'policy_reviewer'
    designation: text("designation"),
    permissions: json("permissions").$type<string[]>().default([]).notNull(),
    status: text("status").default("active").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [uniqueIndex("gov_emp_org_user_idx").on(table.organisationId, table.userId)],
);

export const auditLogs = pgTable("audit_logs", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id),
  actorRole: text("actor_role").notNull(),
  organisationCode: text("organisation_code"),
  action: text("action").notNull(),
  resource: text("resource").notNull(),
  metadata: json("metadata").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const accountRecoveryLogs = pgTable("account_recovery_logs", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id)
    .notNull(),
  recoveryType: text("recovery_type").notNull(), // 'forgot_password' | 'lost_mobile' | 'lost_qr'
  status: text("status").default("completed").notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const factories = pgTable("factories", {
  id: serial("id").primaryKey(),
  factoryCode: text("factory_code").notNull().unique(), // e.g. FAC-001
  organisationId: integer("organisation_id")
    .references(() => manufacturerOrganisations.id)
    .notNull(),
  name: text("name").notNull(),
  address: text("address").notNull(),
  processType: text("process_type").notNull(),
  dischargePoints: integer("discharge_points").default(1).notNull(),
  operationalStatus: text("operational_status").default("active").notNull(), // 'active' | 'maintenance' | 'inactive'
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const filters = pgTable("filters", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id),
  factoryId: integer("factory_id").references(() => factories.id),
  organisationId: integer("organisation_id").references(() => manufacturerOrganisations.id),
  filterId: text("filter_id").notNull().unique(), // e.g. DEV-001 or MT-PRO-849102
  qrCodeToken: text("qr_code_token").notNull().unique(),
  claimCode: text("claim_code"), // one-time claim code (cleared once claimed, reissued on unpair)
  deviceKeyHash: text("device_key_hash"),
  deviceKeyLast4: text("device_key_last4"),
  qrRevoked: boolean("qr_revoked").default(false).notNull(),
  modelName: text("model_name").default("MicroTrap Pro v2").notNull(),
  sensorMode: text("sensor_mode").default("flow_only").notNull(), // 'flow_only' | 'multi_sensor'
  location: text("location").default("Residential Household").notNull(),
  status: text("status").default("active").notNull(),
  installationStatus: text("installation_status").default("installed").notNull(),
  lastSeenAt: timestamp("last_seen_at"),
  washCyclesCount: integer("wash_cycles_count").default(0).notNull(),
  unpairedAt: timestamp("unpaired_at"),
  lastMaintenanceAt: timestamp("last_maintenance_at"),
  nextMaintenanceDueAt: timestamp("next_maintenance_due_at"),
  registeredAt: timestamp("registered_at").defaultNow().notNull(),
});

export const accountFilters = pgTable(
  "account_filters",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id)
      .notNull(),
    filterId: integer("filter_id")
      .references(() => filters.id)
      .notNull(),
    ownershipStatus: text("ownership_status").default("active").notNull(), // 'active' | 'pending_transfer' | 'revoked'
    linkedAt: timestamp("linked_at").defaultNow().notNull(),
  },
  (table) => [uniqueIndex("account_filter_unique_idx").on(table.userId, table.filterId)],
);

export const flowReadings = pgTable("flow_readings", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id)
    .notNull(),
  filterId: integer("filter_id").references(() => filters.id),
  deviceId: text("device_id").default("esp32-01").notNull(),
  flow: doublePrecision("flow").notNull(),
  turbidity: doublePrecision("turbidity"),
  pressure: doublePrecision("pressure"),
  filterLoad: doublePrecision("filter_load"),
  collectionLevel: doublePrecision("collection_level"),
  brushActive: boolean("brush_active").default(false).notNull(),
  cleaningDone: boolean("cleaning_done"),
  state: text("state").default("NORMAL").notNull(),
  recordedAt: timestamp("recorded_at").defaultNow().notNull(),
});

export const cleaningRecords = pgTable("cleaning_records", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id)
    .notNull(),
  filterId: integer("filter_id").references(() => filters.id),
  chamberEmptied: boolean("chamber_emptied").default(true).notNull(),
  wasteWeightGrams: doublePrecision("waste_weight_grams").default(0).notNull(),
  notes: text("notes"),
  confirmedAt: timestamp("confirmed_at").defaultNow().notNull(),
});

export const recoveryRecords = pgTable("recovery_records", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id)
    .notNull(),
  filterId: integer("filter_id").references(() => filters.id),
  weightGrams: doublePrecision("weight_grams").notNull(),
  status: text("status").default("Collected").notNull(),
  partnerName: text("partner_name").default("AquaRecycle Hub Bengaluru").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const collectionBatches = pgTable("collection_batches", {
  id: serial("id").primaryKey(),
  batchCode: text("batch_code").notNull().unique(), // e.g. BATCH-001
  filterId: integer("filter_id").references(() => filters.id),
  factoryId: integer("factory_id").references(() => factories.id),
  organisationId: integer("organisation_id").references(() => manufacturerOrganisations.id),
  userId: integer("user_id").references(() => users.id),
  measuredWeightGrams: doublePrecision("measured_weight_grams"), // null unless physically weighed
  estimatedWeightGrams: doublePrecision("estimated_weight_grams"),
  collectionAgent: text("collection_agent").default("MicroTrap Recovery Team").notNull(),
  verificationStatus: text("verification_status").default("Pending Verification").notNull(),
  transportStatus: text("transport_status").default("Collected").notNull(),
  receivingFacility: text("receiving_facility").default("AquaRecycle Hub Bengaluru").notNull(),
  treatmentStatus: text("treatment_status").default("Awaiting Assessment").notNull(),
  containerQrToken: text("container_qr_token").notNull().unique(),
  collectedAt: timestamp("collected_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const labSamples = pgTable("lab_samples", {
  id: serial("id").primaryKey(),
  organisationId: integer("organisation_id")
    .references(() => manufacturerOrganisations.id)
    .notNull(),
  factoryId: integer("factory_id").references(() => factories.id),
  filterId: integer("filter_id").references(() => filters.id),
  particleCountPerLiter: doublePrecision("particle_count_per_liter").notNull(),
  particleDimensionsUm: text("particle_dimensions_um").notNull(),
  polymerType: text("polymer_type").notNull(),
  concentrationMgL: doublePrecision("concentration_mg_l").notNull(),
  beforeFiltrationMgL: doublePrecision("before_filtration_mg_l").notNull(),
  afterFiltrationMgL: doublePrecision("after_filtration_mg_l").notNull(),
  labReference: text("lab_reference").notNull(),
  sampledAt: timestamp("sampled_at").defaultNow().notNull(),
});

export const userRewards = pgTable("user_rewards", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id)
    .notNull()
    .unique(),
  points: integer("points").default(0).notNull(),
  maintenanceStreak: integer("maintenance_streak").default(0).notNull(),
  badges: json("badges").$type<string[]>().default(["Eco Pioneer"]).notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const serviceTickets = pgTable("service_tickets", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id)
    .notNull(),
  filterId: integer("filter_id").references(() => filters.id),
  organisationId: integer("organisation_id").references(() => manufacturerOrganisations.id),
  factoryId: integer("factory_id").references(() => factories.id),
  serviceType: text("service_type").default("Maintenance").notNull(),
  issueType: text("issue_type").notNull(),
  description: text("description").notNull(),
  status: text("status").default("Open").notNull(),
  freeServiceEligible: boolean("free_service_eligible").default(true).notNull(),
  assignedTechnician: text("assigned_technician"),
  resolutionNotes: text("resolution_notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const washSessions = pgTable("wash_sessions", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id)
    .notNull(),
  filterId: integer("filter_id")
    .references(() => filters.id)
    .notNull(),
  deviceId: text("device_id").notNull(),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  endedAt: timestamp("ended_at"),
  status: text("status").default("active").notNull(), // 'active' | 'completed'
  durationSec: integer("duration_sec").default(0).notNull(),
  avgFlow: doublePrecision("avg_flow").default(0).notNull(),
  minFlow: doublePrecision("min_flow").default(0).notNull(),
  avgTurbidity: doublePrecision("avg_turbidity").default(0).notNull(),
  maxPressure: doublePrecision("max_pressure").default(0).notNull(),
  startLoad: doublePrecision("start_load").default(0).notNull(),
  endLoad: doublePrecision("end_load").default(0).notNull(),
  loadDelta: doublePrecision("load_delta").default(0).notNull(),
  sampleCount: integer("sample_count").default(0).notNull(),
  fabricType: text("fabric_type"), // 'Cotton' | 'Polyester / Fleece' | 'Denim' | 'Mixed'
  cycleType: text("cycle_type"), // 'Quick' | 'Normal' | 'Heavy' | 'Delicate'
  waterTemp: text("water_temp"), // 'Cold' | 'Warm 40°C' | 'Hot 60°C'
  taggedAt: timestamp("tagged_at"),
});

export const filterAlerts = pgTable("filter_alerts", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id)
    .notNull(),
  filterId: integer("filter_id")
    .references(() => filters.id)
    .notNull(),
  alertType: text("alert_type").notNull(), // 'clean_soon' | 'clogged' | 'sudden_flow_drop' | 'sensor_fault' | 'device_offline'
  severity: text("severity").default("warning").notNull(), // 'warning' | 'critical'
  title: text("title").notNull(),
  message: text("message").notNull(),
  acknowledged: boolean("acknowledged").default(false).notNull(),
  resolved: boolean("resolved").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  resolvedAt: timestamp("resolved_at"),
});

export const fibrePouches = pgTable("fibre_pouches", {
  id: serial("id").primaryKey(),
  pouchCode: text("pouch_code").notNull().unique(), // e.g. POUCH-001
  pouchQrToken: text("pouch_qr_token").notNull().unique(),
  userId: integer("user_id")
    .references(() => users.id)
    .notNull(),
  filterId: integer("filter_id").references(() => filters.id),
  collectionPoint: text("collection_point").default("Koramangala Eco Drop-Off").notNull(),
  userWeightGrams: doublePrecision("user_weight_grams").notNull(), // User-entered dried weight
  partnerWeightGrams: doublePrecision("partner_weight_grams"), // Measured by collection partner scale
  partnerUserId: integer("partner_user_id").references(() => users.id),
  batchId: integer("batch_id").references(() => collectionBatches.id),
  traceStage: text("trace_stage").default("collected").notNull(), // 'collected' | 'received' | 'batched' | 'tile_made'
  tileReference: text("tile_reference"),
  pointsAwarded: integer("points_awarded").default(0).notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  receivedAt: timestamp("received_at"),
  batchedAt: timestamp("batched_at"),
  tileMadeAt: timestamp("tile_made_at"),
});

export const filterCleaningEvents = pgTable(
  "filter_cleaning_events",
  {
    id: serial("id").primaryKey(),
    cleaningRecordId: text("cleaning_record_id").notNull().unique(), // e.g. CLN-0001
    accountId: integer("account_id")
      .references(() => users.id)
      .notNull(),
    filterId: integer("filter_id")
      .references(() => filters.id)
      .notNull(),
    cleaningTimestamp: timestamp("cleaning_timestamp").defaultNow().notNull(),
    eventSource: text("event_source").default("user_manual_confirmation").notNull(),
    cleaningStatus: text("cleaning_status").default("completed").notNull(),
    idempotencyKey: text("idempotency_key").unique(),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("fce_account_idx").on(table.accountId),
    index("fce_filter_ts_idx").on(table.filterId, table.cleaningTimestamp),
  ],
);

export const chamberCleaningEvents = pgTable(
  "chamber_cleaning_events",
  {
    id: serial("id").primaryKey(),
    chamberRecordId: text("chamber_record_id").notNull().unique(), // e.g. CHM-0001
    accountId: integer("account_id")
      .references(() => users.id)
      .notNull(),
    filterId: integer("filter_id")
      .references(() => filters.id)
      .notNull(),
    cleaningTimestamp: timestamp("cleaning_timestamp").defaultNow().notNull(),
    chamberEmptiedConfirmed: boolean("chamber_emptied_confirmed").default(true).notNull(),
    reportedCollectedWeight: doublePrecision("reported_collected_weight"), // Optional user self-reported grams
    photoReference: text("photo_reference"),
    emptiedChamberPhotoRef: text("emptied_chamber_photo_ref"),
    confirmationStatus: text("confirmation_status").default("confirmed").notNull(),
    cyclesResetFrom: integer("cycles_reset_from").default(0).notNull(),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("cce_account_idx").on(table.accountId),
    index("cce_filter_ts_idx").on(table.filterId, table.cleaningTimestamp),
  ],
);

export const filterMaintenanceStatus = pgTable("filter_maintenance_status", {
  id: serial("id").primaryKey(),
  filterId: integer("filter_id")
    .references(() => filters.id)
    .notNull()
    .unique(),
  totalFilterCleaningCycles: integer("total_filter_cleaning_cycles").default(0).notNull(),
  cyclesSinceChamberCleaning: integer("cycles_since_chamber_cleaning").default(0).notNull(),
  chamberCleaningThreshold: integer("chamber_cleaning_threshold").default(5).notNull(),
  maxSafeOperatingCapacity: integer("max_safe_operating_capacity"),
  thresholdCalibratedFromTesting: boolean("threshold_calibrated_from_testing")
    .default(false)
    .notNull(),
  accumulationCalibrated: boolean("accumulation_calibrated").default(false).notNull(),
  calibratedAccumulationRateGPerHour: doublePrecision("calibrated_accumulation_rate_g_per_hour"),
  collectionReminderThresholdGrams: doublePrecision("collection_reminder_threshold_grams"),
  reminderIntervalsHours: json("reminder_intervals_hours")
    .$type<{
      firstHours: number;
      secondHours: number;
      thirdHours: number;
      overdueHours: number;
    }>()
    .default({ firstHours: 0, secondHours: 24, thirdHours: 72, overdueHours: 168 })
    .notNull(),
  lastChamberCleaning: timestamp("last_chamber_cleaning"),
  lastFilterCleaning: timestamp("last_filter_cleaning"),
  maintenanceStatus: text("maintenance_status").default("cleaning_completed").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const cleaningReminders = pgTable(
  "cleaning_reminders",
  {
    id: serial("id").primaryKey(),
    reminderId: text("reminder_id").notNull().unique(), // e.g. REM-0001
    accountId: integer("account_id")
      .references(() => users.id)
      .notNull(),
    filterId: integer("filter_id")
      .references(() => filters.id)
      .notNull(),
    thresholdCycleStart: integer("threshold_cycle_start").notNull(), // Chamber epoch index preventing duplicate reminders per cycle
    reminderCreatedAt: timestamp("reminder_created_at").defaultNow().notNull(),
    lastSentAt: timestamp("last_sent_at"),
    nextReminderAt: timestamp("next_reminder_at"),
    postponedUntil: timestamp("postponed_until"),
    reminderStage: integer("reminder_stage").default(1).notNull(),
    reminderStatus: text("reminder_status").default("pending").notNull(),
    channelsDelivered: json("channels_delivered").$type<string[]>().default([]).notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("cr_filter_epoch_unique_idx").on(table.filterId, table.thresholdCycleStart),
    index("cr_account_status_idx").on(table.accountId, table.reminderStatus),
  ],
);

export const notificationPreferences = pgTable("notification_preferences", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id")
    .references(() => users.id)
    .notNull()
    .unique(),
  emailNotifications: boolean("email_notifications").default(true).notNull(),
  pushNotifications: boolean("push_notifications").default(false).notNull(),
  inDashboardNotifications: boolean("in_dashboard_notifications").default(true).notNull(),
  pushSubscription: json("push_subscription").$type<Record<string, unknown> | null>(),
  reminderPreferences: json("reminder_preferences")
    .$type<{ defaultPostponeHours: number; quietHoursEnabled: boolean }>()
    .default({ defaultPostponeHours: 24, quietHoursEnabled: false })
    .notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const notificationDeliveries = pgTable(
  "notification_deliveries",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id")
      .references(() => users.id)
      .notNull(),
    filterId: integer("filter_id")
      .references(() => filters.id)
      .notNull(),
    reminderId: integer("reminder_id").references(() => cleaningReminders.id),
    notificationType: text("notification_type").notNull(),
    notificationCategory: text("notification_category")
      .default("chamber_cleaning_reminder")
      .notNull(), // 'filter_clogging_warning' | 'chamber_cleaning_reminder' | 'microfibre_collection_reminder'
    channel: text("channel").notNull(), // 'in_dashboard' | 'push'
    recipient: text("recipient"),
    title: text("title").notNull(),
    message: text("message").notNull(),
    reminderStage: integer("reminder_stage").default(1).notNull(),
    reminderStatus: text("reminder_status").default("sent").notNull(),
    deliveryStatus: text("delivery_status").default("delivered").notNull(),
    nextReminderAt: timestamp("next_reminder_at"),
    readAt: timestamp("read_at"),
    resolvedAt: timestamp("resolved_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("nd_account_created_idx").on(table.accountId, table.createdAt),
    index("nd_filter_created_idx").on(table.filterId, table.createdAt),
  ],
);

export const usersRelations = relations(users, ({ many, one }) => ({
  flowReadings: many(flowReadings),
  filters: many(filters),
  accountFilters: many(accountFilters),
  sessions: many(userSessions),
  cleaningRecords: many(cleaningRecords),
  filterCleaningEvents: many(filterCleaningEvents),
  chamberCleaningEvents: many(chamberCleaningEvents),
  cleaningReminders: many(cleaningReminders),
  notificationPreferences: one(notificationPreferences),
  notificationDeliveries: many(notificationDeliveries),
  recoveryRecords: many(recoveryRecords),
  serviceTickets: many(serviceTickets),
  employeeMemberships: many(manufacturerEmployees),
  governmentMemberships: many(governmentEmployees),
  recoveryLogs: many(accountRecoveryLogs),
}));

export const governmentOrganisationsRelations = relations(governmentOrganisations, ({ many }) => ({
  employees: many(governmentEmployees),
}));

export const governmentEmployeesRelations = relations(governmentEmployees, ({ one }) => ({
  organisation: one(governmentOrganisations, {
    fields: [governmentEmployees.organisationId],
    references: [governmentOrganisations.id],
  }),
  user: one(users, {
    fields: [governmentEmployees.userId],
    references: [users.id],
  }),
}));

export const manufacturerOrganisationsRelations = relations(
  manufacturerOrganisations,
  ({ many }) => ({
    employees: many(manufacturerEmployees),
    factories: many(factories),
    filters: many(filters),
    collectionBatches: many(collectionBatches),
    labSamples: many(labSamples),
    serviceTickets: many(serviceTickets),
  }),
);

export const manufacturerEmployeesRelations = relations(manufacturerEmployees, ({ one }) => ({
  organisation: one(manufacturerOrganisations, {
    fields: [manufacturerEmployees.organisationId],
    references: [manufacturerOrganisations.id],
  }),
  user: one(users, {
    fields: [manufacturerEmployees.userId],
    references: [users.id],
  }),
}));

export const factoriesRelations = relations(factories, ({ one, many }) => ({
  organisation: one(manufacturerOrganisations, {
    fields: [factories.organisationId],
    references: [manufacturerOrganisations.id],
  }),
  filters: many(filters),
  collectionBatches: many(collectionBatches),
  labSamples: many(labSamples),
}));

export const filtersRelations = relations(filters, ({ one, many }) => ({
  user: one(users, {
    fields: [filters.userId],
    references: [users.id],
  }),
  factory: one(factories, {
    fields: [filters.factoryId],
    references: [factories.id],
  }),
  organisation: one(manufacturerOrganisations, {
    fields: [filters.organisationId],
    references: [manufacturerOrganisations.id],
  }),
  maintenanceStatus: one(filterMaintenanceStatus),
  accountFilters: many(accountFilters),
  flowReadings: many(flowReadings),
  cleaningRecords: many(cleaningRecords),
  filterCleaningEvents: many(filterCleaningEvents),
  chamberCleaningEvents: many(chamberCleaningEvents),
  cleaningReminders: many(cleaningReminders),
  notificationDeliveries: many(notificationDeliveries),
  recoveryRecords: many(recoveryRecords),
  collectionBatches: many(collectionBatches),
  serviceTickets: many(serviceTickets),
}));

export const accountFiltersRelations = relations(accountFilters, ({ one }) => ({
  user: one(users, {
    fields: [accountFilters.userId],
    references: [users.id],
  }),
  filter: one(filters, {
    fields: [accountFilters.filterId],
    references: [filters.id],
  }),
}));

export const flowReadingsRelations = relations(flowReadings, ({ one }) => ({
  user: one(users, {
    fields: [flowReadings.userId],
    references: [users.id],
  }),
  filter: one(filters, {
    fields: [flowReadings.filterId],
    references: [filters.id],
  }),
}));

export const cleaningRecordsRelations = relations(cleaningRecords, ({ one }) => ({
  user: one(users, {
    fields: [cleaningRecords.userId],
    references: [users.id],
  }),
  filter: one(filters, {
    fields: [cleaningRecords.filterId],
    references: [filters.id],
  }),
}));

export const recoveryRecordsRelations = relations(recoveryRecords, ({ one }) => ({
  user: one(users, {
    fields: [recoveryRecords.userId],
    references: [users.id],
  }),
  filter: one(filters, {
    fields: [recoveryRecords.filterId],
    references: [filters.id],
  }),
}));

export const userRewardsRelations = relations(userRewards, ({ one }) => ({
  user: one(users, {
    fields: [userRewards.userId],
    references: [users.id],
  }),
}));

export const serviceTicketsRelations = relations(serviceTickets, ({ one }) => ({
  user: one(users, {
    fields: [serviceTickets.userId],
    references: [users.id],
  }),
  filter: one(filters, {
    fields: [serviceTickets.filterId],
    references: [filters.id],
  }),
}));

export const cleaningReports = pgTable(
  "cleaning_reports",
  {
    id: serial("id").primaryKey(),
    reportCode: text("report_code").notNull().unique(), // e.g. REP-2026-0001
    cleaningEventId: text("cleaning_event_id"), // e.g. CLN-0001 or CHM-0001
    eventType: text("event_type").default("filter_cleaning").notNull(), // 'filter_cleaning' | 'chamber_cleaning'
    filterId: integer("filter_id")
      .references(() => filters.id)
      .notNull(),
    deviceCode: text("device_code").notNull(), // e.g. DEV-001
    accountId: integer("account_id").references(() => users.id),
    organisationId: integer("organisation_id").references(() => manufacturerOrganisations.id),
    governmentOrgId: integer("government_org_id").references(() => governmentOrganisations.id),
    reportStatus: text("report_status").default("generated").notNull(), // 'generated' | 'failed' | 'retrying'
    checksumSha256: text("checksum_sha256"),
    pdfBase64: text("pdf_base64"),
    storageRef: text("storage_ref"),
    summaryData: json("summary_data").$type<Record<string, unknown>>(),
    errorMessage: text("error_message"),
    retryCount: integer("retry_count").default(0).notNull(),
    version: integer("version").default(1).notNull(),
    generatedAt: timestamp("generated_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("crpt_filter_idx").on(table.filterId),
    index("crpt_event_idx").on(table.cleaningEventId),
    index("crpt_account_idx").on(table.accountId),
  ],
);

export const aiAnalyses = pgTable(
  "ai_analyses",
  {
    id: serial("id").primaryKey(),
    analysisCode: text("analysis_code").notNull().unique(), // e.g. AI-0001
    scope: text("scope").notNull(), // 'user' | 'manufacturer' | 'government'
    accountId: integer("account_id").references(() => users.id),
    organisationId: integer("organisation_id").references(() => manufacturerOrganisations.id),
    governmentOrgId: integer("government_org_id").references(() => governmentOrganisations.id),
    filterId: integer("filter_id").references(() => filters.id),
    status: text("status").notNull(), // 'completed' | 'insufficient_data' | 'failed'
    modelName: text("model_name").notNull(),
    modelVersion: text("model_version").notNull(),
    filterHealthStatus: text("filter_health_status"), // 'healthy' | 'attention_required' | 'clogged' | 'cleaning_in_progress' | 'insufficient_data' | null
    cloggingCondition: text("clogging_condition"), // 'normal' | 'moderate_buildup' | 'high_clogging_risk' | 'insufficient_data' | null
    flowRateDelta: doublePrecision("flow_rate_delta"),
    confidenceScore: doublePrecision("confidence_score"), // null unless evidence-based numeric confidence exists
    observations: json("observations").$type<string[]>().default([]).notNull(),
    recommendations: json("recommendations").$type<string[]>().default([]).notNull(),
    predictions: json("predictions").$type<string[]>().default([]).notNull(),
    summary: text("summary").notNull(),
    dataQualityNotes: text("data_quality_notes"),
    sourceRecordRefs: json("source_record_refs").$type<Record<string, unknown>>(),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("ai_scope_account_idx").on(table.scope, table.accountId),
    index("ai_scope_org_idx").on(table.scope, table.organisationId),
  ],
);

export const automationEvents = pgTable(
  "automation_events",
  {
    id: serial("id").primaryKey(),
    eventCode: text("event_code").notNull().unique(), // e.g. EVT-0001
    eventType: text("event_type").notNull(),
    accountId: integer("account_id").references(() => users.id),
    organisationId: integer("organisation_id"),
    filterId: integer("filter_id").references(() => filters.id),
    payload: json("payload").$type<Record<string, unknown>>().notNull(),
    processingStatus: text("processing_status").default("pending_config").notNull(), // 'sent' | 'received' | 'pending_config' | 'failed' | 'retry_scheduled'
    httpStatus: integer("http_status"),
    retryCount: integer("retry_count").default(0).notNull(),
    errorMessage: text("error_message"),
    processedAt: timestamp("processed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [index("ae_type_status_idx").on(table.eventType, table.processingStatus)],
);
