// src/components/ui/Switch.tsx — design system v3 Switch primitive
//
// 48x28 track, 20px thumb, 140ms travel, --action when on. Built on a button
// with role="switch" so keyboard and screen-reader behaviour is native.
"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  /** Hides the visible label; the accessible name stays. */
  hideLabel?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
}

export function Switch({
  checked,
  onCheckedChange,
  label,
  hideLabel = false,
  disabled = false,
  id,
  className,
}: SwitchProps) {
  const autoId = React.useId();
  const switchId = id ?? autoId;

  return (
    <div className={cn("flex items-center gap-3", className)}>
      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={hideLabel ? label : undefined}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className="cd-switch"
      >
        <span className="cd-switch__track" aria-hidden="true">
          <span className="cd-switch__thumb" />
        </span>
        {!hideLabel && <span>{label}</span>}
      </button>
    </div>
  );
}
