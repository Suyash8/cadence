// src/components/ui/IconButton.tsx — design system v3 IconButton primitive
//
// A square pill at the control heights (36/44/56). The label is required: an
// icon-only control without an accessible name is not allowed by the system.
import * as React from "react";
import { cn } from "@/lib/utils";

export type IconButtonVariant = "secondary" | "primary" | "ghost";
export type IconButtonSize = "sm" | "md" | "lg";

const VARIANT_CLASS: Record<IconButtonVariant, string> = {
  secondary: "",
  primary: "cd-icon-btn--primary",
  ghost: "cd-icon-btn--ghost",
};

const SIZE_CLASS: Record<IconButtonSize, string> = {
  sm: "",
  md: "cd-icon-btn--md",
  lg: "cd-icon-btn--lg",
};

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Accessible name. Rendered as aria-label and as the hover title. */
  label: string;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  loading?: boolean;
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  (
    {
      label,
      variant = "secondary",
      size = "sm",
      loading = false,
      disabled,
      className,
      children,
      type,
      ...props
    },
    ref,
  ) => (
    <button
      ref={ref}
      type={type ?? "button"}
      aria-label={label}
      title={props.title ?? label}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={cn("cd-icon-btn", SIZE_CLASS[size], VARIANT_CLASS[variant], className)}
      {...props}
    >
      {loading ? <span className="cd-btn__spinner" aria-hidden="true" /> : children}
    </button>
  ),
);
IconButton.displayName = "IconButton";
