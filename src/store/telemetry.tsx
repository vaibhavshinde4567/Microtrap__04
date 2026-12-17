import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Context,
  type ReactNode,
} from "react";
import { onAuthStateChanged, type User as FirebaseUser } from "firebase/auth";
import {
  fetchReading,
  parseReading,
  type DataSource,
  type EspFlowSample,
  type FilterState,
  type FlowReadingsResponse,
  type Reading,
  type SensorMode,
} from "@/lib/esp32";
import {
  analyzeRealTimeTelemetry,
  type RealTimeAnalysis,
  type RealTimeInsight,
  type Severity,
  type TelemetryPoint,
} from "@/lib/analysis";
import {
  analyzeWashCoach,
  COLLECTION_POINTS,
  estimateWashesUntilCleaning,
  isFilterOnline,
  type AppScreenId,
  type CleaningTrendEstimate,
  type WashCoachAnalysis,
  type WashSessionSummary,
} from "@/lib/microtrap-logic";
import {
  buildInitialDemoState,
  type AlertItem,
  type FibrePouchItem,
  type ManagerFleetFilter,
  type ManagerLeaderboardRow,
} from "@/lib/demo-data";
import {
  computeAverageCyclesBetweenCleanings,
  DEFAULT_CHAMBER_THRESHOLD,
  DEFAULT_ESCALATION_INTERVALS,
  evaluateMaintenanceState,
  formatChamberRecordCode,
  formatCleaningRecordCode,
  type EscalationIntervalsConfig,
  type MaintenanceEvaluation,
  type MaintenanceStatus,
} from "@/lib/maintenance";
import {
  auth,
  authFetch,
  logOut,
  setClientSessionToken,
  setHasCookieSession,
  signInWithGoogle,
} from "@/lib/firebase";
import {
  getSupabaseBrowserClient,
  resolvePublicSupabaseConfig,
  subscribeMicrotrapRealtime,
  type ClientSupabaseConfig,
} from "@/lib/supabase-client";
import { parseScreenFromSearch } from "@/lib/navigation";

export type Mode = DataSource;
export type ConnStatus = "live" | "cloudsql" | "disconnected";
export type SyncTransportMode = "realtime" | "polling" | "offline" | "unconfigured";
export type HistoryPoint = TelemetryPoint;
export type Insight = RealTimeInsight;
export type PortalRole = "user" | "manager" | "partner" | "manufacturer" | "government";

