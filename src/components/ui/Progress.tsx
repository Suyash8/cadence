// src/components/ui/Progress.tsx — design system v3 Progress primitive
//
// A pill track with an --action fill, an optional label row, and a 400ms
// width transition. The instrument-era exports (HairlineProgress,
// CardProgressBar, MasteryRing) stay: callers import them by name.
import * as React from "react";
import { cn } from "@/lib/utils";

export type ProgressTone = "action" | "reward" | "danger" | "neutral";

export interface ProgressProps {
  /** 0 to 100. Clamped; NaN reads as 0. */
  value: number;
  label?: string;
  /** Accessible name when the surrounding card already has visible copy. */
  ariaLabel?: string;
  /** Right-hand side of the label row, e.g. "72%". */
  valueLabel?: string;
  tone?: ProgressTone;
  className?: string | undefined;
}

const TONE_CLASS: Record<ProgressTone, string> = {
  action: "",
  reward: "cd-progress--reward",
  danger: "cd-progress--danger",
  neutral: "cd-progress--neutral",
};

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
}

export function Progress({
  value,
  label,
  ariaLabel,
  valueLabel,
  tone = "action",
  className,
}: ProgressProps) {
  const pct = clampPercent(value);

  return (
    <div className={cn("cd-progress", TONE_CLASS[tone], className)}>
      {(label || valueLabel) && (
        <div className="cd-progress__label-row">
          {label && <span>{label}</span>}
          {valueLabel && <span className="cd-progress__value">{valueLabel}</span>}
        </div>
      )}
      <div
        role="progressbar"
        aria-label={ariaLabel ?? label ?? "Progress"}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        className="cd-progress__track"
      >
        <div className="cd-progress__fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** A 0-to-1 progress line. Kept for callers that read a ratio. */
export function HairlineProgress({
  ratio,
  label,
  className,
}: {
  ratio: number;
  label: string;
  className?: string;
}) {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  return <Progress value={clamped * 100} label={label} className={className} />;
}

/** A 0-to-100 progress bar with the instrument-era tone names. */
export function CardProgressBar({
  valuePct,
  label,
  ariaLabel,
  tone = "confirmed",
  className,
}: {
  valuePct: number;
  label: string;
  /** Names the bar for assistive tech when the visible name is already on screen. */
  ariaLabel?: string;
  tone?: "confirmed" | "provisional" | "brand" | "weak" | "neutral";
  className?: string;
}) {
  const mapped: ProgressTone =
    tone === "weak"
      ? "danger"
      : tone === "provisional"
        ? "reward"
        : tone === "neutral"
          ? "neutral"
          : "action";
  const naming = ariaLabel ? { ariaLabel } : { label };
  return <Progress value={valuePct} {...naming} tone={mapped} className={className} />;
}

/** A ring gauge. Stroke colour comes from a token, never a literal. */
export function MasteryRing({
  valuePct,
  size = 140,
  strokeWidth = 8,
  color = "var(--action)",
  label,
  children,
}: {
  valuePct: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
  label: string;
  children?: React.ReactNode;
}) {
  const clamped = clampPercent(valuePct);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped / 100);

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--surface-sunk)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="cd-ring__fill"
        />
      </svg>
      {children && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          {children}
        </div>
      )}
    </div>
  );
}
