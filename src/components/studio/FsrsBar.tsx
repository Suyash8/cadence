// src/components/studio/FsrsBar.tsx — C18 Keyboard-First 1-4 Active Recall Rating Bar
"use client";

import * as React from "react";
import type { FsrsGrade, FsrsPreviewOption } from "@/lib/ux/fsrsPreview";

export function FsrsBar({
  options,
  onRate,
  disabled = false,
}: {
  options: FsrsPreviewOption[];
  onRate: (g: FsrsGrade) => void;
  disabled?: boolean;
}) {
  const [flashed, setFlashed] = React.useState<FsrsGrade | null>(null);

  React.useEffect(() => {
    if (disabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLElement &&
        e.target.closest("input,textarea,select,.cm-editor")
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "1" || e.key === "2" || e.key === "3" || e.key === "4") {
        e.preventDefault();
        const g = Number(e.key) as FsrsGrade;
        setFlashed(g);
        setTimeout(() => {
          setFlashed(null);
          onRate(g);
        }, 140);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [disabled, onRate]);

  return (
    <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
      <div className="mb-2 flex items-center justify-between text-[12px] text-[var(--text-muted)]">
        <span>How did that recall feel? (Press 1–4)</span>
        <span className="font-mono text-[11px]">FSRS-4.5 Live Intervals</span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {options.map((opt) => {
          const isFlashed = flashed === opt.grade;
          const hoverCls =
            opt.grade === 1
              ? "hover:border-[var(--status-weak)] hover:bg-[var(--status-weak-soft)]"
              : opt.grade === 2
                ? "hover:border-[var(--status-provisional)] hover:bg-[var(--status-provisional-soft)]"
                : opt.grade === 3
                  ? "border-[var(--brand-border)] hover:border-[var(--brand-fill)] hover:bg-[var(--brand-soft)]"
                  : "hover:border-[var(--status-confirmed)] hover:bg-[var(--status-confirmed-soft)]";

          return (
            <button
              key={opt.grade}
              type="button"
              disabled={disabled}
              onClick={() => onRate(opt.grade)}
              className={`flex h-[52px] max-sm:h-[56px] flex-col items-center justify-center rounded-[6px] border cursor-pointer transition-colors duration-120 disabled:opacity-45 ${
                isFlashed
                  ? "border-[var(--brand-fill)] bg-[var(--brand-soft)]"
                  : `border-[var(--border-strong)] bg-[var(--bg-elevated)] ${hoverCls}`
              }`}
            >
              <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text-ink)]">
                <kbd
                  aria-hidden="true"
                  className="hidden rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-1 font-mono text-[10.5px] sm:inline"
                >
                  {opt.keycap}
                </kbd>
                {opt.label}
              </span>
              <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                {opt.intervalText}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