export interface SyncedAiAnalysis {
  id: number;
  analysisCode: string;
  scope: string;
  status: "completed" | "insufficient_data" | "failed" | string;
  modelName: string;
  modelVersion: string;
  filterHealthStatus?: string | null;
  cloggingCondition?: string | null;
  flowRateDelta?: number | null;
  confidenceScore?: number | null;
  observations: string[];
  recommendations: string[];
  predictions: string[];
  summary: string | null;
  dataQualityNotes: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface SyncedAutomationEvent {
  id: number;
  eventCode: string;
  eventType: string;
  processingStatus: string;
  httpStatus: number | null;
  retryCount: number;
  errorMessage: string | null;
  processedAt: string | null;
  createdAt: string;
}

export interface CollectionMonitoringSummary {
  accumulationCalibrated: boolean;
  calibratedAccumulationRateGPerHour: number | null;
  collectionReminderThresholdGrams: number | null;
  estimatedAccumulationGrams: number | null;
  estimationStatus: "calibrated" | "uncalibrated_disabled";
  calibrationNote: string;
}

export interface AuthAccountUser {
  id: number;
  uid: string;
  email: string;
  role: PortalRole | string;
  accountCode: string | null;
  fullName: string | null;
  phone: string | null;
  address: string | null;
  city?: string | null;
  state?: string | null;
  accountStatus?: string;
  emailVerified: boolean;
  createdAt?: string;
}

export interface GovernmentOrgSummary {
  id: number;
  organisationCode: string;
  organisationName: string;
  departmentName: string;
  departmentCategory: string;
  govEmail: string;
  officeAddress: string;
  stateCity: string;
  officerName: string;
  officerDesignation: string;
  officerEmail: string;
  officerPhone: string;
  authorisationDocRef: string;
  verificationStatus: string;
}

export interface GovernmentOfficerSummary {
  employeeCode: string;
  officerRole: string;
  designation?: string | null;
  permissions: string[];
}

export interface LinkedFilterSummary {
  id: number;
  filterId: string;
  qrCodeToken: string;
  claimCode?: string | null;
  deviceKeyLast4?: string | null;
  qrRevoked?: boolean;
  modelName: string;
  sensorMode?: SensorMode;
  location: string;
  status: string;
  installationStatus?: string;
  lastSeenAt?: string | null;
  washCyclesCount?: number;
  lastMaintenanceAt?: string | null;
  nextMaintenanceDueAt?: string | null;
}

export interface SessionDeviceSummary {
  id: number;
  deviceLabel: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
}

export interface ManufacturerOrgSummary {
  id: number;
  organisationCode: string;
  companyName: string;
  industryCategory: string;
  businessEmail: string;
  contactPerson: string;
  phone: string;
  companyAddress: string;
  registrationDocRef: string;
  verificationStatus: string;
  agreementType: string;
  agreementTerms: string;
  serviceCoverage: string;
  contractPeriod: string;
  shareAggregatedWithGov?: boolean;
}

export interface ManufacturerEmployeeSummary {
  employeeCode: string;
  employeeRole: string;
  permissions: string[];
}

export interface UnifiedAuthUser {
  uid: string;
  email: string | null;
  displayName?: string | null;
  role: string;
  accountCode: string | null;
}

export interface PendingQrScan {
  token?: string | undefined;
  deviceId?: string | undefined;
  claimCode?: string | undefined;
  environment?: "TEST" | "PRODUCTION" | undefined;
  sensorMode?: SensorMode | undefined;
  endpoint?: string | undefined;
  wsUrl?: string | undefined;
}

export interface ConnectFilterOptions {
  filterDbId?: number | undefined;
  deviceId?: string | undefined;
  sensorMode?: SensorMode | undefined;
  endpoint?: string | undefined;
  wsUrl?: string | undefined;
}

export interface LogEvent {
  id: number;
  time: number;
  type: string;
  message: string;
  severity: Severity;
}

export interface Settings {
  mode: Mode;
  url: string;
  wsUrl: string;
}

export interface FibreBankState {
  pouches: FibrePouchItem[];
  partnerQueue: FibrePouchItem[];
  points: number;
  maintenanceStreak: number;
  collectionPoints: string[];
  impact: {
    totalUserGrams: number;
    totalConfirmedGrams: number;
    pouchesLogged: number;
    pouchesVerified: number;
    tilesProducedCount: number;
    washesMonitored: number;
  };
}

export interface ManagerFleetState {
  filters: ManagerFleetFilter[];
  summary: {
    totalFilters: number;
    onlineFilters: number;
    needsAttentionCount: number;
    totalOpenAlerts: number;
  };
  leaderboard: ManagerLeaderboardRow[];
}

export interface MaintenanceActiveReminder {
  id: number;
  reminderId: string;
  reminderCreatedAt: string;
  lastSentAt: string | null;
  nextReminderAt: string | null;
  postponedUntil: string | null;
  reminderStage: number;
  reminderStatus: string;
  channelsDelivered: string[];
}

export interface MaintenanceFilterSummary {
  filterDbId: number;
  filterId: string;
  modelName: string;
  location: string;
  totalFilterCleaningCycles: number;
  cyclesSinceChamberCleaning: number;
  chamberCleaningThreshold: number;
  maxSafeOperatingCapacity: number | null;
  thresholdCalibratedFromTesting: boolean;
  reminderIntervalsHours: EscalationIntervalsConfig;
  lastChamberCleaning: string | null;
  lastFilterCleaning: string | null;
  maintenanceStatus: MaintenanceStatus;
  evaluation: MaintenanceEvaluation;
  collectionMonitoring?: CollectionMonitoringSummary;
  activeReminder: MaintenanceActiveReminder | null;
}

export interface MaintenanceHistoryItem {
  id: string;
  recordCode: string;
  filterDbId: number;
  filterCode: string;
  category: "filter_cleaning" | "chamber_cleaning" | "reminder";
  eventLabel: string;
  source: string;
  status: string;
  timestamp: string;
  detail: string;
  reportedWeightGrams: number | null;
}

export interface NotificationDeliveryItem {
  id: number;
  filterId: number;
  filterCode: string;
  notificationType: string;
  notificationCategory?: string;
  channel: string;
  recipient: string | null;
  title: string;
  message: string;
  reminderStage: number;
  reminderStatus: string;
  deliveryStatus: string;
  isResolved?: boolean;
  nextReminderAt: string | null;
  readAt: string | null;
  resolvedAt?: string | null;
  createdAt: string;
}

export interface NotificationPreferencesState {
  emailNotifications: boolean;
  pushNotifications: boolean;
  inDashboardNotifications: boolean;
  reminderPreferences: {
    defaultPostponeHours: number;
    quietHoursEnabled: boolean;
  };
}

export interface MaintenanceState {
  selectedFilterDbId: number | null;
  filters: MaintenanceFilterSummary[];
  history: MaintenanceHistoryItem[];
  summary: {
    totalFilterCleanings: number;
    totalChamberCleanings: number;
    averageCyclesBetweenCleanings: number | null;
    latestCleaningDate: string | null;
    pendingMaintenanceAlerts: number;
  };
  notifications: NotificationDeliveryItem[];
  unreadCount: number;
  preferences: NotificationPreferencesState;
}

interface TelemetryContextValue {
  user: UnifiedAuthUser | null;
  accountProfile: AuthAccountUser | null;
  organisation: ManufacturerOrgSummary | null;
  employeeProfile: ManufacturerEmployeeSummary | null;
  governmentOrg: GovernmentOrgSummary | null;
  governmentOfficer: GovernmentOfficerSummary | null;
  activeSessions: SessionDeviceSummary[];
  currentSessionId: number | null;
  linkedFilters: LinkedFilterSummary[];
  activeFilterDbId: number | null;
  setActiveFilterDbId: (id: number | null) => void;
  activeFilter: LinkedFilterSummary | null;
  isFlowOnly: boolean;
  filterOnline: boolean;
  authReady: boolean;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  pendingQr: PendingQrScan | null;
  setPendingQr: (qr: PendingQrScan | null) => void;
  signIn: () => Promise<void>;
  signInGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  signOutAllDevices: () => Promise<void>;
  completeCustomAuth: (sessionToken: string | null) => Promise<void>;
  refreshSession: () => Promise<void>;
  reading: Reading;
  history: HistoryPoint[];
  events: LogEvent[];
  analysis: RealTimeAnalysis;
  insights: Insight[];
  settings: Settings;
  status: ConnStatus;
  lastError: string | null;
  activePortal: PortalRole;
  setActivePortal: (role: PortalRole) => void;
  activeScreen: AppScreenId;
  setActiveScreen: (screen: AppScreenId) => void;
  demoMode: boolean;
  setDemoMode: (on: boolean) => void;
  lastSavedAt: string | null;
  washes: WashSessionSummary[];
  washCoach: WashCoachAnalysis;
  rinseEstimate: CleaningTrendEstimate | null;
  alerts: AlertItem[];
  fibreBank: FibreBankState;
  managerFleet: ManagerFleetState;
  maintenance: MaintenanceState;
  refreshAppData: () => Promise<void>;
  tagWash: (
    sessionId: number,
    fabricType: string,
    cycleType: string,
    waterTemp: string,
  ) => Promise<boolean>;
  acknowledgeAlert: (alertId: number) => Promise<void>;
  resolveAlert: (alertId: number) => Promise<void>;
  markFilterCleaned: (wasteWeightGrams?: number, notes?: string) => Promise<boolean>;
  recordFilterCleaning: (params?: {
    filterDbId?: number;
    eventSource?: string;
    notes?: string;
    idempotencyKey?: string;
  }) => Promise<{ ok: boolean; message: string }>;
  confirmChamberCleaning: (params: {
    filterDbId?: number | undefined;
    cleaningTimestamp?: string | undefined;
    chamberEmptiedConfirmed: boolean;
    reportedCollectedWeight?: number | null | undefined;
    photoReference?: string | null | undefined;
    emptiedChamberPhotoRef?: string | null | undefined;
    notes?: string | undefined;
  }) => Promise<{ ok: boolean; message: string }>;
  postponeChamberReminder: (params: {
    filterDbId?: number;
    hours: number;
  }) => Promise<{ ok: boolean; message: string }>;
  dismissChamberReminder: (params?: {
    filterDbId?: number;
  }) => Promise<{ ok: boolean; message: string }>;
  updateMaintenanceConfig: (params: {
    filterDbId?: number;
    chamberCleaningThreshold?: number;
    maxSafeOperatingCapacity?: number | null;
    thresholdCalibratedFromTesting?: boolean;
  }) => Promise<{ ok: boolean; message: string }>;
  updateNotificationPreferences: (
    params: Partial<NotificationPreferencesState>,
  ) => Promise<{ ok: boolean; message: string }>;
  markNotificationRead: (deliveryId?: number) => Promise<void>;
  resolveInAppNotification: (deliveryId: number) => Promise<void>;
  syncState: {
    mode: SyncTransportMode;
    supabaseConfigured: boolean;
    realtimeSubscribed: boolean;
    lastSyncedAt: string | null;
    error: string | null;
  };
  aiState: {
    latestAttempt: SyncedAiAnalysis | null;
    latestCompleted: SyncedAiAnalysis | null;
    analyses: SyncedAiAnalysis[];
    geminiConfigured: boolean | null;
    modelName: string;
    loading: boolean;
    running: boolean;
    error: string | null;
    refresh: () => Promise<void>;
    runNow: () => Promise<void>;
  };
  automationEvents: SyncedAutomationEvent[];
  createFibrePouch: (params: {
    userWeightGrams: number;
    collectionPoint: string;
    notes?: string;
  }) => Promise<{ ok: boolean; message: string }>;
  confirmPartnerPouch: (params: {
    pouchId?: number;
    pouchCode?: string;
    pouchQrToken?: string;
    partnerWeightGrams: number;
  }) => Promise<{ ok: boolean; message: string }>;
  advancePouchStage: (params: {
    pouchId: number;
    nextStage: "batched" | "tile_made";
    tileReference?: string;
  }) => Promise<{ ok: boolean; message: string }>;
  refreshNow: () => void;
  clearHistory: () => void;
  setSettings: (s: Settings) => void;
  connectFilterTelemetry: (opts: ConnectFilterOptions) => void;
}

const TELEMETRY_CTX_KEY = "__MICROTRAP_TELEMETRY_CTX__";
const globalStore = globalThis as Record<string, unknown>;
const TelemetryCtx: Context<TelemetryContextValue | null> =
  (globalStore[TELEMETRY_CTX_KEY] as Context<TelemetryContextValue | null> | undefined) ??
  ((globalStore[TELEMETRY_CTX_KEY] = createContext<TelemetryContextValue | null>(
    null,
  )) as Context<TelemetryContextValue | null>);
const SETTINGS_KEY = "hydrofiber.settings";
const OFFLINE_SNAPSHOT_KEY = "microtrap.offline_snapshot";

const fmt = (t: number) =>
  new Date(t).toLocaleTimeString([], { hour12: false, minute: "2-digit", second: "2-digit" });

const emptyReading = (): Reading => ({
  flow: 0,
  turbidity: 0,
  pressure: 0,
  filterLoad: 0,
  state: "IDLE",
  brushActive: false,
  collectionLevel: 0,
  timestamp: 0,
  sensorMode: "flow_only",
  hasTurbiditySensor: false,
  hasPressureSensor: false,
});

const emptyFibreBank = (): FibreBankState => ({
  pouches: [],
  partnerQueue: [],
  points: 0,
  maintenanceStreak: 0,
  collectionPoints: [...COLLECTION_POINTS],
  impact: {
    totalUserGrams: 0,
    totalConfirmedGrams: 0,
    pouchesLogged: 0,
    pouchesVerified: 0,
    tilesProducedCount: 0,
    washesMonitored: 0,
  },
});

const emptyManagerFleet = (): ManagerFleetState => ({
  filters: [],
  summary: { totalFilters: 0, onlineFilters: 0, needsAttentionCount: 0, totalOpenAlerts: 0 },
  leaderboard: [],
});

const emptyMaintenanceState = (): MaintenanceState => ({
  selectedFilterDbId: null,
  filters: [],
  history: [],
  summary: {
    totalFilterCleanings: 0,
    totalChamberCleanings: 0,
    averageCyclesBetweenCleanings: null,
    latestCleaningDate: null,
    pendingMaintenanceAlerts: 0,
  },
  notifications: [],
  unreadCount: 0,
  preferences: {
    emailNotifications: true,
    pushNotifications: false,
    inDashboardNotifications: true,
    reminderPreferences: { defaultPostponeHours: 24, quietHoursEnabled: false },
  },
});

function buildInitialDemoMaintenance(): MaintenanceState {
  const now = Date.now();
  const lastChamberIso = new Date(now - 86_400_000 * 6).toISOString();
  const evalState = evaluateMaintenanceState({
    totalFilterCleaningCycles: 9,
    cyclesSinceChamberCleaning: 4,
    chamberCleaningThreshold: DEFAULT_CHAMBER_THRESHOLD,
    thresholdCalibratedFromTesting: false,
  });

  const history: MaintenanceHistoryItem[] = [
    {
      id: "demo-cln-9",
      recordCode: formatCleaningRecordCode(9),
      filterDbId: 901,
      filterCode: "DEV-DEMO-01",
      category: "filter_cleaning",
      eventLabel: "Filter cleaning",
      source: "user_manual_confirmation",
      status: "completed",
      timestamp: new Date(now - 3_600_000 * 6).toISOString(),
      detail: "Mesh rinsed after fleece cycle",
      reportedWeightGrams: null,
    },
    {
      id: "demo-cln-8",
      recordCode: formatCleaningRecordCode(8),
      filterDbId: 901,
      filterCode: "DEV-DEMO-01",
      category: "filter_cleaning",
      eventLabel: "Filter cleaning",
      source: "cleaning_guide",
      status: "completed",
      timestamp: new Date(now - 86_400_000 * 2).toISOString(),
      detail: "5-step guide rinse completed",
      reportedWeightGrams: null,
    },
    {
      id: "demo-chm-1",
      recordCode: formatChamberRecordCode(1),
      filterDbId: 901,
      filterCode: "DEV-DEMO-01",
      category: "chamber_cleaning",
      eventLabel: "Chamber cleaning",
      source: "user_confirmation",
      status: "confirmed",
      timestamp: lastChamberIso,
      detail: "Collection chamber emptied (reset from 5 filter cycles)",
      reportedWeightGrams: 14.5,
    },
  ];

  return {
    selectedFilterDbId: 901,
    filters: [
      {
        filterDbId: 901,
        filterId: "DEV-DEMO-01",
        modelName: "MicroTrap Pro v2 (Demo)",
        location: "Hostel Block A · Washer #1",
        totalFilterCleaningCycles: 9,
        cyclesSinceChamberCleaning: 4,
        chamberCleaningThreshold: DEFAULT_CHAMBER_THRESHOLD,
        maxSafeOperatingCapacity: null,
        thresholdCalibratedFromTesting: false,
        reminderIntervalsHours: DEFAULT_ESCALATION_INTERVALS,
        lastChamberCleaning: lastChamberIso,
        lastFilterCleaning: history[0]!.timestamp,
        maintenanceStatus: evalState.maintenanceStatus,
        evaluation: evalState,
        activeReminder: null,
      },
    ],
    history,
    summary: {
      totalFilterCleanings: 9,
      totalChamberCleanings: 1,
      averageCyclesBetweenCleanings: computeAverageCyclesBetweenCleanings(9, 1),
      latestCleaningDate: history[0]!.timestamp,
      pendingMaintenanceAlerts: 0,
    },
    notifications: [],
    unreadCount: 0,
    preferences: {
      emailNotifications: true,
      pushNotifications: false,
      inDashboardNotifications: true,
      reminderPreferences: { defaultPostponeHours: 24, quietHoursEnabled: false },
    },
  };
}

function sampleToReading(sample: EspFlowSample): Reading {
  const flow = Math.max(0, sample.flow);
  const load = sample.filterLoad ?? 0;
  const hasTurbiditySensor = sample.turbidity != null;
  const hasPressureSensor = sample.pressure != null;
  const turbidity = sample.turbidity ?? 0;
  const pressure = sample.pressure ?? 0;
  const sensorMode: SensorMode =
    sample.sensorMode ?? (hasTurbiditySensor && hasPressureSensor ? "multi_sensor" : "flow_only");
  const brushActive = Boolean(sample.brushActive);
  const state: FilterState =
    sample.state ?? (brushActive ? "CLEANING" : flow <= 0.25 && load < 40 ? "IDLE" : "NORMAL");

  return {
    flow,
    turbidity,
    pressure,
    filterLoad: load,
    state,
    brushActive,
    ...(sample.cleaningDone !== undefined ? { cleaningDone: sample.cleaningDone } : {}),
    collectionLevel: sample.collectionLevel ?? 0,
    timestamp: sample.timestamp,
    sensorMode,
    hasTurbiditySensor,
    hasPressureSensor,
  };
}

export function TelemetryProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [accountProfile, setAccountProfile] = useState<AuthAccountUser | null>(null);
  const [organisation, setOrganisation] = useState<ManufacturerOrgSummary | null>(null);
  const [employeeProfile, setEmployeeProfile] = useState<ManufacturerEmployeeSummary | null>(null);
  const [governmentOrg, setGovernmentOrg] = useState<GovernmentOrgSummary | null>(null);
  const [governmentOfficer, setGovernmentOfficer] = useState<GovernmentOfficerSummary | null>(null);
  const [activeSessions, setActiveSessions] = useState<SessionDeviceSummary[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<number | null>(null);
  const [linkedFilters, setLinkedFilters] = useState<LinkedFilterSummary[]>([]);
  const [activeFilterDbId, setActiveFilterDbId] = useState<number | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [pendingQr, setPendingQr] = useState<PendingQrScan | null>(null);

  const [reading, setReading] = useState<Reading>(emptyReading);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [events, setEvents] = useState<LogEvent[]>([]);
  const [settings, setSettingsState] = useState<Settings>({
    mode: "cloudsql",
    url: "http://192.168.1.50/data",
    wsUrl: "",
  });
  const [status, setStatus] = useState<ConnStatus>("disconnected");
  const [lastError, setLastError] = useState<string | null>(null);
  const [activePortal, setActivePortalState] = useState<PortalRole>("user");
  const [activeScreen, setActiveScreenState] = useState<AppScreenId>("home");
  const [refreshTick, setRefreshTick] = useState(0);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  // Real user state
  const [washes, setWashes] = useState<WashSessionSummary[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [fibreBank, setFibreBank] = useState<FibreBankState>(emptyFibreBank);
  const [managerFleet, setManagerFleet] = useState<ManagerFleetState>(emptyManagerFleet);
  const [maintenance, setMaintenance] = useState<MaintenanceState>(emptyMaintenanceState);

  // Supabase Realtime + 30s fallback + AI / Automation Sync state
  const [supabasePublicConfig, setSupabasePublicConfig] = useState<ClientSupabaseConfig | null>(
    null,
  );
  const [realtimeSubscribed, setRealtimeSubscribed] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [automationEvents, setAutomationEvents] = useState<SyncedAutomationEvent[]>([]);

  const [aiAnalyses, setAiAnalyses] = useState<SyncedAiAnalysis[]>([]);
  const [aiLatestAttempt, setAiLatestAttempt] = useState<SyncedAiAnalysis | null>(null);
  const [aiLatestCompleted, setAiLatestCompleted] = useState<SyncedAiAnalysis | null>(null);
  const [aiGeminiConfigured, setAiGeminiConfigured] = useState<boolean | null>(null);
  const [aiModelName, setAiModelName] = useState("gemini-4-hydrogen");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiRunning, setAiRunning] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Isolated Demo Mode state (never mixed with Cloud SQL!)
  const [demoMode, setDemoModeState] = useState(false);
  const [demoData, setDemoData] = useState(() => buildInitialDemoState());
  const [demoMaintenance, setDemoMaintenance] = useState<MaintenanceState>(
    buildInitialDemoMaintenance,
  );
  const notifiedIdsRef = useRef<Set<number>>(new Set());

  const lastStateRef = useRef<FilterState | null>(null);
  const evtIdRef = useRef(1);
  const lastArchiveAtRef = useRef(0);

  const user = useMemo<UnifiedAuthUser | null>(() => {
    if (accountProfile) {
      return {
        uid: accountProfile.uid,
        email: accountProfile.email,
        displayName: accountProfile.fullName ?? accountProfile.email,
        role: accountProfile.role,
        accountCode: accountProfile.accountCode,
      };
    }
    if (firebaseUser) {
      return {
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        displayName: firebaseUser.displayName,
        role: "user",
        accountCode: null,
      };
    }
    return null;
  }, [accountProfile, firebaseUser]);

  const userRef = useRef<UnifiedAuthUser | null>(null);
  userRef.current = user;

  const appendEvent = useCallback((type: string, message: string, severity: Severity = "info") => {
    setEvents((prev) =>
      [{ id: evtIdRef.current++, time: Date.now(), type, message, severity }, ...prev].slice(0, 40),
    );
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const headers = new Headers();
      if (auth.currentUser) {
        const idToken = await auth.currentUser.getIdToken();
        headers.set("Authorization", `Bearer ${idToken}`);
      }
      const res = await fetch("/api/auth/session", {
        method: "GET",
        headers,
        credentials: "include",
        cache: "no-store",
      });
      const data = (await res.json()) as {
        authenticated?: boolean;
        currentSessionId?: number | null;
        user?: AuthAccountUser | null;
        filters?: LinkedFilterSummary[];
        sessions?: SessionDeviceSummary[];
        organisation?: ManufacturerOrgSummary | null;
        employeeProfile?: ManufacturerEmployeeSummary | null;
        governmentOrg?: GovernmentOrgSummary | null;
        governmentOfficer?: GovernmentOfficerSummary | null;
      };
      if (data.authenticated && data.user) {
        setHasCookieSession(true);
        setAccountProfile(data.user);
        setOrganisation(data.organisation ?? null);
        setEmployeeProfile(data.employeeProfile ?? null);
        setGovernmentOrg(data.governmentOrg ?? null);
        setGovernmentOfficer(data.governmentOfficer ?? null);
        setActiveSessions(data.sessions ?? []);
        setCurrentSessionId(data.currentSessionId ?? null);

        // Enforce role-based portal routing based strictly on backend role
        if (data.user.role === "manufacturer") {
          setActivePortalState("manufacturer");
        } else if (data.user.role === "government") {
          setActivePortalState("government");
        } else {
          setActivePortalState("user");
          if (data.user.role === "manager") {
            setActiveScreenState((prev) => (prev === "home" ? "manager" : prev));
          } else if (data.user.role === "partner") {
            setActiveScreenState((prev) => (prev === "home" ? "fibre_bank" : prev));
          }
        }

        const filtersList = data.filters ?? [];
        setLinkedFilters(filtersList);
        if (filtersList.length > 0) {
          setActiveFilterDbId((prev) =>
            prev && filtersList.some((f) => f.id === prev) ? prev : filtersList[0]!.id,
          );
        }
      } else if (!auth.currentUser) {
        setHasCookieSession(false);
        setAccountProfile(null);
        setOrganisation(null);
        setEmployeeProfile(null);
        setGovernmentOrg(null);
        setGovernmentOfficer(null);
        setActiveSessions([]);
        setCurrentSessionId(null);
        setLinkedFilters([]);
        setActiveFilterDbId(null);
      }
    } catch {
      // ignore transient offline error; offline snapshot remains available
    } finally {
      setAuthReady(true);
    }
  }, []);

