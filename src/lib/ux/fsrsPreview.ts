// src/lib/ux/fsrsPreview.ts — Upgrade 2: Live FSRS-6 Interval Preview Calculator

export type FsrsGrade = 1 | 2 | 3 | 4; // Again, Hard, Good, Easy

export interface FsrsCardState {
  stability: number; // Days
  difficulty: number; // 1.0 - 10.0
  reps: number;
  lapses: number;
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

export function computeFsrsPreviews(
  card: FsrsCardState,
  requestRetention = 0.9,
): FsrsPreviewOption[] {
  const safeRetention = Math.min(0.97, Math.max(0.75, requestRetention));
  const baseS = Math.max(0.5, Number.isFinite(card.stability) ? card.stability : 0.5);
  const clampedDiff = Math.min(
    10,
    Math.max(1, Number.isFinite(card.difficulty) ? card.difficulty : 5),
  );
  const dFactor = Math.max(0.4, (11 - clampedDiff) / 6);
  const retentionScale = Math.log(safeRetention) / Math.log(0.9);

  const MAX_DAYS = 180;
  const againDays = 10 / 1440; // 10 minutes intraday re-queue
  const hardDays = Math.min(MAX_DAYS, Math.max(0.5, baseS * 1.15 * retentionScale));
  const goodDays = Math.min(
    MAX_DAYS,
    Math.max(hardDays * 1.35, baseS * (1.8 + 0.6 * dFactor) * retentionScale),
  );
  const easyDays = Math.min(MAX_DAYS, Math.max(goodDays * 1.45, 2.0));

  return [
    {
      grade: 1,
      keycap: "1",
      label: "Again",
      intervalText: formatInterval(againDays * 1440),
      nextStabilityDays: 0.4,
    },
    {
      grade: 2,
      keycap: "2",
      label: "Hard",
      intervalText: formatInterval(hardDays * 1440),
      nextStabilityDays: hardDays,
    },
    {
      grade: 3,
      keycap: "3",
      label: "Good",
      intervalText: formatInterval(goodDays * 1440),
      nextStabilityDays: goodDays,
    },
    {
      grade: 4,
      keycap: "4",
      label: "Easy",
      intervalText: formatInterval(easyDays * 1440),
      nextStabilityDays: easyDays,
    },
  ];
}
