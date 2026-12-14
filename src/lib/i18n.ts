import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

export type AppLanguage = "en" | "kn" | "hi";

export const LANGUAGE_LABELS: Record<AppLanguage, string> = {
  en: "English",
  kn: "ಕನ್ನಡ",
  hi: "हिन्दी",
};

const DICTIONARY: Record<AppLanguage, Record<string, string>> = {
  en: {
    brandName: "Micro Trap",
    tagline: "Catch it. Track it. Reuse it.",
    navHome: "Home",
    navLive: "Live Wash",
    navHistory: "History",
    navCoach: "Wash Coach",
    navAlerts: "Alerts",
    navCleaning: "Cleaning",
    navFibreBank: "Fibre Bank",
    navTrace: "Trace",
    navImpact: "Impact",
    navManager: "Manager",
    demoModeOn: "Demo Mode Active",
    demoModeOff: "Try Demo Mode",
    demoBanner:
      "Simulated Household / Hostel / Partner data — kept completely separate from your real Cloud account.",
    offlineBanner: "Offline — showing your last saved readings.",
    installApp: "Install App",
    onlineLabel: "Filter Online",
    offlineLabel: "Filter Offline",
    measured: "Measured",
    estimated: "Estimated",
    userEntered: "User-entered",
    washesUntilClean: "Washes until cleaning",
    notEnoughData: "Need 2+ completed washes for trend",
    signIn: "Sign in",
    signOut: "Sign out",
    pairFilter: "Pair / Wi-Fi Setup",
    lightMode: "Light",
    darkMode: "Dark",
    noEfficiencyClaim:
      "Capture efficiency percentage is not claimed here because this filter has not yet undergone certified laboratory retention testing.",
  },
  kn: {
    brandName: "ಮೈಕ್ರೋ ಟ್ರ್ಯಾಪ್",
    tagline: "ಹಿಡಿಯಿರಿ. ಗಮನಿಸಿ. ಮರುಬಳಕೆ ಮಾಡಿ.",
    navHome: "ಮುಖಪುಟ",
    navLive: "ಲೈವ್ ವಾಶ್",
    navHistory: "ಇತಿಹಾಸ",
    navCoach: "ವಾಶ್ ಕೋಚ್",
    navAlerts: "ಎಚ್ಚರಿಕೆಗಳು",
    navCleaning: "ಶುಚಿಗೊಳಿಸುವಿಕೆ",
    navFibreBank: "ಫೈಬರ್ ಬ್ಯಾಂಕ್",
    navTrace: "ಟ್ರೇಸ್",
    navImpact: "ಪರಿಣಾಮ",
    navManager: "ಮ್ಯಾನೇಜರ್",
    demoModeOn: "ಡೆಮೊ ಮೋಡ್ ಸಕ್ರಿಯ",
    demoModeOff: "ಡೆಮೊ ನೋಡಿ",
    demoBanner: "ಪ್ರಾಯೋಗಿಕ ಮಾಹಿತಿ — ನಿಮ್ಮ ನಿಜವಾದ ಖಾತೆ ಮತ್ತು ಡೇಟಾದಿಂದ ಸಂಪೂರ್ಣವಾಗಿ ಪ್ರತ್ಯೇಕವಾಗಿದೆ.",
    offlineBanner: "ಆಫ್‌ಲೈನ್ — ಕೊನೆಯದಾಗಿ ಉಳಿಸಿದ ಮಾಹಿತಿಯನ್ನು ತೋರಿಸಲಾಗುತ್ತಿದೆ.",
    installApp: "ಆ್ಯಪ್ ಇನ್‌ಸ್ಟಾಲ್",
    onlineLabel: "ಫಿಲ್ಟರ್ ಆನ್‌ಲೈನ್",
    offlineLabel: "ಫಿಲ್ಟರ್ ಆಫ್‌ಲೈನ್",
    measured: "ಅಳತೆ ಮಾಡಲಾಗಿದೆ",
    estimated: "ಅಂದಾಜು",
    userEntered: "ಬಳಕೆದಾರರು ನಮೂದಿಸಿದ",
    washesUntilClean: "ಶುಚಿಗೊಳಿಸುವ ಮೊದಲು ಉಳಿದ ವಾಶ್‌ಗಳು",
    notEnoughData: "ಅಂದಾಜಿಗಾಗಿ ಕನಿಷ್ಠ 2 ಪೂರ್ಣಗೊಂಡ ವಾಶ್‌ಗಳು ಅಗತ್ಯ",
    signIn: "ಸೈನ್ ಇನ್",
    signOut: "ಸೈನ್ ಔಟ್",
    pairFilter: "ಫಿಲ್ಟರ್ ಜೋಡಿಸಿ / Wi-Fi",
    lightMode: "ಬೆಳಕು",
    darkMode: "ಕತ್ತಲು",
    noEfficiencyClaim:
      "ಈ ಫಿಲ್ಟರ್ ಇನ್ನೂ ಪ್ರಮಾಣೀಕೃತ ಪ್ರಯೋಗಾಲಯ ಪರೀಕ್ಷೆಗೆ ಒಳಪಡದ ಕಾರಣ ಶೇಕಡಾವಾರು ದಕ್ಷತೆಯ ಹಕ್ಕು ಇಲ್ಲಿ ತೋರಿಸಲಾಗಿಲ್ಲ.",
  },
  hi: {
    brandName: "माइक्रो ट्रैप",
    tagline: "पकड़ें। ट्रैक करें। दोबारा उपयोग करें।",
    navHome: "होम",
    navLive: "लाइव वॉश",
    navHistory: "इतिहास",
    navCoach: "वॉश कोच",
    navAlerts: "अलर्ट",
    navCleaning: "सफ़ाई गाइड",
    navFibreBank: "फ़ाइबर बैंक",
    navTrace: "ट्रेस",
    navImpact: "प्रभाव",
    navManager: "मैनेजर",
    demoModeOn: "डेमो मोड चालू",
    demoModeOff: "डेमो देखें",
    demoBanner: "सिमुलेटेड डेमो डेटा — यह आपके वास्तविक क्लाउड खाते से पूरी तरह अलग है।",
    offlineBanner: "ऑफ़लाइन — अंतिम सहेजा गया डेटा दिखाया जा रहा है।",
    installApp: "ऐप इंस्टॉल करें",
    onlineLabel: "फ़िल्टर ऑनलाइन",
    offlineLabel: "फ़िल्टर ऑफ़लाइन",
    measured: "मापा गया",
    estimated: "अनुमानित",
    userEntered: "उपयोगकर्ता द्वारा दर्ज",
    washesUntilClean: "सफ़ाई से पहले अनुमानित धुलाई",
    notEnoughData: "अनुमान के लिए कम से कम 2 पूरी धुलाई आवश्यक हैं",
    signIn: "साइन इन",
    signOut: "साइन आउट",
    pairFilter: "फ़िल्टर जोड़ें / Wi-Fi",
    lightMode: "लाइट",
    darkMode: "डार्क",
    noEfficiencyClaim:
      "यहाँ कैप्चर दक्षता प्रतिशत का दावा नहीं किया गया है क्योंकि इस फ़िल्टर का अभी प्रमाणित प्रयोगशाला परीक्षण नहीं हुआ है।",
  },
};

