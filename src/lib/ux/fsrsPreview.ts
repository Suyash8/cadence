// Interval preview for the rating bar. It runs the same function the server applies to the card, so
// the number on a button is the number that gets scheduled.
import { createEmptyCard, reviewCard, selfGradeToFsrsRating } from "@/domain/engine/fsrs";

export type FsrsGrade = 1 | 2 | 3 | 4; // Again, Hard, Good, Easy

const MS_PER_DAY = 86_400_000;

export interface FsrsCardState {
  stability: number; // Days
  difficulty: number; // 1.0 - 10.0
  reps: number;
  lapses: number;
  state?: string | undefined;
  last_review_ms?: number | null | undefined;
}

export interface FsrsPreviewOption {
  grade: FsrsGrade;
  keycap: "1" | "2" | "3" | "4";
  label: "Again" | "Hard" | "Good" | "Easy";
  intervalText: string;
  nextStabilityDays: number;
}

export function formatInterval(minutes: number): string {
  const safeMinutes = Number.isFinite(minutes) ? Math.max(1, minutes) : 10;
  if (safeMinutes < 60) return `${Math.max(1, Math.round(safeMinutes))}m`;
  if (safeMinutes < 1440) return `${Math.round(safeMinutes / 60)}h`;
  const days = Math.round(safeMinutes / 1440);
  if (days < 30) return `${days}d`;
  return `${(days / 30).toFixed(1)}mo`;
}

const LABELS = ["Again", "Hard", "Good", "Easy"] as const;

export function computeFsrsPreviews(
  card: FsrsCardState | null,
  options: { nowMs?: number; hintsUsed?: number; requestRetention?: number } = {},
): FsrsPreviewOption[] {
  const nowMs = options.nowMs ?? Date.now();
  const empty = createEmptyCard("preview", [], nowMs);
  const current =
    !card || card.reps <= 0
      ? empty
      : {
          ...empty,
          stability: card.stability,
          difficulty: card.difficulty,
          reps: card.reps,
          lapses: card.lapses,
          state: (card.state ?? "Review") as typeof empty.state,
          last_review_ms: card.last_review_ms ?? nowMs - card.stability * MS_PER_DAY,
        };

  return ([1, 2, 3, 4] as const).map((grade) => {
    const next = reviewCard(
      current,
      selfGradeToFsrsRating(grade, options.hintsUsed ?? 0),
      nowMs,
      options.requestRetention,
    );
    return {
      grade,
      keycap: `${grade}`,
      label: LABELS[grade - 1]!,
      intervalText: formatInterval((next.due_ms - nowMs) / 60_000),
      nextStabilityDays: next.scheduled_days,
    };
  });
}
