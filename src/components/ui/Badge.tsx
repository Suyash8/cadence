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
  neutral: "bg-transparent border-[var(--border-hairline)] text-[var(--text-muted)]",
  confirmed: "bg-transparent border-[var(--border-strong)] text-[var(--text-ink)]",
  provisional: "bg-transparent border-[var(--border-hairline)] text-[var(--text-muted)]",
  weak: "bg-transparent border-[var(--brand-border)] text-[var(--brand-text)]",
  bottleneck: "bg-transparent border-[var(--brand-border)] text-[var(--brand-text)]",
  info: "bg-transparent border-[var(--border-hairline)] text-[var(--text-muted)]",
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
        "inline-flex h-[18px] items-center gap-1.5 rounded-[2px] border px-1.5 font-mono-tabular text-[10px] font-medium uppercase tracking-[0.06em] leading-none whitespace-nowrap",
        BADGE_CLS[variant],
        className,
      )}
      {...props}
    >
      {dot && (
        <span
          aria-hidden="true"
          className="h-[5px] w-[5px] rounded-full bg-current shrink-0"
        />
      )}
      {children}
    </span>
  );
}
