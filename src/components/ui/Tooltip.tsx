// src/components/ui/Tooltip.tsx — design system v3 Tooltip primitive
//
// A short label on hover or focus. The trigger keeps its own semantics; the
// tooltip is wired through aria-describedby so it is read, not just seen.
"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface TooltipProps {
  content: string;
  children: React.ReactNode;
  className?: string;
}

export function Tooltip({ content, children, className }: TooltipProps) {
  const [open, setOpen] = React.useState(false);
  const id = React.useId();

  return (
    <span
      className={cn("cd-tooltip__anchor", className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      <span aria-describedby={open ? id : undefined} className="inline-flex">
        {children}
      </span>
      {open && (
        <span role="tooltip" id={id} className="cd-tooltip">
          {content}
        </span>
      )}
    </span>
  );
}
