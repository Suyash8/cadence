// src/components/ui/Stat.tsx — design system v3 Stat primitive
//
// A number and what it means. The value row is a fixed height, so a row of
// stats shares one baseline however the digits fall.
import * as React from "react";
import { cn } from "@/lib/utils";

export type StatTone = "ink" | "action" | "reward" | "danger";

const TONE_CLASS: Record<StatTone, string> = {
  ink: "",
  action: "cd-stat__value--action",
  reward: "cd-stat__value--reward",
  danger: "cd-stat__value--danger",
};

export interface StatProps {
  value: React.ReactNode;
  label: string;
  /** Hero stats use the 52px step. One per screen. */
  size?: "md" | "lg";
  tone?: StatTone;
  className?: string;
}

export function Stat({ value, label, size = "md", tone = "ink", className }: StatProps) {
  return (
    <div className={cn("cd-stat", className)}>
      <span
        className={cn(
          "cd-stat__value",
          size === "lg" && "cd-stat__value--lg",
          TONE_CLASS[tone],
        )}
      >
        {value}
      </span>
      <span className="cd-stat__label">{label}</span>
    </div>
  );
}
