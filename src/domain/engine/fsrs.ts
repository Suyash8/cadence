import type { FsrsCardState, FsrsRating } from "../types";
import { FSRS_CONSTANTS, MS_PER_DAY } from "./constants";

const MS_PER_MINUTE = 60 * 1000;

function round8(val: number): number {
  return +val.toFixed(8);
}

export function retrievability(elapsedDays: number, stability: number): number {
  if (stability <= 0) {
    return 0;
  }
  const safeElapsed = Math.max(0, elapsedDays);
  return round8(
    Math.pow(1 + (FSRS_CONSTANTS.FACTOR * safeElapsed) / stability, FSRS_CONSTANTS.DECAY),
  );
}

export function calculateIntervalModifier(
  requestRetention: number = FSRS_CONSTANTS.REQUEST_RETENTION,
): number {
  if (requestRetention <= 0 || requestRetention > 1) {
    throw new Error("Requested retention rate must be in (0, 1].");
  }
  return round8((Math.pow(requestRetention, 1 / FSRS_CONSTANTS.DECAY) - 1) / FSRS_CONSTANTS.FACTOR);
}

/**
 * Solves R(t, S) = targetRetention for t in hours using the module's FSRS-6 curve.
 * Returns 0 when no stability is recorded.
 */
export function hoursUntilRetrievabilityBelow(
  stabilityDays: number,
  targetRetention = 0.8,
): number {
  if (!Number.isFinite(stabilityDays) || stabilityDays <= 0) {
    return 0;
  }
  const days = stabilityDays * calculateIntervalModifier(targetRetention);
  return Math.max(0, Math.round(days * 24));
}

export function nextInterval(
  stability: number,
  requestRetention: number = FSRS_CONSTANTS.REQUEST_RETENTION,
  maxInterval: number = FSRS_CONSTANTS.MAX_INTERVAL_DAYS,
): number {
  const modifier = calculateIntervalModifier(requestRetention);
  const raw = Math.round(stability * modifier);
  return Math.min(Math.max(1, raw), maxInterval);
}

export function initStability(rating: FsrsRating): number {
  return Math.max(FSRS_CONSTANTS.WEIGHTS[rating - 1] ?? 0.1, 0.1);
}

export function initDifficulty(rating: FsrsRating): number {
  const w4 = FSRS_CONSTANTS.WEIGHTS[4];
  const w5 = FSRS_CONSTANTS.WEIGHTS[5];
  return round8(Math.min(Math.max(w4 - (rating - 3) * w5, 1), 10));
}

export function nextDifficulty(d: number, rating: FsrsRating): number {
  const w4 = FSRS_CONSTANTS.WEIGHTS[4];
  const w6 = FSRS_CONSTANTS.WEIGHTS[6];
  const w7 = FSRS_CONSTANTS.WEIGHTS[7];
  const deltaD = d - w6 * (rating - 3);
  const meanReverted = round8(w7 * w4 + (1 - w7) * deltaD);
  return Math.min(Math.max(round8(meanReverted), 1), 10);
}

export function nextRecallStability(d: number, s: number, r: number, rating: FsrsRating): number {
  const w = FSRS_CONSTANTS.WEIGHTS;
  const hardPenalty = rating === 2 ? w[15] : 1;
  const easyBonus = rating === 4 ? w[16] : 1;
  return round8(
    s *
      (1 +
        Math.exp(w[8]) *
          (11 - d) *
          Math.pow(s, -w[9]) *
          (Math.exp((1 - r) * w[10]) - 1) *
          hardPenalty *
          easyBonus),
  );
}

export function nextForgetStability(d: number, s: number, r: number): number {
  const w = FSRS_CONSTANTS.WEIGHTS;
  const raw =
    w[11] * Math.pow(d, -w[12]) * (Math.pow(s + 1, w[13]) - 1) * Math.exp((1 - r) * w[14]);
  return Math.max(0.01, round8(Number.isFinite(raw) ? raw : 0.01));
}

export function createEmptyCard(itemId: string, subskills: string[], nowMs: number): FsrsCardState {
  return {
    item_id: itemId,
    subskills: [...subskills],
    stability: 0,
    difficulty: 0,
    elapsed_days: 0,
    scheduled_days: 0,
    reps: 0,
    lapses: 0,
    state: "New",
    last_review_ms: null,
    due_ms: nowMs,
  };
}

