// src/lib/theme/themeControl.ts — Centralized Dual-Theme Controller
// Supports 3 states ("light" | "dark" | "system") with 0ms 1-frame transition suppression.

export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "cadence-theme";
const LEGACY_KEY = "color-scheme";

export function readThemePreference(): ThemePreference {
  if (typeof window === "undefined") return "system";
  try {
    const val = window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_KEY);
    if (val === "light" || val === "dark" || val === "system") return val;
  } catch {
    // ignore storage errors
  }
  return "system";
}

export function resolveTheme(pref: ThemePreference): ResolvedTheme {
  if (pref === "light" || pref === "dark") return pref;
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "light";
}

export function applyThemePreference(pref: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(pref);
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    root.classList.add("cadence-theme-switching");
    root.setAttribute("data-theme", resolved);

    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (meta) {
      meta.content = pref === "system" ? "light dark" : pref;
    }

    try {
      if (pref === "system") {
        window.localStorage.removeItem(STORAGE_KEY);
        window.localStorage.removeItem(LEGACY_KEY);
      } else {
        window.localStorage.setItem(STORAGE_KEY, pref);
        window.localStorage.setItem(LEGACY_KEY, pref);
      }
    } catch {
      // ignore storage errors
    }

    window.requestAnimationFrame(() => {
      root.classList.remove("cadence-theme-switching");
    });

    window.dispatchEvent(
      new CustomEvent("cadence:theme-change", { detail: { pref, resolved } }),
    );
  }
  return resolved;
}

export function toggleResolvedTheme(): ResolvedTheme {
  const current = resolveTheme(readThemePreference());
  const next: ResolvedTheme = current === "dark" ? "light" : "dark";
  return applyThemePreference(next);
}
