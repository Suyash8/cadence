// src/components/ui/Progress.tsx — Cadence 2.0 C07 Hairline Progress Bar & SVG Mastery Ring
import * as React from "react";
import { cn } from "@/lib/utils";

export function HairlineProgress({
  ratio,
  label,
  className,
}: {
  ratio: number; // 0 to 1
  label: string;
  className?: string;
}) {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      className={cn("h-[2px] w-full overflow-hidden bg-transparent", className)}
    >
      <div
        className="h-full w-full origin-left bg-[var(--brand-fill)] transition-transform duration-260 ease-[var(--ease-out)]"
        style={{ transform: `scaleX(${clamped})` }}
      />
    </div>
  );
}

export function CardProgressBar({
  valuePct,
  label,
  tone = "brand",
  className,
}: {
  valuePct: number; // 0 to 100
  label: string;
  tone?: "confirmed" | "provisional" | "brand" | "weak" | "neutral";
  className?: string;
}) {
  const clamped = Math.min(100, Math.max(0, Number.isFinite(valuePct) ? valuePct : 0));
  const fillColor =
    tone === "confirmed"
      ? "var(--status-confirmed)"
      : tone === "provisional"
        ? "var(--status-provisional)"
        : tone === "weak"
          ? "var(--status-weak)"
          : tone === "neutral"
            ? "var(--text-muted)"
            : "var(--brand-fill)";

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      className={cn(
        "h-1 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]",
        className,
      )}
    >
      <div
        className="h-full w-full origin-left rounded-full transition-transform duration-260 ease-[var(--ease-out)]"
        style={{
          transform: `scaleX(${clamped / 100})`,
          backgroundColor: fillColor,
        }}
      />
    </div>
  );
}

export function MasteryRing({
  valuePct,
  size = 140,
  strokeWidth = 8,
  color = "var(--brand-fill)",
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
  const clamped = Math.min(100, Math.max(0, Number.isFinite(valuePct) ? valuePct : 0));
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
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--bg-subtle)"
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
          style={{ transition: "stroke-dashoffset 280ms var(--ease-out)" }}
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
