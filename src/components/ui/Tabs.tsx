// src/components/ui/Tabs.tsx — design system v3 Tabs primitive
//
// Two shapes: a segmented control (a sunk track with a raised active pill) and
// underline tabs (a rule under the row, an action bar under the selection).
// Both keep the same props the callers already pass.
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
  return (
    <div role="tablist" aria-label={ariaLabel} className={cn("cd-tabs", className)}>
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            aria-disabled={tab.disabled || undefined}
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
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn("cd-tabs cd-tabs--underline", className)}
    >
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            aria-disabled={tab.disabled || undefined}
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
