/**
 * Ratings pressed while the network is down. They are kept per account in this browser and sent
 * again later. The stored clientEventId makes a resend of an already recorded attempt harmless.
 */
export const OUTBOX_PREFIX = "cadence-outbox:";

export interface OutboxEntry {
  /** Sent first when the rating's submission never reached the server. */
  submission: Record<string, unknown> | null;
  attempt: { clientEventId: string; itemId: string } & Record<string, unknown>;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Send = (url: string, body: unknown) => Promise<{ ok: boolean; status: number }>;

/** No answer, a server fault, a rate limit or a lapsed session: the same request can work later. */
const retryable = (status: number) =>
  status === 0 || status === 401 || status === 403 || status === 429 || status >= 500;

function read(store: Store, userId: string): OutboxEntry[] {
  try {
    const parsed: unknown = JSON.parse(store.getItem(OUTBOX_PREFIX + userId) ?? "[]");
    return Array.isArray(parsed) ? (parsed as OutboxEntry[]) : [];
  } catch {
    return [];
  }
}

function write(store: Store, userId: string, entries: OutboxEntry[]): void {
  if (entries.length === 0) store.removeItem(OUTBOX_PREFIX + userId);
  else store.setItem(OUTBOX_PREFIX + userId, JSON.stringify(entries));
}

/** Returns false when the browser will not store it, so the caller can report a failure. */
export function enqueueRating(store: Store, userId: string, entry: OutboxEntry): boolean {
  try {
    const rest = read(store, userId).filter(
      (e) => e.attempt.clientEventId !== entry.attempt.clientEventId,
    );
    write(store, userId, [...rest, entry]);
    return true;
  } catch {
    return false;
  }
}

const inFlight = new Set<string>();

/** Sends queued ratings in order. Returns how many were recorded and how many were refused. */
export async function flushRatings(
  store: Store,
  userId: string,
  send: Send,
): Promise<{ sent: number; rejected: number }> {
  const result = { sent: 0, rejected: 0 };
  if (inFlight.has(userId)) return result;
  inFlight.add(userId);
  // Re-reads first: a new rating may have been queued while one was in flight.
  const drop = (entry: OutboxEntry) =>
    write(
      store,
      userId,
      read(store, userId).filter((e) => e.attempt.clientEventId !== entry.attempt.clientEventId),
    );
  try {
    for (const entry of read(store, userId)) {
      if (entry.submission) {
        const sub = await send("/api/judge/submit", entry.submission);
        if (!sub.ok && retryable(sub.status)) break;
        // Logging a pass whose submission was refused would record it as a miss.
        if (!sub.ok && !entry.attempt.selfAssessedMiss) {
          result.rejected += 1;
          drop(entry);
          continue;
        }
      }
      const res = await send("/api/attempts", entry.attempt);
      if (!res.ok && retryable(res.status)) break;
      result[res.ok ? "sent" : "rejected"] += 1;
      drop(entry);
    }
  } finally {
    inFlight.delete(userId);
  }
  return result;
}
