// src/components/ui/SectionHeader.tsx — design system v3 SectionHeader primitive
//
// A section title with one optional action on the right. Every workspace page
// opens a section with this, so the rhythm is the same everywhere.
import * as React from "react";
import { cn } from "@/lib/utils";

export interface SectionHeaderProps {
  title: string;
  hint?: string;
  action?: React.ReactNode;
  className?: string;
  id?: string;
}

export function SectionHeader({ title, hint, action, className, id }: SectionHeaderProps) {
  return (
    <div className={cn("cd-section", className)}>
      <div className="min-w-0">
        <h2 id={id} className="cd-section__title">
          {title}
        </h2>
        {hint && <p className="cd-section__hint">{hint}</p>}
      </div>
      {action && <div className="cd-section__action">{action}</div>}
    </div>
  );
}
