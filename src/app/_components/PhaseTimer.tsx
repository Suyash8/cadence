"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, makeClientEventId } from "./api-client";

export interface TimerSessionDto {
  id: string;
  itemId: string;
  currentPhase: "think" | "code" | "debug" | "done";
  phaseStartedAt: number;
  pausedAt: number | null;
  accumulatedThinkMs: number;
  accumulatedCodeMs: number;
  accumulatedDebugMs: number;
  lastActivityAt: number;
  idleGapCount: number;
  completedAt: number | null;
}

interface TimerApiResponse {
  session: TimerSessionDto;
  idleGapDetected: boolean;
  clamped: boolean;
  totalActiveMs: number;
}

function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins < 10 ? "0" : ""}${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

const PHASES: ReadonlyArray<{
  id: "think" | "code" | "debug";
  label: string;
  suggestedMin: number;
}> = [
  { id: "think", label: "Think", suggestedMin: 3 },
  { id: "code", label: "Code", suggestedMin: 7 },
  { id: "debug", label: "Debug", suggestedMin: 2 },
];

export function PhaseTimer({
  itemId,
  onSessionUpdate,
}: {
  itemId: string;
  onSessionUpdate?: (session: TimerSessionDto | null, totalActiveMs: number) => void;
}) {
  const [session, setSession] = useState<TimerSessionDto | null>(null);
  const [tickMs, setTickMs] = useState<number>(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const inFlightRef = useRef(false);
  const onSessionUpdateRef = useRef(onSessionUpdate);

  useEffect(() => {
    onSessionUpdateRef.current = onSessionUpdate;
  }, [onSessionUpdate]);

  // Restore existing active timer session for this item (reload persistence §3)
  useEffect(() => {
    let active = true;
    setSession(null);
    setNotice(null);
    onSessionUpdateRef.current?.(null, 0);
    (async () => {
      const res = await apiFetch<{ sessions: TimerSessionDto[] }>("/api/timer/phase");
      if (!active || !res.ok || !res.data) return;
      const found = res.data.sessions.find((s) => s.itemId === itemId) ?? null;
      setSession(found);
      if (found) {
        onSessionUpdateRef.current?.(
          found,
          found.accumulatedThinkMs + found.accumulatedCodeMs + found.accumulatedDebugMs,
        );
      } else {
        onSessionUpdateRef.current?.(null, 0);
      }
    })();
    return () => {
      active = false;
    };
  }, [itemId]);

  const sendAction = useCallback(
    async (
      action: "phase_start" | "pause" | "resume" | "heartbeat" | "complete",
      phase?: "think" | "code" | "debug",
    ) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setBusy(true);
      try {
        const res = await apiFetch<TimerApiResponse>("/api/timer/phase", {
          method: "POST",
          body: {
            ...(session ? { sessionId: session.id } : {}),
            itemId,
            action,
            ...(phase ? { phase } : {}),
            clientTimestampMs: Date.now(),
            clientEventId: makeClientEventId(`timer-${action}`),
          },
        });

        if (!res.ok || !res.data) {
          setNotice(res.error ?? "Timer sync failed.");
          return;
        }

        setSession(res.data.session);
        setTickMs(Date.now());
        onSessionUpdateRef.current?.(res.data.session, res.data.totalActiveMs);

        if (res.data.idleGapDetected) {
          setNotice("Idle gap > 90s recorded; paused inactive interval.");
        } else {
          setNotice(null);
        }
      } finally {
        inFlightRef.current = false;
        setBusy(false);
      }
    },
    [itemId, session],
  );

  // Local 1-second display tick + 15-second server heartbeat while running
  useEffect(() => {
    if (!session || session.pausedAt !== null || session.completedAt !== null) {
      return;
    }
    const tickTimer = setInterval(() => setTickMs(Date.now()), 1000);
    const heartbeatTimer = setInterval(() => {
      void sendAction("heartbeat");
    }, 15_000);
    return () => {
      clearInterval(tickTimer);
      clearInterval(heartbeatTimer);
    };
  }, [sendAction, session]);

  // Listen to global `Space` and `T` keyboard shortcuts
  useEffect(() => {
    function onToggle() {
      if (!session) {
        void sendAction("phase_start", "think");
      } else if (session.completedAt !== null) {
        return;
      } else if (session.pausedAt !== null) {
        void sendAction("resume");
      } else {
        void sendAction("pause");
      }
    }
    function onCyclePhase() {
      if (!session) {
        void sendAction("phase_start", "think");
        return;
      }
      if (session.completedAt !== null) return;
      const order: Array<"think" | "code" | "debug"> = ["think", "code", "debug"];
      const idx = order.indexOf(session.currentPhase === "done" ? "debug" : session.currentPhase);
      const nextPhase = order[(idx + 1) % order.length] ?? "think";
      void sendAction("phase_start", nextPhase);
    }
    window.addEventListener("cadence:timer-toggle", onToggle);
    window.addEventListener("cadence:timer-phase", onCyclePhase);
    return () => {
      window.removeEventListener("cadence:timer-toggle", onToggle);
      window.removeEventListener("cadence:timer-phase", onCyclePhase);
    };
  }, [sendAction, session]);

  const isRunning = Boolean(session && session.pausedAt === null && session.completedAt === null);
  const liveDelta =
    isRunning && session ? Math.min(90_000, Math.max(0, tickMs - session.lastActivityAt)) : 0;

  const thinkMs =
    (session?.accumulatedThinkMs ?? 0) +
    (isRunning && session?.currentPhase === "think" ? liveDelta : 0);
  const codeMs =
    (session?.accumulatedCodeMs ?? 0) +
    (isRunning && session?.currentPhase === "code" ? liveDelta : 0);
  const debugMs =
    (session?.accumulatedDebugMs ?? 0) +
    (isRunning && session?.currentPhase === "debug" ? liveDelta : 0);
  const totalMs = thinkMs + codeMs + debugMs;

  return (
    <div className="cadence-card p-3 space-y-2.5" data-cadence-timer="true">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span
            className="text-xs uppercase tracking-wider font-medium"
            style={{ color: "var(--text-muted)" }}
          >
            Phase Timer (server-backed)
          </span>
          <span className="text-xl font-semibold font-mono-tabular" aria-live="off">
            {formatMs(totalMs)}
          </span>
          {session && session.idleGapCount > 0 && (
            <span
              className="text-xs font-mono-tabular px-1.5 py-0.5 rounded border"
              style={{ borderColor: "var(--border-subtle)", color: "var(--status-provisional)" }}
            >
              IDLE GAPS: {session.idleGapCount}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!session && (
            <button
              type="button"
              disabled={busy}
              onClick={() => sendAction("phase_start", "think")}
              className="px-3 py-1 text-xs font-semibold rounded cursor-pointer"
              style={{ backgroundColor: "var(--brand-fill)", color: "var(--brand-fill-ink)" }}
            >
              Start Timer (Space)
            </button>
          )}
          {session && session.completedAt === null && session.pausedAt === null && (
            <button
              type="button"
              disabled={busy}
              onClick={() => sendAction("pause")}
              className="px-2.5 py-1 text-xs font-medium rounded border cursor-pointer"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-ink)" }}
            >
              Pause (Space)
            </button>
          )}
          {session && session.completedAt === null && session.pausedAt !== null && (
            <button
              type="button"
              disabled={busy}
              onClick={() => sendAction("resume")}
              className="px-2.5 py-1 text-xs font-semibold rounded cursor-pointer"
              style={{ backgroundColor: "var(--brand-fill)", color: "var(--brand-fill-ink)" }}
            >
              Resume (Space)
            </button>
          )}
          {session && session.completedAt === null && (
            <button
              type="button"
              disabled={busy}
              onClick={() => sendAction("complete")}
              className="px-2.5 py-1 text-xs font-medium rounded border cursor-pointer"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-ink)" }}
            >
              Stop & Lock
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {PHASES.map((ph) => {
          const ms = ph.id === "think" ? thinkMs : ph.id === "code" ? codeMs : debugMs;
          const activePhase = session?.currentPhase === ph.id && session?.completedAt === null;
          return (
            <button
              key={ph.id}
              type="button"
              disabled={busy || Boolean(session && session.completedAt !== null)}
              onClick={() => sendAction("phase_start", ph.id)}
              className="p-2 rounded border text-left cursor-pointer"
              style={{
                borderColor: activePhase ? "var(--accent-text)" : "var(--border-subtle)",
                backgroundColor: activePhase ? "var(--bg-canvas)" : "var(--bg-surface)",
              }}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium">{ph.label}</span>
                <span style={{ color: "var(--text-muted)" }}>~{ph.suggestedMin}m</span>
              </div>
              <div className="font-mono-tabular text-sm font-semibold mt-0.5">{formatMs(ms)}</div>
            </button>
          );
        })}
      </div>

      {notice && (
        <p
          role="status"
          aria-live="polite"
          className="text-xs m-0"
          style={{ color: "var(--status-provisional)" }}
        >
          {notice}
        </p>
      )}
    </div>
  );
}
