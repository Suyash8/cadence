// src/components/ui/Kbd.tsx — Cadence 2.0 C06 Tactile Keyboard Shortcut Keycap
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
        "inline-flex min-w-[19px] h-[19px] items-center justify-center rounded-[2px] border px-1 font-mono-tabular text-[10.5px] font-medium leading-none select-none",
        "transition-colors duration-120 ease-[var(--ease-out)]",
        active
          ? "border-[var(--text-ink)] bg-[var(--text-ink)] text-[var(--bg-canvas)]"
          : "border-[var(--border-strong)] bg-transparent text-[var(--text-secondary)]",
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
      <span className="text-[10px] text-[var(--text-muted)]">then</span>
      <Kbd>{keys[1]}</Kbd>
    </span>
  );
}
