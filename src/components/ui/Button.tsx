// src/components/ui/Button.tsx — Cadence 2.0 C01 Button Primitive
import * as React from "react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "ghost" | "destructive";
type Size = "sm" | "md" | "lg";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

const VARIANT_CLS: Record<Variant, string> = {
  primary:
    "bg-[var(--text-ink)] text-[var(--bg-canvas)] border border-[var(--text-ink)] hover:bg-[var(--text-secondary)] hover:border-[var(--text-secondary)] active:bg-[var(--text-ink)]",
  secondary:
    "bg-transparent text-[var(--text-ink)] border border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:border-[var(--text-muted)]",
  ghost:
    "bg-transparent text-[var(--text-secondary)] border border-transparent hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)]",
  destructive:
    "bg-[var(--brand-fill)] text-[var(--brand-fill-ink)] border border-[var(--brand-fill)] hover:bg-[var(--brand-fill-hover)]",
};

const SIZE_CLS: Record<Size, string> = {
  sm: "h-7 px-2.5 text-[12px] gap-1.5",
  md: "h-8 px-3 text-[12.5px] gap-1.5",
  lg: "h-10 px-4 text-[13px] gap-2",
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    { variant = "secondary", size = "md", loading = false, disabled, className, children, ...props },
    ref,
  ) => (
    <button
      ref={ref}
      type={props.type ?? "button"}
      data-cta={variant === "primary" ? "primary" : undefined}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={cn(
        "inline-flex items-center justify-center rounded-[3px] font-medium select-none cursor-pointer",
        "transition-[background-color,border-color,color,opacity] duration-120 ease-[var(--ease-out)]",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]",
        "disabled:opacity-40 disabled:pointer-events-none",
        VARIANT_CLS[variant],
        SIZE_CLS[size],
        className,
      )}
      {...props}
    >
      {loading && (
        <span
          className="h-3.5 w-3.5 animate-spin rounded-full border-[1.5px] border-current border-t-transparent"
          aria-hidden="true"
        />
      )}
      {children}
    </button>
  ),
);
Button.displayName = "Button";
