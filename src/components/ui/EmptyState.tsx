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
        "mx-auto flex w-full max-w-[420px] flex-col items-center gap-3 rounded-[8px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] px-6 py-8 text-center",
        className,
      )}
    >
      <div className="flex h-10 w-10 items-center justify-center rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-muted)]">
        {icon}
      </div>
      <div className="space-y-1">
        <h3 className="type-h3 m-0 text-[var(--text-ink)]">{title}</h3>
        <p className="m-0 text-[13px] leading-[1.5] text-[var(--text-secondary)]">{description}</p>
      </div>
      {progress && (
        <div className="w-full max-w-[240px] space-y-1.5 pt-1">
          <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
            <span>{progress.label}</span>
            <span>
              {progress.current} / {progress.total}
            </span>
          </div>
          <CardProgressBar
            valuePct={pct}
            tone="brand"
            label={`${progress.label}: ${progress.current} of ${progress.total}`}
          />
        </div>
      )}
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}
