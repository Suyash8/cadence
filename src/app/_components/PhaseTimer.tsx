"use client";

import { Pause, Play, Square } from "lucide-react";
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
}> = [
  { id: "think", label: "Think" },
  { id: "code", label: "Code" },
  { id: "debug", label: "Debug" },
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
        setNotice(res.data.idleGapDetected ? "Paused after idle time." : null);
      } finally {
        inFlightRef.current = false;
        setBusy(false);
      }
    },
    [itemId, session],
  );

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
    <div className="flex flex-wrap items-center justify-between gap-3" data-cadence-timer="true">
      {/* Inline clock + play/pause/stop */}
      <div className="flex items-center gap-2.5">
        <span className="font-mono-tabular text-base font-semibold text-ink" aria-live="off">
          {formatMs(totalMs)}
        </span>

        {!session && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void sendAction("phase_start", "think")}
            className="cadence-btn-secondary px-2.5 py-1 text-xs inline-flex items-center gap-1"
            title="Start timer (Space)"
          >
            <Play size={12} strokeWidth={2} />
            Start
          </button>
        )}
        {session && session.completedAt === null && session.pausedAt === null && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void sendAction("pause")}
            className="cadence-btn-secondary px-2.5 py-1 text-xs inline-flex items-center gap-1"
            title="Pause timer (Space)"
          >
            <Pause size={12} strokeWidth={2} />
            Pause
          </button>
        )}
        {session && session.completedAt === null && session.pausedAt !== null && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void sendAction("resume")}
            className="cadence-btn-secondary px-2.5 py-1 text-xs inline-flex items-center gap-1"
            title="Resume timer (Space)"
          >
            <Play size={12} strokeWidth={2} />
            Resume
          </button>
        )}
        {session && session.completedAt === null && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void sendAction("complete")}
            aria-label="Stop timer"
            title="Stop timer"
            className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-subtle bg-transparent border-0 cursor-pointer transition-colors"
          >
            <Square size={12} strokeWidth={2} />
          </button>
        )}
        {notice && <span className="text-[11px] text-muted">{notice}</span>}
      </div>

      {/* Segmented Think / Code / Debug */}
      <div
        className="inline-flex items-center rounded-md border border-hairline bg-surface p-0.5"
        role="group"
        aria-label="Timer phase"
      >
        {PHASES.map((ph) => {
          const activePhase = session?.currentPhase === ph.id && session?.completedAt === null;
          const ms = ph.id === "think" ? thinkMs : ph.id === "code" ? codeMs : debugMs;
          const mins = Math.floor(ms / 60_000);
          return (
            <button
              key={ph.id}
              type="button"
              disabled={busy || Boolean(session && session.completedAt !== null)}
              onClick={() => void sendAction("phase_start", ph.id)}
              className="px-2.5 py-1 text-xs rounded-[4px] border-0 cursor-pointer transition-colors inline-flex items-center gap-1"
              style={{
                backgroundColor: activePhase ? "var(--bg-elevated)" : "transparent",
                color: activePhase ? "var(--text-ink)" : "var(--text-muted)",
                fontWeight: activePhase ? 600 : 500,
              }}
            >
              {ph.label}
              {mins > 0 && (
                <span className="font-mono-tabular text-[10px] opacity-75">{mins}m</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
