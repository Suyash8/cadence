// src/components/ui/Badge.tsx — Cadence 2.0 C05 Badge, Filter Pill & Mastery Chip
import * as React from "react";
import { cn } from "@/lib/utils";

export type BadgeVariant =
  | "neutral"
  | "confirmed"
  | "provisional"
  | "weak"
  | "bottleneck"
  | "info";

const BADGE_CLS: Record<BadgeVariant, string> = {
  neutral:
    "bg-[var(--bg-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)]",
  confirmed:
    "bg-[var(--status-confirmed-soft)] border-transparent text-[var(--status-confirmed)]",
  provisional:
    "bg-[var(--status-provisional-soft)] border-transparent text-[var(--status-provisional)]",
  weak: "bg-[var(--status-weak-soft)] border-transparent text-[var(--status-weak)]",
  bottleneck:
    "bg-[var(--brand-soft)] border-[var(--brand-border)] text-[var(--brand-text)]",
  info: "bg-[var(--status-info-soft)] border-transparent text-[var(--status-info)]",
};

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  dot?: boolean;
}

export function Badge({
  variant = "neutral",
  dot = false,
  className,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center gap-1.5 rounded-[4px] border px-1.5 text-[11px] font-semibold leading-none whitespace-nowrap",
        BADGE_CLS[variant],
        className,
      )}
      {...props}
    >
      {dot && (
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 rounded-full bg-current shrink-0"
        />
      )}
      {children}
    </span>
  );
}
