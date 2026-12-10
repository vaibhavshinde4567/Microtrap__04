import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import {
  fetchReading,
  parseReading,
  type DataSource,
  type EspFlowSample,
  type FilterState,
  type FlowReadingsResponse,
  type Reading,
} from "@/lib/esp32";
import {
  analyzeRealTimeTelemetry,
  type RealTimeAnalysis,
  type RealTimeInsight,
  type Severity,
  type TelemetryPoint,
} from "@/lib/analysis";
import { auth, authFetch, logOut, signInWithGoogle } from "@/lib/firebase";

export type Mode = DataSource;
export type ConnStatus = "live" | "cloudsql" | "disconnected";
export type HistoryPoint = TelemetryPoint;
export type Insight = RealTimeInsight;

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

interface TelemetryContextValue {
  user: User | null;
  authReady: boolean;
  signIn: () => Promise<void>;
  signOutUser: () => Promise<void>;
  reading: Reading;
  history: HistoryPoint[];
  events: LogEvent[];
  analysis: RealTimeAnalysis;
  insights: Insight[];
  settings: Settings;
  status: ConnStatus;
  lastError: string | null;
  refreshNow: () => void;
  clearHistory: () => void;
  setSettings: (s: Settings) => void;
}

const TelemetryCtx = createContext<TelemetryContextValue | null>(null);
const SETTINGS_KEY = "hydrofiber.settings";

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
});

function sampleToReading(sample: EspFlowSample): Reading {
  const flow = Math.max(0, sample.flow);
  const load = sample.filterLoad ?? 0;
  const turbidity = sample.turbidity ?? 0;
  const pressure = sample.pressure ?? 0;
  const brushActive = Boolean(sample.brushActive);
  const state: FilterState =
    sample.state ?? (brushActive ? "CLEANING" : flow <= 0.1 && load < 40 ? "IDLE" : "NORMAL");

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
  };
}

export function TelemetryProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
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
  const [refreshTick, setRefreshTick] = useState(0);

  const lastStateRef = useRef<FilterState | null>(null);
  const evtIdRef = useRef(1);
  const lastArchiveAtRef = useRef(0);
  const userRef = useRef<User | null>(null);
  userRef.current = user;

  const appendEvent = useCallback((type: string, message: string, severity: Severity = "info") => {
    setEvents((prev) =>
      [{ id: evtIdRef.current++, time: Date.now(), type, message, severity }, ...prev].slice(0, 40),
    );
  }, []);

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
    } catch {
      // ignore invalid stored settings
    }

    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  const signIn = useCallback(async () => {
    await signInWithGoogle();
  }, []);

  const signOutUser = useCallback(async () => {
    await logOut();
  }, []);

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
        archiveToCloud &&
        userRef.current &&
        (stateChanged || now - lastArchiveAtRef.current >= 10_000)
      ) {
        lastArchiveAtRef.current = now;
        void authFetch("/api/flow-readings", {
          method: "POST",
          body: JSON.stringify({
            flow: r.flow,
            turbidity: r.turbidity,
            pressure: r.pressure,
            filterLoad: r.filterLoad,
            collectionLevel: r.collectionLevel,
            brushActive: r.brushActive,
            ...(r.cleaningDone !== undefined ? { cleaningDone: r.cleaningDone } : {}),
            state: r.state,
          }),
        }).catch(() => {
          // do not interrupt live ESP32 stream if cloud archive fails
        });
      }
    },
    [appendEvent],
  );

  useEffect(() => {
    if (settings.mode === "cloudsql") {
      if (!user) {
        setStatus("disconnected");
        setLastError("Sign in with Google to load real-time Cloud SQL readings.");
        setReading(emptyReading());
        setHistory([]);
        return;
      }

      let alive = true;
      const pollCloud = async () => {
        try {
          const res = await authFetch("/api/flow-readings", { cache: "no-store" });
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
          if (!alive) return;
          setStatus("disconnected");
          setLastError(err instanceof Error ? err.message : "Failed to load cloud readings");
        }
      };

      void pollCloud();
      const id = setInterval(() => void pollCloud(), 5000);
      return () => {
        alive = false;
        clearInterval(id);
      };
    }

    // Live ESP32 HTTP / WebSocket polling
    let alive = true;
    let ws: WebSocket | null = null;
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
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 1500);
      try {
        const r = await fetchReading(settings.url, ctrl.signal);
        onSuccess(r);
      } catch (err) {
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
      clearInterval(id);
      ws?.close();
    };
  }, [settings.mode, settings.url, settings.wsUrl, user, refreshTick, recordRealReading]);

  const analysis = useMemo(
    () =>
      analyzeRealTimeTelemetry({
        reading,
        history,
        disconnectedError: status === "disconnected" ? lastError : null,
      }),
    [reading, history, status, lastError],
  );

  const setSettings = useCallback((s: Settings) => {
    setSettingsState(s);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
    } catch {
      // ignore storage errors
    }
  }, []);

  const refreshNow = useCallback(() => setRefreshTick((n) => n + 1), []);

  const clearHistory = useCallback(() => {
    setHistory([]);
    setEvents([]);
    setReading(emptyReading());
    lastStateRef.current = null;
  }, []);

  const value: TelemetryContextValue = {
    user,
    authReady,
    signIn,
    signOutUser,
    reading,
    history,
    events,
    analysis,
    insights: analysis.insights,
    settings,
    status,
    lastError,
    refreshNow,
    clearHistory,
    setSettings,
  };

  return <TelemetryCtx.Provider value={value}>{children}</TelemetryCtx.Provider>;
}

export function useTelemetry() {
  const ctx = useContext(TelemetryCtx);
  if (!ctx) throw new Error("useTelemetry must be inside TelemetryProvider");
  return ctx;
}
