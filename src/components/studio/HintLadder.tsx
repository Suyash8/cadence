// src/components/studio/HintLadder.tsx — C13 Bjork Desirable Difficulty Enforcement
"use client";

import * as React from "react";
import { ChevronRight, Lock } from "lucide-react";

export interface HintItem {
  tier: 1 | 2 | 3;
  title: string;
  body_md: string;
}

export function HintLadder({
  hints,
  strictMode,
  hasRunOnce,
  onUnlock,
}: {
  hints: HintItem[];
  strictMode: boolean;
  hasRunOnce: boolean;
  onUnlock: (tier: 1 | 2 | 3) => void;
}) {
  const [maxUnlocked, setMaxUnlocked] = React.useState<number>(0);
  const [openTier, setOpenTier] = React.useState<number | null>(null);

  if (strictMode) {
    return (
      <div className="rounded-[8px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 text-[13px] text-[var(--text-secondary)]">
        Hints are off in strict mode. Submit, or leave strict mode to see them.
      </div>
    );
  }

  return (
    <div className="divide-y divide-[var(--border-hairline)] rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
      {hints.map((h) => {
        const canUnlock = h.tier === 1 || maxUnlocked >= h.tier - 1;
        const isUnlocked = maxUnlocked >= h.tier;
        const isOpen = openTier === h.tier;

        return (
          <div key={h.tier}>
            <button
              type="button"
              disabled={!canUnlock}
              aria-expanded={isOpen}
              onClick={() => {
                if (!isUnlocked) {
                  setMaxUnlocked(h.tier);
                  onUnlock(h.tier);
                }
                setOpenTier(isOpen ? null : h.tier);
              }}
              className="flex h-[42px] w-full items-center justify-between px-3.5 text-left text-[13px] font-medium text-[var(--text-ink)] bg-transparent border-0 hover:bg-[var(--bg-subtle)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
            >
              <span className="flex items-center gap-2">
                {!isUnlocked ? (
                  <Lock className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                ) : (
                  <ChevronRight
                    className={`h-3.5 w-3.5 transition-transform duration-150 ${
                      isOpen ? "rotate-90" : ""
                    }`}
                    aria-hidden="true"
                  />
                )}
                <span>
                  Hint {h.tier} · {h.title}
                </span>
              </span>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                {isUnlocked
                  ? isOpen
                    ? "Hide"
                    : "Show"
                  : h.tier === 1 && !hasRunOnce
                    ? "Run once to unlock"
                    : canUnlock
                      ? "Unlock"
                      : `Unlock hint ${h.tier - 1} first`}
              </span>
            </button>
            <div
              className={`grid transition-[grid-template-rows] duration-180 ease-[var(--ease-out)] ${
                isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
              }`}
            >
              <div className="overflow-hidden">
                <p className="m-0 px-4 pb-3.5 pt-1 text-[13.5px] leading-[1.55] text-[var(--text-secondary)]">
                  {h.body_md}
                </p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
