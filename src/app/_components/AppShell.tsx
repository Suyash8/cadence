"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { apiFetch, setCsrfToken } from "./api-client";
import { ThemeToggle } from "./ThemeToggle";
import {
  mapGlobalShortcut,
  shouldIgnoreShortcutTarget,
  type ShortcutTargetLike,
} from "./keyboard-shortcuts";

export interface AuthMeResponse {
  userId: string;
  email: string;
  csrfToken: string;
  profile: {
    id: string;
    email: string;
    target_language: "python" | "cpp" | "java" | "go";
    track_id: string;
    loop_profile_id: string;
    sprint_days: number;
    sprint_daily_minutes: number;
    maintenance_daily_minutes: number;
    timezone: string;
    rollover_hour: number;
    leetcode_username: string | null;
    onboarding_completed: boolean;
  };
}

const NAV_ITEMS = [
  { key: "1", href: "/today", label: "Today" },
  { key: "2", href: "/roadmap", label: "Roadmap" },
  { key: "3", href: "/profile", label: "Profile" },
  { key: "4", href: "/practice", label: "Practice Lab" },
  { key: "5", href: "/bridge", label: "Bridge" },
  { key: "6", href: "/settings", label: "Settings" },
] as const;

export function AppShell({
  children,
  onSearchShortcut,
}: {
  children: (me: AuthMeResponse) => ReactNode;
  onSearchShortcut?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<AuthMeResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await apiFetch<AuthMeResponse>("/api/auth/me");
      if (!active) return;
      if (!res.ok || !res.data) {
        router.replace("/login");
        return;
      }
      setCsrfToken(res.data.csrfToken);
      if (!res.data.profile.onboarding_completed) {
        router.replace("/onboarding");
        return;
      }
      setMe(res.data);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (shouldIgnoreShortcutTarget(e.target as ShortcutTargetLike | null)) {
        return;
      }
      const action = mapGlobalShortcut(e.key, {
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
      });
      if (!action) return;

      if (action.type === "navigate") {
        e.preventDefault();
        router.push(action.path);
      } else if (action.type === "focus_search") {
        e.preventDefault();
        if (onSearchShortcut) {
          onSearchShortcut();
        } else {
          const searchEl = document.querySelector<HTMLInputElement>("[data-cadence-search='true']");
          searchEl?.focus();
        }
      } else if (action.type === "timer_toggle") {
        if (!document.querySelector("[data-cadence-timer='true']")) return;
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("cadence:timer-toggle"));
      } else if (action.type === "timer_phase") {
        if (!document.querySelector("[data-cadence-timer='true']")) return;
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("cadence:timer-phase"));
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [router, onSearchShortcut]);

  const [logoutError, setLogoutError] = useState<string | null>(null);

  async function handleLogout(): Promise<void> {
    setLogoutError(null);
    const res = await apiFetch("/api/auth/logout", { method: "POST", body: {} });
    if (!res.ok) {
      setLogoutError(res.error ?? "Sign out failed. Please try again.");
      return;
    }
    setCsrfToken(null);
    router.replace("/login");
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header
        className="border-b px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div className="flex flex-wrap items-center gap-4">
          <Link
            href="/today"
            className="font-semibold text-sm tracking-tight no-underline"
            style={{ color: "var(--text-ink)" }}
          >
            CADENCE
          </Link>
          <nav aria-label="Primary">
            <ul className="flex flex-wrap items-center gap-1 list-none m-0 p-0">
              {NAV_ITEMS.map((item) => {
                const isActive = pathname === item.href;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={isActive ? "page" : undefined}
                      className="px-2.5 py-1.5 rounded text-xs font-medium no-underline inline-flex items-center gap-1.5 border"
                      style={{
                        backgroundColor: isActive ? "var(--brand-fill)" : "transparent",
                        color: isActive ? "var(--brand-fill-ink)" : "var(--text-ink)",
                        borderColor: isActive ? "var(--brand-fill)" : "transparent",
                      }}
                    >
                      <span className="font-mono-tabular">{item.key}</span>
                      <span>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          {me && (
            <span className="text-xs font-mono-tabular" style={{ color: "var(--text-muted)" }}>
              {me.email}
            </span>
          )}
          <ThemeToggle />
          <button
            type="button"
            onClick={handleLogout}
            className="px-2.5 py-1 text-xs font-medium rounded border cursor-pointer"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-ink)",
            }}
          >
            Sign Out
          </button>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1 max-w-6xl w-full mx-auto px-4 py-6">
        {logoutError && (
          <div
            role="alert"
            className="cadence-card p-3 mb-4 text-xs"
            style={{ color: "var(--status-weak)" }}
          >
            {logoutError}
          </div>
        )}
        {loading || !me ? (
          <div className="cadence-card p-6 text-sm" style={{ color: "var(--text-muted)" }}>
            Loading workspace...
          </div>
        ) : (
          children(me)
        )}
      </main>
    </div>
  );
}
