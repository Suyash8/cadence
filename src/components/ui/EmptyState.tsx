// src/components/ui/EmptyState.tsx — design system v3 EmptyState primitive
//
// The shape a screen takes when there is nothing in it yet: an icon, a
// sentence, and the one action that changes that.
import * as React from "react";
import { cn } from "@/lib/utils";
import { Progress } from "./Progress";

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
    <div className={cn("cd-empty", className)}>
      <div className="cd-empty__head">
        <span aria-hidden="true" className="inline-flex items-center justify-center">
          {icon}
        </span>
        <h3 className="cd-empty__title">{title}</h3>
      </div>
      <p className="cd-empty__description">{description}</p>
      {progress && (
        <div className="cd-empty__progress">
          <Progress
            value={pct}
            label={progress.label}
            valueLabel={`${progress.current} / ${progress.total}`}
          />
        </div>
      )}
      {action && <div>{action}</div>}
    </div>
  );
}
