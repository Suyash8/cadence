"use client";

import {
  ArrowLeftRight,
  BarChart3,
  CalendarCheck,
  FastForward,
  FlaskConical,
  Map,
  RefreshCw,
  Search,
  Settings,
  SunMoon,
  Target,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiFetch, makeClientEventId } from "./api-client";
import { useToast } from "./ToastProvider";
import { formatDomainShort } from "./ui-labels";
import { useWorkspace } from "./WorkspaceContext";

interface PaletteItem {
  id: string;
  group: "Pages" | "Quick Actions" | "Problems" | "Skills";
  label: string;
  hint?: string;
  icon: "target" | "map" | "profile" | "practice" | "bridge" | "settings" | "action";
  onSelect: () => void | Promise<void>;
}

function renderIcon(kind: PaletteItem["icon"]) {
  const props = { size: 15, strokeWidth: 1.75, className: "shrink-0" };
  switch (kind) {
    case "target":
      return <Target {...props} />;
    case "map":
      return <Map {...props} />;
    case "profile":
      return <BarChart3 {...props} />;
    case "practice":
      return <FlaskConical {...props} />;
    case "bridge":
      return <ArrowLeftRight {...props} />;
    case "settings":
      return <Settings {...props} />;
    default:
      return <Search {...props} />;
  }
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const { catalog, me, refreshPlan } = useWorkspace();
  const { pushToast } = useToast();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setQuery("");
      setActiveIdx(0);
      dialog.showModal();
      window.setTimeout(() => inputRef.current?.focus(), 0);
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = [
      {
        id: "nav-today",
        group: "Pages",
        label: "Today's Plan",
        hint: "1",
        icon: "target",
        onSelect: () => router.push("/today"),
      },
      {
        id: "nav-roadmap",
        group: "Pages",
        label: "Roadmap",
        hint: "2",
        icon: "map",
        onSelect: () => router.push("/roadmap"),
      },
      {
        id: "nav-profile",
        group: "Pages",
        label: "Readiness & Skills",
        hint: "3",
        icon: "profile",
        onSelect: () => router.push("/profile"),
      },
      {
        id: "nav-practice",
        group: "Pages",
        label: "Practice Lab (SQL & Recall)",
        hint: "4",
        icon: "practice",
        onSelect: () => router.push("/practice"),
      },
      {
        id: "nav-bridge",
        group: "Pages",
        label: "Custom Packs",
        hint: "5",
        icon: "bridge",
        onSelect: () => router.push("/bridge"),
      },
      {
        id: "nav-settings",
        group: "Pages",
        label: "Settings",
        hint: "6",
        icon: "settings",
        onSelect: () => router.push("/settings"),
      },
      {
        id: "act-sql",
        group: "Quick Actions",
        label: "Start SQL Sandbox Drill",
        icon: "practice",
        onSelect: () => router.push("/practice?tab=sql"),
      },
      {
        id: "act-sync",
        group: "Quick Actions",
        label: "Sync LeetCode Submissions",
        hint: me?.profile.leetcode_username ? `@${me.profile.leetcode_username}` : "Add username",
        icon: "action",
        onSelect: async () => {
          if (!me?.profile.leetcode_username) {
            router.push("/settings");
            pushToast({
              title: "Add your LeetCode username in Settings to sync automatically.",
              tone: "info",
            });
            return;
          }
          const res = await apiFetch<{ unavailable?: boolean; newlySynced?: unknown[] }>(
            "/api/leetcode/sync",
            { method: "POST", body: { username: me.profile.leetcode_username } },
          );
          if (!res.ok || !res.data || res.data.unavailable) {
            pushToast({
              title: "LeetCode sync unavailable right now",
              description: "Try again in a moment.",
              tone: "error",
            });
            return;
          }
          const count = res.data.newlySynced?.length ?? 0;
          pushToast({
            title: count > 0 ? `Synced ${count} new submission(s)` : "Already up to date",
            tone: "success",
          });
          void refreshPlan();
        },
      },
      {
        id: "act-pull",
        group: "Quick Actions",
        label: "Pull Forward Extra Problems",
        icon: "action",
        onSelect: async () => {
          const res = await apiFetch("/api/plan/pull-forward", {
            method: "POST",
            body: { clientEventId: makeClientEventId("cmd-pull") },
          });
          if (res.ok) {
            pushToast({
              title: "Pulled forward fresh problems into today's plan",
              tone: "success",
            });
            void refreshPlan();
          } else {
            pushToast({ title: res.error ?? "Could not pull forward", tone: "error" });
          }
        },
      },
      {
        id: "act-close",
        group: "Quick Actions",
        label: "Wrap Up Today & Plan Tomorrow",
        icon: "action",
        onSelect: async () => {
          const res = await apiFetch("/api/plan/close-day", {
            method: "POST",
            body: { clientEventId: makeClientEventId("cmd-close") },
          });
          if (res.ok) {
            pushToast({ title: "Day wrapped up — tomorrow's plan is ready", tone: "success" });
            void refreshPlan();
          } else {
            pushToast({ title: res.error ?? "Could not close day", tone: "error" });
          }
        },
      },
      {
        id: "act-theme",
        group: "Quick Actions",
        label: "Toggle Light / Dark Theme",
        icon: "action",
        onSelect: () => {
          const root = document.documentElement;
          const current = root.getAttribute("data-theme");
          const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
          const effectiveDark = current ? current === "dark" : prefersDark;
          const next = effectiveDark ? "light" : "dark";
          root.setAttribute("data-theme", next);
          try {
            window.localStorage.setItem("color-scheme", next);
          } catch {
            // ignore storage errors
          }
        },
      },
    ];

    if (catalog) {
      for (const prob of catalog.items.slice(0, 120)) {
        list.push({
          id: `item-${prob.id}`,
          group: "Problems",
          label: prob.title,
          hint: formatDomainShort(prob.domain),
          icon: "target",
          onSelect: () => router.push(`/today?item=${encodeURIComponent(prob.id)}`),
        });
      }
      for (const node of catalog.dagNodes) {
        list.push({
          id: `skill-${node.id}`,
          group: "Skills",
          label: node.name,
          hint: formatDomainShort(node.domain),
          icon: "profile",
          onSelect: () => router.push(`/profile?skill=${encodeURIComponent(node.id)}`),
        });
      }
    }

    return list;
  }, [catalog, me, pushToast, refreshPlan, router]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return items.filter((it) => it.group === "Pages" || it.group === "Quick Actions");
    }
    return items
      .filter(
        (it) =>
          it.label.toLowerCase().includes(q) ||
          it.group.toLowerCase().includes(q) ||
          (it.hint ?? "").toLowerCase().includes(q),
      )
      .slice(0, 20);
  }, [items, query]);

  const actionIconMap: Record<string, typeof RefreshCw> = {
    "act-sync": RefreshCw,
    "act-pull": FastForward,
    "act-close": CalendarCheck,
    "act-theme": SunMoon,
  };

  function handleSelect(item: PaletteItem): void {
    onClose();
    void item.onSelect();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-label="Command palette"
      onClose={() => {
        if (open) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="flex flex-col max-h-[70vh]">
        <div
          className="flex items-center gap-2.5 px-4 py-3 border-b"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <Search size={16} strokeWidth={1.75} style={{ color: "var(--text-muted)" }} />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIdx((prev) => Math.min(filtered.length - 1, prev + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIdx((prev) => Math.max(0, prev - 1));
              } else if (e.key === "Enter" && filtered[activeIdx]) {
                e.preventDefault();
                handleSelect(filtered[activeIdx]!);
              }
            }}
            placeholder="Jump to a page, problem, skill, or action..."
            className="flex-1 bg-transparent border-0 outline-none text-sm"
            style={{ color: "var(--text-ink)" }}
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="p-1 rounded bg-transparent border-0 cursor-pointer"
            style={{ color: "var(--text-muted)" }}
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        <div className="overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <p className="text-sm text-center py-8 m-0" style={{ color: "var(--text-muted)" }}>
              No matches for &ldquo;{query}&rdquo;
            </p>
          ) : (
            filtered.map((item, idx) => {
              const active = idx === activeIdx;
              const ActionIcon = actionIconMap[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => handleSelect(item)}
                  className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-left border-0 cursor-pointer text-sm"
                  style={{
                    backgroundColor: active ? "var(--bg-subtle)" : "transparent",
                    color: "var(--text-ink)",
                  }}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span style={{ color: active ? "var(--accent-text)" : "var(--text-muted)" }}>
                      {ActionIcon ? (
                        <ActionIcon size={15} strokeWidth={1.75} />
                      ) : (
                        renderIcon(item.icon)
                      )}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span
                    className="text-xs font-mono-tabular shrink-0"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {item.hint ?? item.group}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </dialog>
  );
}
