"use client";

import {
  ArrowLeftRight,
  BarChart3,
  FlaskConical,
  Keyboard,
  Map as MapIcon,
  Moon,
  Search,
  Settings,
  Target,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Kbd, KeyChord } from "@/components/ui/Kbd";
import { toggleResolvedTheme } from "@/lib/theme/themeControl";
import { useToast } from "./ToastProvider";
import { useWorkspace } from "./WorkspaceContext";

interface CommandEntry {
  id: string;
  group: "Navigation" | "120 Skills" | "Workspace Actions";
  label: string;
  meta?: string;
  chord?: [string, string];
  keycap?: string;
  icon: typeof Target;
  onSelect: () => void;
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { catalog, openShortcuts } = useWorkspace();
  const { pushToast } = useToast();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    setQuery("");
    setActiveIndex(0);
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      cancelAnimationFrame(frame);
      prevFocusRef.current?.focus();
    };
  }, [open]);

  const entries = useMemo<CommandEntry[]>(() => {
    const navEntries: CommandEntry[] = [
      {
        id: "nav-today",
        group: "Navigation",
        label: "Today's Queue",
        meta: "Focus Studio",
        chord: ["G", "T"],
        icon: Target,
        onSelect: () => router.push("/today"),
      },
      {
        id: "nav-roadmap",
        group: "Navigation",
        label: "120-Node Skill Graph",
        meta: "Prerequisite DAG",
        chord: ["G", "R"],
        icon: MapIcon,
        onSelect: () => router.push("/roadmap"),
      },
      {
        id: "nav-practice",
        group: "Navigation",
        label: "Practice Hub",
        meta: "Drills & 60s Speedrun",
        chord: ["G", "P"],
        icon: FlaskConical,
        onSelect: () => router.push("/practice"),
      },
      {
        id: "nav-profile",
        group: "Navigation",
        label: "Executive Readiness",
        meta: "1,000-Loop Monte Carlo",
        chord: ["G", "M"],
        icon: BarChart3,
        onSelect: () => router.push("/profile"),
      },
      {
        id: "nav-bridge",
        group: "Navigation",
        label: "AI Bridge",
        meta: "Prompt Compiler & JSON Importer",
        chord: ["G", "B"],
        icon: ArrowLeftRight,
        onSelect: () => router.push("/bridge"),
      },
      {
        id: "nav-settings",
        group: "Navigation",
        label: "Workspace Settings",
        meta: "Theme, Editor, FSRS, Data",
        chord: ["G", "S"],
        icon: Settings,
        onSelect: () => router.push("/settings"),
      },
    ];

    const actionEntries: CommandEntry[] = [
      {
        id: "act-theme",
        group: "Workspace Actions",
        label: "Toggle Light / Dark Mode",
        keycap: "⌘⇧L",
        icon: Moon,
        onSelect: () => {
          const next = toggleResolvedTheme();
          pushToast({
            title: `Switched to ${next === "dark" ? "Dark" : "Light"} Mode (⌘⇧L)`,
            durationMs: 1800,
          });
        },
      },
      {
        id: "act-shortcuts",
        group: "Workspace Actions",
        label: "Open Shortcut Cheat Sheet",
        keycap: "?",
        icon: Keyboard,
        onSelect: () => openShortcuts(),
      },
    ];

    const skillEntries: CommandEntry[] = (catalog?.dagNodes ?? []).map((node) => ({
      id: `skill-${node.id}`,
      group: "120 Skills",
      label: node.name,
      meta: `${node.domain === "core_cs" ? "Core CS" : node.domain.toUpperCase()} · ${node.category}`,
      icon: MapIcon,
      onSelect: () => router.push(`/today?skill=${encodeURIComponent(node.id)}`),
    }));

    return [...navEntries, ...actionEntries, ...skillEntries];
  }, [catalog?.dagNodes, openShortcuts, pushToast, router]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries.slice(0, 14);
    return entries
      .filter(
        (e) =>
          e.label.toLowerCase().includes(q) ||
          (e.meta?.toLowerCase().includes(q) ?? false) ||
          e.group.toLowerCase().includes(q),
      )
      .slice(0, 20);
  }, [entries, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) =>
          filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0,
        );
      } else if (e.key === "Enter") {
        const picked = filtered[activeIndex];
        if (picked) {
          e.preventDefault();
          onClose();
          picked.onSelect();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, filtered, onClose, open]);

  if (!open) return null;

  const grouped = new Map<CommandEntry["group"], Array<{ entry: CommandEntry; flatIdx: number }>>();
  filtered.forEach((entry, flatIdx) => {
    const bucket = grouped.get(entry.group) ?? [];
    bucket.push({ entry, flatIdx });
    grouped.set(entry.group, bucket);
  });

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-start justify-center px-4 pt-[14vh]"
      style={{ backgroundColor: "var(--bg-scrim)" }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="flex w-[min(600px,92vw)] max-h-[440px] flex-col overflow-hidden rounded-[12px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-[var(--shadow-modal)]"
      >
        {/* 48px Search Input */}
        <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-[var(--border-hairline)] px-4">
          <Search size={16} className="shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          <input
            ref={inputRef}
            data-cmd-search="true"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to skill, route, or action..."
            aria-label="Jump to skill, route, or action"
            className="h-full flex-1 border-0 bg-transparent text-[14px] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <Kbd>ESC</Kbd>
        </div>

        {/* Grouped Results */}
        <div className="flex-1 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-[13px] text-[var(--text-muted)]">
              No matching skill or command for &ldquo;{query}&rdquo;. Try &ldquo;SQL&rdquo;,
              &ldquo;Graphs&rdquo;, or &ldquo;Theme&rdquo;.
            </div>
          ) : (
            Array.from(grouped.entries()).map(([groupName, rows]) => (
              <div key={groupName} className="mb-1 last:mb-0">
                <div className="flex h-7 items-center px-3 type-micro text-[var(--text-muted)]">
                  {groupName}
                </div>
                {rows.map(({ entry, flatIdx }) => {
                  const Icon = entry.icon;
                  const active = flatIdx === activeIndex;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onMouseEnter={() => setActiveIndex(flatIdx)}
                      onClick={() => {
                        onClose();
                        entry.onSelect();
                      }}
                      className={`relative flex h-[38px] w-full items-center justify-between gap-3 rounded-[6px] px-3 text-left border-0 cursor-pointer ${
                        active
                          ? "bg-[var(--bg-hover)] text-[var(--text-ink)]"
                          : "bg-transparent text-[var(--text-secondary)]"
                      }`}
                    >
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-y-1.5 left-0 w-[2px] rounded-r bg-[var(--brand-fill)]"
                        />
                      )}
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          size={15}
                          className={
                            active ? "text-[var(--text-ink)]" : "text-[var(--text-muted)]"
                          }
                          aria-hidden="true"
                        />
                        <span className="truncate text-[13px] font-medium">{entry.label}</span>
                        {entry.meta && (
                          <span className="hidden truncate text-[12px] text-[var(--text-muted)] sm:inline">
                            {entry.meta}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0">
                        {entry.chord ? (
                          <KeyChord keys={entry.chord} />
                        ) : entry.keycap ? (
                          <Kbd>{entry.keycap}</Kbd>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {/* 32px Footer Hint Bar */}
        <div className="flex h-8 shrink-0 items-center justify-between border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 font-mono text-[11px] text-[var(--text-muted)]">
          <span>↑↓ Navigate · ↵ Open · ⌘⇧L Theme · Esc Close</span>
          <span>120 Skills Indexed</span>
        </div>
      </div>
    </div>
  );
}
