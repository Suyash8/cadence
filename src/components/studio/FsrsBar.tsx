// src/components/studio/FsrsBar.tsx — C18 Keyboard-First 1-4 Active Recall Rating Bar
"use client";

import * as React from "react";
import type { FsrsGrade, FsrsPreviewOption } from "@/lib/ux/fsrsPreview";

export function FsrsBar({
  options,
  onRate,
  disabled = false,
  chosen = null,
}: {
  options: FsrsPreviewOption[];
  onRate: (g: FsrsGrade) => void;
  disabled?: boolean;
  /** The grade the learner just pressed, kept lit while the write is in flight. */
  chosen?: FsrsGrade | null;
}) {
  const [flashed, setFlashed] = React.useState<FsrsGrade | null>(null);

  React.useEffect(() => {
    if (disabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("input,textarea,select,.cm-editor")) {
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
    <div className="border-t border-line bg-sunk px-4 py-3 l-safe-bottom-lg">
      <div className="mb-2 flex items-center justify-between text-caption text-ink-muted">
        <span>How well did you recall it? (1 to 4)</span>
        <span className="font-mono-tabular text-micro uppercase ">Next review</span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {options.map((opt) => {
          const isChosen = chosen === opt.grade;
          const isFlashed = flashed === opt.grade || isChosen;
          const hoverCls =
            opt.grade === 1
              ? "hover:border-action-deep hover:bg-action-soft"
              : "hover:border-ink hover:bg-sunk";

          return (
            <button
              key={opt.grade}
              type="button"
              disabled={disabled}
              aria-pressed={isChosen}
              data-chosen={isChosen ? "true" : undefined}
              onClick={() => onRate(opt.grade)}
              className={`flex h-13 max-sm:h-14 flex-col items-center justify-center rounded-sm border cursor-pointer transition-colors duration-120 disabled:opacity-45 ${
                isFlashed
                  ? "border-ink bg-ink text-ground"
                  : `border-line-strong bg-card text-ink ${hoverCls}`
              }`}
            >
              <span className="flex items-center gap-1.5 text-caption font-semibold">
                <kbd
                  aria-hidden="true"
                  className="hidden rounded-sm border border-line-strong bg-transparent px-1 font-mono-tabular text-micro sm:inline"
                >
                  {opt.keycap}
                </kbd>
                {opt.label}
              </span>
              <span className="font-mono-tabular text-micro opacity-75">{opt.intervalText}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