interface LanguageContextValue {
  lang: AppLanguage;
  setLang: (lang: AppLanguage) => void;
  t: (key: string) => string;
  theme: "light" | "dark";
  toggleTheme: () => void;
}

const LanguageCtx = createContext<LanguageContextValue | null>(null);
const LANG_STORAGE_KEY = "microtrap.lang";
const THEME_STORAGE_KEY = "microtrap.theme";

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<AppLanguage>("en");
  const [theme, setThemeState] = useState<"light" | "dark">("light");

  useEffect(() => {
    try {
      const savedLang = localStorage.getItem(LANG_STORAGE_KEY);
      if (savedLang === "en" || savedLang === "kn" || savedLang === "hi") {
        setLangState(savedLang);
      }
      const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
      const prefersDark =
        typeof window !== "undefined" &&
        window.matchMedia &&
        window.matchMedia("(prefers-color-scheme: dark)").matches;
      const initialTheme: "light" | "dark" =
        savedTheme === "dark" || (!savedTheme && prefersDark) ? "dark" : "light";
      setThemeState(initialTheme);
      document.documentElement.classList.toggle("dark", initialTheme === "dark");
    } catch {
      // ignore storage errors
    }
  }, []);

  const setLang = useCallback((next: AppLanguage) => {
    setLangState(next);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      document.documentElement.classList.toggle("dark", next === "dark");
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const t = useCallback(
    (key: string) => DICTIONARY[lang][key] ?? DICTIONARY.en[key] ?? key,
    [lang],
  );

  return createElement(
    LanguageCtx.Provider,
    { value: { lang, setLang, t, theme, toggleTheme } },
    children,
  );
}

export function useAppLocale() {
  const ctx = useContext(LanguageCtx);
  if (!ctx) throw new Error("useAppLocale must be inside LanguageProvider");
  return ctx;
}