export function assertFsrsRating(rating: number): asserts rating is FsrsRating {
  if (!Number.isInteger(rating) || rating < 1 || rating > 4) {
    throw new RangeError(`FSRS rating must be an integer in [1, 4], received ${rating}.`);
  }
}

export function reviewCard(
  card: FsrsCardState,
  rating: FsrsRating,
  nowMs: number,
  requestRetention: number = FSRS_CONSTANTS.REQUEST_RETENTION,
): FsrsCardState {
  // The weights array is indexed by rating; an out-of-range grade silently reads a neighbouring
  // weight and produces a card that looks healthy but is not.
  assertFsrsRating(rating);
  const elapsedDays =
    card.state === "New" || card.last_review_ms === null
      ? 0
      : Math.max(0, Math.floor((nowMs - card.last_review_ms) / MS_PER_DAY));
  const nextReps = card.reps + 1;

  if (card.state === "New") {
    const stability = initStability(rating);
    const difficulty = initDifficulty(rating);
    if (rating === 1) {
      return {
        ...card,
        stability,
        difficulty,
        elapsed_days: elapsedDays,
        scheduled_days: 0,
        reps: nextReps,
        state: "Learning",
        last_review_ms: nowMs,
        due_ms: nowMs + 1 * MS_PER_MINUTE,
      };
    }
    if (rating === 2) {
      return {
        ...card,
        stability,
        difficulty,
        elapsed_days: elapsedDays,
        scheduled_days: 0,
        reps: nextReps,
        state: "Learning",
        last_review_ms: nowMs,
        due_ms: nowMs + 5 * MS_PER_MINUTE,
      };
    }
    if (rating === 3) {
      return {
        ...card,
        stability,
        difficulty,
        elapsed_days: elapsedDays,
        scheduled_days: 0,
        reps: nextReps,
        state: "Learning",
        last_review_ms: nowMs,
        due_ms: nowMs + 10 * MS_PER_MINUTE,
      };
    }
    const easyIvl = nextInterval(stability, requestRetention);
    return {
      ...card,
      stability,
      difficulty,
      elapsed_days: elapsedDays,
      scheduled_days: easyIvl,
      reps: nextReps,
      state: "Review",
      last_review_ms: nowMs,
      due_ms: nowMs + easyIvl * MS_PER_DAY,
    };
  }

  if (card.state === "Learning" || card.state === "Relearning") {
    const goodIvl = nextInterval(card.stability, requestRetention);
    const easyIvl = Math.max(nextInterval(card.stability, requestRetention), goodIvl + 1);
    if (rating === 1) {
      return {
        ...card,
        elapsed_days: elapsedDays,
        scheduled_days: 0,
        reps: nextReps,
        last_review_ms: nowMs,
        due_ms: nowMs + 5 * MS_PER_MINUTE,
      };
    }
    if (rating === 2) {
      return {
        ...card,
        elapsed_days: elapsedDays,
        scheduled_days: 0,
        reps: nextReps,
        last_review_ms: nowMs,
        due_ms: nowMs + 10 * MS_PER_MINUTE,
      };
    }
    if (rating === 3) {
      return {
        ...card,
        elapsed_days: elapsedDays,
        scheduled_days: goodIvl,
        reps: nextReps,
        state: "Review",
        last_review_ms: nowMs,
        due_ms: nowMs + goodIvl * MS_PER_DAY,
      };
    }
    return {
      ...card,
      elapsed_days: elapsedDays,
      scheduled_days: easyIvl,
      reps: nextReps,
      state: "Review",
      last_review_ms: nowMs,
      due_ms: nowMs + easyIvl * MS_PER_DAY,
    };
  }

  // Review state
  const r = retrievability(elapsedDays, card.stability);
  const sHard = nextRecallStability(card.difficulty, card.stability, r, 2);
  const sGood = nextRecallStability(card.difficulty, card.stability, r, 3);
  const sEasy = nextRecallStability(card.difficulty, card.stability, r, 4);

  let hardIvl = nextInterval(sHard, requestRetention);
  let goodIvl = nextInterval(sGood, requestRetention);
  hardIvl = Math.min(hardIvl, goodIvl);
  goodIvl = Math.min(FSRS_CONSTANTS.MAX_INTERVAL_DAYS, Math.max(goodIvl, hardIvl + 1));
  const easyIvl = Math.min(
    FSRS_CONSTANTS.MAX_INTERVAL_DAYS,
    Math.max(nextInterval(sEasy, requestRetention), goodIvl + 1),
  );

  if (rating === 1) {
    return {
      ...card,
      stability: nextForgetStability(card.difficulty, card.stability, r),
      difficulty: nextDifficulty(card.difficulty, 1),
      elapsed_days: elapsedDays,
      scheduled_days: 0,
      reps: nextReps,
      lapses: card.lapses + 1,
      state: "Relearning",
      last_review_ms: nowMs,
      due_ms: nowMs + 5 * MS_PER_MINUTE,
    };
  }
  if (rating === 2) {
    return {
      ...card,
      stability: sHard,
      difficulty: nextDifficulty(card.difficulty, 2),
      elapsed_days: elapsedDays,
      scheduled_days: hardIvl,
      reps: nextReps,
      state: "Review",
      last_review_ms: nowMs,
      due_ms: nowMs + hardIvl * MS_PER_DAY,
    };
  }
  if (rating === 3) {
    return {
      ...card,
      stability: sGood,
      difficulty: nextDifficulty(card.difficulty, 3),
      elapsed_days: elapsedDays,
      scheduled_days: goodIvl,
      reps: nextReps,
      state: "Review",
      last_review_ms: nowMs,
      due_ms: nowMs + goodIvl * MS_PER_DAY,
    };
  }
  return {
    ...card,
    stability: sEasy,
    difficulty: nextDifficulty(card.difficulty, 4),
    elapsed_days: elapsedDays,
    scheduled_days: easyIvl,
    reps: nextReps,
    state: "Review",
    last_review_ms: nowMs,
    due_ms: nowMs + easyIvl * MS_PER_DAY,
  };
}

