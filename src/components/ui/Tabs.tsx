// src/components/ui/Tabs.tsx — Cadence 2.0 C04 Segmented Control & Underline Tab Bar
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
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn("cadence-tablist", className)}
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
            disabled={tab.disabled}
            onClick={() => !tab.disabled && onChange(tab.id)}
            className="cadence-tab"
          >
            <span>{tab.label}</span>
            {tab.badge !== undefined && (
              <span className="font-mono-tabular text-[10.5px] text-[var(--text-muted)]">
                {tab.badge}
              </span>
            )}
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
      className={cn("cadence-tablist px-4", className)}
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
            className="cadence-tab"
          >
            {tab.disabled && <Lock size={12} aria-hidden="true" />}
            <span>{tab.label}</span>
            {tab.badge !== undefined && (
              <span className="inline-flex h-[18px] items-center rounded-[4px] bg-[var(--bg-subtle)] px-1.5 font-mono text-[10.5px] font-semibold tabular-nums text-[var(--text-muted)]">
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
