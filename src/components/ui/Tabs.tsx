// src/components/ui/Tabs.tsx — design system v3 Tabs primitive
//
// Two shapes: a segmented control (a sunk track with a raised active pill) and
// underline tabs (a rule under the row, an action bar under the selection).
// Both keep the same props the callers already pass.
//
// Keyboard: the WAI-ARIA tabs pattern, which a tablist without arrow keys does not
// implement — one tab is in the Tab order (roving tabindex), Left/Right and Up/Down move
// the selection, Home/End jump to the ends, and focus follows the selection.
"use client";

import * as React from "react";
import { Lock } from "lucide-react";
import { cn } from "@/lib/utils";

export interface TabItem {
  id: string;
  label: string;
  badge?: string | number;
  disabled?: boolean;
  lockedTitle?: string;
}

function useTabKeyboard(
  tabs: readonly TabItem[],
  value: string,
  onChange: (id: string) => void,
  refs: React.RefObject<Map<string, HTMLButtonElement>>,
): (event: React.KeyboardEvent<HTMLDivElement>) => void {
  return (event) => {
    const enabled = tabs.filter((t) => !t.disabled).map((t) => t.id);
    if (enabled.length === 0) return;
    const current = enabled.indexOf(value);
    let next: string | undefined;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      next = enabled[(current + 1 + enabled.length) % enabled.length];
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      next = enabled[(current - 1 + enabled.length) % enabled.length];
    } else if (event.key === "Home") {
      next = enabled[0];
    } else if (event.key === "End") {
      next = enabled[enabled.length - 1];
    }
    if (!next) return;
    event.preventDefault();
    onChange(next);
    refs.current?.get(next)?.focus();
  };
}

export function SegmentedTabs({
  tabs,
  value,
  onChange,
  ariaLabel,
  className,
}: {
  tabs: readonly TabItem[];
  value: string;
  onChange: (id: string) => void;
  ariaLabel: string;
  className?: string;
}) {
  const refs = React.useRef<Map<string, HTMLButtonElement>>(new Map());
  const onKeyDown = useTabKeyboard(tabs, value, onChange, refs);

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className={cn("cd-tabs", className)}
    >
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            ref={(node) => {
              if (node) refs.current.set(tab.id, node);
              else refs.current.delete(tab.id);
            }}
            type="button"
            role="tab"
            aria-selected={active}
            aria-disabled={tab.disabled || undefined}
            tabIndex={active ? 0 : -1}
            disabled={tab.disabled}
            onClick={() => !tab.disabled && onChange(tab.id)}
            className="cd-tab"
          >
            <span>{tab.label}</span>
            {tab.badge !== undefined && <span className="cd-tab__badge">{tab.badge}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function UnderlineTabs({
  tabs,
  value,
  onChange,
  ariaLabel,
  className,
}: {
  tabs: readonly TabItem[];
  value: string;
  onChange: (id: string) => void;
  ariaLabel: string;
  className?: string;
}) {
  const refs = React.useRef<Map<string, HTMLButtonElement>>(new Map());
  const onKeyDown = useTabKeyboard(tabs, value, onChange, refs);

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className={cn("cd-tabs cd-tabs--underline", className)}
    >
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            ref={(node) => {
              if (node) refs.current.set(tab.id, node);
              else refs.current.delete(tab.id);
            }}
            type="button"
            role="tab"
            aria-selected={active}
            aria-disabled={tab.disabled || undefined}
            tabIndex={active ? 0 : -1}
            title={tab.disabled ? tab.lockedTitle : undefined}
            onClick={() => !tab.disabled && onChange(tab.id)}
            className="cd-tab"
          >
            {tab.disabled && <Lock size={14} aria-hidden="true" />}
            <span>{tab.label}</span>
            {tab.badge !== undefined && <span className="cd-tab__badge">{tab.badge}</span>}
          </button>
        );
      })}
    </div>
  );
}
