"use client";

import { Drawer } from "@/components/ui/Drawer";
import { Kbd, KeyChord } from "@/components/ui/Kbd";

const SHORTCUT_GROUPS: Array<{
  title: string;
  items: Array<{ label: string; keys?: string[]; chord?: [string, string] }>;
}> = [
  {
    title: "Global Navigation (Two-Key Chords)",
    items: [
      { label: "Today's Queue (Focus Studio)", chord: ["G", "T"] },
      { label: "120-Node Skill Dependency Graph", chord: ["G", "R"] },
      { label: "Practice Hub & Speedrun", chord: ["G", "P"] },
      { label: "Executive Readiness & Telemetry", chord: ["G", "M"] },
      { label: "AI Bridge Prompt Compiler", chord: ["G", "B"] },
      { label: "Workspace Settings", chord: ["G", "S"] },
    ],
  },
  {
    title: "Workspace Chrome",
    items: [
      { label: "Open Universal Command Palette", keys: ["⌘K"] },
      { label: "Toggle Light / Dark Mode", keys: ["⌘⇧L"] },
      { label: "Toggle Navigation Rail (56px ↔ 216px)", keys: ["["] },
      { label: "Open Shortcut Cheat Sheet", keys: ["?"] },
      { label: "Dismiss Top Overlay / Blur Editor", keys: ["Esc"] },
    ],
  },
  {
    title: "Focus Studio & FSRS Recall",
    items: [
      { label: "Run Sample Tests / Execute PGlite SQL", keys: ["⌘↵"] },
      { label: "Submit Solution to Full Suite", keys: ["⌘⇧↵"] },
      { label: "Toggle PostgreSQL EXPLAIN ANALYZE", keys: ["⌘⇧E"] },
      { label: "Commit FSRS Recall Grade (Again–Easy)", keys: ["1", "2", "3", "4"] },
      { label: "Reveal Core CS Rubric Checkpoints", keys: ["Space"] },
    ],
  },
  {
    title: "Skill Graph & Practice Hub",
    items: [
      { label: "Focus Inline Search / Filter", keys: ["/"] },
      { label: "Zoom In / Zoom Out / Fit All 120 Nodes", keys: ["+", "-", "0"] },
    ],
  },
];

export function ShortcutCheatsheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Keyboard Grammar"
      subtitle="All chords suppressed inside code editors"
      width={420}
      modal
    >
      <div className="space-y-6">
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title} className="space-y-2">
            <h3 className="type-micro m-0 text-[var(--text-muted)]">{group.title}</h3>
            <div className="divide-y divide-[var(--border-subtle)] rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
              {group.items.map((item) => (
                <div
                  key={item.label}
                  className="flex min-h-[38px] items-center justify-between gap-3 px-3 py-1.5"
                >
                  <span className="text-[13px] text-[var(--text-ink)]">{item.label}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    {item.chord ? (
                      <KeyChord keys={item.chord} />
                    ) : (
                      item.keys?.map((k) => <Kbd key={k} hideOnTouch={false}>{k}</Kbd>)
                    )}
                  </span>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Drawer>
  );
}
