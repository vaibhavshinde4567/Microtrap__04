import { useEffect, useState } from "react";
import { Download, Globe, Moon, Share2, Sun, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LANGUAGE_LABELS, useAppLocale, type AppLanguage } from "@/lib/i18n";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIos, setIsIos] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as { standalone?: boolean }).standalone === true;
    setIsInstalled(standalone);

    const ua = window.navigator.userAgent;
    setIsIos(/iPad|iPhone|iPod/.test(ua) && !(window as { MSStream?: unknown }).MSStream);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const triggerInstall = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    canPrompt: Boolean(deferredPrompt),
    isInstalled,
    isIos,
    triggerInstall,
  };
}

export function PWAInstallButton() {
  const { t } = useAppLocale();
  const { canPrompt, isInstalled, isIos, triggerInstall } = usePWAInstall();
  const [iosHelpOpen, setIosHelpOpen] = useState(false);

  if (isInstalled) return null;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="min-h-[44px] gap-1.5 whitespace-nowrap px-2.5 sm:min-h-[36px] sm:px-3"
        onClick={() => {
          if (canPrompt) {
            void triggerInstall();
          } else {
            setIosHelpOpen(true);
          }
        }}
        title={t("installApp")}
      >
        <Download className="h-4 w-4 text-primary" />
        <span className="hidden md:inline">{t("installApp")}</span>
      </Button>

      <Dialog open={iosHelpOpen} onOpenChange={setIosHelpOpen}>
        <DialogContent className="max-w-sm rounded-3xl p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <Download className="h-4 w-4 text-primary" />
              Install Micro Trap App
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm text-muted-foreground">
            {isIos ? (
              <ol className="list-decimal space-y-2 pl-5 text-foreground">
                <li>
                  Tap the <Share2 className="inline h-4 w-4 text-primary" /> <strong>Share</strong>{" "}
                  button in Safari.
                </li>
                <li>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong>Add</strong> to launch Micro Trap full-screen offline.
                </li>
              </ol>
            ) : (
              <ol className="list-decimal space-y-2 pl-5 text-foreground">
                <li>
                  Open your browser menu (<strong>⋮</strong> or address bar install icon).
                </li>
                <li>
                  Select <strong>Install Micro Trap</strong> or <strong>Add to Home screen</strong>.
                </li>
              </ol>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ThemeToggle() {
  const { theme, toggleTheme, t } = useAppLocale();
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px]"
      onClick={toggleTheme}
      aria-label={theme === "dark" ? t("lightMode") : t("darkMode")}
      title={theme === "dark" ? t("lightMode") : t("darkMode")}
    >
      {theme === "dark" ? <Sun className="h-4 w-4 text-warn" /> : <Moon className="h-4 w-4" />}
    </Button>
  );
}

export function LanguageSelector() {
  const { lang, setLang } = useAppLocale();
  return (
    <label className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border bg-card px-2 text-xs font-medium text-foreground sm:min-h-[36px]">
      <Globe className="h-3.5 w-3.5 shrink-0 text-primary" />
      <select
        aria-label="Language"
        value={lang}
        onChange={(e) => setLang(e.target.value as AppLanguage)}
        className="bg-transparent py-1 pr-1 text-xs font-semibold outline-none"
      >
        {(Object.keys(LANGUAGE_LABELS) as AppLanguage[]).map((code) => (
          <option key={code} value={code} className="bg-card text-foreground">
            {LANGUAGE_LABELS[code]}
          </option>
        ))}
      </select>
    </label>
  );
}

export function OfflineBanner({ lastSavedAt }: { lastSavedAt: string | null }) {
  const { t } = useAppLocale();
  const [online, setOnline] = useState(true);

  useEffect(() => {
    if (typeof navigator === "undefined") return;
    setOnline(navigator.onLine);
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  if (online) return null;

  return (
    <div
      role="status"
      className="border-b border-warn/40 bg-warn/15 px-4 py-2 text-center text-xs font-medium text-foreground"
    >
      <span className="inline-flex items-center gap-1.5">
        <WifiOff className="h-3.5 w-3.5 text-warn" />
        {t("offlineBanner")}
        {lastSavedAt ? ` (${new Date(lastSavedAt).toLocaleString()})` : ""}
      </span>
    </div>
  );
}