export function attemptToFsrsRating(
  solved: boolean,
  hintsUsed: number,
  elapsedMinutes: number,
  parMinutes: number,
): FsrsRating {
  if (!solved || hintsUsed >= 2) {
    return 1; // Again
  }
  if (hintsUsed === 1) {
    return 2; // Hard
  }
  const safePar = Math.max(parMinutes, 1);
  const ratio = elapsedMinutes / safePar;
  if (ratio <= 0.7) {
    return 4; // Easy
  }
  if (ratio <= 1.3) {
    return 3; // Good
  }
  return 2; // Hard (clean but slower than 1.3x par)
}

export function computeCardRetrievability(card: FsrsCardState, nowMs: number): number {
  if (card.reps === 0 || card.last_review_ms === null || card.stability <= 0) {
    return 1.0;
  }
  const elapsedDays = Math.max(0, (nowMs - card.last_review_ms) / MS_PER_DAY);
  return retrievability(elapsedDays, card.stability);
}

export function computeSkillRetrievability(
  cards: Record<string, FsrsCardState>,
  subskillId: string,
  nowMs: number,
): number {
  const reviewed = Object.values(cards).filter(
    (c) => c.reps > 0 && c.subskills.includes(subskillId),
  );
  if (reviewed.length === 0) {
    return 1.0;
  }
  let sum = 0;
  for (const card of reviewed) {
    sum += computeCardRetrievability(card, nowMs);
  }
  return sum / reviewed.length;
}

export interface RankedRecallItem {
  item_id: string;
  subskills: string[];
  retrievability: number;
  urgency: number;
}

export function rankRecallDueItems(
  cards: Record<string, FsrsCardState>,
  trackWeights: Record<string, number>,
  nowMs: number,
  threshold: number = FSRS_CONSTANTS.DUE_RETRIEVABILITY_THRESHOLD,
): RankedRecallItem[] {
  const due: RankedRecallItem[] = [];
  for (const card of Object.values(cards)) {
    if (card.reps === 0) continue;
    const r = computeCardRetrievability(card, nowMs);
    if (r < threshold) {
      let maxWeight = 0;
      for (const s of card.subskills) {
        const w = trackWeights[s] ?? 0.5;
        if (w > maxWeight) maxWeight = w;
      }
      due.push({
        item_id: card.item_id,
        subskills: card.subskills,
        retrievability: r,
        urgency: maxWeight * (1 - r),
      });
    }
  }
  due.sort((a, b) => b.urgency - a.urgency || a.item_id.localeCompare(b.item_id));
  return due;
}

/**
 * The FSRS rating for a solve the learner graded themselves. Hints cap it: one hint is at most
 * Hard, two or more is Again, whatever button was pressed.
 */
export function selfGradeToFsrsRating(grade: FsrsRating, hintsUsed: number): FsrsRating {
  if (hintsUsed >= 2) return 1;
  if (hintsUsed === 1) return Math.min(grade, 2) as FsrsRating;
  return grade;
}
