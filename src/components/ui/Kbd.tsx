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
        "inline-flex min-w-[20px] h-[20px] items-center justify-center rounded-[4px] border border-b-2 px-[5px] font-mono text-[11px] font-semibold leading-none tabular-nums select-none",
        "transition-colors duration-140 ease-[var(--ease-out)]",
        active
          ? "border-[var(--brand-fill)] bg-[var(--brand-soft)] text-[var(--brand-text)]"
          : "border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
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
