// src/components/ui/StreakFlame.tsx — design system v3 StreakFlame primitive
//
// The streak mark in three tiers at one size: grey when it is cold, amber
// while it is running, green once it is carrying the day.
import * as React from "react";
import { Flame } from "lucide-react";
import { cn } from "@/lib/utils";

export type StreakTier = "cold" | "warm" | "hot";

const TIER_CLASS: Record<StreakTier, string> = {
  cold: "",
  warm: "cd-flame--warm",
  hot: "cd-flame--hot",
};

/** A streak under a week is warm; a week or more is hot. */
export function streakTier(days: number): StreakTier {
  if (!Number.isFinite(days) || days <= 0) return "cold";
  return days < 7 ? "warm" : "hot";
}

export interface StreakFlameProps {
  days: number;
  tier?: StreakTier;
  /** Drawn after the count, e.g. "day streak". */
  label?: string;
  className?: string;
}

export function StreakFlame({ days, tier, label, className }: StreakFlameProps) {
  const resolved = tier ?? streakTier(days);
  return (
    <span
      className={cn("cd-flame", TIER_CLASS[resolved], className)}
      title={label ? `${days} ${label}` : `${days} day streak`}
    >
      <span aria-hidden="true" className="cd-flame__icon">
        <Flame size={18} />
      </span>
      <span>{days}</span>
      {label && <span className="cd-stat__label">{label}</span>}
    </span>
  );
}
