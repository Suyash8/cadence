"use client";

import {
  ArrowLeftRight,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Code2,
  FlaskConical,
  House,
  Keyboard,
  LogOut,
  Map,
  Monitor,
  Moon,
  Search,
  Settings,
  Sun,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Hud } from "@/components/game/Hud";
import { Avatar } from "@/components/ui/Avatar";
import { IconButton } from "@/components/ui/IconButton";
import { Kbd } from "@/components/ui/Kbd";
import { Progress } from "@/components/ui/Progress";
import { ChordStateMachine, isEditableTarget } from "@/lib/keyboard/chordManager";
import {
  applyThemePreference,
  readThemePreference,
  toggleResolvedTheme,
  type ThemePreference,
} from "@/lib/theme/themeControl";
import { apiFetch, setCsrfToken } from "../_components/api-client";
import { CadenceMark } from "../_components/CadenceMark";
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

const PRIMARY_NAV = [
  {
    href: "/learn",
    label: "Learn",
    shortLabel: "Learn",
    chord: ["G", "L"] as [string, string],
    icon: House,
  },
  {
    href: "/today",
    label: "Code drill",
    shortLabel: "Code",
    chord: ["G", "T"] as [string, string],
    icon: Code2,
  },
  {
    href: "/roadmap",
    label: "Skill graph",
    shortLabel: "Graph",
    chord: ["G", "R"] as [string, string],
    icon: Map,
  },
  {
    href: "/practice",
    label: "Practice",
    shortLabel: "Practice",
    chord: ["G", "P"] as [string, string],
    icon: FlaskConical,
  },
  {
    href: "/profile",
    label: "Readiness",
    shortLabel: "Readiness",
    chord: ["G", "M"] as [string, string],
    icon: BarChart3,
  },
  {
    href: "/bridge",
    label: "AI bridge",
    shortLabel: "Bridge",
    chord: ["G", "B"] as [string, string],
    icon: ArrowLeftRight,
  },
] as const;

const RAIL_STORAGE_KEY = "cadence-rail-collapsed";

