// src/components/ui/Badge.tsx — design system v3 Badge primitive
//
// A badge is a mark, not a control: sentence case, pill, quiet fill. The
// variant names are the instrument-era ones the callers pass, kept as they
// are and re-pointed at the four meaning colours.
import * as React from "react";
import { cn } from "@/lib/utils";

export type BadgeVariant = "neutral" | "confirmed" | "provisional" | "weak" | "bottleneck" | "info";

const BADGE_CLS: Record<BadgeVariant, string> = {
  neutral: "",
  confirmed: "cd-badge--confirmed",
  provisional: "cd-badge--provisional",
  weak: "cd-badge--weak",
  bottleneck: "cd-badge--bottleneck",
  info: "cd-badge--info",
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
    <span className={cn("cd-badge", BADGE_CLS[variant], className)} {...props}>
      {dot && <span aria-hidden="true" className="cd-badge__dot" />}
      {children}
    </span>
  );
}
