"use client";

import { Flame, Zap } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { apiFetch } from "@/app/_components/api-client";
import { GAME_CHANGED, type GameState } from "./api";

interface Snapshot {
  state: GameState | null;
  error: string | null;
}

// One copy for every counter on screen, so three of them cost one request.
const EMPTY: Snapshot = { state: null, error: null };
let snapshot = EMPTY;
let latest = 0;
const listeners = new Set<() => void>();

async function refresh(): Promise<void> {
  const mine = ++latest;
  const res = await apiFetch<GameState>("/api/game/state");
  if (mine !== latest) return;
  snapshot =
    res.ok && res.data
      ? { state: res.data, error: null }
      : { state: snapshot.state, error: res.error ?? "Your progress could not be loaded." };
  listeners.forEach((notify) => notify());
}

const onChanged = () => void refresh();

function subscribe(notify: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener(GAME_CHANGED, onChanged);
    void refresh();
  }
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
    if (listeners.size === 0) {
      window.removeEventListener(GAME_CHANGED, onChanged);
      // The next reader may be another account on this device.
      snapshot = EMPTY;
      latest += 1;
    }
  };
}

export function useGameState() {
  const { state, error } = useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => EMPTY,
  );
  return { state, error, reload: onChanged };
}

export function GoalRing({
  value,
  goal,
  size = 40,
}: {
  value: number;
  goal: number;
  size?: number;
}) {
  const share = Math.min(1, goal > 0 ? value / goal : 0);
  return (
    <svg className="goal-ring" width={size} height={size} viewBox="0 0 36 36" aria-hidden="true">
      <circle className="goal-ring__track" cx="18" cy="18" r="15" />
      <circle
        className={`goal-ring__fill${share >= 1 ? " is-full" : ""}`}
        cx="18"
        cy="18"
        r="15"
        pathLength={100}
        strokeDasharray={`${share * 100} 100`}
      />
    </svg>
  );
}

/** Streak and today's XP, on every workspace page. */
export function Hud() {
  const { state } = useGameState();
  const [gain, setGain] = useState(0);
  const seen = useRef<number | null>(null);
  const total = state?.totalXp;

  // Whatever earned it (a lesson or a code drill), the gain floats up from the counter.
  useEffect(() => {
    if (total === undefined) return;
    const delta = seen.current === null ? 0 : total - seen.current;
    seen.current = total;
    if (delta <= 0) return;
    setGain(delta);
    const t = window.setTimeout(() => setGain(0), 1600);
    return () => window.clearTimeout(t);
  }, [total]);

  if (!state) return null;
  const { streak, todayStats, goal } = state;
  return (
    <Link
      href="/learn"
      className="hud"
      aria-label={`${streak.current} day streak, ${todayStats.xp} of ${goal} XP today`}
    >
      <span className={`hud__chip hud__chip--flame${streak.activeToday ? " is-lit" : ""}`}>
        <Flame size={18} aria-hidden="true" />
        {streak.current}
      </span>
      <span className="hud__chip hud__chip--xp">
        <GoalRing value={todayStats.xp} goal={goal} size={22} />
        <Zap size={14} aria-hidden="true" />
        {todayStats.xp}
        {gain > 0 && <b className="hud__gain">+{gain} XP</b>}
      </span>
    </Link>
  );
}
