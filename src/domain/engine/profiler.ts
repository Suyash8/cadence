import type { AttemptEvent, FailureTag } from "../types";
import { PROFILER_CONSTANTS } from "./constants";
import { clamp } from "./elo";
import { getLocalTimeParts } from "./time";

export interface WilsonInterval {
  lower: number;
  upper: number;
  rate: number;
}

export interface AxisMetric {
  status: "ok" | "insufficient_data";
  raw: number | null;
  value: number | null;
  n: number;
}

export interface CircadianBin {
  bin_index: number;
  label: string;
  n: number;
  clean_rate: number | null;
  shown: boolean;
}

export interface FatigueInflection {
  status: "ok" | "insufficient_data";
  inflection_minutes: number | null;
  pre_clean_rate: number | null;
  post_clean_rate: number | null;
  attempts_count: number;
  sessions_count: number;
}

export interface WhatWorksFinding {
  better_arm: string;
  baseline_arm: string;
  better_interval: WilsonInterval;
  baseline_interval: WilsonInterval;
  better_n: number;
  baseline_n: number;
  disclaimer: "observational, not causal";
}

export interface CognitiveProfile {
  axes: {
    pattern_blindness: AxisMetric;
    implementation_friction: AxisMetric;
    constraint_blindness: AxisMetric;
    pressure_collapse: AxisMetric;
    calibration_drift: AxisMetric;
  };
  circadian_bins: CircadianBin[];
  fatigue_inflection: FatigueInflection;
  trap_matrix: Record<string, Partial<Record<FailureTag, number>>>;
  top_trap_tags: FailureTag[];
  what_works: WhatWorksFinding[];
}

const IMPLEMENTATION_TAGS = new Set<FailureTag>([
  "implementation_bug",
  "off_by_one",
  "pointer_null",
  "edge_case_overflow",
]);

const CONSTRAINT_TAGS = new Set<FailureTag>(["tle_complexity", "edge_case_overflow"]);

const CIRCADIAN_LABELS = [
  "00:00-04:00",
  "04:00-08:00",
  "08:00-12:00",
  "12:00-16:00",
  "16:00-20:00",
  "20:00-24:00",
] as const;

export function wilsonInterval(successes: number, total: number, z: number): WilsonInterval {
  if (total <= 0) {
    return { lower: 0, upper: 1, rate: 0 };
  }
  const p = clamp(successes / total, 0, 1);
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) / denom;
  // The Wilson interval always contains the point estimate. At p = 0 or 1 the arithmetic leaves a
  // residue around 1e-19, which would put the bound on the wrong side of the estimate and read as
  // "the interval excludes the observed rate". Pin both ends to p.
  return {
    lower: clamp(Math.min(center - half, p), 0, 1),
    upper: clamp(Math.max(center + half, p), 0, 1),
    rate: p,
  };
}

export function shrinkAxis(rawPercent: number, n: number): number {
  return (
    (n * rawPercent + PROFILER_CONSTANTS.PRIOR_WEIGHT * PROFILER_CONSTANTS.PRIOR_VALUE) /
    (n + PROFILER_CONSTANTS.PRIOR_WEIGHT)
  );
}

function buildAxis(rawPercent: number | null, n: number, minN: number): AxisMetric {
  if (rawPercent === null || n < minN) {
    return { status: "insufficient_data", raw: null, value: null, n };
  }
  return {
    status: "ok",
    raw: rawPercent,
    value: shrinkAxis(rawPercent, n),
    n,
  };
}

