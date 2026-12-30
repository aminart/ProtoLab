import { useEffect, useState } from "react";

type Theme = "light" | "dark";

declare global {
  interface Window {
    /** Posé par night-navy/theme-toggle (importé dans main.tsx). */
    NightNavy?: { current: () => Theme; set: (theme: Theme | null) => void; toggle: () => void };
  }
}

/** Le thème clair ou sombre du design system Night Navy ; sans choix, il suit le système. */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => window.NightNavy?.current() ?? "light");

  useEffect(() => {
    const sync = () => setTheme(window.NightNavy?.current() ?? "light");
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    document.documentElement.addEventListener("nn-themechange", sync);
    media?.addEventListener("change", sync);
    return () => {
      document.documentElement.removeEventListener("nn-themechange", sync);
      media?.removeEventListener("change", sync);
    };
  }, []);

  return { theme, toggleTheme: () => window.NightNavy?.toggle() };
}
