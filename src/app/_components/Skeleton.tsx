"use client";

import { useEffect, useState } from "react";

/**
 * C22: Geometry-Matched Skeleton Loaders debounced by 120ms so fast cached loads never flash.
 */
function useDebouncedVisibility(delayMs = 120): boolean {
  const [visible, setVisible] = useState(delayMs === 0);
  useEffect(() => {
    if (delayMs === 0) return;
    const timer = setTimeout(() => setVisible(true), delayMs);
    return () => clearTimeout(timer);
  }, [delayMs]);
  return visible;
}

export function WorkspaceSkeleton({ label = "Loading workspace..." }: { label?: string }) {
  const visible = useDebouncedVisibility(120);
  if (!visible) return <div aria-busy="true" className="min-h-[60vh]" />;

  return (
    <div aria-busy="true" className="space-y-5 p-6">
      <span role="status" className="sr-only">
        {label}
      </span>
      <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-4">
        <div className="space-y-2">
          <div className="cadence-skeleton h-3 w-28" />
          <div className="cadence-skeleton h-7 w-64" />
        </div>
        <div className="flex gap-2">
          <div className="cadence-skeleton h-9 w-24" />
          <div className="cadence-skeleton h-9 w-32" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        <div className="cadence-skeleton h-60 md:col-span-5" />
        <div className="cadence-skeleton h-60 md:col-span-7" />
      </div>
      <div className="cadence-skeleton h-48 w-full" />
    </div>
  );
}

export function StudioSkeleton() {
  const visible = useDebouncedVisibility(120);
  if (!visible) return <div aria-busy="true" className="h-[calc(100vh-48px)]" />;

  return (
    <div aria-busy="true" className="flex h-[calc(100vh-1px)] flex-col">
      <span role="status" className="sr-only">
        Computing today&apos;s optimal queue from 120 skill decay curves...
      </span>
      <div className="flex h-12 items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4">
        <div className="flex items-center gap-3">
          <div className="cadence-skeleton h-6 w-28" />
          <div className="cadence-skeleton h-5 w-36" />
        </div>
        <div className="flex items-center gap-2">
          <div className="cadence-skeleton h-6 w-24" />
          <div className="cadence-skeleton h-7 w-20" />
        </div>
      </div>
      <div className="grid flex-1 grid-cols-1 lg:grid-cols-12">
        <div className="border-r border-[var(--border-hairline)] p-5 space-y-4 lg:col-span-5">
          <div className="flex gap-4 border-b border-[var(--border-hairline)] pb-3">
            <div className="cadence-skeleton h-4 w-24" />
            <div className="cadence-skeleton h-4 w-16" />
            <div className="cadence-skeleton h-4 w-16" />
          </div>
          <div className="cadence-skeleton h-6 w-3/4" />
          <div className="cadence-skeleton h-32 w-full" />
          <div className="cadence-skeleton h-24 w-full" />
        </div>
        <div className="flex flex-col lg:col-span-7">
          <div className="flex h-10 items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3">
            <div className="cadence-skeleton h-6 w-24" />
            <div className="flex gap-2">
              <div className="cadence-skeleton h-7 w-20" />
              <div className="cadence-skeleton h-7 w-24" />
            </div>
          </div>
          <div className="flex-1 p-4 space-y-2.5">
            <div className="cadence-skeleton h-4 w-2/3" />
            <div className="cadence-skeleton h-4 w-1/2" />
            <div className="cadence-skeleton h-4 w-4/5" />
            <div className="cadence-skeleton h-4 w-3/5" />
          </div>
        </div>
      </div>
    </div>
  );
}