function computeFatigueInflection(attempts: readonly AttemptEvent[]): FatigueInflection {
  const sessionIds = new Set<string>();
  const points: Array<{ minutes: number; clean: number }> = [];

  for (const a of attempts) {
    if (a.session_id !== null) {
      sessionIds.add(a.session_id);
    }
    if (a.session_elapsed_minutes !== null) {
      points.push({
        minutes: a.session_elapsed_minutes,
        clean: a.solved && a.hints_used === 0 ? 1 : 0,
      });
    }
  }

  if (
    attempts.length < PROFILER_CONSTANTS.MIN_N_FATIGUE_ATTEMPTS ||
    sessionIds.size < PROFILER_CONSTANTS.MIN_N_FATIGUE_SESSIONS ||
    points.length < PROFILER_CONSTANTS.MIN_N_FATIGUE_ATTEMPTS
  ) {
    return {
      status: "insufficient_data",
      inflection_minutes: null,
      pre_clean_rate: null,
      post_clean_rate: null,
      attempts_count: attempts.length,
      sessions_count: sessionIds.size,
    };
  }

  points.sort((a, b) => a.minutes - b.minutes);
  const minSide = 5;
  let bestSplitIdx = minSide;
  let bestSse = Infinity;
  let bestPre = 0;
  let bestPost = 0;

  let foundValidSplit = false;
  for (let split = minSide; split <= points.length - minSide; split += 1) {
    if (points[split - 1]?.minutes === points[split]?.minutes) {
      continue;
    }
    foundValidSplit = true;
    const left = points.slice(0, split);
    const right = points.slice(split);
    const leftMean = left.reduce((acc, p) => acc + p.clean, 0) / left.length;
    const rightMean = right.reduce((acc, p) => acc + p.clean, 0) / right.length;
    let sse = 0;
    for (const p of left) sse += Math.pow(p.clean - leftMean, 2);
    for (const p of right) sse += Math.pow(p.clean - rightMean, 2);

    if (sse < bestSse) {
      bestSse = sse;
      bestSplitIdx = split;
      bestPre = leftMean;
      bestPost = rightMean;
    }
  }

  if (!foundValidSplit) {
    return {
      status: "insufficient_data",
      inflection_minutes: null,
      pre_clean_rate: null,
      post_clean_rate: null,
      attempts_count: attempts.length,
      sessions_count: sessionIds.size,
    };
  }

  return {
    status: "ok",
    inflection_minutes: points[bestSplitIdx]?.minutes ?? null,
    pre_clean_rate: bestPre,
    post_clean_rate: bestPost,
    attempts_count: attempts.length,
    sessions_count: sessionIds.size,
  };
}

export function topTrapTags(
  trapMatrix: Record<string, Partial<Record<FailureTag, number>>>,
  limit: number = 3,
): FailureTag[] {
  const totals = new Map<FailureTag, number>();
  for (const tagMap of Object.values(trapMatrix)) {
    for (const [tag, count] of Object.entries(tagMap) as Array<[FailureTag, number | undefined]>) {
      if (count !== undefined && count > 0) {
        totals.set(tag, (totals.get(tag) ?? 0) + count);
      }
    }
  }
  return Array.from(totals.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([tag]) => tag);
}

