"use client";

import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  FlaskConical,
  Keyboard,
  LogOut,
  Map,
  Search,
  Settings,
  Sparkles,
  Target,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { apiFetch, setCsrfToken } from "../_components/api-client";
import { CommandPalette } from "../_components/CommandPalette";
import {
  mapGlobalShortcut,
  shouldIgnoreShortcutTarget,
  type ShortcutTargetLike,
} from "../_components/keyboard-shortcuts";
import { ShortcutCheatsheet } from "../_components/ShortcutCheatsheet";
import { ThemeToggle } from "../_components/ThemeToggle";
import { ToastProvider, useToast } from "../_components/ToastProvider";
import { useWorkspace, WorkspaceProvider } from "../_components/WorkspaceContext";

const NAV_ITEMS = [
  { key: "1", href: "/today", label: "Today", icon: Target },
  { key: "2", href: "/roadmap", label: "Roadmap", icon: Map },
  { key: "3", href: "/profile", label: "Readiness", icon: BarChart3 },
  { key: "4", href: "/practice", label: "Practice Lab", icon: FlaskConical },
  { key: "5", href: "/bridge", label: "AI Bridge", icon: Sparkles },
  { key: "6", href: "/settings", label: "Settings", icon: Settings },
] as const;

function WorkspaceChrome({
  children,
  paletteOpen,
  setPaletteOpen,
  shortcutsOpen,
  setShortcutsOpen,
}: {
  children: ReactNode;
  paletteOpen: boolean;
  setPaletteOpen: (v: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (v: boolean) => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { me, planToday, clearWorkspace } = useWorkspace();
  const { pushToast } = useToast();
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const action = mapGlobalShortcut(e.key, {
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
      });
      if (!action) return;

      // Cmd/Ctrl+K works even when focused inside inputs or buttons
      if (action.type === "open_command_palette") {
        e.preventDefault();
        setPaletteOpen(true);
        return;
      }

      if (shouldIgnoreShortcutTarget(e.target as ShortcutTargetLike | null)) {
        return;
      }

      if (action.type === "navigate") {
        e.preventDefault();
        router.push(action.path);
      } else if (action.type === "focus_search") {
        e.preventDefault();
        const searchEl = document.querySelector<HTMLInputElement>("[data-cadence-search='true']");
        if (searchEl) {
          searchEl.focus();
        } else {
          setPaletteOpen(true);
        }
      } else if (action.type === "open_shortcuts") {
        e.preventDefault();
        setShortcutsOpen(true);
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
  }, [router, setPaletteOpen, setShortcutsOpen]);

  async function handleLogout(): Promise<void> {
    const res = await apiFetch("/api/auth/logout", { method: "POST", body: {} });
    if (!res.ok) {
      pushToast({
        title: "Sign out failed",
        description: res.error ?? "Please try again.",
        tone: "error",
      });
      return;
    }
    setCsrfToken(null);
    clearWorkspace();
    router.replace("/login");
  }

  const todayItems = planToday?.plan?.items ?? [];
  const completedCount = todayItems.filter((i) => i.completed).length;
  const totalCount = todayItems.length;
  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <div className="min-h-screen flex">
      {/* Persistent Desktop Left Sidebar */}
      <aside
        className={`hidden md:flex flex-col shrink-0 border-r sticky top-0 h-screen transition-[width] duration-150 ${
          collapsed ? "w-16" : "w-60"
        }`}
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
        aria-label="Sidebar"
      >
        {/* Brand */}
        <div
          className="h-14 px-3.5 flex items-center justify-between border-b shrink-0"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          {!collapsed && (
            <Link
              href="/today"
              className="flex items-center gap-2 no-underline font-semibold text-sm tracking-tight"
              style={{ color: "var(--text-ink)" }}
            >
              <span
                className="w-6 h-6 rounded-md inline-flex items-center justify-center text-xs font-bold"
                style={{ backgroundColor: "var(--brand-fill)", color: "var(--brand-fill-ink)" }}
              >
                C
              </span>
              <span>Cadence</span>
            </Link>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="p-1.5 rounded-md bg-transparent border-0 cursor-pointer"
            style={{ color: "var(--text-muted)" }}
          >
            {collapsed ? (
              <ChevronRight size={16} strokeWidth={1.75} />
            ) : (
              <ChevronLeft size={16} strokeWidth={1.75} />
            )}
          </button>
        </div>

        {/* Quick Search / Command Palette Trigger */}
        <div className="p-3 pb-2">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer"
            style={{
              backgroundColor: "var(--bg-canvas)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-muted)",
            }}
            aria-label="Search or run command"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Search size={14} strokeWidth={1.75} className="shrink-0" />
              {!collapsed && <span className="truncate">Search...</span>}
            </span>
            {!collapsed && (
              <kbd
                className="font-mono-tabular text-[11px] px-1.5 py-0.5 rounded border"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                ⌘K
              </kbd>
            )}
          </button>
        </div>

        {/* Primary Navigation */}
        <nav aria-label="Primary" className="flex-1 px-2.5 py-2 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch
                aria-current={isActive ? "page" : undefined}
                title={collapsed ? item.label : undefined}
                className="cadence-nav-link"
              >
                <Icon size={17} strokeWidth={1.75} className="shrink-0" />
                {!collapsed && (
                  <>
                    <span className="flex-1 truncate">{item.label}</span>
                    <span
                      className="text-[11px] font-mono-tabular"
                      style={{ color: isActive ? "var(--accent-text)" : "var(--text-muted)" }}
                    >
                      {item.key}
                    </span>
                  </>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Compact Daily Goal Card */}
        {!collapsed && totalCount > 0 && (
          <div className="px-3 pb-3">
            <div
              className="rounded-lg border p-3 space-y-2"
              style={{
                backgroundColor: "var(--bg-canvas)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium">Today&apos;s Goal</span>
                <span
                  className="font-mono-tabular font-semibold"
                  style={{ color: "var(--accent-text)" }}
                >
                  {completedCount}/{totalCount}
                </span>
              </div>
              <div className="cadence-progress-track">
                <div
                  className="cadence-progress-fill"
                  style={{
                    width: `${progressPct}%`,
                    backgroundColor:
                      progressPct >= 100 ? "var(--status-confirmed)" : "var(--brand-fill)",
                  }}
                />
              </div>
              {planToday?.summary && (
                <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                  Day {planToday.summary.dayNumber} of {planToday.summary.sprintDays} ·{" "}
                  {planToday.summary.overallMasteryPct}% overall
                </div>
              )}
            </div>
          </div>
        )}

        {/* User Footer */}
        <div
          className="p-3 border-t space-y-2 shrink-0"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          {!collapsed && me && (
            <div className="px-1 text-xs truncate" style={{ color: "var(--text-muted)" }}>
              {me.email}
            </div>
          )}
          <div className={`flex items-center gap-1.5 ${collapsed ? "flex-col" : "flex-wrap"}`}>
            <ThemeToggle />
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className="cadence-btn-secondary p-1.5 inline-flex items-center justify-center"
            >
              <Keyboard size={14} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Sign out"
              title="Sign out"
              className="cadence-btn-secondary px-2 py-1 text-xs inline-flex items-center gap-1"
            >
              <LogOut size={13} strokeWidth={1.75} />
              {!collapsed && <span>Out</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact Mobile Top Header */}
        <header
          className="md:hidden h-12 px-4 flex items-center justify-between border-b sticky top-0 z-20"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <Link
            href="/today"
            className="flex items-center gap-2 no-underline font-semibold text-sm"
            style={{ color: "var(--text-ink)" }}
          >
            <span
              className="w-5 h-5 rounded inline-flex items-center justify-center text-[11px] font-bold"
              style={{ backgroundColor: "var(--brand-fill)", color: "var(--brand-fill-ink)" }}
            >
              C
            </span>
            <span>Cadence</span>
          </Link>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Search"
              className="cadence-btn-secondary p-1.5 inline-flex items-center"
            >
              <Search size={14} strokeWidth={1.75} />
            </button>
            <ThemeToggle />
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 max-w-6xl w-full mx-auto px-4 md:px-8 py-6 pb-24 md:pb-8"
        >
          {children}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t grid grid-cols-6 h-16"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium no-underline"
              style={{
                color: isActive ? "var(--accent-text)" : "var(--text-muted)",
              }}
            >
              <Icon size={17} strokeWidth={1.75} />
              <span className="truncate max-w-full px-0.5">{item.label.split(" ")[0]}</span>
            </Link>
          );
        })}
      </nav>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <ShortcutCheatsheet open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const handleAuthFailure = useCallback(() => {
    router.replace("/login");
  }, [router]);

  const handleNeedsOnboarding = useCallback(() => {
    router.replace("/onboarding");
  }, [router]);

  return (
    <ToastProvider>
      <WorkspaceProvider
        onOpenCommandPalette={() => setPaletteOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onAuthFailure={handleAuthFailure}
        onNeedsOnboarding={handleNeedsOnboarding}
      >
        <WorkspaceChrome
          paletteOpen={paletteOpen}
          setPaletteOpen={setPaletteOpen}
          shortcutsOpen={shortcutsOpen}
          setShortcutsOpen={setShortcutsOpen}
        >
          {children}
        </WorkspaceChrome>
      </WorkspaceProvider>
    </ToastProvider>
  );
}
