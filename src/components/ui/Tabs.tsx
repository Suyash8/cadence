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
      className={cn(
        "inline-flex h-8 items-center rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-[3px] gap-0.5",
        className,
      )}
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
            className={cn(
              "inline-flex h-full items-center justify-center gap-1.5 rounded-[4px] px-2.5 text-[12.5px] font-medium cursor-pointer border transition-colors duration-120",
              active
                ? "bg-[var(--bg-elevated)] border-[var(--border-hairline)] text-[var(--text-ink)]"
                : "bg-transparent border-transparent text-[var(--text-muted)] hover:text-[var(--text-ink)]",
              tab.disabled && "opacity-45 cursor-not-allowed",
            )}
          >
            <span>{tab.label}</span>
            {tab.badge !== undefined && (
              <span className="rounded bg-[var(--bg-subtle)] px-1 font-mono text-[10.5px] tabular-nums text-[var(--text-muted)]">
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
