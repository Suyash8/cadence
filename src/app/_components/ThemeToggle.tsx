"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

type StoredScheme = "light" | "dark" | null;

function readStoredScheme(): StoredScheme {
  try {
    const val = window.localStorage.getItem("color-scheme");
    return val === "light" || val === "dark" ? val : null;
  } catch {
    return null;
  }
}

function getSystemScheme(): "light" | "dark" {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyRootTheme(stored: StoredScheme): void {
  const root = document.documentElement;
  if (stored === "light" || stored === "dark") {
    root.setAttribute("data-theme", stored);
  } else {
    root.removeAttribute("data-theme");
  }
}

export function ThemeToggle() {
  const [stored, setStored] = useState<StoredScheme>(null);
  const [systemScheme, setSystemScheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    const initialStored = readStoredScheme();
    const initialSys = getSystemScheme();
    setStored(initialStored);
    setSystemScheme(initialSys);
    applyRootTheme(initialStored);

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onMediaChange = (e: MediaQueryListEvent) => {
      setSystemScheme(e.matches ? "dark" : "light");
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === "color-scheme") {
        const nextStored = readStoredScheme();
        setStored(nextStored);
        applyRootTheme(nextStored);
      }
    };

    media.addEventListener("change", onMediaChange);
    window.addEventListener("storage", onStorage);
    return () => {
      media.removeEventListener("change", onMediaChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const renderedScheme = stored ?? systemScheme;

  function handleToggle(): void {
    const currentSys = getSystemScheme();
    const currentRendered = stored ?? currentSys;
    const target: "light" | "dark" = currentRendered === "dark" ? "light" : "dark";

    const nextStored: StoredScheme = target === currentSys ? null : target;
    try {
      if (nextStored === null) {
        window.localStorage.removeItem("color-scheme");
      } else {
        window.localStorage.setItem("color-scheme", nextStored);
      }
    } catch {
      // Proceed updating DOM even if storage is blocked
    }
    setStored(nextStored);
    applyRootTheme(nextStored);
  }

  const nextLabel = renderedScheme === "dark" ? "Light" : "Dark";

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label={`Switch to ${nextLabel} mode`}
      title={`Switch to ${nextLabel} mode`}
      className="cadence-btn-secondary p-1.5 inline-flex items-center justify-center"
    >
      {renderedScheme === "dark" ? (
        <Sun size={14} strokeWidth={1.75} />
      ) : (
        <Moon size={14} strokeWidth={1.75} />
      )}
    </button>
  );
}
