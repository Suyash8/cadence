// src/components/ui/Kbd.tsx — design system v3 Kbd primitive
//
// A keycap. Soft square, hairline, no shadow: it sits on the page, it does
// not float above it.
import * as React from "react";
import { cn } from "@/lib/utils";

export interface KbdProps extends React.HTMLAttributes<HTMLElement> {
  active?: boolean;
  hideOnTouch?: boolean;
}

export function Kbd({
  active = false,
  hideOnTouch = true,
  className,
  children,
  ...props
}: KbdProps) {
  return (
    <kbd
      aria-hidden="true"
      className={cn(
        "cd-kbd",
        active && "cd-kbd--active",
        hideOnTouch && "cadence-kbd-desktop",
        className,
      )}
      {...props}
    >
      {children}
    </kbd>
  );
}

export function KeyChord({ keys }: { keys: [string, string] }) {
  return (
    <span aria-hidden="true" className="cadence-kbd-desktop inline-flex items-center gap-1">
      <Kbd>{keys[0]}</Kbd>
      <span className="cd-kbd__sep">then</span>
      <Kbd>{keys[1]}</Kbd>
    </span>
  );
}
