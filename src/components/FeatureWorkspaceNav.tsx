import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Home, Search, X } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import {
  APP_FEATURES,
  FEATURE_GROUPS,
  filterAppFeatures,
  getAdjacentScreens,
  getFeatureGroupLabel,
  getFeatureMeta,
} from "@/lib/navigation";
import { useTelemetry } from "@/store/telemetry";
import { useAppLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface QuickSwitcherProps {
  open: boolean;
  onClose: () => void;
}

export function FeatureQuickSwitcher({ open, onClose }: QuickSwitcherProps) {
  const { activeScreen, setActiveScreen, setActivePortal, alerts, maintenance } = useTelemetry();
  const { t } = useAppLocale();
  const [query, setQuery] = useState("");
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const openAlertsCount =
    alerts.filter((a) => !a.resolved).length +
    maintenance.notifications.filter((n) => !n.isResolved).length;

  const matches = useMemo(() => filterAppFeatures(query, t), [query, t]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setHighlightedIdx(0);
      return;
    }
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    setHighlightedIdx(0);
  }, [query]);

  const selectFeature = (id: (typeof APP_FEATURES)[number]["id"]) => {
    setActivePortal("user");
    setActiveScreen(id);
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-4 pt-16 backdrop-blur-xs sm:pt-24"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label="Switch app feature"
        >
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-lg overflow-hidden rounded-2xl border bg-card shadow-soft"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 border-b px-4 py-3">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    onClose();
                  } else if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setHighlightedIdx((i) => (matches.length ? (i + 1) % matches.length : 0));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setHighlightedIdx((i) =>
                      matches.length ? (i - 1 + matches.length) % matches.length : 0,
                    );
                  } else if (e.key === "Enter" && matches[highlightedIdx]) {
                    e.preventDefault();
                    selectFeature(matches[highlightedIdx]!.id);
                  }
                }}
                placeholder="Jump to feature (e.g. Live Wash, Alerts, AI, Fibre Bank)..."
                className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              <button
                type="button"
                onClick={onClose}
                aria-label="Close feature switcher"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[60vh] overflow-y-auto p-2">
              {matches.length === 0 ? (
                <p className="px-3 py-8 text-center text-xs text-muted-foreground">
                  No matching features found for &ldquo;{query}&rdquo;.
                </p>
              ) : (
                <ul className="space-y-1">
                  {matches.map((item, idx) => {
                    const Icon = item.icon;
                    const isCurrent = activeScreen === item.id;
                    const isHighlighted = idx === highlightedIdx;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onMouseEnter={() => setHighlightedIdx(idx)}
                          onClick={() => selectFeature(item.id)}
                          className={cn(
                            "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition",
                            isHighlighted
                              ? "bg-primary/10 text-foreground"
                              : "text-foreground hover:bg-muted/60",
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className={cn(
                                "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
                                isCurrent
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "bg-muted/50 text-primary",
                              )}
                            >
                              <Icon className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold">
                                {t(item.labelKey)}
                                {item.id === "alerts" && openAlertsCount > 0 && (
                                  <span className="ml-2 font-mono text-xs text-critical tabular-nums">
                                    ({openAlertsCount})
                                  </span>
                                )}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {getFeatureGroupLabel(item.group)} · {item.description}
                              </p>
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                            {isCurrent ? "Active" : `Alt+${item.shortcutNumber}`}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="flex items-center justify-between border-t bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground">
              <span>↑↓ Navigate · Enter Open · Esc Close</span>
              <span className="font-mono">⌘K / Ctrl+K</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

interface WorkspaceSidebarProps {
  onOpenSwitcher: () => void;
}

export function WorkspaceSidebar({ onOpenSwitcher }: WorkspaceSidebarProps) {
  const { activeScreen, setActiveScreen, alerts, maintenance } = useTelemetry();
  const { t } = useAppLocale();
  const openAlertsCount =
    alerts.filter((a) => !a.resolved).length +
    maintenance.notifications.filter((n) => !n.isResolved).length;

  return (
    <aside
      aria-label="Workspace features"
      className="hidden lg:flex lg:w-60 xl:w-64 shrink-0 flex-col gap-3 self-start sticky top-20 rounded-2xl border bg-card p-3 shadow-soft"
    >
      <button
        type="button"
        onClick={onOpenSwitcher}
        className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl border bg-muted/40 px-3 py-2 text-xs text-muted-foreground transition hover:border-primary/40 hover:text-foreground"
      >
        <span className="flex items-center gap-2 truncate">
          <Search className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Switch feature…</span>
        </span>
        <kbd className="shrink-0 font-mono text-[10px] text-muted-foreground">⌘K</kbd>
      </button>

      <nav aria-label="Screens" className="space-y-4">
        {FEATURE_GROUPS.map((group) => {
          const items = APP_FEATURES.filter((f) => f.group === group.id);
          return (
            <div key={group.id} className="space-y-1">
              <p className="px-2.5 text-[11px] font-semibold tracking-wide text-muted-foreground">
                {group.label}
              </p>
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = activeScreen === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => setActiveScreen(item.id)}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "group flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition",
                          active
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Icon className="h-4 w-4 shrink-0" />
                          <span className="truncate">{t(item.labelKey)}</span>
                        </span>
                        {item.id === "alerts" && openAlertsCount > 0 ? (
                          <span
                            className={cn(
                              "shrink-0 font-mono text-[11px] font-bold tabular-nums",
                              active ? "text-primary-foreground" : "text-critical",
                            )}
                          >
                            {openAlertsCount}
                          </span>
                        ) : (
                          <span
                            className={cn(
                              "shrink-0 font-mono text-[10px] opacity-0 transition-opacity group-hover:opacity-100",
                              active ? "text-primary-foreground/80" : "text-muted-foreground",
                            )}
                          >
                            {item.shortcutNumber}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>
    </aside>
  );
}

interface FeatureContextBarProps {
  onOpenSwitcher: () => void;
}

export function FeatureContextBar({ onOpenSwitcher }: FeatureContextBarProps) {
  const { activeScreen, setActiveScreen } = useTelemetry();
  const { t } = useAppLocale();
  const current = getFeatureMeta(activeScreen);
  const { prev, next, index, total } = getAdjacentScreens(activeScreen);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card px-4 py-3 shadow-soft">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {activeScreen !== "home" && (
            <>
              <button
                type="button"
                onClick={() => setActiveScreen("home")}
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline whitespace-nowrap shrink-0"
              >
                <Home className="h-3.5 w-3.5" />
                {t("navHome")}
              </button>
              <span aria-hidden="true">/</span>
            </>
          )}
          <span className="whitespace-nowrap shrink-0">{getFeatureGroupLabel(current.group)}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
            {index + 1}/{total}
          </span>
        </div>
        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <h2 className="font-display text-base font-bold text-foreground sm:text-lg whitespace-nowrap">
            {t(current.labelKey)}
          </h2>
          <p className="truncate text-xs text-muted-foreground">{current.description}</p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenSwitcher}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border bg-muted/40 px-3 text-xs font-semibold text-foreground transition hover:bg-muted whitespace-nowrap shrink-0 lg:hidden"
        >
          <Search className="h-3.5 w-3.5" />
          Switch
        </button>

        <div className="inline-flex items-center rounded-xl border bg-muted/30 p-0.5">
          <button
            type="button"
            onClick={() => setActiveScreen(prev.id)}
            title={`Previous: ${t(prev.labelKey)}`}
            aria-label={`Previous feature: ${t(prev.labelKey)}`}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition hover:bg-card hover:text-foreground whitespace-nowrap shrink-0"
          >
            <ChevronLeft className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline max-w-[96px] truncate">{t(prev.labelKey)}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveScreen(next.id)}
            title={`Next: ${t(next.labelKey)}`}
            aria-label={`Next feature: ${t(next.labelKey)}`}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition hover:bg-card hover:text-foreground whitespace-nowrap shrink-0"
          >
            <span className="hidden sm:inline max-w-[96px] truncate">{t(next.labelKey)}</span>
            <ChevronRight className="h-4 w-4 shrink-0" />
          </button>
        </div>
      </div>
    </div>
  );
}
