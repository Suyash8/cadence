// src/components/ui/Pill.tsx — design system v3 Pill primitive
//
// A pill is a filter, a tag or a status. With an onClick it is a pressable
// filter (and carries aria-pressed); without one it is a static mark.
import * as React from "react";
import { cn } from "@/lib/utils";

export type PillVariant = "neutral" | "action" | "reward" | "info" | "danger" | "outline";

const VARIANT_CLASS: Record<PillVariant, string> = {
  neutral: "cd-pill--neutral",
  action: "cd-pill--action",
  reward: "cd-pill--reward",
  info: "cd-pill--info",
  danger: "cd-pill--danger",
  outline: "cd-pill--outline",
};

export interface PillProps extends React.HTMLAttributes<HTMLElement> {
  variant?: PillVariant;
  /** Filter state. Only meaningful when the pill is pressable. */
  active?: boolean;
  onClick?: React.MouseEventHandler<HTMLElement>;
  disabled?: boolean;
}

export function Pill({
  variant = "neutral",
  active = false,
  onClick,
  disabled = false,
  className,
  children,
  ...props
}: PillProps) {
  const classes = cn("cd-pill", VARIANT_CLASS[variant], className);

  if (onClick) {
    return (
      <button
        type="button"
        aria-pressed={active}
        disabled={disabled}
        onClick={onClick}
        className={classes}
        {...props}
      >
        {children}
      </button>
    );
  }

  return (
    <span className={classes} {...props}>
      {children}
    </span>
  );
}