function isFocusRoute(pathname: string): boolean {
  return pathname === "/today" || pathname === "/roadmap";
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
  const { me, planToday, catalog, clearWorkspace } = useWorkspace();
  const { pushToast } = useToast();

  // One rule on every route: the rail starts expanded, and the only thing that
  // collapses it is the user's own toggle, remembered across routes and visits.
  const [collapsed, setCollapsed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [themePref, setThemePref] = useState<ThemePreference>("system");
  const [chordArmed, setChordArmed] = useState(false);
  const [offline, setOffline] = useState(false);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const chordRef = useRef(new ChordStateMachine());
  const chordTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(RAIL_STORAGE_KEY) === "true");
    } catch {
      // A blocked storage read leaves the rail expanded.
    }
  }, []);

  function toggleRail() {
    setCollapsed((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(RAIL_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage failures; the rail still toggles for this visit.
      }
      return next;
    });
  }

  useEffect(() => {
    setThemePref(readThemePreference());
    setOffline(typeof navigator !== "undefined" ? !navigator.onLine : false);
    const onOnline = () => setOffline(false);
    const onOffline = () => setOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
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

  // Global Keyboard Grammar: Cmd+K, Cmd+Shift+L, G+T/R/P/M/B/S, [, ?, /
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // 1. Modifier chords (override CodeMirror)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(!paletteOpen);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        const next = toggleResolvedTheme();
        setThemePref(next);
        pushToast({
          title: `${next === "dark" ? "Dark" : "Light"} mode (⌘⇧L)`,
          durationMs: 1800,
        });
        return;
      }

      const editable = isEditableTarget(e.target);

      // 2. Deterministic two-key G+key chord
      const chordRes = chordRef.current.handleKey(e.key, Date.now(), {
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
        editable,
      });

      if (chordRes.kind === "armed") {
        setChordArmed(true);
        if (chordTimerRef.current) clearTimeout(chordTimerRef.current);
        chordTimerRef.current = setTimeout(() => {
          chordRef.current.reset();
          setChordArmed(false);
        }, 820);
        return;
      }
      if (chordRes.kind === "disarmed") {
        setChordArmed(false);
        return;
      }
      if (chordRes.kind === "navigate") {
        e.preventDefault();
        setChordArmed(false);
        router.push(chordRes.path);
        return;
      }

      if (shouldIgnoreShortcutTarget(e.target as ShortcutTargetLike | null) || editable) {
        return;
      }

      // 3. Single-key workspace controls
      if (e.key === "[") {
        e.preventDefault();
        toggleRail();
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
        const searchEl = document.querySelector<HTMLInputElement>("[data-cadence-search='true']");
        if (searchEl) {
          searchEl.focus();
          searchEl.select();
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
  }, [paletteOpen, pushToast, router, setPaletteOpen, setShortcutsOpen]);

  async function handleLogout(): Promise<void> {
    setMenuOpen(false);
    const res = await apiFetch("/api/auth/logout", { method: "POST", body: {} });
    if (!res.ok) {
      pushToast({
        title: "Sign out failed",
        description: res.error ?? "The request did not go through. Try again.",
        tone: "error",
      });
      return;
    }
    setCsrfToken(null);
    clearWorkspace();
    router.replace("/login");
  }

  function handleSelectTheme(pref: ThemePreference): void {
    setThemePref(pref);
    const resolved = applyThemePreference(pref);
    pushToast({
      title:
        pref === "system"
          ? `Theme follows the system: ${resolved}`
          : `${resolved === "dark" ? "Dark" : "Light"} mode (⌘⇧L)`,
      durationMs: 1800,
    });
  }

  const todayItems = planToday?.plan?.items ?? [];
  const completedCount = todayItems.filter((i) => i.completed).length;
  const totalCount = todayItems.length;
  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const plannedMinutes = todayItems.reduce((acc, i) => acc + (i.expected_minutes ?? 0), 0);
  const nextReviewLabel = (() => {
    const cards = planToday?.cards;
    if (!cards) return null;
    let earliest: number | null = null;
    const now = Date.now();
    for (const c of Object.values(cards)) {
      if (typeof c.due_ms === "number" && c.due_ms > now) {
        if (earliest === null || c.due_ms < earliest) earliest = c.due_ms;
      }
    }
    if (earliest === null) return null;
    return new Date(earliest).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  })();
  const readoutRows: Array<{ label: string; value: string }> = [
    ...(totalCount > 0 ? [{ label: "Queue", value: `${completedCount} / ${totalCount}` }] : []),
    ...(plannedMinutes > 0 ? [{ label: "Planned", value: `${plannedMinutes}m` }] : []),
    ...(catalog?.dagNodes?.length
      ? [{ label: "Skills", value: String(catalog.dagNodes.length) }]
      : []),
    ...(nextReviewLabel ? [{ label: "Next review", value: nextReviewLabel }] : []),
  ];
  const initial = (me?.email?.[0] ?? "C").toUpperCase();
  const fullBleed = isFocusRoute(pathname);
  const showReadout = !fullBleed && pathname !== "/learn";

  return (
    <div className="min-h-screen flex bg-ground text-ink">
      {/* Desktop Navigation Rail: 56px collapsed / 208px expanded */}
      <nav
        aria-label="Workspace"
        data-collapsed={collapsed ? "true" : "false"}
        className="hidden md:flex flex-col shrink-0 border-r border-line bg-sunk sticky top-0 h-screen z-nav m-width"
        style={{ width: collapsed ? "var(--nav-rail-collapsed)" : "var(--nav-rail-expanded)" }}
      >
        {/* Top Brand & Rail Toggle */}
        <div
          className={`h-12 flex items-center shrink-0 border-b border-line ${
            collapsed ? "justify-center px-2" : "justify-between px-3"
          }`}
        >
          {!collapsed && (
            <Link
              href="/today"
              className="flex items-center gap-2 no-underline font-semibold text-body tracking-tight text-ink px-1"
            >
              <CadenceMark size={14} />
              <span>Cadence</span>
            </Link>
          )}
          <IconButton
            label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            size="sm"
            variant="ghost"
            onClick={toggleRail}
          >
            {collapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
          </IconButton>
        </div>

        {/* 5 Primary Destinations */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-1.5 py-2.5 space-y-1">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch
                aria-current={isActive ? "page" : undefined}
                title={`${item.label} (${item.chord[0]} then ${item.chord[1]})`}
                className={`cadence-nav-link${collapsed ? " cadence-nav-link--collapsed" : ""}`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    size={17}
                    strokeWidth={1.75}
                    className={`shrink-0 ${isActive ? "text-ink" : "text-ink-muted"}`}
                    aria-hidden="true"
                  />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </span>
              </Link>
            );
          })}
        </div>

        {!collapsed && (
          <div className="px-3 pb-3">
            <Hud />
          </div>
        )}

        {/* Minimal Queue Progress (Expanded only) */}
        {!collapsed && totalCount > 0 && (
          <div className="px-3 pb-3">
            <Progress
              value={progressPct}
              label="Today's queue"
              valueLabel={`${completedCount}/${totalCount}`}
            />
          </div>
        )}

        {/* Bottom Utility Cluster: Cmd+K, Theme, Shortcuts, Settings, Account */}
        <div className="border-t border-line p-2 space-y-0.5 shrink-0" ref={menuRef}>
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Open commands"
            title="Commands (⌘K)"
            className={`flex h-8 w-full items-center rounded-sm text-caption font-medium text-ink-soft hover:bg-sunk hover:text-ink bg-transparent border-0 cursor-pointer ${
              collapsed ? "justify-center px-0" : "justify-between px-2"
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Search size={16} strokeWidth={1.75} className="text-ink-muted" aria-hidden="true" />
              {!collapsed && <span>Commands</span>}
            </span>
            {!collapsed && <Kbd>⌘K</Kbd>}
          </button>

          <Link
            href="/settings"
            aria-current={pathname === "/settings" ? "page" : undefined}
            title={collapsed ? "Settings (G then S)" : undefined}
            className={`cadence-nav-link ${collapsed ? "justify-center px-0" : ""}`}
          >
            <Settings
              size={16}
              strokeWidth={1.75}
              className={`shrink-0 ${pathname === "/settings" ? "text-ink" : "text-ink-muted"}`}
              aria-hidden="true"
            />
            {!collapsed && <span className="truncate">Settings</span>}
          </Link>

          <div className="relative">
            {menuOpen && (
              <div
                role="menu"
                className="absolute bottom-10 left-0 z-popover w-52 rounded-sm border border-line-strong bg-card p-1.5 space-y-1"
              >
                <div className="px-2 py-1 type-micro">Appearance</div>
                <div className="grid grid-cols-3 gap-1 px-1 pb-1">
                  {(
                    [
                      { id: "light", label: "Light", icon: Sun },
                      { id: "dark", label: "Dark", icon: Moon },
                      { id: "system", label: "System", icon: Monitor },
                    ] as const
                  ).map(({ id, label, icon: TIcon }) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={themePref === id}
                      onClick={() => handleSelectTheme(id)}
                      className={`flex h-7 items-center justify-center gap-1 rounded-sm border text-micro font-medium cursor-pointer ${
                        themePref === id
                          ? "border-ink bg-ink text-ground"
                          : "border-line bg-transparent text-ink-muted hover:text-ink"
                      }`}
                    >
                      <TIcon size={11} />
                      {label}
                    </button>
                  ))}
                </div>
                <div className="border-t border-line my-1" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setShortcutsOpen(true);
                  }}
                  className="flex w-full items-center justify-between rounded-sm px-2 py-1.5 text-caption text-ink hover:bg-sunk bg-transparent border-0 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Keyboard size={14} className="text-ink-muted" />
                    Shortcuts
                  </span>
                  <Kbd>?</Kbd>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleLogout()}
                  className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-caption text-ink hover:bg-sunk bg-transparent border-0 cursor-pointer text-left"
                >
                  <LogOut size={14} className="text-ink-muted" />
                  Sign out
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-expanded={menuOpen}
              aria-label="Account menu"
              className={`flex h-8 w-full items-center rounded-sm hover:bg-sunk bg-transparent border-0 cursor-pointer text-left ${
                collapsed ? "justify-center px-0" : "gap-2 px-1.5"
              }`}
            >
              <Avatar id={me?.email ?? "cadence"} name={initial} size="sm" />
              {!collapsed && (
                <span className="truncate text-caption text-ink-soft flex-1">
                  {me?.email ?? "Account"}
                </span>
              )}
            </button>
          </div>
        </div>
      </nav>

      {/* Main Content Area + Right Readout Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {offline && (
          <div
            role="alert"
            className="flex min-h-8 items-center justify-center border-b border-danger bg-danger-soft px-4 font-mono-tabular text-micro text-danger-text"
          >
            You are offline. You can keep editing. Ratings and server runs need a connection.
          </div>
        )}

        {/* Compact Mobile Top Header */}
        <header className="md:hidden h-12 px-4 flex items-center justify-between border-b border-line bg-ground sticky top-0 z-sticky">
          <Link
            href="/today"
            className="flex items-center gap-2 no-underline font-semibold text-body text-ink"
          >
            <CadenceMark size={14} />
            <span>Cadence</span>
          </Link>
          <div className="flex items-center gap-1.5">
            <Hud />
            <ThemeToggle
              onToggled={(next) =>
                pushToast({
                  title: `${next === "dark" ? "Dark" : "Light"} mode`,
                  durationMs: 1800,
                })
              }
            />
            <IconButton label="Open commands" size="sm" onClick={() => setPaletteOpen(true)}>
              <Search size={18} />
            </IconButton>
          </div>
        </header>

        {/* Horizontal Readout Strip on md..xl (non-fullBleed pages) */}
        {showReadout && readoutRows.length > 0 && (
          <div
            aria-label="Daily readout"
            className="hidden md:flex xl:hidden flex-wrap items-center gap-x-6 gap-y-1 border-b border-line bg-ground px-8 py-2"
          >
            {readoutRows.map((row) => (
              <div key={row.label} className="flex items-baseline gap-2">
                <span className="type-micro">{row.label}</span>
                <span className="font-mono-tabular text-caption text-ink">{row.value}</span>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-1 min-w-0 justify-center">
          <div key={pathname} className="flex-1 min-w-0 flex flex-col">
            <main
              id="main-content"
              tabIndex={-1}
              className={
                fullBleed
                  ? "m-page-enter flex-1 min-w-0 w-full pb-16 md:pb-0"
                  : "m-page-enter flex-1 min-w-0 w-full max-w-6xl mx-auto px-4 md:px-8 py-6 pb-24 md:pb-10"
              }
            >
              {children}
            </main>
          </div>

          {/* Control Room Right-Hand Readout Column (280px on xl+, non-fullBleed pages) */}
          {showReadout && readoutRows.length > 0 && (
            <aside aria-label="Daily readout" className="hidden xl:block w-64 shrink-0 px-4 py-6">
              <div className="sticky top-6 rounded-lg border border-line bg-card px-5 py-4">
                <div className="type-micro">Readout</div>
                <dl className="m-0 mt-1 divide-y divide-line">
                  {readoutRows.map((row) => (
                    <div key={row.label} className="flex items-baseline justify-between gap-2 py-2">
                      <dt className="type-micro">{row.label}</dt>
                      <dd className="m-0 font-mono-tabular text-caption text-ink">{row.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </aside>
          )}
        </div>
      </div>

      {/* Subtle G... Chord Armed Pill */}
      {chordArmed && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-16 z-toast flex items-center gap-2 rounded-sm border border-line-strong bg-card px-2.5 py-1 font-mono-tabular text-micro text-ink"
        >
          <Kbd active hideOnTouch={false}>
            G
          </Kbd>
          <span className="text-ink-muted">
            L Learn · T Code · R Graph · P Practice · M Readiness · B Bridge · S Settings
          </span>
        </div>
      )}

      {/* Mobile Bottom Tab Bar (56px + safe-area-inset-bottom) */}
      <nav
        aria-label="Workspace"
        className="md:hidden fixed bottom-0 inset-x-0 z-nav border-t border-line bg-ground grid grid-cols-5 pt-1 l-safe-bottom"
      >
        {[
          PRIMARY_NAV[0],
          PRIMARY_NAV[1],
          PRIMARY_NAV[3],
          PRIMARY_NAV[4],
          { href: "/settings", shortLabel: "Settings", label: "Settings", icon: Settings },
        ].map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className="flex min-h-11 flex-col items-center justify-center gap-0.5 text-micro font-medium no-underline"
              style={{
                color: isActive ? "var(--text-ink)" : "var(--text-muted)",
              }}
            >
              <Icon size={17} strokeWidth={isActive ? 2 : 1.75} aria-hidden="true" />
              <span className="truncate max-w-full px-0.5">{item.shortLabel}</span>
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
    // Export, delete and billing stay reachable before onboarding is finished.
    if (window.location.pathname.startsWith("/settings")) return;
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
