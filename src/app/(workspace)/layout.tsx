"use client";

import {
  ArrowLeftRight,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  FlaskConical,
  Keyboard,
  LogOut,
  Map,
  Monitor,
  Moon,
  Search,
  Settings,
  Sun,
  Target,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { apiFetch, setCsrfToken } from "../_components/api-client";
import { CadenceMark } from "../_components/CadenceMark";
import { CommandPalette } from "../_components/CommandPalette";
import {
  mapGlobalShortcut,
  shouldIgnoreShortcutTarget,
  type ShortcutTargetLike,
} from "../_components/keyboard-shortcuts";
import { ShortcutCheatsheet } from "../_components/ShortcutCheatsheet";
import { ToastProvider, useToast } from "../_components/ToastProvider";
import { useWorkspace, WorkspaceProvider } from "../_components/WorkspaceContext";

const NAV_ITEMS = [
  { key: "1", href: "/today", label: "Today", icon: Target },
  { key: "2", href: "/roadmap", label: "Roadmap", icon: Map },
  { key: "3", href: "/profile", label: "Readiness", icon: BarChart3 },
  { key: "4", href: "/practice", label: "Practice Lab", icon: FlaskConical },
  { key: "5", href: "/bridge", label: "Custom Packs", icon: ArrowLeftRight },
  { key: "6", href: "/settings", label: "Settings", icon: Settings },
] as const;

type ThemePref = "system" | "light" | "dark";

function readThemePref(): ThemePref {
  try {
    const val = window.localStorage.getItem("color-scheme");
    return val === "light" || val === "dark" ? val : "system";
  } catch {
    return "system";
  }
}

function applyThemePref(pref: ThemePref): void {
  const root = document.documentElement;
  if (pref === "light" || pref === "dark") {
    root.setAttribute("data-theme", pref);
    try {
      window.localStorage.setItem("color-scheme", pref);
    } catch {
      // ignore
    }
  } else {
    root.removeAttribute("data-theme");
    try {
      window.localStorage.removeItem("color-scheme");
    } catch {
      // ignore
    }
  }
}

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
  const [menuOpen, setMenuOpen] = useState(false);
  const [themePref, setThemePref] = useState<ThemePref>("system");
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setThemePref(readThemePref());
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    function onDocClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onEsc);
    };
  }, [menuOpen]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const action = mapGlobalShortcut(e.key, {
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
      });
      if (!action) return;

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
    setMenuOpen(false);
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

  function handleSelectTheme(pref: ThemePref): void {
    setThemePref(pref);
    applyThemePref(pref);
  }

  const todayItems = planToday?.plan?.items ?? [];
  const completedCount = todayItems.filter((i) => i.completed).length;
  const totalCount = todayItems.length;
  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const initial = (me?.email?.[0] ?? "C").toUpperCase();

  return (
    <div className="min-h-screen flex bg-canvas text-ink">
      {/* Calm 220px Desktop Left Sidebar */}
      <aside
        className={`hidden md:flex flex-col shrink-0 border-r border-hairline bg-surface sticky top-0 h-screen transition-[width] duration-150 ${
          collapsed ? "w-14" : "w-[220px]"
        }`}
        aria-label="Sidebar"
      >
        {/* Brand */}
        <div className="h-12 px-3 flex items-center justify-between shrink-0">
          {!collapsed && (
            <Link
              href="/today"
              className="flex items-center gap-2 no-underline font-semibold text-sm tracking-tight text-ink px-1"
            >
              <CadenceMark size={16} />
              <span>Cadence</span>
            </Link>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-subtle bg-transparent border-0 cursor-pointer transition-colors"
          >
            {collapsed ? (
              <ChevronRight size={15} strokeWidth={1.75} />
            ) : (
              <ChevronLeft size={15} strokeWidth={1.75} />
            )}
          </button>
        </div>

        {/* Quick Search Trigger */}
        <div className="px-2.5 pb-2">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Search or run command"
            className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border border-hairline bg-canvas hover:bg-subtle text-xs text-muted cursor-pointer transition-colors"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Search size={13} strokeWidth={1.75} className="shrink-0" />
              {!collapsed && <span className="truncate">Search...</span>}
            </span>
            {!collapsed && <kbd className="font-mono-tabular text-[10px] text-muted">⌘K</kbd>}
          </button>
        </div>

        {/* Primary Navigation */}
        <nav aria-label="Primary" className="flex-1 px-2.5 py-1 space-y-0.5 overflow-y-auto">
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
                <Icon size={16} strokeWidth={1.75} className="shrink-0" />
                {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        {/* Minimal Daily Progress Footer */}
        {!collapsed && totalCount > 0 && (
          <div className="px-3.5 pb-3 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-muted">
              <span>Today</span>
              <span className="font-mono-tabular text-ink font-medium">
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
          </div>
        )}

        {/* Single Compact User Profile Row + Popover */}
        <div className="p-2 relative shrink-0" ref={menuRef}>
          {menuOpen && (
            <div
              role="menu"
              className="cadence-card-elevated absolute bottom-14 left-2 right-2 p-1.5 space-y-0.5 z-40 min-w-[196px]"
            >
              <div className="px-2 py-1 text-[11px] text-muted font-medium">Theme</div>
              <div className="grid grid-cols-3 gap-1 px-1 pb-1.5">
                {(
                  [
                    { id: "system", label: "Auto", icon: Monitor },
                    { id: "light", label: "Light", icon: Sun },
                    { id: "dark", label: "Dark", icon: Moon },
                  ] as const
                ).map(({ id, label, icon: TIcon }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={themePref === id}
                    onClick={() => handleSelectTheme(id)}
                    className="flex items-center justify-center gap-1 py-1 px-1.5 rounded text-[11px] font-medium border-0 cursor-pointer transition-colors"
                    style={{
                      backgroundColor: themePref === id ? "var(--bg-subtle)" : "transparent",
                      color: themePref === id ? "var(--text-ink)" : "var(--text-muted)",
                    }}
                  >
                    <TIcon size={12} />
                    {label}
                  </button>
                ))}
              </div>
              <div className="border-t border-hairline my-1" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  setShortcutsOpen(true);
                }}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-xs text-ink hover:bg-subtle bg-transparent border-0 cursor-pointer text-left"
              >
                <Keyboard size={14} className="text-muted" />
                <span className="flex-1">Shortcuts</span>
                <kbd className="font-mono-tabular text-[10px] text-muted">?</kbd>
              </button>
              <Link
                href="/settings"
                role="menuitem"
                onClick={() => setMenuOpen(false)}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-xs text-ink hover:bg-subtle no-underline"
              >
                <Settings size={14} className="text-muted" />
                Settings
              </Link>
              <button
                type="button"
                role="menuitem"
                onClick={() => void handleLogout()}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-xs text-ink hover:bg-subtle bg-transparent border-0 cursor-pointer text-left"
              >
                <LogOut size={14} className="text-muted" />
                Sign Out
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-expanded={menuOpen}
            aria-label="Account menu"
            className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-md hover:bg-subtle bg-transparent border-0 cursor-pointer transition-colors text-left"
          >
            <span className="w-6 h-6 rounded-full bg-subtle border border-hairline inline-flex items-center justify-center text-[11px] font-semibold text-ink shrink-0">
              {initial}
            </span>
            {!collapsed && (
              <span className="text-xs text-ink truncate flex-1">{me?.email ?? "Account"}</span>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact Mobile Header */}
        <header className="md:hidden h-12 px-4 flex items-center justify-between border-b border-hairline bg-surface sticky top-0 z-20">
          <Link
            href="/today"
            className="flex items-center gap-2 no-underline font-semibold text-sm text-ink"
          >
            <CadenceMark size={15} />
            <span>Cadence</span>
          </Link>
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Search"
            className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-subtle bg-transparent border-0 cursor-pointer"
          >
            <Search size={16} strokeWidth={1.75} />
          </button>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 w-full max-w-6xl mx-auto px-4 md:px-8 py-5 pb-24 md:pb-10"
        >
          {children}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-hairline bg-surface grid grid-cols-6 h-14"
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
                color: isActive ? "var(--text-ink)" : "var(--text-muted)",
              }}
            >
              <Icon size={16} strokeWidth={isActive ? 2 : 1.75} />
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
