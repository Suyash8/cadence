// src/components/ui/EmptyState.tsx — Cadence 2.0 C23 Empty State & Unlock Action Block
import * as React from "react";
import { CardProgressBar } from "./Progress";
import { cn } from "@/lib/utils";

export function EmptyState({
  icon,
  title,
  description,
  progress,
  action,
  className,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  progress?: { current: number; total: number; label: string };
  action?: React.ReactNode;
  className?: string;
}) {
  const pct =
    progress && progress.total > 0 ? Math.min(100, (progress.current / progress.total) * 100) : 0;

  return (
    <div
      className={cn(
        "flex w-full max-w-[420px] flex-col items-start gap-2 border-t border-[var(--rule-ink)] pt-4 text-left",
        className,
      )}
    >
      <div className="flex items-center gap-2 text-[var(--text-muted)]">
        <span className="inline-flex h-4 w-4 items-center justify-center shrink-0" aria-hidden="true">
          {icon}
        </span>
        <h3 className="m-0 text-[13px] font-medium text-[var(--text-ink)]">{title}</h3>
      </div>
      <p className="m-0 max-w-[60ch] text-[12.5px] leading-[1.5] text-[var(--text-secondary)]">
        {description}
      </p>
      {progress && (
        <div className="w-full max-w-[240px] space-y-1.5 pt-1">
          <div className="flex items-center justify-between font-mono-tabular text-[10.5px] text-[var(--text-muted)]">
            <span>{progress.label}</span>
            <span>
              {progress.current} / {progress.total}
            </span>
          </div>
          <CardProgressBar
            valuePct={pct}
            tone="confirmed"
            label={`${progress.label}: ${progress.current} of ${progress.total}`}
          />
        </div>
      )}
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}