  const maybeFireBrowserPush = useCallback((nextMaint: MaintenanceState) => {
    if (
      typeof window === "undefined" ||
      typeof Notification === "undefined" ||
      Notification.permission !== "granted" ||
      !nextMaint.preferences.pushNotifications
    ) {
      return;
    }
    for (const item of nextMaint.notifications) {
      if (item.channel === "in_dashboard" && !item.readAt && !notifiedIdsRef.current.has(item.id)) {
        notifiedIdsRef.current.add(item.id);
        if (item.notificationType !== "chamber_cleaning_confirmed") {
          try {
            new Notification(item.title, {
              body: item.message,
              tag: `microtrap-maint-${item.filterId}-${item.reminderStage}`,
            });
          } catch {
            // ignore notification API constraints inside headless/iframe contexts
          }
        }
      }
    }
  }, []);

  const refreshAiAnalysis = useCallback(async () => {
    if (demoMode || !userRef.current) return;
    const role = userRef.current.role;
    const scope =
      role === "manufacturer" ? "manufacturer" : role === "government" ? "government" : "user";
    const filterQ = scope === "user" && activeFilterDbId ? `&filterId=${activeFilterDbId}` : "";
    setAiLoading(true);
    try {
      const res = await authFetch(`/api/ai/analyze?scope=${scope}${filterQ}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as {
        geminiConfigured?: boolean;
        modelName?: string;
        analyses?: SyncedAiAnalysis[];
        latestCompleted?: SyncedAiAnalysis | null;
        latestAttempt?: SyncedAiAnalysis | null;
        error?: string;
      };
      if (typeof data.geminiConfigured === "boolean") {
        setAiGeminiConfigured(data.geminiConfigured);
      }
      if (data.modelName) setAiModelName(data.modelName);
      if (Array.isArray(data.analyses)) setAiAnalyses(data.analyses);
      if (data.latestAttempt !== undefined) setAiLatestAttempt(data.latestAttempt ?? null);
      if (data.latestCompleted !== undefined) setAiLatestCompleted(data.latestCompleted ?? null);
      setAiError(!res.ok && data.error ? data.error : null);
    } catch {
      setAiError("Unable to reach AI analysis endpoint.");
    } finally {
      setAiLoading(false);
    }
  }, [activeFilterDbId, demoMode]);

  const runAiAnalysisNow = useCallback(async () => {
    if (demoMode || !userRef.current) return;
    const role = userRef.current.role;
    const scope =
      role === "manufacturer" ? "manufacturer" : role === "government" ? "government" : "user";
    setAiRunning(true);
    setAiError(null);
    try {
      const res = await authFetch("/api/ai/analyze", {
        method: "POST",
        body: JSON.stringify({
          scope,
          ...(scope === "user" && activeFilterDbId ? { filterDbId: activeFilterDbId } : {}),
        }),
      });
      const data = (await res.json()) as {
        analysis?: SyncedAiAnalysis;
        latestCompleted?: SyncedAiAnalysis | null;
        analyses?: SyncedAiAnalysis[];
        error?: string;
      };
      if (data.analysis) setAiLatestAttempt(data.analysis);
      if (data.latestCompleted !== undefined) setAiLatestCompleted(data.latestCompleted ?? null);
      if (Array.isArray(data.analyses)) setAiAnalyses(data.analyses);
      if (!res.ok) setAiError(data.error ?? "Gemini AI analysis failed.");
    } catch {
      setAiError("Network error running AI analysis.");
    } finally {
      setAiRunning(false);
    }
  }, [activeFilterDbId, demoMode]);

  const refreshAppData = useCallback(async () => {
    if (demoMode || !userRef.current) return;
    try {
      const filterQ = activeFilterDbId ? `?filterId=${activeFilterDbId}` : "";
      const [washRes, alertRes, fibreRes, maintRes, webhookRes] = await Promise.all([
        authFetch(`/api/washes${filterQ}`, { cache: "no-store" }),
        authFetch(`/api/alerts${filterQ}`, { cache: "no-store" }),
        authFetch("/api/fibre-bank", { cache: "no-store" }),
        authFetch(`/api/maintenance${filterQ}`, { cache: "no-store" }),
        authFetch("/api/webhooks/n8n", { cache: "no-store" }),
      ]);
      if (washRes.ok) {
        const w = (await washRes.json()) as { washes?: WashSessionSummary[] };
        if (Array.isArray(w.washes)) setWashes(w.washes);
      }
      if (alertRes.ok) {
        const a = (await alertRes.json()) as { alerts?: AlertItem[] };
        if (Array.isArray(a.alerts)) setAlerts(a.alerts);
      }
      if (fibreRes.ok) {
        const fb = (await fibreRes.json()) as Partial<FibreBankState>;
        setFibreBank((prev) => ({
          pouches: fb.pouches ?? prev.pouches,
          partnerQueue: fb.partnerQueue ?? prev.partnerQueue,
          points: fb.points ?? prev.points,
          maintenanceStreak: fb.maintenanceStreak ?? prev.maintenanceStreak,
          collectionPoints: fb.collectionPoints ?? prev.collectionPoints,
          impact: fb.impact ?? prev.impact,
        }));
      }
      if (maintRes.ok) {
        const m = (await maintRes.json()) as MaintenanceState;
        if (Array.isArray(m.filters)) {
          setMaintenance(m);
          maybeFireBrowserPush(m);
        }
      }
      if (webhookRes.ok) {
        const wh = (await webhookRes.json()) as {
          supabasePublic?: ClientSupabaseConfig;
          recentEvents?: SyncedAutomationEvent[];
        };
        if (wh.supabasePublic) {
          setSupabasePublicConfig((prev) =>
            prev?.url === wh.supabasePublic?.url && prev?.anonKey === wh.supabasePublic?.anonKey
              ? prev
              : wh.supabasePublic!,
          );
        }
        if (Array.isArray(wh.recentEvents)) {
          setAutomationEvents(wh.recentEvents);
        }
      }
      if (userRef.current.role === "manager" || userRef.current.role === "manufacturer") {
        const mgrRes = await authFetch("/api/manager", { cache: "no-store" });
        if (mgrRes.ok) {
          const mgr = (await mgrRes.json()) as ManagerFleetState;
          if (Array.isArray(mgr.filters)) setManagerFleet(mgr);
        }
      }
      await refreshAiAnalysis();
      const savedTs = new Date().toISOString();
      setLastSavedAt(savedTs);
      setLastSyncedAt(savedTs);
      setSyncError(null);
    } catch {
      setSyncError("Sync temporarily offline — retrying automatically.");
    }
  }, [activeFilterDbId, demoMode, maybeFireBrowserPush, refreshAiAnalysis]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SETTINGS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<Settings>;
        const mode: Mode = parsed.mode === "live" ? "live" : "cloudsql";
        setSettingsState((prev) => ({
          ...prev,
          ...(typeof parsed.url === "string" ? { url: parsed.url } : {}),
          ...(typeof parsed.wsUrl === "string" ? { wsUrl: parsed.wsUrl } : {}),
          mode,
        }));
      }
      // Hydrate offline snapshot on startup if offline
      const cached = localStorage.getItem(OFFLINE_SNAPSHOT_KEY);
      if (cached) {
        const snap = JSON.parse(cached) as {
          savedAt?: string;
          reading?: Reading;
          history?: HistoryPoint[];
          washes?: WashSessionSummary[];
          alerts?: AlertItem[];
          fibreBank?: FibreBankState;
        };
        if (snap.savedAt) setLastSavedAt(snap.savedAt);
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          if (snap.reading) setReading(snap.reading);
          if (Array.isArray(snap.history)) setHistory(snap.history);
          if (Array.isArray(snap.washes)) setWashes(snap.washes);
          if (Array.isArray(snap.alerts)) setAlerts(snap.alerts);
          if (snap.fibreBank) setFibreBank(snap.fibreBank);
        }
      }
    } catch {
      // ignore invalid stored settings
    }

    // Check URL for scanned QR code query params (?qr=...&device=...&claim=...&endpoint=...&ws=...)
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const token = params.get("qr") || params.get("token") || params.get("qr_token") || undefined;
      const deviceId =
        params.get("device") || params.get("filter_id") || params.get("id") || undefined;
      const claimCode =
        params.get("claim") || params.get("claimCode") || params.get("claim_code") || undefined;
      const envRaw = (params.get("environment") || params.get("env") || "").trim().toUpperCase();
      const environment: "TEST" | "PRODUCTION" | undefined =
        envRaw === "TEST"
          ? "TEST"
          : envRaw === "PRODUCTION" || envRaw === "PROD"
            ? "PRODUCTION"
            : undefined;
      const sensorRaw = (params.get("sensor_mode") || params.get("sensorMode") || "")
        .trim()
        .toLowerCase();
      const sensorMode: SensorMode | undefined =
        sensorRaw === "flow_only"
          ? "flow_only"
          : sensorRaw === "multi_sensor"
            ? "multi_sensor"
            : undefined;
      const endpointRaw = params.get("endpoint") || params.get("url") || undefined;
      const wsRaw = params.get("ws") || params.get("wsUrl") || undefined;
      const endpoint = endpointRaw && /^https?:\/\//i.test(endpointRaw) ? endpointRaw : undefined;
      const wsUrl = wsRaw && /^wss?:\/\//i.test(wsRaw) ? wsRaw : undefined;
      if (token || deviceId || claimCode || endpoint || wsUrl) {
        setPendingQr({
          token,
          deviceId: deviceId?.toUpperCase(),
          claimCode: claimCode?.toUpperCase(),
          ...(environment ? { environment } : {}),
          ...(sensorMode ? { sensorMode } : {}),
          endpoint,
          wsUrl,
        });
        setAuthModalOpen(true);
      }
    }

    let initialized = false;
    const unsub = onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
      initialized = true;
      void refreshSession();
    });
    if (!initialized) {
      void refreshSession();
    }
    return () => unsub();
  }, [refreshSession]);

  // Save real (non-demo) snapshot locally for offline access
  useEffect(() => {
    if (demoMode || !user) return;
    try {
      const savedAt = new Date().toISOString();
      localStorage.setItem(
        OFFLINE_SNAPSHOT_KEY,
        JSON.stringify({
          savedAt,
          reading,
          history: history.slice(-30),
          washes: washes.slice(0, 20),
          alerts: alerts.slice(0, 20),
          fibreBank,
        }),
      );
      setLastSavedAt(savedAt);
    } catch {
      // ignore quota errors
    }
  }, [demoMode, user, reading, history, washes, alerts, fibreBank]);

  useEffect(() => {
    if (!demoMode && user) {
      void refreshAppData();
    }
  }, [demoMode, user, activeFilterDbId, refreshAppData]);

  // Supabase Realtime channel subscription (when public URL & anonKey are available)
  useEffect(() => {
    if (demoMode || !user) {
      setRealtimeSubscribed(false);
      return;
    }

    const client = getSupabaseBrowserClient(supabasePublicConfig);
    if (!client) {
      setRealtimeSubscribed(false);
      return;
    }

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const channelName = `microtrap-sync-${user.uid}-${activeFilterDbId ?? "all"}`;
    const unsubscribe = subscribeMicrotrapRealtime({
      client,
      channelName,
      onChange: () => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          setRefreshTick((n) => n + 1);
          void refreshAppData();
        }, 300);
      },
      onStatusChange: (transportStatus) => {
        setRealtimeSubscribed(transportStatus === "SUBSCRIBED");
        if (transportStatus === "CHANNEL_ERROR" || transportStatus === "TIMED_OUT") {
          setSyncError("Supabase Realtime unavailable — 30s polling fallback active.");
        } else if (transportStatus === "SUBSCRIBED") {
          setSyncError(null);
        }
      },
    });

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      setRealtimeSubscribed(false);
      unsubscribe();
    };
  }, [demoMode, user, activeFilterDbId, supabasePublicConfig, refreshAppData]);

  // 30-second fallback polling whenever Supabase Realtime is disconnected or pending config
  useEffect(() => {
    if (demoMode || !user || realtimeSubscribed) return;

    const timer = setInterval(() => {
      void refreshAppData();
    }, 30_000);

    return () => clearInterval(timer);
  }, [demoMode, user, realtimeSubscribed, refreshAppData]);

  // Demo mode live wash simulation ticker (strictly client memory, never touches Cloud SQL!)
  useEffect(() => {
    if (!demoMode) return;
    const id = setInterval(() => {
      setDemoData((prev) => {
        const now = Date.now();
        const prevRead = prev.reading;
        const nextLoad =
          prevRead.filterLoad >= 79 ? 18 : Number((prevRead.filterLoad + 1.2).toFixed(1));
        const nextFlow = Number(Math.max(3.6, 11.4 - nextLoad * 0.085).toFixed(2));
        const nextTurb = Math.round(70 + nextLoad * 2.3);
        const nextPress = Number((7.5 + nextLoad * 0.28).toFixed(1));
        const nextState: FilterState =
          nextLoad > 75 ? "FILTER FULL" : nextLoad >= 40 ? "CLEAN SOON" : "NORMAL";
        const pt: TelemetryPoint = {
          t: now,
          label: fmt(now),
          flow: nextFlow,
          turbidity: nextTurb,
          pressure: nextPress,
          load: nextLoad,
          brushActive: false,
        };
        return {
          ...prev,
          reading: {
            flow: nextFlow,
            turbidity: nextTurb,
            pressure: nextPress,
            filterLoad: nextLoad,
            state: nextState,
            brushActive: false,
            collectionLevel: Math.min(85, Number((prevRead.collectionLevel + 0.4).toFixed(1))),
            timestamp: now,
          },
          history: [...prev.history, pt].slice(-60),
        };
      });
    }, 3000);
    return () => clearInterval(id);
  }, [demoMode]);

  const setDemoMode = useCallback((on: boolean) => {
    setDemoModeState(on);
    if (on) {
      setDemoData(buildInitialDemoState());
      setDemoMaintenance(buildInitialDemoMaintenance());
    }
  }, []);

  const completeCustomAuth = useCallback(
    async (sessionToken: string | null) => {
      if (sessionToken) {
        setClientSessionToken(sessionToken, true);
      }
      await refreshSession();
      await refreshAppData();
    },
    [refreshSession, refreshAppData],
  );

  const signIn = useCallback(async () => {
    setAuthModalOpen(true);
  }, []);

  const signInGoogle = useCallback(async () => {
    await signInWithGoogle();
    await refreshSession();
    await refreshAppData();
    setAuthModalOpen(false);
  }, [refreshSession, refreshAppData]);

  const setActivePortal = useCallback(
    (role: PortalRole) => {
      const trueRole = accountProfile?.role ?? userRef.current?.role;
      if (role === "manufacturer") {
        if (trueRole === "manufacturer" || demoMode) {
          setActivePortalState("manufacturer");
        }
        return;
      }
      if (role === "government") {
        if (trueRole === "government") {
          setActivePortalState("government");
        }
        return;
      }
      if (trueRole === "manufacturer" || trueRole === "government") {
        return;
      }
      setActivePortalState("user");
    },
    [accountProfile?.role, demoMode],
  );

  // Sync ?screen= URL query parameter and browser Back/Forward navigation
  useEffect(() => {
    if (typeof window === "undefined") return;
    const fromUrl = parseScreenFromSearch(window.location.search);
    if (fromUrl) {
      setActiveScreenState(fromUrl);
    }
    const handlePopState = () => {
      const next = parseScreenFromSearch(window.location.search) ?? "home";
      setActiveScreenState(next);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const setActiveScreen = useCallback((screen: AppScreenId) => {
    setActiveScreenState((prev) => {
      if (prev === screen) return prev;
      return screen;
    });
    if (typeof window !== "undefined") {
      try {
        const url = new URL(window.location.href);
        if (screen === "home") {
          url.searchParams.delete("screen");
        } else {
          url.searchParams.set("screen", screen);
        }
        const nextHref = `${url.pathname}${url.search}${url.hash}`;
        if (
          nextHref !== `${window.location.pathname}${window.location.search}${window.location.hash}`
        ) {
          window.history.pushState({ screen }, "", nextHref);
        }
        if (window.scrollY > 120) {
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      } catch {
        // ignore URL manipulation issues in restricted environments
      }
    }
  }, []);

  const signOutUser = useCallback(async () => {
    await logOut();
    setAccountProfile(null);
    setOrganisation(null);
    setEmployeeProfile(null);
    setGovernmentOrg(null);
    setGovernmentOfficer(null);
    setActiveSessions([]);
    setCurrentSessionId(null);
    setLinkedFilters([]);
    setActiveFilterDbId(null);
    setReading(emptyReading());
    setHistory([]);
    setWashes([]);
    setAlerts([]);
    setFibreBank(emptyFibreBank());
    setManagerFleet(emptyManagerFleet());
    setMaintenance(emptyMaintenanceState());
    setAiAnalyses([]);
    setAiLatestAttempt(null);
    setAiLatestCompleted(null);
    setAutomationEvents([]);
    setRealtimeSubscribed(false);
    setLastSyncedAt(null);
    setActivePortalState("user");
    setActiveScreenState("home");
    if (typeof window !== "undefined") {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete("screen");
        window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
      } catch {
        // ignore
      }
    }
  }, []);

  const signOutAllDevices = useCallback(async () => {
    try {
      await authFetch("/api/auth/logout", {
        method: "POST",
        body: JSON.stringify({ revokeAll: true }),
      });
    } catch {
      // fallback
    }
    await signOutUser();
  }, [signOutUser]);

  const recordRealReading = useCallback(
    (r: Reading, archiveToCloud: boolean) => {
      const tsMs =
        r.timestamp > 1e12 ? r.timestamp : r.timestamp > 0 ? r.timestamp * 1000 : Date.now();
      const prevState = lastStateRef.current;

      if (prevState !== null && prevState !== r.state) {
        if (r.state === "CLEAN SOON") {
          appendEvent("Clean soon", `Filter load ${r.filterLoad.toFixed(0)}%`, "warning");
        } else if (r.state === "FILTER FULL") {
          appendEvent("Alert", `FILTER FULL ${r.filterLoad.toFixed(0)}%`, "critical");
        } else if (r.state === "CLEANING") {
          appendEvent("Brush cleaning", "Brush cleaning cycle active", "info");
        } else if (prevState === "CLEANING" && r.state === "NORMAL") {
          appendEvent("Cleaning done", `Flow restored to ${r.flow.toFixed(1)} L/min`, "info");
        }
      }
      lastStateRef.current = r.state;
      setReading(r);

      setHistory((prev) =>
        [
          ...prev,
          {
            t: tsMs,
            label: fmt(tsMs),
            flow: +r.flow.toFixed(2),
            turbidity: +r.turbidity.toFixed(0),
            pressure: +r.pressure.toFixed(1),
            load: +r.filterLoad.toFixed(1),
            brushActive: r.brushActive,
            ...(r.cleaningDone !== undefined ? { cleaningDone: r.cleaningDone } : {}),
          },
        ].slice(-60),
      );

      const now = Date.now();
      const stateChanged = prevState !== null && prevState !== r.state;
      if (
        !demoMode &&
        archiveToCloud &&
        userRef.current &&
        (stateChanged || now - lastArchiveAtRef.current >= 10_000)
      ) {
        lastArchiveAtRef.current = now;
        void authFetch("/api/flow-readings", {
          method: "POST",
          body: JSON.stringify({
            ...(activeFilterDbId ? { filterDbId: activeFilterDbId } : {}),
            flow: r.flow,
            turbidity: r.turbidity,
            pressure: r.pressure,
            filterLoad: r.filterLoad,
            collectionLevel: r.collectionLevel,
            brushActive: r.brushActive,
            ...(r.cleaningDone !== undefined ? { cleaningDone: r.cleaningDone } : {}),
            state: r.state,
          }),
        }).catch(() => {});
      }
    },
    [appendEvent, activeFilterDbId, demoMode],
  );

  useEffect(() => {
    if (demoMode) return;

    if (settings.mode === "cloudsql") {
      if (!user) {
        setStatus("disconnected");
        setLastError("Sign in to load real-time Cloud SQL readings.");
        setReading(emptyReading());
        setHistory([]);
        return;
      }

      let alive = true;
      let activeCtrl: AbortController | null = null;
      const pollCloud = async () => {
        activeCtrl?.abort();
        const ctrl = new AbortController();
        activeCtrl = ctrl;
        try {
          const query = activeFilterDbId ? `?filterId=${activeFilterDbId}` : "";
          const res = await authFetch(`/api/flow-readings${query}`, {
            cache: "no-store",
            signal: ctrl.signal,
          });
          const data = (await res.json()) as FlowReadingsResponse;
          if (!alive) return;

          if (!res.ok || data.error) {
            setStatus("disconnected");
            setLastError(data.error ?? "Unable to load cloud readings.");
            return;
          }

          setStatus("cloudsql");
          setLastError(null);

          if (data.latest && data.readings.length > 0) {
            const latestReading = sampleToReading(data.latest);
            lastStateRef.current = latestReading.state;
            setReading(latestReading);
            setHistory(
              data.readings.slice(-60).map((sample) => {
                const converted = sampleToReading(sample);
                const tsMs = sample.timestamp > 1e12 ? sample.timestamp : sample.timestamp * 1000;
                return {
                  t: tsMs,
                  label: fmt(tsMs),
                  flow: +converted.flow.toFixed(2),
                  turbidity: +converted.turbidity.toFixed(0),
                  pressure: +converted.pressure.toFixed(1),
                  load: +converted.filterLoad.toFixed(1),
                  brushActive: converted.brushActive,
                  ...(converted.cleaningDone !== undefined
                    ? { cleaningDone: converted.cleaningDone }
                    : {}),
                };
              }),
            );
          } else {
            setReading(emptyReading());
            setHistory([]);
          }
        } catch (err) {
          if (!alive || (err instanceof Error && err.name === "AbortError")) return;
          setStatus("disconnected");
          setLastError(err instanceof Error ? err.message : "Failed to load cloud readings");
        }
      };

      void pollCloud();
      const id = setInterval(() => void pollCloud(), 5000);
      return () => {
        alive = false;
        activeCtrl?.abort();
        clearInterval(id);
      };
    }

    // Live ESP32 HTTP / WebSocket polling
    let alive = true;
    let ws: WebSocket | null = null;
    let activeEspCtrl: AbortController | null = null;
    const onSuccess = (r: Reading) => {
      if (!alive) return;
      setStatus("live");
      setLastError(null);
      recordRealReading(r, true);
    };
    const onFail = (msg: string) => {
      if (!alive) return;
      setStatus("disconnected");
      setLastError(msg);
    };

    if (settings.wsUrl.trim()) {
      try {
        ws = new WebSocket(settings.wsUrl.trim());
        ws.onmessage = (m) => {
          try {
            const parsed = parseReading(JSON.parse(String(m.data)));
            if (parsed) onSuccess(parsed);
            else onFail("Invalid WebSocket payload");
          } catch {
            onFail("Malformed WebSocket JSON");
          }
        };
        ws.onerror = () => onFail("ESP32 WebSocket connection error");
        ws.onclose = () => onFail("ESP32 WebSocket closed");
      } catch {
        onFail("Invalid WebSocket URL");
      }
    }

    const pollEsp = async () => {
      if (ws && ws.readyState === WebSocket.OPEN) return;
      activeEspCtrl?.abort();
      const ctrl = new AbortController();
      activeEspCtrl = ctrl;
      const timeout = setTimeout(() => ctrl.abort(), 1500);
      try {
        const r = await fetchReading(settings.url, ctrl.signal);
        onSuccess(r);
      } catch (err) {
        if (!alive) return;
        const msg =
          err instanceof Error
            ? err.name === "AbortError"
              ? `ESP32 timeout (${settings.url})`
              : err.message.includes("fetch")
                ? `ESP32 unreachable (${settings.url})`
                : err.message
            : "ESP32 connection error";
        onFail(msg);
      } finally {
        clearTimeout(timeout);
      }
    };

    void pollEsp();
    const id = setInterval(() => void pollEsp(), 1500);
    return () => {
      alive = false;
      activeEspCtrl?.abort();
      clearInterval(id);
      ws?.close();
    };
  }, [
    demoMode,
    settings.mode,
    settings.url,
    settings.wsUrl,
    user,
    activeFilterDbId,
    refreshTick,
    recordRealReading,
  ]);

  const effectiveReading = demoMode ? demoData.reading : reading;
  const effectiveHistory = demoMode ? demoData.history : history;
  const effectiveWashes = demoMode ? demoData.washes : washes;
  const effectiveAlerts = demoMode ? demoData.alerts : alerts;

  const activeFilter = useMemo(() => {
    if (demoMode) {
      return {
        id: 901,
        filterId: "DEV-DEMO-01",
        qrCodeToken: "qr_demo_01",
        modelName: "MicroTrap Flow v2 (YF-S201 Demo)",
        sensorMode: "flow_only",
        location: "Hostel Block A · Washer #1",
        status: "active",
        lastSeenAt: new Date().toISOString(),
        washCyclesCount: demoData.washes.length,
      } satisfies LinkedFilterSummary;
    }
    return linkedFilters.find((f) => f.id === activeFilterDbId) ?? linkedFilters[0] ?? null;
  }, [demoMode, linkedFilters, activeFilterDbId, demoData.washes.length]);

  const isFlowOnly = useMemo(() => {
    if (activeFilter?.sensorMode) return activeFilter.sensorMode === "flow_only";
    if (effectiveReading.sensorMode) return effectiveReading.sensorMode === "flow_only";
    return true;
  }, [activeFilter?.sensorMode, effectiveReading.sensorMode]);

  const filterOnline = useMemo(() => {
    if (demoMode) return true;
    if (status === "live") return true;
    return isFilterOnline(activeFilter?.lastSeenAt);
  }, [demoMode, status, activeFilter?.lastSeenAt]);

  const washCoach = useMemo(() => analyzeWashCoach(effectiveWashes), [effectiveWashes]);
  const rinseEstimate = useMemo(
    () => estimateWashesUntilCleaning(effectiveReading.filterLoad, effectiveWashes),
    [effectiveReading.filterLoad, effectiveWashes],
  );

  const effectiveFibreBank = useMemo<FibreBankState>(() => {
    if (!demoMode) return fibreBank;
    const ps = demoData.pouches;
    const totalUserGrams = ps.reduce((s, p) => s + p.userWeightGrams, 0);
    const totalConfirmedGrams = ps.reduce((s, p) => s + (p.partnerWeightGrams ?? 0), 0);
    const points = ps.reduce((s, p) => s + p.pointsAwarded, 0);
    return {
      pouches: ps,
      partnerQueue: ps,
      points,
      maintenanceStreak: 3,
      collectionPoints: [...COLLECTION_POINTS],
      impact: {
        totalUserGrams: Number(totalUserGrams.toFixed(1)),
        totalConfirmedGrams: Number(totalConfirmedGrams.toFixed(1)),
        pouchesLogged: ps.length,
        pouchesVerified: ps.filter((p) => p.traceStage !== "collected").length,
        tilesProducedCount: ps.filter((p) => p.traceStage === "tile_made").length,
        washesMonitored: demoData.washes.length,
      },
    };
  }, [demoMode, demoData.pouches, demoData.washes.length, fibreBank]);

  const effectiveManagerFleet = useMemo<ManagerFleetState>(() => {
    if (!demoMode) return managerFleet;
    const list = demoData.managerFilters;
    const map = new Map<string, ManagerLeaderboardRow>();
    for (const u of list) {
      const cur = map.get(u.location);
      if (cur) {
        cur.units += 1;
        cur.recoveredGrams += u.recoveredGrams;
        cur.washes += u.washCount;
      } else {
        map.set(u.location, {
          location: u.location,
          units: 1,
          recoveredGrams: u.recoveredGrams,
          washes: u.washCount,
        });
      }
    }
    return {
      filters: list,
      summary: {
        totalFilters: list.length,
        onlineFilters: list.filter((f) => f.isOnline).length,
        needsAttentionCount: list.filter((f) => f.needsAttention).length,
        totalOpenAlerts: list.reduce((s, f) => s + f.openAlertsCount, 0),
      },
      leaderboard: Array.from(map.values()).sort((a, b) => b.recoveredGrams - a.recoveredGrams),
    };
  }, [demoMode, demoData.managerFilters, managerFleet]);

  const tagWash = useCallback(
    async (sessionId: number, fabricType: string, cycleType: string, waterTemp: string) => {
      if (demoMode) {
        setDemoData((prev) => ({
          ...prev,
          washes: prev.washes.map((w) =>
            w.id === sessionId
              ? {
                  ...w,
                  fabricType,
                  cycleType,
                  waterTemp,
                  taggedAt: new Date().toISOString(),
                }
              : w,
          ),
        }));
        return true;
      }
      const res = await authFetch("/api/washes", {
        method: "PATCH",
        body: JSON.stringify({ sessionId, fabricType, cycleType, waterTemp }),
      });
      if (res.ok) {
        await refreshAppData();
        return true;
      }
      return false;
    },
    [demoMode, refreshAppData],
  );

  const acknowledgeAlert = useCallback(
    async (alertId: number) => {
      if (demoMode) {
        setDemoData((prev) => ({
          ...prev,
          alerts: prev.alerts.map((a) => (a.id === alertId ? { ...a, acknowledged: true } : a)),
        }));
        return;
      }
      await authFetch("/api/alerts", {
        method: "PATCH",
        body: JSON.stringify({ alertId, action: "acknowledge" }),
      });
      await refreshAppData();
    },
    [demoMode, refreshAppData],
  );

  const resolveAlert = useCallback(
    async (alertId: number) => {
      if (demoMode) {
        setDemoData((prev) => ({
          ...prev,
          alerts: prev.alerts.map((a) =>
            a.id === alertId
              ? { ...a, acknowledged: true, resolved: true, resolvedAt: new Date().toISOString() }
              : a,
          ),
        }));
        return;
      }
      await authFetch("/api/alerts", {
        method: "PATCH",
        body: JSON.stringify({ alertId, action: "resolve" }),
      });
      await refreshAppData();
    },
    [demoMode, refreshAppData],
  );

  const recordFilterCleaning = useCallback(
    async (params?: {
      filterDbId?: number;
      eventSource?: string;
      notes?: string;
      idempotencyKey?: string;
    }) => {
      if (demoMode) {
        const nowIso = new Date().toISOString();
        setDemoMaintenance((prev) => {
          const targetId = params?.filterDbId ?? prev.selectedFilterDbId ?? 901;
          let addedThresholdNotif = false;
          const nextFilters = prev.filters.map((f) => {
            if (f.filterDbId !== targetId) return f;
            const total = f.totalFilterCleaningCycles + 1;
            const since = f.cyclesSinceChamberCleaning + 1;
            const reached = since >= f.chamberCleaningThreshold;
            const activeReminder =
              f.activeReminder ??
              (reached
                ? {
                    id: Date.now(),
                    reminderId: "REM-0901",
                    reminderCreatedAt: nowIso,
                    lastSentAt: nowIso,
                    nextReminderAt: new Date(Date.now() + 24 * 3_600_000).toISOString(),
                    postponedUntil: null,
                    reminderStage: 1,
                    reminderStatus: "pending",
                    channelsDelivered: ["in_dashboard"],
                  }
                : null);
            if (reached && !f.activeReminder) {
              addedThresholdNotif = true;
            }
            const evaluation = evaluateMaintenanceState({
              totalFilterCleaningCycles: total,
              cyclesSinceChamberCleaning: since,
              chamberCleaningThreshold: f.chamberCleaningThreshold,
              maxSafeOperatingCapacity: f.maxSafeOperatingCapacity,
              thresholdCalibratedFromTesting: f.thresholdCalibratedFromTesting,
              activeReminder,
              intervals: f.reminderIntervalsHours,
            });
            return {
              ...f,
              totalFilterCleaningCycles: total,
              cyclesSinceChamberCleaning: since,
              lastFilterCleaning: nowIso,
              maintenanceStatus: evaluation.maintenanceStatus,
              evaluation,
              activeReminder,
            };
          });
          const fTarget = nextFilters.find((f) => f.filterDbId === targetId) ?? nextFilters[0]!;
          const clnCode = formatCleaningRecordCode(fTarget.totalFilterCleaningCycles);
          const nextHistory: MaintenanceHistoryItem[] = [
            {
              id: `demo-cln-${Date.now()}`,
              recordCode: clnCode,
              filterDbId: targetId,
              filterCode: fTarget.filterId,
              category: "filter_cleaning",
              eventLabel: "Filter cleaning",
              source: params?.eventSource ?? "user_manual_confirmation",
              status: "completed",
              timestamp: nowIso,
              detail: params?.notes || "Filter mesh cleaning recorded",
              reportedWeightGrams: null,
            },
            ...prev.history,
          ];
          const nextNotifs = addedThresholdNotif
            ? [
                {
                  id: Date.now() + 1,
                  filterId: targetId,
                  filterCode: fTarget.filterId,
                  notificationType: "chamber_cleaning_due",
                  channel: "in_dashboard",
                  recipient: "demo-account",
                  title: "MICROTRAP MAINTENANCE ALERT",
                  message: `Your filter has completed ${fTarget.cyclesSinceChamberCleaning} cleaning cycles. Your microfiber collection chamber now requires cleaning.`,
                  reminderStage: 1,
                  reminderStatus: "pending",
                  deliveryStatus: "delivered",
                  nextReminderAt: fTarget.activeReminder?.nextReminderAt ?? null,
                  readAt: null,
                  createdAt: nowIso,
                },
                ...prev.notifications,
              ]
            : prev.notifications;
          return {
            ...prev,
            filters: nextFilters,
            history: nextHistory,
            notifications: nextNotifs,
            unreadCount: nextNotifs.filter((n) => n.channel === "in_dashboard" && !n.readAt).length,
            summary: {
              totalFilterCleanings: fTarget.totalFilterCleaningCycles,
              totalChamberCleanings: prev.summary.totalChamberCleanings,
              averageCyclesBetweenCleanings: computeAverageCyclesBetweenCleanings(
                fTarget.totalFilterCleaningCycles,
                prev.summary.totalChamberCleanings,
              ),
              latestCleaningDate: nowIso,
              pendingMaintenanceAlerts: nextFilters.filter(
                (f) => f.maintenanceStatus !== "cleaning_completed",
              ).length,
            },
          };
        });
        setDemoData((prev) => ({
          ...prev,
          reading: { ...prev.reading, filterLoad: 8, state: "NORMAL" },
        }));
        return { ok: true, message: "Filter cleaning cycle recorded in Demo Mode." };
      }

      const res = await authFetch("/api/maintenance", {
        method: "POST",
        body: JSON.stringify({
          action: "record_filter_cleaning",
          filterDbId: params?.filterDbId ?? activeFilter?.id,
          eventSource: params?.eventSource ?? "user_manual_confirmation",
          idempotencyKey: params?.idempotencyKey ?? crypto.randomUUID(),
          notes: params?.notes,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        maintenance?: MaintenanceState;
      };
      if (!res.ok) {
        return { ok: false, message: data.error ?? "Failed to record filter cleaning cycle." };
      }
      if (data.maintenance) {
        setMaintenance(data.maintenance);
        maybeFireBrowserPush(data.maintenance);
      } else {
        await refreshAppData();
      }
      return { ok: true, message: "Filter cleaning cycle recorded." };
    },
    [demoMode, activeFilter?.id, maybeFireBrowserPush, refreshAppData],
  );

  const confirmChamberCleaning = useCallback(
    async (params: {
      filterDbId?: number | undefined;
      cleaningTimestamp?: string | undefined;
      chamberEmptiedConfirmed: boolean;
      reportedCollectedWeight?: number | null | undefined;
      photoReference?: string | null | undefined;
      emptiedChamberPhotoRef?: string | null | undefined;
      notes?: string | undefined;
    }) => {
      if (demoMode) {
        if (!params.chamberEmptiedConfirmed) {
          return {
            ok: false,
            message: "Please confirm that the microfiber collection chamber has been emptied.",
          };
        }
        const nowIso = params.cleaningTimestamp || new Date().toISOString();
        setDemoMaintenance((prev) => {
          const targetId = params.filterDbId ?? prev.selectedFilterDbId ?? 901;
          const nextFilters = prev.filters.map((f) => {
            if (f.filterDbId !== targetId) return f;
            const evaluation = evaluateMaintenanceState({
              totalFilterCleaningCycles: f.totalFilterCleaningCycles,
              cyclesSinceChamberCleaning: 0,
              chamberCleaningThreshold: f.chamberCleaningThreshold,
              maxSafeOperatingCapacity: f.maxSafeOperatingCapacity,
              thresholdCalibratedFromTesting: f.thresholdCalibratedFromTesting,
              activeReminder: null,
              intervals: f.reminderIntervalsHours,
            });
            return {
              ...f,
              cyclesSinceChamberCleaning: 0,
              lastChamberCleaning: nowIso,
              maintenanceStatus: evaluation.maintenanceStatus,
              evaluation,
              activeReminder: null,
            };
          });
          const fTarget = nextFilters.find((f) => f.filterDbId === targetId) ?? nextFilters[0]!;
          const nextChamberCount = prev.summary.totalChamberCleanings + 1;
          const nextHistory: MaintenanceHistoryItem[] = [
            {
              id: `demo-chm-${Date.now()}`,
              recordCode: formatChamberRecordCode(nextChamberCount),
              filterDbId: targetId,
              filterCode: fTarget.filterId,
              category: "chamber_cleaning",
              eventLabel: "Chamber cleaning",
              source: "user_confirmation",
              status: "confirmed",
              timestamp: nowIso,
              detail: params.notes || "Collection chamber emptied and confirmed by user",
              reportedWeightGrams: params.reportedCollectedWeight ?? null,
            },
            ...prev.history,
          ];
          return {
            ...prev,
            filters: nextFilters,
            history: nextHistory,
            summary: {
              totalFilterCleanings: fTarget.totalFilterCleaningCycles,
              totalChamberCleanings: nextChamberCount,
              averageCyclesBetweenCleanings: computeAverageCyclesBetweenCleanings(
                fTarget.totalFilterCleaningCycles,
                nextChamberCount,
              ),
              latestCleaningDate: nowIso,
              pendingMaintenanceAlerts: nextFilters.filter(
                (f) => f.maintenanceStatus !== "cleaning_completed",
              ).length,
            },
          };
        });
        setDemoData((prev) => ({
          ...prev,
          reading: { ...prev.reading, collectionLevel: 0, state: "NORMAL" },
          alerts: prev.alerts.map((a) => ({
            ...a,
            acknowledged: true,
            resolved: true,
            resolvedAt: new Date().toISOString(),
          })),
        }));
        return { ok: true, message: "Chamber cleaning confirmed. Cycle counter reset to 0." };
      }

      const res = await authFetch("/api/maintenance", {
        method: "POST",
        body: JSON.stringify({
          action: "confirm_chamber_cleaning",
          filterDbId: params.filterDbId ?? activeFilter?.id,
          cleaningTimestamp: params.cleaningTimestamp,
          chamberEmptiedConfirmed: params.chamberEmptiedConfirmed,
          reportedCollectedWeight: params.reportedCollectedWeight,
          photoReference: params.photoReference,
          emptiedChamberPhotoRef: params.emptiedChamberPhotoRef,
          notes: params.notes,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        maintenance?: MaintenanceState;
      };
      if (!res.ok) {
        return { ok: false, message: data.error ?? "Chamber confirmation failed." };
      }
      if (data.maintenance) {
        setMaintenance(data.maintenance);
      }
      await refreshAppData();
      return { ok: true, message: "Chamber cleaning confirmed and counter reset." };
    },
    [demoMode, activeFilter?.id, refreshAppData],
  );

  const postponeChamberReminder = useCallback(
    async (params: { filterDbId?: number; hours: number }) => {
      if (demoMode) {
        const untilIso = new Date(Date.now() + params.hours * 3_600_000).toISOString();
        setDemoMaintenance((prev) => {
          const targetId = params.filterDbId ?? prev.selectedFilterDbId ?? 901;
          const nextFilters = prev.filters.map((f) => {
            if (f.filterDbId !== targetId || !f.activeReminder) return f;
            const nextRem = {
              ...f.activeReminder,
              postponedUntil: untilIso,
              nextReminderAt: untilIso,
              reminderStatus: f.activeReminder.reminderStage >= 4 ? "overdue" : "postponed",
            };
            const evaluation = evaluateMaintenanceState({
              totalFilterCleaningCycles: f.totalFilterCleaningCycles,
              cyclesSinceChamberCleaning: f.cyclesSinceChamberCleaning,
              chamberCleaningThreshold: f.chamberCleaningThreshold,
              maxSafeOperatingCapacity: f.maxSafeOperatingCapacity,
              thresholdCalibratedFromTesting: f.thresholdCalibratedFromTesting,
              activeReminder: nextRem,
              intervals: f.reminderIntervalsHours,
            });
            return {
              ...f,
              maintenanceStatus: evaluation.maintenanceStatus,
              evaluation,
              activeReminder: nextRem,
            };
          });
          return { ...prev, filters: nextFilters };
        });
        return {
          ok: true,
          message: `Reminder postponed for ${params.hours} hour(s). Chamber cleaning remains pending.`,
        };
      }
      const res = await authFetch("/api/maintenance", {
        method: "POST",
        body: JSON.stringify({
          action: "postpone_reminder",
          filterDbId: params.filterDbId ?? activeFilter?.id,
          hours: params.hours,
        }),
      });
      const data = (await res.json()) as { error?: string; maintenance?: MaintenanceState };
      if (!res.ok) return { ok: false, message: data.error ?? "Failed to postpone reminder." };
      if (data.maintenance) setMaintenance(data.maintenance);
      return {
        ok: true,
        message: `Reminder postponed for ${params.hours}h. Counter remains active until chamber cleaning is confirmed.`,
      };
    },
    [demoMode, activeFilter?.id],
  );

  const dismissChamberReminder = useCallback(
    async (params?: { filterDbId?: number }) => {
      if (demoMode) {
        setDemoMaintenance((prev) => {
          const targetId = params?.filterDbId ?? prev.selectedFilterDbId ?? 901;
          const nextFilters = prev.filters.map((f) => {
            if (f.filterDbId !== targetId || !f.activeReminder) return f;
            const nextRem = {
              ...f.activeReminder,
              reminderStatus: f.activeReminder.reminderStage >= 4 ? "overdue" : "dismissed_pending",
            };
            const evaluation = evaluateMaintenanceState({
              totalFilterCleaningCycles: f.totalFilterCleaningCycles,
              cyclesSinceChamberCleaning: f.cyclesSinceChamberCleaning,
              chamberCleaningThreshold: f.chamberCleaningThreshold,
              maxSafeOperatingCapacity: f.maxSafeOperatingCapacity,
              thresholdCalibratedFromTesting: f.thresholdCalibratedFromTesting,
              activeReminder: nextRem,
              intervals: f.reminderIntervalsHours,
            });
            return {
              ...f,
              maintenanceStatus: evaluation.maintenanceStatus,
              evaluation,
              activeReminder: nextRem,
            };
          });
          return { ...prev, filters: nextFilters };
        });
        return {
          ok: true,
          message:
            "Alert dismissed. Cleaning remains pending and reminders stay scheduled until confirmed.",
        };
      }
      const res = await authFetch("/api/maintenance", {
        method: "POST",
        body: JSON.stringify({
          action: "dismiss_reminder",
          filterDbId: params?.filterDbId ?? activeFilter?.id,
        }),
      });
      const data = (await res.json()) as { error?: string; maintenance?: MaintenanceState };
      if (!res.ok) return { ok: false, message: data.error ?? "Failed to dismiss alert." };
      if (data.maintenance) setMaintenance(data.maintenance);
      return {
        ok: true,
        message:
          "Alert dismissed. Chamber cleaning remains pending and future reminders remain active.",
      };
    },
    [demoMode, activeFilter?.id],
  );

  const updateMaintenanceConfig = useCallback(
    async (params: {
      filterDbId?: number;
      chamberCleaningThreshold?: number;
      maxSafeOperatingCapacity?: number | null;
      thresholdCalibratedFromTesting?: boolean;
    }) => {
      if (demoMode) {
        setDemoMaintenance((prev) => {
          const targetId = params.filterDbId ?? prev.selectedFilterDbId ?? 901;
          const nextFilters = prev.filters.map((f) => {
            if (f.filterDbId !== targetId) return f;
            const threshold = params.chamberCleaningThreshold ?? f.chamberCleaningThreshold;
            const evaluation = evaluateMaintenanceState({
              totalFilterCleaningCycles: f.totalFilterCleaningCycles,
              cyclesSinceChamberCleaning: f.cyclesSinceChamberCleaning,
              chamberCleaningThreshold: threshold,
              maxSafeOperatingCapacity:
                params.maxSafeOperatingCapacity !== undefined
                  ? params.maxSafeOperatingCapacity
                  : f.maxSafeOperatingCapacity,
              thresholdCalibratedFromTesting:
                params.thresholdCalibratedFromTesting ?? f.thresholdCalibratedFromTesting,
              activeReminder: f.activeReminder,
              intervals: f.reminderIntervalsHours,
            });
            return {
              ...f,
              chamberCleaningThreshold: threshold,
              maxSafeOperatingCapacity:
                params.maxSafeOperatingCapacity !== undefined
                  ? params.maxSafeOperatingCapacity
                  : f.maxSafeOperatingCapacity,
              thresholdCalibratedFromTesting:
                params.thresholdCalibratedFromTesting ?? f.thresholdCalibratedFromTesting,
              maintenanceStatus: evaluation.maintenanceStatus,
              evaluation,
            };
          });
          return { ...prev, filters: nextFilters };
        });
        return { ok: true, message: "Threshold settings updated in Demo Mode." };
      }

      const res = await authFetch("/api/maintenance", {
        method: "POST",
        body: JSON.stringify({
          action: "update_config",
          filterDbId: params.filterDbId ?? activeFilter?.id,
          chamberCleaningThreshold: params.chamberCleaningThreshold,
          maxSafeOperatingCapacity: params.maxSafeOperatingCapacity,
          thresholdCalibratedFromTesting: params.thresholdCalibratedFromTesting,
        }),
      });
      const data = (await res.json()) as { error?: string; maintenance?: MaintenanceState };
      if (!res.ok) return { ok: false, message: data.error ?? "Failed to update settings." };
      if (data.maintenance) setMaintenance(data.maintenance);
      return { ok: true, message: "Maintenance configuration saved." };
    },
    [demoMode, activeFilter?.id],
  );

  const updateNotificationPreferences = useCallback(
    async (params: Partial<NotificationPreferencesState>) => {
      if (demoMode) {
        setDemoMaintenance((prev) => ({
          ...prev,
          preferences: { ...prev.preferences, ...params },
        }));
        return { ok: true, message: "Notification preferences updated in Demo Mode." };
      }
      const res = await authFetch("/api/maintenance", {
        method: "POST",
        body: JSON.stringify({ action: "update_preferences", ...params }),
      });
      const data = (await res.json()) as { error?: string; maintenance?: MaintenanceState };
      if (!res.ok) return { ok: false, message: data.error ?? "Failed to update preferences." };
      if (data.maintenance) setMaintenance(data.maintenance);
      return { ok: true, message: "Notification channel preferences updated." };
    },
    [demoMode],
  );

  const markNotificationRead = useCallback(
    async (deliveryId?: number) => {
      if (demoMode) {
        const nowIso = new Date().toISOString();
        setDemoMaintenance((prev) => {
          const next = prev.notifications.map((n) =>
            !deliveryId || n.id === deliveryId ? { ...n, readAt: n.readAt ?? nowIso } : n,
          );
          return {
            ...prev,
            notifications: next,
            unreadCount: next.filter((n) => n.channel === "in_dashboard" && !n.readAt).length,
          };
        });
        return;
      }
      const res = await authFetch("/api/maintenance", {
        method: "POST",
        body: JSON.stringify({ action: "mark_notification_read", deliveryId }),
      });
      if (res.ok) {
        const data = (await res.json()) as { maintenance?: MaintenanceState };
        if (data.maintenance) setMaintenance(data.maintenance);
      }
    },
    [demoMode],
  );

  const resolveInAppNotification = useCallback(
    async (deliveryId: number) => {
      if (demoMode) {
        const nowIso = new Date().toISOString();
        setDemoMaintenance((prev) => {
          const next = prev.notifications.map((n) =>
            n.id === deliveryId
              ? {
                  ...n,
                  readAt: n.readAt ?? nowIso,
                  resolvedAt: nowIso,
                  deliveryStatus: "resolved",
                  reminderStatus: "completed",
                  isResolved: true,
                }
              : n,
          );
          return {
            ...prev,
            notifications: next,
            unreadCount: next.filter(
              (n) => n.channel === "in_dashboard" && !n.readAt && !n.isResolved,
            ).length,
          };
        });
        return;
      }
      const res = await authFetch("/api/maintenance", {
        method: "POST",
        body: JSON.stringify({ action: "resolve_notification", deliveryId }),
      });
      if (res.ok) {
        const data = (await res.json()) as { maintenance?: MaintenanceState };
        if (data.maintenance) setMaintenance(data.maintenance);
      }
    },
    [demoMode],
  );

  const markFilterCleaned = useCallback(
    async (wasteWeightGrams = 0, notes?: string) => {
      void wasteWeightGrams;
      if (demoMode) {
        const res = await recordFilterCleaning({
          eventSource: "cleaning_guide",
          notes: notes || "Followed illustrated 5-step filter mesh rinse guide.",
        });
        return res.ok;
      }
      const res = await authFetch("/api/cleaning", {
        method: "POST",
        body: JSON.stringify({
          ...(activeFilter?.id ? { filterId: activeFilter.id } : {}),
          eventType: "filter_cleaning",
          eventSource: "cleaning_guide",
          idempotencyKey: crypto.randomUUID(),
          chamberEmptied: false,
          wasteWeightGrams,
          notes: notes || "Followed illustrated 5-step filter mesh rinse guide.",
        }),
      });
      if (res.ok) {
        await refreshAppData();
        return true;
      }
      return false;
    },
    [demoMode, activeFilter?.id, recordFilterCleaning, refreshAppData],
  );

  const createFibrePouch = useCallback(
    async (params: { userWeightGrams: number; collectionPoint: string; notes?: string }) => {
      if (demoMode) {
        const seq = 901 + demoData.pouches.length;
        const next: FibrePouchItem = {
          id: Date.now(),
          pouchCode: `POUCH-${seq}`,
          pouchQrToken: `pouch_demo_${seq}`,
          userId: 0,
          filterId: 901,
          collectionPoint: params.collectionPoint,
          userWeightGrams: Number(params.userWeightGrams.toFixed(1)),
          partnerWeightGrams: null,
          traceStage: "collected",
          tileReference: null,
          pointsAwarded: 0,
          notes: params.notes ?? null,
          createdAt: new Date().toISOString(),
          receivedAt: null,
          batchedAt: null,
          tileMadeAt: null,
        };
        setDemoData((prev) => ({ ...prev, pouches: [next, ...prev.pouches] }));
        return {
          ok: true,
          message: `Demo pouch ${next.pouchCode} created. Points unlock after partner confirmation.`,
        };
      }
      const res = await authFetch("/api/fibre-bank", {
        method: "POST",
        body: JSON.stringify({
          action: "create_pouch",
          filterId: activeFilter?.id,
          ...params,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok) return { ok: false, message: data.error ?? "Failed to create pouch." };
      await refreshAppData();
      return { ok: true, message: data.message ?? "Pouch QR generated." };
    },
    [demoMode, demoData.pouches.length, activeFilter?.id, refreshAppData],
  );

  const confirmPartnerPouch = useCallback(
    async (params: {
      pouchId?: number;
      pouchCode?: string;
      pouchQrToken?: string;
      partnerWeightGrams: number;
    }) => {
      if (demoMode) {
        const earned = Math.max(10, Math.round(params.partnerWeightGrams * 5));
        setDemoData((prev) => ({
          ...prev,
          pouches: prev.pouches.map((p) =>
            p.id === params.pouchId ||
            (params.pouchCode && p.pouchCode === params.pouchCode.toUpperCase())
              ? {
                  ...p,
                  partnerWeightGrams: params.partnerWeightGrams,
                  traceStage: "received",
                  receivedAt: new Date().toISOString(),
                  pointsAwarded: earned,
                }
              : p,
          ),
        }));
        return { ok: true, message: `Demo receipt confirmed. Awarded ${earned} points.` };
      }
      const res = await authFetch("/api/fibre-bank", {
        method: "POST",
        body: JSON.stringify({ action: "confirm_receipt", ...params }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) return { ok: false, message: data.error ?? "Confirmation failed." };
      await refreshAppData();
      return { ok: true, message: data.message ?? "Pouch receipt confirmed." };
    },
    [demoMode, refreshAppData],
  );

  const advancePouchStage = useCallback(
    async (params: {
      pouchId: number;
      nextStage: "batched" | "tile_made";
      tileReference?: string;
    }) => {
      if (demoMode) {
        setDemoData((prev) => ({
          ...prev,
          pouches: prev.pouches.map((p) =>
            p.id === params.pouchId
              ? {
                  ...p,
                  traceStage: params.nextStage,
                  batchedAt: p.batchedAt ?? new Date().toISOString(),
                  ...(params.nextStage === "tile_made"
                    ? {
                        tileMadeAt: new Date().toISOString(),
                        tileReference: params.tileReference || `TILE-DEMO-${p.pouchCode.slice(-3)}`,
                      }
                    : {}),
                }
              : p,
          ),
        }));
        return { ok: true, message: `Demo pouch moved to ${params.nextStage}.` };
      }
      const res = await authFetch("/api/fibre-bank", {
        method: "POST",
        body: JSON.stringify({ action: "advance_stage", ...params }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) return { ok: false, message: data.error ?? "Stage update failed." };
      await refreshAppData();
      return { ok: true, message: `Updated trace stage to ${params.nextStage}.` };
    },
    [demoMode, refreshAppData],
  );

  const analysis = useMemo(
    () =>
      analyzeRealTimeTelemetry({
        reading: effectiveReading,
        history: effectiveHistory,
        disconnectedError: !demoMode && status === "disconnected" ? lastError : null,
        sensorMode: isFlowOnly ? "flow_only" : "multi_sensor",
      }),
    [effectiveReading, effectiveHistory, demoMode, status, lastError, isFlowOnly],
  );

  const setSettings = useCallback((s: Settings) => {
    setSettingsState(s);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
    } catch {
      // ignore storage errors
    }
  }, []);

  const connectFilterTelemetry = useCallback(
    (opts: ConnectFilterOptions) => {
      if (typeof opts.filterDbId === "number" && Number.isFinite(opts.filterDbId)) {
        setActiveFilterDbId(opts.filterDbId);
      }
      setSettingsState((prev) => {
        const next: Settings = opts.endpoint
          ? {
              mode: "live",
              url: opts.endpoint,
              wsUrl: opts.wsUrl ?? prev.wsUrl,
            }
          : opts.wsUrl
            ? {
                mode: "live",
                url: prev.url,
                wsUrl: opts.wsUrl,
              }
            : {
                ...prev,
                mode: "cloudsql",
              };
        try {
          localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
        } catch {
          // ignore storage errors
        }
        return next;
      });
      setRefreshTick((n) => n + 1);
      appendEvent(
        "QR Connected",
        `App connected to ${opts.deviceId ?? "Micro Trap filter"}${opts.endpoint ? ` (${opts.endpoint})` : " via Cloud Sync"}`,
        "info",
      );
    },
    [appendEvent],
  );

  const refreshNow = useCallback(() => {
    setRefreshTick((n) => n + 1);
    void refreshAppData();
  }, [refreshAppData]);

  const clearHistory = useCallback(() => {
    setHistory([]);
    setEvents([]);
    setReading(emptyReading());
    lastStateRef.current = null;
  }, []);

  const resolvedPublicSupabase = resolvePublicSupabaseConfig(supabasePublicConfig);
  const syncMode: SyncTransportMode =
    typeof navigator !== "undefined" && !navigator.onLine
      ? "offline"
      : realtimeSubscribed
        ? "realtime"
        : user
          ? "polling"
          : resolvedPublicSupabase.configured
            ? "polling"
            : "unconfigured";

  const value: TelemetryContextValue = {
    user,
    accountProfile,
    organisation,
    employeeProfile,
    governmentOrg,
    governmentOfficer,
    activeSessions,
    currentSessionId,
    linkedFilters,
    activeFilterDbId,
    setActiveFilterDbId,
    activeFilter,
    isFlowOnly,
    filterOnline,
    authReady,
    authModalOpen,
    setAuthModalOpen,
    pendingQr,
    setPendingQr,
    signIn,
    signInGoogle,
    signOutUser,
    signOutAllDevices,
    completeCustomAuth,
    refreshSession,
    reading: effectiveReading,
    history: effectiveHistory,
    events,
    analysis,
    insights: analysis.insights,
    settings,
    status: demoMode ? "live" : status,
    lastError,
    activePortal,
    setActivePortal,
    activeScreen,
    setActiveScreen,
    demoMode,
    setDemoMode,
    lastSavedAt,
    washes: effectiveWashes,
    washCoach,
    rinseEstimate,
    alerts: effectiveAlerts,
    fibreBank: effectiveFibreBank,
    managerFleet: effectiveManagerFleet,
    maintenance: demoMode ? demoMaintenance : maintenance,
    refreshAppData,
    tagWash,
    acknowledgeAlert,
    resolveAlert,
    markFilterCleaned,
    recordFilterCleaning,
    confirmChamberCleaning,
    postponeChamberReminder,
    dismissChamberReminder,
    updateMaintenanceConfig,
    updateNotificationPreferences,
    markNotificationRead,
    resolveInAppNotification,
    syncState: {
      mode: syncMode,
      supabaseConfigured: resolvedPublicSupabase.configured,
      realtimeSubscribed,
      lastSyncedAt,
      error: syncError,
    },
    aiState: {
      latestAttempt: aiLatestAttempt,
      latestCompleted: aiLatestCompleted,
      analyses: aiAnalyses,
      geminiConfigured: aiGeminiConfigured,
      modelName: aiModelName,
      loading: aiLoading,
      running: aiRunning,
      error: aiError,
      refresh: refreshAiAnalysis,
      runNow: runAiAnalysisNow,
    },
    automationEvents,
    createFibrePouch,
    confirmPartnerPouch,
    advancePouchStage,
    refreshNow,
    clearHistory,
    setSettings,
    connectFilterTelemetry,
  };

  return <TelemetryCtx.Provider value={value}>{children}</TelemetryCtx.Provider>;
}

export function useOptionalTelemetry() {
  return useContext(TelemetryCtx);
}

export function useTelemetry() {
  const ctx = useContext(TelemetryCtx);
  if (!ctx) throw new Error("useTelemetry must be inside TelemetryProvider");
  return ctx;
}
