"use client";

import { Keyboard, X } from "lucide-react";
import { useEffect, useRef } from "react";

const SHORTCUTS: ReadonlyArray<{ keys: string[]; label: string }> = [
  { keys: ["⌘", "K"], label: "Open quick jump & command palette" },
  { keys: ["1"], label: "Go to Today's Plan" },
  { keys: ["2"], label: "Go to Roadmap" },
  { keys: ["3"], label: "Go to Readiness & Skills" },
  { keys: ["4"], label: "Go to Practice Lab" },
  { keys: ["5"], label: "Go to Bring Your Own AI" },
  { keys: ["6"], label: "Go to Settings" },
  { keys: ["/"], label: "Focus search bar on current page" },
  { keys: ["Space"], label: "Start, pause, or resume timer (on Today)" },
  { keys: ["T"], label: "Cycle Think → Code → Debug phase" },
  { keys: ["?"], label: "Show this keyboard shortcut guide" },
];

export function ShortcutCheatsheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="shortcuts-dialog-title"
      onClose={() => {
        if (open) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Keyboard size={18} strokeWidth={1.75} style={{ color: "var(--accent-text)" }} />
            <h2 id="shortcuts-dialog-title" className="text-base font-semibold m-0">
              Keyboard Shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="p-1 rounded bg-transparent border-0 cursor-pointer"
            style={{ color: "var(--text-muted)" }}
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        <ul className="list-none m-0 p-0 space-y-2">
          {SHORTCUTS.map((s) => (
            <li
              key={s.label}
              className="flex items-center justify-between gap-4 py-1.5 border-b last:border-b-0"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <span className="text-sm">{s.label}</span>
              <span className="flex items-center gap-1 shrink-0">
                {s.keys.map((k) => (
                  <kbd
                    key={k}
                    className="px-2 py-0.5 text-xs font-mono-tabular font-medium rounded border"
                    style={{
                      backgroundColor: "var(--bg-subtle)",
                      borderColor: "var(--border-strong)",
                      color: "var(--text-ink)",
                    }}
                  >
                    {k}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </dialog>
  );
}
