// src/components/ui/Button.tsx — design system v3 Button primitive
//
// Always a pill, always a 4px bottom shadow, press pushes it down. The five
// variants are the whole vocabulary; a page that needs another look gets a
// variant here, never a one-off class at the call site.
import * as React from "react";
import { cn } from "@/lib/utils";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "quiet" | "danger" | "destructive";
export type ButtonSize = "sm" | "md" | "lg";

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: "cd-btn--primary",
  secondary: "cd-btn--secondary",
  ghost: "cd-btn--ghost",
  quiet: "cd-btn--quiet",
  danger: "cd-btn--danger",
  // `destructive` is the instrument-era name for `danger`. Callers still pass
  // it, so it stays an alias rather than a second variant.
  destructive: "cd-btn--danger",
};

const SIZE_CLASS: Record<ButtonSize, string> = {
  sm: "cd-btn--sm",
  md: "cd-btn--md",
  lg: "cd-btn--lg",
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Stretch to the width of the container. */
  full?: boolean;
  loading?: boolean;
  /**
   * Render the single child element with the button's classes instead of a
   * <button>. This is how a link becomes a button: the anchor keeps its own
   * semantics, href and prefetch, and still gets the pill, the lift, the
   * press and the focus ring. Never hand-roll a button-shaped link.
   */
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = "secondary",
      size = "md",
      full = false,
      loading = false,
      asChild = false,
      disabled,
      className,
      children,
      type,
      ...props
    },
    ref,
  ) => {
    const classes = cn(
      "cd-btn",
      SIZE_CLASS[size],
      VARIANT_CLASS[variant],
      full && "cd-btn--full",
      className,
    );
    const cta = variant === "primary" ? "primary" : undefined;

    if (asChild) {
      const child = React.Children.only(children) as React.ReactElement<Record<string, unknown>>;
      const merged: Record<string, unknown> = {
        ...props,
        className: cn(classes, child.props.className as string | undefined),
      };
      const inherited = child.props["data-cta"] as string | undefined;
      if (inherited ?? cta) merged["data-cta"] = inherited ?? cta;
      return React.cloneElement(child, merged);
    }

    return (
      <button
        ref={ref}
        type={type ?? "button"}
        data-cta={cta}
        aria-busy={loading || undefined}
        disabled={disabled || loading}
        className={classes}
        {...props}
      >
        {loading && <span className="cd-btn__spinner" aria-hidden="true" />}
        {children}
      </button>
    );
  },
);
Button.displayName = "Button";
