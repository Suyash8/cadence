"use client";

// src/app/_components/SessionClock.tsx
//
// The session timer used to live as state on the whole studio: a setInterval bumped a
// counter once a second and re-rendered a 2,600-line component, its queue, its drawers and
// both of its engine memos with it. The clock is the only thing that changes every second,
// so it is the only thing that re-renders. The elapsed value is handed back through a ref
// callback, which lets the page read the current time when something happens (a hint, a run,
// a submission) without a render on every tick.

import { useEffect, useRef, useState } from "react";

export function SessionClock({
  resetKey,
  running = true,
  onTick,
  className,
  label = "Session time",
}: {
  /** Change this to restart the clock from zero (the selected drill id). */
  resetKey: string | null;
  running?: boolean;
  /** Called once a second with the new elapsed seconds. Keep it stable or cheap. */
  onTick?: (elapsedSec: number) => void;
  className?: string;
  label?: string;
}) {
  const [elapsedSec, setElapsedSec] = useState(0);
  const elapsedRef = useRef(0);
  const onTickRef = useRef(onTick);
  onTickRef.current = onTick;

  useEffect(() => {
    elapsedRef.current = 0;
    setElapsedSec(0);
  }, [resetKey]);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      // Paused while the tab is hidden: a background tab is not study time.
      if (typeof document !== "undefined" && document.hidden) return;
      elapsedRef.current += 1;
      setElapsedSec(elapsedRef.current);
      onTickRef.current?.(elapsedRef.current);
    }, 1000);
    return () => clearInterval(id);
  }, [running, resetKey]);

  const mm = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
  const ss = String(elapsedSec % 60).padStart(2, "0");

  return (
    <span aria-label={`${label} ${mm} minutes ${ss} seconds`} className={className}>
      {mm}:{ss}
    </span>
  );
}
