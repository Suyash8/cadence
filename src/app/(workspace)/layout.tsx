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
import { Kbd, KeyChord } from "@/components/ui/Kbd";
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
import "./instrument-motion.css";

const PRIMARY_NAV = [
  { href: "/today", label: "Today", shortLabel: "Today", chord: ["G", "T"] as [string, string], icon: Target },
  { href: "/roadmap", label: "Skill graph", shortLabel: "Graph", chord: ["G", "R"] as [string, string], icon: Map },
  { href: "/practice", label: "Practice", shortLabel: "Practice", chord: ["G", "P"] as [string, string], icon: FlaskConical },
  { href: "/profile", label: "Readiness", shortLabel: "Readiness", chord: ["G", "M"] as [string, string], icon: BarChart3 },
  { href: "/bridge", label: "AI bridge", shortLabel: "Bridge", chord: ["G", "B"] as [string, string], icon: ArrowLeftRight },
] as const;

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

  // Sweller Cognitive Load Rule: 56px collapsed on /today and /roadmap, 216px expanded elsewhere
  const [collapsed, setCollapsed] = useState<boolean>(() => isFocusRoute(pathname));
  const [menuOpen, setMenuOpen] = useState(false);
  const [themePref, setThemePref] = useState<ThemePreference>("system");
  const [chordArmed, setChordArmed] = useState(false);
  const [offline, setOffline] = useState(false);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const chordRef = useRef(new ChordStateMachine());
  const chordTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setCollapsed(isFocusRoute(pathname));
  }, [pathname]);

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
        setCollapsed((c) => !c);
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
    ...(totalCount > 0
      ? [{ label: "Queue", value: `${completedCount} / ${totalCount}` }]
      : []),
    ...(plannedMinutes > 0 ? [{ label: "Planned", value: `${plannedMinutes}m` }] : []),
    ...(catalog?.dagNodes?.length
      ? [{ label: "Skills", value: String(catalog.dagNodes.length) }]
      : []),
    ...(nextReviewLabel ? [{ label: "Next review", value: nextReviewLabel }] : []),
  ];
  const initial = (me?.email?.[0] ?? "C").toUpperCase();
  const fullBleed = isFocusRoute(pathname);

  return (
    <div className="min-h-screen flex bg-[var(--bg-canvas)] text-[var(--text-ink)]">
      {/* Desktop Navigation Rail: 56px collapsed / 208px expanded */}
      <nav
        aria-label="Workspace"
        data-collapsed={collapsed ? "true" : "false"}
        className="hidden md:flex flex-col shrink-0 border-r border-[var(--rule-ink)] bg-[var(--bg-surface)] sticky top-0 h-screen z-[var(--z-nav)] transition-[width] duration-180 ease-[var(--ease-drawer)]"
        style={{ width: collapsed ? "var(--nav-rail-collapsed)" : "var(--nav-rail-expanded)" }}
      >
        {/* Top Brand & Rail Toggle */}
        <div
          className={`h-12 flex items-center shrink-0 border-b border-[var(--rule-ink)] ${
            collapsed ? "justify-center px-2" : "justify-between px-3"
          }`}
        >
          {!collapsed && (
            <Link
              href="/today"
              className="flex items-center gap-2 no-underline font-semibold text-[13.5px] tracking-tight text-[var(--text-ink)] px-1"
            >
              <CadenceMark size={14} />
              <span>Cadence</span>
            </Link>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand ([)" : "Collapse ([)"}
            className="flex h-7 w-7 items-center justify-center rounded-[2px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)] bg-transparent border-0 cursor-pointer transition-colors"
          >
            {collapsed ? (
              <ChevronRight size={15} strokeWidth={1.75} />
            ) : (
              <ChevronLeft size={15} strokeWidth={1.75} />
            )}
          </button>
        </div>

        {/* 5 Primary Destinations */}
        <div className="flex-1 px-2 py-2.5 space-y-0.5 overflow-y-auto">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch
                aria-current={isActive ? "page" : undefined}
                title={collapsed ? `${item.label} (${item.chord[0]} then ${item.chord[1]})` : undefined}
                className={`cadence-nav-link group ${collapsed ? "justify-center px-0" : "justify-between"}`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    size={17}
                    strokeWidth={1.75}
                    className={`shrink-0 ${isActive ? "text-[var(--text-ink)]" : "text-[var(--text-muted)]"}`}
                    aria-hidden="true"
                  />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!collapsed && (
                  <span className="opacity-0 group-hover:opacity-100 transition-opacity">
                    <KeyChord keys={item.chord} />
                  </span>
                )}
              </Link>
            );
          })}
        </div>

        {/* Minimal Queue Progress (Expanded only) */}
        {!collapsed && totalCount > 0 && (
          <div className="px-3 pb-3 space-y-1.5">
            <div className="flex items-center justify-between font-mono-tabular text-[10px] uppercase tracking-[0.085em] text-[var(--text-muted)]">
              <span>Today&apos;s queue</span>
              <span className="text-[var(--text-ink)]">
                {completedCount}/{totalCount}
              </span>
            </div>
            <div className="cadence-progress-track">
              <div
                className="cadence-progress-fill"
                style={{
                  width: `${progressPct}%`,
                  backgroundColor: "var(--text-ink)",
                }}
              />
            </div>
          </div>
        )}

        {/* Bottom Utility Cluster: Cmd+K, Theme, Shortcuts, Settings, Account */}
        <div className="border-t border-[var(--rule-ink)] p-2 space-y-0.5 shrink-0" ref={menuRef}>
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Open commands"
            title="Commands (⌘K)"
            className={`flex h-8 w-full items-center rounded-[2px] text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)] bg-transparent border-0 cursor-pointer ${
              collapsed ? "justify-center px-0" : "justify-between px-2"
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Search size={16} strokeWidth={1.75} className="text-[var(--text-muted)]" aria-hidden="true" />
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
              className={`shrink-0 ${pathname === "/settings" ? "text-[var(--text-ink)]" : "text-[var(--text-muted)]"}`}
              aria-hidden="true"
            />
            {!collapsed && <span className="truncate">Settings</span>}
          </Link>

          <div className="relative">
            {menuOpen && (
              <div
                role="menu"
                className="absolute bottom-10 left-0 z-[var(--z-popover)] w-[212px] rounded-[3px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 space-y-1"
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
                      className={`flex h-7 items-center justify-center gap-1 rounded-[2px] border text-[11px] font-medium cursor-pointer ${
                        themePref === id
                          ? "border-[var(--text-ink)] bg-[var(--text-ink)] text-[var(--bg-canvas)]"
                          : "border-[var(--border-hairline)] bg-transparent text-[var(--text-muted)] hover:text-[var(--text-ink)]"
                      }`}
                    >
                      <TIcon size={11} />
                      {label}
                    </button>
                  ))}
                </div>
                <div className="border-t border-[var(--rule-ink)] my-1" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setShortcutsOpen(true);
                  }}
                  className="flex w-full items-center justify-between rounded-[2px] px-2 py-1.5 text-[12px] text-[var(--text-ink)] hover:bg-[var(--bg-hover)] bg-transparent border-0 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Keyboard size={14} className="text-[var(--text-muted)]" />
                    Shortcuts
                  </span>
                  <Kbd>?</Kbd>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleLogout()}
                  className="flex w-full items-center gap-2 rounded-[2px] px-2 py-1.5 text-[12px] text-[var(--text-ink)] hover:bg-[var(--bg-hover)] bg-transparent border-0 cursor-pointer text-left"
                >
                  <LogOut size={14} className="text-[var(--text-muted)]" />
                  Sign out
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-expanded={menuOpen}
              aria-label="Account menu"
              className={`flex h-8 w-full items-center rounded-[2px] hover:bg-[var(--bg-hover)] bg-transparent border-0 cursor-pointer text-left ${
                collapsed ? "justify-center px-0" : "gap-2 px-1.5"
              }`}
            >
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] border border-[var(--border-strong)] bg-transparent font-mono-tabular text-[10px] font-medium uppercase text-[var(--text-ink)]">
                {initial}
              </span>
              {!collapsed && (
                <span className="truncate text-[12px] text-[var(--text-secondary)] flex-1">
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
            className="flex min-h-8 items-center justify-center border-b border-[var(--brand-border)] bg-[var(--brand-soft)] px-4 font-mono-tabular text-[11px] text-[var(--brand-text)]"
          >
            You are offline. SQL and code editing still work here. Sync resumes when you reconnect.
          </div>
        )}

        {/* Compact Mobile Top Header */}
        <header className="md:hidden h-12 px-4 flex items-center justify-between border-b border-[var(--rule-ink)] bg-[var(--bg-canvas)] sticky top-0 z-[var(--z-sticky)]">
          <Link
            href="/today"
            className="flex items-center gap-2 no-underline font-semibold text-[13.5px] text-[var(--text-ink)]"
          >
            <CadenceMark size={14} />
            <span>Cadence</span>
          </Link>
          <div className="flex items-center gap-1.5">
            <ThemeToggle
              onToggled={(next) =>
                pushToast({
                  title: `${next === "dark" ? "Dark" : "Light"} mode`,
                  durationMs: 1800,
                })
              }
            />
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open commands"
              className="flex h-7 w-7 items-center justify-center rounded-[2px] border border-[var(--border-strong)] bg-transparent text-[var(--text-secondary)] cursor-pointer"
            >
              <Search size={14} strokeWidth={1.75} />
            </button>
          </div>
        </header>

        {/* Horizontal Readout Strip on md..xl (non-fullBleed pages) */}
        {!fullBleed && readoutRows.length > 0 && (
          <div
            aria-label="Daily readout"
            className="hidden md:flex xl:hidden flex-wrap items-center gap-x-6 gap-y-1 border-b border-[var(--rule-ink)] bg-[var(--bg-canvas)] px-8 py-2"
          >
            {readoutRows.map((row) => (
              <div key={row.label} className="flex items-baseline gap-2">
                <span className="type-micro">{row.label}</span>
                <span className="font-mono-tabular text-[12px] text-[var(--text-ink)]">
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-1 min-w-0">
          <div key={pathname} className="flex-1 min-w-0 flex flex-col">
            {!fullBleed && <div className="cadence-page-rule" aria-hidden="true" />}
            <main
              id="main-content"
              tabIndex={-1}
              className={
                fullBleed
                  ? "cadence-page-enter flex-1 min-w-0 w-full pb-16 md:pb-0"
                  : "cadence-page-enter flex-1 min-w-0 w-full max-w-[1160px] mx-auto px-4 md:px-8 py-6 pb-24 md:pb-10"
              }
            >
              {children}
            </main>
          </div>

          {/* Control Room Right-Hand Readout Column (280px on xl+, non-fullBleed pages) */}
          {!fullBleed && readoutRows.length > 0 && (
            <aside
              aria-label="Daily readout"
              className="hidden xl:flex w-[240px] 2xl:w-[280px] shrink-0 flex-col border-l border-[var(--rule-ink)] bg-[var(--bg-canvas)] px-5 py-6"
            >
              <div className="type-micro border-b border-[var(--rule-ink)] pb-2">Readout</div>
              <dl className="m-0 divide-y divide-[var(--border-subtle)]">
                {readoutRows.map((row) => (
                  <div
                    key={row.label}
                    className="flex items-baseline justify-between gap-2 py-2.5"
                  >
                    <dt className="type-micro">{row.label}</dt>
                    <dd className="m-0 font-mono-tabular text-[13px] text-[var(--text-ink)]">
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </aside>
          )}
        </div>
      </div>

      {/* Subtle G... Chord Armed Pill */}
      {chordArmed && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-16 z-[var(--z-toast)] flex items-center gap-2 rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 font-mono-tabular text-[11px] text-[var(--text-ink)]"
        >
          <Kbd active hideOnTouch={false}>G</Kbd>
          <span className="text-[var(--text-muted)]">T Today · R Graph · P Practice · M Readiness · B Bridge · S Settings</span>
        </div>
      )}

      {/* Mobile Bottom Tab Bar (56px + safe-area-inset-bottom) */}
      <nav
        aria-label="Workspace"
        className="md:hidden fixed bottom-0 inset-x-0 z-[var(--z-nav)] border-t border-[var(--rule-ink)] bg-[var(--bg-canvas)] grid grid-cols-5 pt-1 pb-[max(6px,env(safe-area-inset-bottom))]"
      >
        {[
          PRIMARY_NAV[0],
          PRIMARY_NAV[1],
          PRIMARY_NAV[2],
          PRIMARY_NAV[3],
          { href: "/settings", shortLabel: "Settings", label: "Settings", icon: Settings },
        ].map((item) => {
          const Icon = item.icon;
          const isActive =
            pathname === item.href || (item.href === "/settings" && pathname === "/bridge");
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium no-underline"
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
