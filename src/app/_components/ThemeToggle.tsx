"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import {
  readThemePreference,
  resolveTheme,
  toggleResolvedTheme,
  type ResolvedTheme,
} from "@/lib/theme/themeControl";

export function ThemeToggle({
  onToggled,
  className = "",
}: {
  onToggled?: (next: ResolvedTheme) => void;
  className?: string;
}) {
  const [resolved, setResolved] = useState<ResolvedTheme>("light");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    setResolved(resolveTheme(readThemePreference()));

    const onChange = () => setResolved(resolveTheme(readThemePreference()));
    window.addEventListener("cadence:theme-change", onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener("cadence:theme-change", onChange);
      window.removeEventListener("storage", onChange);
    };
  }, []);

  function handleToggle() {
    const next = toggleResolvedTheme();
    setResolved(next);
    onToggled?.(next);
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label={mounted && resolved === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      title="Toggle dark mode (⌘⇧L)"
      className={`inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)] cursor-pointer transition-colors duration-120 ${className}`}
    >
      {mounted && resolved === "dark" ? (
        <Sun size={15} strokeWidth={1.75} aria-hidden="true" />
      ) : (
        <Moon size={15} strokeWidth={1.75} aria-hidden="true" />
      )}
    </button>
  );
}
