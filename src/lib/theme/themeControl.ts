// src/lib/theme/themeControl.ts — Centralized Dual-Theme Controller
// Dark is the product's default: a visitor with nothing stored gets dark, not
// their OS. "System" is still offered in Settings, and it means what it says:
// it follows the OS, but only once someone picks it on purpose.
// 0ms 1-frame transition suppression on every switch.

export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "cadence-theme";
const LEGACY_KEY = "color-scheme";

export function readThemePreference(): ThemePreference {
  if (typeof window === "undefined") return "dark";
  try {
    const val = window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_KEY);
    if (val === "light" || val === "dark" || val === "system") return val;
  } catch {
    // ignore storage errors
  }
  return "dark";
}

/** Dark is the default. "System" follows the OS, but only when picked. */
export function resolveTheme(pref: ThemePreference): ResolvedTheme {
  if (pref === "light" || pref === "dark") return pref;
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "dark";
}

export function applyThemePreference(pref: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(pref);
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    root.classList.add("cadence-theme-switching");
    root.setAttribute("data-theme", resolved);

    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (meta) {
      meta.content = resolved;
    }

    try {
      window.localStorage.setItem(STORAGE_KEY, pref);
      window.localStorage.setItem(LEGACY_KEY, pref);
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
