import { ENGINE_VERSION, type Clock } from "@/domain/engine";
import type { IdGenerator } from "../ports/adapters";
import type { TelemetryEventRecord, TimerSessionRecord, UnitOfWork } from "../ports/repositories";

export type TimerPhase = "think" | "code" | "debug" | "done";
export type TimerAction =
  "phase_start" | "phase_end" | "pause" | "resume" | "heartbeat" | "complete";

export const TIMER_CLIENT_SKEW_CLAMP_MS = 5_000;
export const TIMER_IDLE_GAP_THRESHOLD_MS = 90_000;

export interface StartTimerPhaseInput {
  userId: string;
  sessionId?: string;
  itemId: string;
  action: TimerAction;
  phase?: "think" | "code" | "debug";
  clientTimestampMs?: number;
  clientEventId: string;
}

export interface StartTimerPhaseOutput {
  session: TimerSessionRecord;
  idleGapDetected: boolean;
  clamped: boolean;
  effectiveTimestampMs: number;
  totalActiveMs: number;
}

interface TimerEventPayload {
  session_id: string;
  item_id: string;
  action: TimerAction | "idle_gap";
  phase: TimerPhase;
  effective_ms: number;
  client_ms: number | null;
  clamped: boolean;
  gap_ms?: number;
}

function addPhaseDelta(
  session: TimerSessionRecord,
  phase: TimerPhase,
  deltaMs: number,
): TimerSessionRecord {
  if (deltaMs <= 0) return session;
  if (phase === "think") {
    return { ...session, accumulatedThinkMs: session.accumulatedThinkMs + deltaMs };
  }
  if (phase === "code") {
    return { ...session, accumulatedCodeMs: session.accumulatedCodeMs + deltaMs };
  }
  if (phase === "debug") {
    return { ...session, accumulatedDebugMs: session.accumulatedDebugMs + deltaMs };
  }
  return session;
}

/**
 * Pure server-side timer reconstruction from append-only `timer_phase` telemetry events (§3).
 */
export function reconstructTimerSessionFromEvents(
  userId: string,
  sessionId: string,
  events: readonly TelemetryEventRecord[],
): TimerSessionRecord | null {
  let session: TimerSessionRecord | null = null;

  for (const ev of events) {
    if (ev.eventType !== "timer_phase") continue;
    const p = ev.payloadJson as unknown as TimerEventPayload;
    if (p.session_id !== sessionId) continue;

    if (!session) {
      session = {
        id: sessionId,
        userId,
        itemId: p.item_id,
        currentPhase: p.phase,
        phaseStartedAt: p.effective_ms,
        pausedAt: p.action === "pause" ? p.effective_ms : null,
        accumulatedThinkMs: 0,
        accumulatedCodeMs: 0,
        accumulatedDebugMs: 0,
        lastActivityAt: p.effective_ms,
        idleGapCount: p.action === "idle_gap" ? 1 : 0,
        completedAt: p.action === "complete" ? p.effective_ms : null,
      };
      continue;
    }

    if (session.completedAt !== null) {
      continue;
    }

    if (p.action === "idle_gap") {
      session = {
        ...session,
        phaseStartedAt: p.effective_ms,
        lastActivityAt: p.effective_ms,
        idleGapCount: session.idleGapCount + 1,
      };
      continue;
    }

    if (p.action === "resume") {
      session = {
        ...session,
        pausedAt: null,
        phaseStartedAt: p.effective_ms,
        lastActivityAt: p.effective_ms,
      };
      continue;
    }

    const activeDelta =
      session.pausedAt === null ? Math.max(0, p.effective_ms - session.lastActivityAt) : 0;
    session = addPhaseDelta(session, session.currentPhase, activeDelta);

    if (p.action === "pause") {
      session = {
        ...session,
        pausedAt: p.effective_ms,
        lastActivityAt: p.effective_ms,
      };
    } else if (p.action === "phase_start") {
      session = {
        ...session,
        currentPhase: p.phase,
        phaseStartedAt: p.effective_ms,
        pausedAt: null,
        lastActivityAt: p.effective_ms,
      };
    } else if (p.action === "phase_end") {
      session = {
        ...session,
        phaseStartedAt: p.effective_ms,
        lastActivityAt: p.effective_ms,
      };
    } else if (p.action === "complete") {
      session = {
        ...session,
        currentPhase: "done",
        pausedAt: null,
        lastActivityAt: p.effective_ms,
        completedAt: p.effective_ms,
      };
    } else {
      session = {
        ...session,
        lastActivityAt: p.effective_ms,
      };
    }
  }

  return session;
}

export function getTotalActiveTimerMs(session: TimerSessionRecord): number {
  return session.accumulatedThinkMs + session.accumulatedCodeMs + session.accumulatedDebugMs;
}

