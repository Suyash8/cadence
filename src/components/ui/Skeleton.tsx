// src/components/ui/Skeleton.tsx — design system v3 Skeleton primitive
//
// A sunk block at the radius of what it replaces, pulsing between full and
// 60% opacity over 900ms. No shimmer gradient: the system has no gradients.
import * as React from "react";
import { cn } from "@/lib/utils";

export type SkeletonRadius = "sm" | "md" | "lg" | "pill";

const RADIUS_CLASS: Record<SkeletonRadius, string> = {
  sm: "cd-skeleton--sm",
  md: "cd-skeleton--md",
  lg: "cd-skeleton--lg",
  pill: "cd-skeleton--pill",
};

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Height in the layout's own units; the primitive only owns the fill. */
  height?: string;
  width?: string;
  radius?: SkeletonRadius;
}

export function Skeleton({
  height,
  width,
  radius = "sm",
  className,
  style,
  ...props
}: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn("cd-skeleton", RADIUS_CLASS[radius], className)}
      style={{ height, width, ...style }}
      {...props}
    />
  );
}
