import type { ComponentType } from "react";
import {
  Activity,
  AlertTriangle,
  Award,
  Building2,
  GitBranch,
  History,
  Home,
  PackageCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import type { AppScreenId } from "./microtrap-logic";

export type FeatureGroupId = "overview" | "monitoring" | "care" | "recovery";

export interface FeatureGroupMeta {
  id: FeatureGroupId;
  label: string;
}

export const FEATURE_GROUPS: FeatureGroupMeta[] = [
  { id: "overview", label: "Overview" },
  { id: "monitoring", label: "Monitor & Insights" },
  { id: "care", label: "Care & Alerts" },
  { id: "recovery", label: "Recovery & Fleet" },
];

export interface AppFeatureMeta {
  id: AppScreenId;
  labelKey: string;
  group: FeatureGroupId;
  description: string;
  keywords: string[];
  shortcutNumber: string;
  icon: ComponentType<{ className?: string }>;
}

export const APP_FEATURES: AppFeatureMeta[] = [
  {
    id: "home",
    labelKey: "navHome",
    group: "overview",
    description: "Filter health, cleaning cycles, AI prediction, and sync status",
    keywords: ["dashboard", "overview", "status", "chamber", "maintenance"],
    shortcutNumber: "1",
    icon: Home,
  },
  {
    id: "live",
    labelKey: "navLive",
    group: "monitoring",
    description: "Real-time flow rate, mesh load, brush control, and telemetry",
    keywords: ["sensor", "flow", "esp8266", "telemetry", "brush", "stream"],
    shortcutNumber: "2",
    icon: Activity,
  },
  {
    id: "history",
    labelKey: "navHistory",
    group: "monitoring",
    description: "Historical flow trends, wash sessions, and past AI snapshots",
    keywords: ["charts", "logs", "trends", "sessions", "graph"],
    shortcutNumber: "3",
    icon: History,
  },
  {
    id: "coach",
    labelKey: "navCoach",
    group: "monitoring",
    description: "Tag fabric cycles and run Gemini AI clogging insights",
    keywords: ["ai", "gemini", "fabric", "habits", "predictions", "recommendations"],
    shortcutNumber: "4",
    icon: Sparkles,
  },
  {
    id: "alerts",
    labelKey: "navAlerts",
    group: "care",
    description: "Clogging warnings, in-app notifications, and automation log",
    keywords: ["notifications", "warnings", "clogged", "reminders", "n8n"],
    shortcutNumber: "5",
    icon: AlertTriangle,
  },
  {
    id: "cleaning",
    labelKey: "navCleaning",
    group: "care",
    description: "5-step safe filter rinsing and chamber emptying walkthrough",
    keywords: ["guide", "rinse", "chamber", "steps", "safety"],
    shortcutNumber: "6",
    icon: Wrench,
  },
  {
    id: "fibre_bank",
    labelKey: "navFibreBank",
    group: "recovery",
    description: "Log dried microfiber pouches, QR labels, and eco points",
    keywords: ["pouch", "qr", "rewards", "grams", "collection"],
    shortcutNumber: "7",
    icon: PackageCheck,
  },
  {
    id: "trace",
    labelKey: "navTrace",
    group: "recovery",
    description: "Track recovered fibers from collection chamber to recycled tiles",
    keywords: ["lineage", "tiles", "recycle", "chain", "partner"],
    shortcutNumber: "8",
    icon: GitBranch,
  },
  {
    id: "impact",
    labelKey: "navImpact",
    group: "recovery",
    description: "Personal impact summary card and shareable recovery milestone",
    keywords: ["share", "report", "milestone", "sustainability"],
    shortcutNumber: "9",
    icon: Award,
  },
  {
    id: "manager",
    labelKey: "navManager",
    group: "recovery",
    description: "Multi-filter unit overview for hostels, facilities, and homes",
    keywords: ["fleet", "units", "hostel", "devices", "multi"],
    shortcutNumber: "0",
    icon: Building2,
  },
];

const VALID_SCREENS = new Set<AppScreenId>(APP_FEATURES.map((f) => f.id));

export function isValidAppScreenId(value: unknown): value is AppScreenId {
  return typeof value === "string" && VALID_SCREENS.has(value as AppScreenId);
}

export function getFeatureMeta(id: AppScreenId): AppFeatureMeta {
  return APP_FEATURES.find((f) => f.id === id) ?? APP_FEATURES[0]!;
}

export function getFeatureGroupLabel(group: FeatureGroupId): string {
  return FEATURE_GROUPS.find((g) => g.id === group)?.label ?? "Overview";
}

export function parseScreenFromSearch(search: string): AppScreenId | null {
  if (!search) return null;
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  const raw = params.get("screen")?.trim();
  return isValidAppScreenId(raw) ? raw : null;
}

export function getAdjacentScreens(current: AppScreenId): {
  prev: AppFeatureMeta;
  next: AppFeatureMeta;
  index: number;
  total: number;
} {
  const idx = APP_FEATURES.findIndex((f) => f.id === current);
  const safeIdx = idx >= 0 ? idx : 0;
  const total = APP_FEATURES.length;
  const prev = APP_FEATURES[(safeIdx - 1 + total) % total]!;
  const next = APP_FEATURES[(safeIdx + 1) % total]!;
  return { prev, next, index: safeIdx, total };
}

export function filterAppFeatures(
  query: string,
  translate: (key: string) => string,
): AppFeatureMeta[] {
  const q = query.trim().toLowerCase();
  if (!q) return APP_FEATURES;
  return APP_FEATURES.filter((feature) => {
    const label = translate(feature.labelKey).toLowerCase();
    const groupLabel = getFeatureGroupLabel(feature.group).toLowerCase();
    return (
      label.includes(q) ||
      feature.id.includes(q) ||
      feature.description.toLowerCase().includes(q) ||
      groupLabel.includes(q) ||
      feature.keywords.some((kw) => kw.includes(q))
    );
  });
}