export class StartTimerPhaseUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly clock: Clock,
    private readonly idGen: IdGenerator,
  ) {}

  async execute(input: StartTimerPhaseInput): Promise<StartTimerPhaseOutput> {
    const serverNowMs = this.clock.nowMs();
    let effectiveNowMs = serverNowMs;
    let clamped = false;

    if (input.clientTimestampMs !== undefined) {
      const diff = input.clientTimestampMs - serverNowMs;
      if (Math.abs(diff) <= TIMER_CLIENT_SKEW_CLAMP_MS) {
        effectiveNowMs = input.clientTimestampMs;
      } else {
        effectiveNowMs =
          serverNowMs + (diff > 0 ? TIMER_CLIENT_SKEW_CLAMP_MS : -TIMER_CLIENT_SKEW_CLAMP_MS);
        clamped = true;
      }
    }

    return this.uow.withTransaction(
      async (repos) => {
        const existingByClient = await repos.telemetry.getEventByClientId(
          input.userId,
          input.clientEventId,
        );
        if (existingByClient) {
          const p = existingByClient.payloadJson as unknown as TimerEventPayload;
          const sess = await repos.timer.getSession(input.userId, p.session_id);
          if (sess) {
            return {
              session: sess,
              idleGapDetected: p.action === "idle_gap",
              clamped: p.clamped,
              effectiveTimestampMs: p.effective_ms,
              totalActiveMs: getTotalActiveTimerMs(sess),
            };
          }
        }

        const sessionId = input.sessionId ?? this.idGen.nextId();
        const existing = input.sessionId
          ? await repos.timer.getSession(input.userId, sessionId)
          : null;

        let session: TimerSessionRecord;
        let idleGapDetected = false;

        if (!existing) {
          const startPhase: TimerPhase =
            input.action === "complete" ? "done" : (input.phase ?? "think");
          session = {
            id: sessionId,
            userId: input.userId,
            itemId: input.itemId,
            currentPhase: startPhase,
            phaseStartedAt: effectiveNowMs,
            pausedAt: input.action === "pause" ? effectiveNowMs : null,
            accumulatedThinkMs: 0,
            accumulatedCodeMs: 0,
            accumulatedDebugMs: 0,
            lastActivityAt: effectiveNowMs,
            idleGapCount: 0,
            completedAt: input.action === "complete" ? effectiveNowMs : null,
          };
        } else {
          session = { ...existing };

          if (session.completedAt !== null) {
            return {
              session,
              idleGapDetected: false,
              clamped,
              effectiveTimestampMs: effectiveNowMs,
              totalActiveMs: getTotalActiveTimerMs(session),
            };
          }

          const gapMs = effectiveNowMs - session.lastActivityAt;
          if (session.pausedAt === null && gapMs > TIMER_IDLE_GAP_THRESHOLD_MS) {
            idleGapDetected = true;
            session = {
              ...session,
              phaseStartedAt: effectiveNowMs,
              lastActivityAt: effectiveNowMs,
              idleGapCount: session.idleGapCount + 1,
            };
            await repos.telemetry.appendEvent(input.userId, {
              id: this.idGen.nextId(),
              clientEventId: `${input.clientEventId}:idle_gap`,
              eventType: "timer_phase",
              payloadJson: {
                session_id: session.id,
                item_id: session.itemId,
                action: "idle_gap",
                phase: session.currentPhase,
                effective_ms: effectiveNowMs,
                client_ms: input.clientTimestampMs ?? null,
                clamped,
                gap_ms: gapMs,
              },
              engineVersion: ENGINE_VERSION,
              occurredAt: effectiveNowMs,
              recordedAt: serverNowMs,
            });
          } else if (session.pausedAt === null && input.action !== "resume") {
            session = addPhaseDelta(session, session.currentPhase, Math.max(0, gapMs));
          }

          if (input.action === "pause") {
            session = { ...session, pausedAt: effectiveNowMs, lastActivityAt: effectiveNowMs };
          } else if (input.action === "resume") {
            session = {
              ...session,
              pausedAt: null,
              phaseStartedAt: effectiveNowMs,
              lastActivityAt: effectiveNowMs,
            };
          } else if (input.action === "phase_start") {
            session = {
              ...session,
              currentPhase: input.phase ?? session.currentPhase,
              phaseStartedAt: effectiveNowMs,
              pausedAt: null,
              lastActivityAt: effectiveNowMs,
            };
          } else if (input.action === "phase_end") {
            session = {
              ...session,
              phaseStartedAt: effectiveNowMs,
              lastActivityAt: effectiveNowMs,
            };
          } else if (input.action === "complete") {
            session = {
              ...session,
              currentPhase: "done",
              pausedAt: null,
              lastActivityAt: effectiveNowMs,
              completedAt: effectiveNowMs,
            };
          } else {
            session = { ...session, lastActivityAt: effectiveNowMs };
          }
        }

        const recordedPhase: TimerPhase =
          input.action === "complete"
            ? "done"
            : (input.phase ?? (session.currentPhase as TimerPhase));

        await repos.telemetry.appendEvent(input.userId, {
          id: this.idGen.nextId(),
          clientEventId: input.clientEventId,
          eventType: "timer_phase",
          payloadJson: {
            session_id: session.id,
            item_id: session.itemId,
            action: input.action,
            phase: recordedPhase,
            effective_ms: effectiveNowMs,
            client_ms: input.clientTimestampMs ?? null,
            clamped,
          },
          engineVersion: ENGINE_VERSION,
          occurredAt: effectiveNowMs,
          recordedAt: serverNowMs,
        });

        await repos.timer.upsertSession(input.userId, session);

        return {
          session,
          idleGapDetected,
          clamped,
          effectiveTimestampMs: effectiveNowMs,
          totalActiveMs: getTotalActiveTimerMs(session),
        };
      },
      { lockUserId: input.userId },
    );
  }
}
