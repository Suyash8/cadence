"use client";

import { Drawer } from "@/components/ui/Drawer";
import { Kbd, KeyChord } from "@/components/ui/Kbd";

const SHORTCUT_GROUPS: Array<{
  title: string;
  items: Array<{ label: string; keys?: string[]; chord?: [string, string] }>;
}> = [
  {
    title: "Navigation",
    items: [
      { label: "Today's queue", chord: ["G", "T"] },
      { label: "Skill graph", chord: ["G", "R"] },
      { label: "Practice and speedrun", chord: ["G", "P"] },
      { label: "Readiness", chord: ["G", "M"] },
      { label: "AI bridge", chord: ["G", "B"] },
      { label: "Settings", chord: ["G", "S"] },
    ],
  },
  {
    title: "Workspace",
    items: [
      { label: "Open commands", keys: ["⌘K"] },
      { label: "Toggle dark mode", keys: ["⌘⇧L"] },
      { label: "Collapse or expand sidebar", keys: ["["] },
      { label: "Keyboard shortcuts", keys: ["?"] },
      { label: "Close dialog or leave editor", keys: ["Esc"] },
    ],
  },
  {
    title: "Today",
    items: [
      { label: "Run public tests or SQL", keys: ["⌘↵"] },
      { label: "Run hidden tests", keys: ["⌘⇧↵"] },
      { label: "Toggle SQL query plan", keys: ["⌘⇧E"] },
      { label: "Rate recall (Again to Easy)", keys: ["1", "2", "3", "4"] },
      { label: "Reveal Core CS answer", keys: ["Space"] },
    ],
  },
  {
    title: "Skill graph and practice",
    items: [
      { label: "Focus search", keys: ["/"] },
      { label: "Zoom in, zoom out, or fit graph", keys: ["+", "-", "0"] },
    ],
  },
];

export function ShortcutCheatsheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Keys"
      subtitle="Shortcuts are off while the code editor has focus."
      width={420}
      modal
    >
      <div className="space-y-6">
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title} className="space-y-2">
            <h3 className="type-micro m-0 text-ink-muted">{group.title}</h3>
            <div className="divide-y divide-line rounded-sm border border-line bg-sunk">
              {group.items.map((item) => (
                <div
                  key={item.label}
                  className="flex min-h-9.5 items-center justify-between gap-3 px-3 py-1.5"
                >
                  <span className="text-caption text-ink">{item.label}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    {item.chord ? (
                      <KeyChord keys={item.chord} />
                    ) : (
                      item.keys?.map((k) => (
                        <Kbd key={k} hideOnTouch={false}>
                          {k}
                        </Kbd>
                      ))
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
