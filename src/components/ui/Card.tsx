// src/components/ui/Card.tsx — design system v3 Card primitive
//
// The card is the only raised surface in the system, and it never nests: a
// card inside a card is a bug, not a layout choice.
import * as React from "react";
import { cn } from "@/lib/utils";

export type CardVariant = "plain" | "sunk" | "hero";
/** `dense` is the band: one row of facts inside a card, 12px padding. */
export type CardElement = "div" | "section" | "article" | "li" | "aside";
/** The eight states the state-matrix plate draws, minus the four the CSS
 *  interaction states own (hover, press, focus) and default. */
export type CardState = "default" | "loading" | "disabled" | "error" | "success";

const VARIANT_CLASS: Record<CardVariant, string> = {
  plain: "",
  sunk: "cd-card--sunk",
  hero: "cd-card--hero",
};

const STATE_CLASS: Record<CardState, string> = {
  default: "",
  loading: "cd-card--loading",
  disabled: "cd-card--disabled",
  error: "cd-card--error",
  success: "cd-card--success",
};

export interface CardProps extends React.HTMLAttributes<HTMLElement> {
  variant?: CardVariant;
  /** Hover lift plus a pointer cursor. Use only when the whole card acts. */
  interactive?: boolean;
  /** Non-interactive state the card reports, e.g. a skill still syncing. */
  state?: CardState;
  /** Band padding instead of card padding, for a one-row summary. */
  dense?: boolean;
  as?: CardElement;
}

export function Card({
  variant = "plain",
  interactive = false,
  state = "default",
  dense = false,
  as: Tag = "div",
  className,
  children,
  ...props
}: CardProps) {
  return (
    <Tag
      className={cn(
        "cd-card",
        VARIANT_CLASS[variant],
        STATE_CLASS[state],
        dense && "cd-card--dense",
        interactive && "cd-card--interactive",
        className,
      )}
      aria-busy={state === "loading" || undefined}
      aria-disabled={state === "disabled" || undefined}
      {...props}
    >
      {children}
    </Tag>
  );
}
