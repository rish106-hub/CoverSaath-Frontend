"use client";

import { adapters } from "@/adapters";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type Theme = "light" | "dark";
/** What the person chose. "system" follows the OS setting and is never the resolved `theme`. */
export type ThemePref = Theme | "system";
export const THEME_KEY = "knowvia-theme";

/** `persist: false` is for a caller that saves the theme itself (the Settings page, which shows the save state). */
type Ctx = {
  theme: Theme;
  pref: ThemePref;
  setTheme: (p: ThemePref, opts?: { persist?: boolean }) => void;
  toggle: () => void;
};
const ThemeContext = createContext<Ctx>({ theme: "light", pref: "system", setTheme: () => {}, toggle: () => {} });

// jsdom and old browsers have no matchMedia: "system" then resolves to light, the same fallback as themeInitScript.
function osDarkQuery(): MediaQueryList | null {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
}
const resolveTheme = (p: ThemePref): Theme => (p === "system" ? (osDarkQuery()?.matches ? "dark" : "light") : p);

/**
 * Inline script run before paint so the stored theme applies with no flash. With nothing stored
 * (first visit) it follows the OS setting; an explicit stored choice always wins.
 */
export const themeInitScript = `try{var t=localStorage.getItem("${THEME_KEY}");if(t!=="dark"&&t!=="light"){t=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}document.documentElement.setAttribute("data-theme",t)}catch(e){document.documentElement.setAttribute("data-theme","light")}`;

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("light");
  const [pref, setPrefState] = useState<ThemePref>("system");

  useEffect(() => {
    // Sync React state with what the init script applied before paint. This never calls setTheme, so mounting
    // neither changes data-theme nor saves anything.
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(THEME_KEY);
    } catch {
      /* storage unavailable: treat as no stored choice */
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPrefState(stored === "light" || stored === "dark" || stored === "system" ? stored : "system");
    if (document.documentElement.getAttribute("data-theme") === "dark") setThemeState("dark");
  }, []);

  // While the choice is System, the page follows the OS setting live.
  useEffect(() => {
    if (pref !== "system") return;
    const mql = osDarkQuery();
    if (!mql) return;
    const follow = () => {
      const next: Theme = mql.matches ? "dark" : "light";
      setThemeState(next);
      document.documentElement.setAttribute("data-theme", next);
    };
    mql.addEventListener("change", follow);
    return () => mql.removeEventListener("change", follow);
  }, [pref]);

  const setTheme = useCallback((p: ThemePref, opts?: { persist?: boolean }) => {
    const resolved = resolveTheme(p);
    setPrefState(p);
    setThemeState(resolved);
    document.documentElement.setAttribute("data-theme", resolved);
    try {
      localStorage.setItem(THEME_KEY, p);
    } catch {
      /* storage unavailable: theme still applies for this visit */
    }
    // localStorage above is only a cache that avoids a flash; the stored preference is the backend's. Signed out: nothing to save.
    if (opts?.persist !== false) adapters.preferences.update({ theme: p }).catch(() => undefined);
  }, []);

  // The "t" shortcut always lands on an explicit light or dark, the opposite of what is showing now.
  const toggle = useCallback(() => setTheme(theme === "dark" ? "light" : "dark"), [theme, setTheme]);
  const value = useMemo(() => ({ theme, pref, setTheme, toggle }), [theme, pref, setTheme, toggle]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