export function computeCognitiveProfile(
  attempts: readonly AttemptEvent[],
  timeZone: string,
): CognitiveProfile {
  const failures = attempts.filter((a) => !a.solved);
  const patternWrongCount = failures.filter((a) => a.failure_tags.includes("wrong_pattern")).length;
  const patternBlindness = buildAxis(
    failures.length > 0 ? (100 * patternWrongCount) / failures.length : null,
    failures.length,
    PROFILER_CONSTANTS.MIN_N_AXIS,
  );

  const rightPatternFailures = failures.filter((a) => a.pattern_correct === true);
  const implFrictionCount = rightPatternFailures.filter((a) =>
    a.failure_tags.some((t) => IMPLEMENTATION_TAGS.has(t)),
  ).length;
  const implementationFriction = buildAxis(
    rightPatternFailures.length > 0
      ? (100 * implFrictionCount) / rightPatternFailures.length
      : null,
    rightPatternFailures.length,
    PROFILER_CONSTANTS.MIN_N_AXIS,
  );

  const constraintCount = failures.filter((a) =>
    a.failure_tags.some((t) => CONSTRAINT_TAGS.has(t)),
  ).length;
  const constraintBlindness = buildAxis(
    failures.length > 0 ? (100 * constraintCount) / failures.length : null,
    failures.length,
    PROFILER_CONSTANTS.MIN_N_AXIS,
  );

  const timedAttempts = attempts.filter((a) => a.timed);
  const untimedAttempts = attempts.filter((a) => !a.timed);
  let pressureRaw: number | null = null;
  const pressureN = Math.min(timedAttempts.length, untimedAttempts.length);
  if (
    timedAttempts.length >= PROFILER_CONSTANTS.MIN_N_PRESSURE &&
    untimedAttempts.length >= PROFILER_CONSTANTS.MIN_N_PRESSURE
  ) {
    const timedClean =
      timedAttempts.filter((a) => a.solved && a.hints_used === 0).length / timedAttempts.length;
    const untimedClean =
      untimedAttempts.filter((a) => a.solved && a.hints_used === 0).length / untimedAttempts.length;
    pressureRaw =
      100 *
      clamp(
        (untimedClean - timedClean) / Math.max(untimedClean, PROFILER_CONSTANTS.PRESSURE_MIN_DENOM),
        0,
        1,
      );
  }
  const pressureCollapse = buildAxis(pressureRaw, pressureN, PROFILER_CONSTANTS.MIN_N_PRESSURE);

  const confAttempts = attempts.filter((a) => a.confidence !== null);
  let brierRaw: number | null = null;
  if (confAttempts.length > 0) {
    let brierSum = 0;
    for (const a of confAttempts) {
      if (a.confidence === null) continue;
      const prob = PROFILER_CONSTANTS.CONFIDENCE_PROB_MAP[a.confidence];
      const outcome = a.solved ? 1 : 0;
      brierSum += Math.pow(prob - outcome, 2);
    }
    const brier = brierSum / confAttempts.length;
    brierRaw = Math.min(100, PROFILER_CONSTANTS.BRIER_MULTIPLIER * brier);
  }
  const calibrationDrift = buildAxis(brierRaw, confAttempts.length, PROFILER_CONSTANTS.MIN_N_AXIS);

  // Circadian bins
  const binCounts = [0, 0, 0, 0, 0, 0];
  const binClean = [0, 0, 0, 0, 0, 0];
  for (const a of attempts) {
    const hour = getLocalTimeParts(a.occurred_at, timeZone).hour;
    const binIdx = Math.min(5, Math.max(0, Math.floor(hour / 4)));
    binCounts[binIdx] = (binCounts[binIdx] ?? 0) + 1;
    if (a.solved && a.hints_used === 0) {
      binClean[binIdx] = (binClean[binIdx] ?? 0) + 1;
    }
  }
  const circadianBins: CircadianBin[] = CIRCADIAN_LABELS.map((label, idx) => {
    const n = binCounts[idx] ?? 0;
    const shown = n >= PROFILER_CONSTANTS.MIN_N_CIRCADIAN;
    return {
      bin_index: idx,
      label,
      n,
      clean_rate: shown && n > 0 ? (binClean[idx] ?? 0) / n : null,
      shown,
    };
  });

  // Trap matrix
  const trapMatrix: Record<string, Partial<Record<FailureTag, number>>> = {};
  for (const a of failures) {
    for (const subskillId of a.subskills) {
      const row = trapMatrix[subskillId] ?? {};
      for (const tag of a.failure_tags) {
        row[tag] = (row[tag] ?? 0) + 1;
      }
      trapMatrix[subskillId] = row;
    }
  }

  // What Works (Wilson 80% observational intervals)
  const armStats = new Map<string, { clean: number; total: number }>();
  for (const a of attempts) {
    if (a.tactic_arm === null) continue;
    const prev = armStats.get(a.tactic_arm) ?? { clean: 0, total: 0 };
    prev.total += 1;
    if (a.solved && a.hints_used === 0) prev.clean += 1;
    armStats.set(a.tactic_arm, prev);
  }
  const eligibleArms = Array.from(armStats.entries())
    .filter(([, s]) => s.total >= PROFILER_CONSTANTS.MIN_N_WHAT_WORKS)
    .sort((a, b) => a[0].localeCompare(b[0]));

  const whatWorks: WhatWorksFinding[] = [];
  for (let i = 0; i < eligibleArms.length; i += 1) {
    for (let j = i + 1; j < eligibleArms.length; j += 1) {
      const armA = eligibleArms[i];
      const armB = eligibleArms[j];
      if (!armA || !armB) continue;
      const intA = wilsonInterval(armA[1].clean, armA[1].total, PROFILER_CONSTANTS.WILSON_Z80);
      const intB = wilsonInterval(armB[1].clean, armB[1].total, PROFILER_CONSTANTS.WILSON_Z80);

      if (intA.lower > intB.upper) {
        whatWorks.push({
          better_arm: armA[0],
          baseline_arm: armB[0],
          better_interval: intA,
          baseline_interval: intB,
          better_n: armA[1].total,
          baseline_n: armB[1].total,
          disclaimer: "observational, not causal",
        });
      } else if (intB.lower > intA.upper) {
        whatWorks.push({
          better_arm: armB[0],
          baseline_arm: armA[0],
          better_interval: intB,
          baseline_interval: intA,
          better_n: armB[1].total,
          baseline_n: armA[1].total,
          disclaimer: "observational, not causal",
        });
      }
    }
  }

  return {
    axes: {
      pattern_blindness: patternBlindness,
      implementation_friction: implementationFriction,
      constraint_blindness: constraintBlindness,
      pressure_collapse: pressureCollapse,
      calibration_drift: calibrationDrift,
    },
    circadian_bins: circadianBins,
    fatigue_inflection: computeFatigueInflection(attempts),
    trap_matrix: trapMatrix,
    top_trap_tags: topTrapTags(trapMatrix, 3),
    what_works: whatWorks,
  };
}
