import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { settings as settingsApi } from "@/lib/api";
import type { SettingKey } from "@/lib/api";
import { setDateStyle, setFinancialYearStart } from "@/lib/dates";
import type { DateStyle } from "@/lib/dates";
import { setNumberLocale } from "@/lib/money";

// "amoled" is the dark theme on a pure black background. "system" follows
// the device and picks between light and dark.
export type Theme = "light" | "dark" | "amoled" | "system";

interface Preferences {
  theme: Theme;
  // Currency preselected in new forms.
  defaultCurrency: string;
  // BCP 47 locale for digit grouping and dates. Undefined follows the device.
  locale: string | undefined;
  // First month of the financial year, 1 to 12.
  financialYearStartMonth: number;
  landingPage: string;
  dateStyle: DateStyle;
  // Lock after this many minutes without input. Zero turns it off.
  autoLockMinutes: number;
  notificationsEnabled: boolean;
  // How many days ahead of a due date a reminder is shown.
  notifyDaysBefore: number;
  // Saves one setting and updates the app straight away.
  update: (key: SettingKey, value: string) => Promise<void>;
}

const PreferencesContext = createContext<Preferences | null>(null);

// The theme is also remembered outside the database. It is not sensitive, and
// it lets the unlock screen match the user's choice before the data is open.
const THEME_STORAGE_KEY = "ledgerly.theme";

export function storedTheme(): Theme {
  const saved = localStorage.getItem(THEME_STORAGE_KEY);
  return saved === "light" || saved === "dark" || saved === "amoled" ? saved : "system";
}

// Sets the colour scheme on the document, following the device for "system".
export function applyTheme(theme: Theme) {
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const resolved = theme === "system" ? (prefersDark ? "dark" : "light") : theme;
  localStorage.setItem(THEME_STORAGE_KEY, theme);
  if (document.documentElement.dataset.theme === resolved) {
    return;
  }
  const swap = () => {
    document.documentElement.dataset.theme = resolved;
  };
  // Cross-fade when the web view can, and when a theme is already showing:
  // the very first paint should not wait for an animation.
  const fade = document.documentElement.dataset.theme && "startViewTransition" in document;
  if (fade && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    document.startViewTransition(swap);
  } else {
    swap();
  }
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [values, setValues] = useState<Partial<Record<SettingKey, string>>>({});
  const [ready, setReady] = useState(false);

  useEffect(() => {
    settingsApi
      .all()
      .then(setValues)
      .finally(() => setReady(true));
  }, []);

  const theme = (values.theme as Theme | undefined) ?? storedTheme();

  useEffect(() => {
    applyTheme(theme);
    if (theme !== "system") {
      return;
    }
    // Follow the device if it switches between light and dark while open.
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = () => applyTheme("system");
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
  }, [theme]);

  const update = useCallback(async (key: SettingKey, value: string) => {
    await settingsApi.set(key, value);
    setValues((current) => ({ ...current, [key]: value }));
  }, []);

  // Hand the formatting choices to the date and money helpers before any screen
  // renders with them. Assigning the same value again is harmless.
  const dateStyle = (values.date_format as DateStyle | undefined) ?? "locale";
  const financialYearStartMonth = Number(values.financial_year_start_month ?? 4);
  setDateStyle(dateStyle);
  setFinancialYearStart(financialYearStartMonth);
  setNumberLocale(values.number_locale || undefined);

  const preferences = useMemo<Preferences>(
    () => ({
      theme,
      defaultCurrency: values.default_currency ?? "INR",
      locale: values.number_locale || undefined,
      financialYearStartMonth,
      // Version 0.1.0 saved the dashboard as "/".
      landingPage: !values.landing_page || values.landing_page === "/" ? "/dashboard" : values.landing_page,
      dateStyle,
      autoLockMinutes: Number(values.auto_lock_minutes ?? 0),
      notificationsEnabled: values.notifications_enabled === "true",
      notifyDaysBefore: Number(values.notify_days_before ?? 1),
      update,
    }),
    [theme, values, update, dateStyle, financialYearStartMonth],
  );

  if (!ready) {
    return null;
  }
  return <PreferencesContext.Provider value={preferences}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): Preferences {
  const preferences = useContext(PreferencesContext);
  if (!preferences) {
    throw new Error("usePreferences must be used inside PreferencesProvider");
  }
  return preferences;
}
