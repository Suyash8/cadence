import { createMulberry32, fnv1a32, sampleStandardNormal } from "../rng";
import type { Domain, EngineState, LoopProfile, SkillDag } from "../types";
import { PROFILER_CONSTANTS, SIMULATOR_CONSTANTS } from "./constants";
import { clamp, expectedScore } from "./elo";
import { computeCognitiveProfile, wilsonInterval, type WilsonInterval } from "./profiler";

export interface RoundSimulationResult {
  round_id: string;
  round_name: string;
  pass_probability: number;
  ci95: WilsonInterval;
  passes: number;
  runs: number;
}

export interface SensitivityItem {
  subskill_id: string;
  subskill_name: string;
  base_pass_probability: number;
  bumped_pass_probability: number;
  delta_pass: number;
  estimated_hours: number;
  delta_per_hour: number;
}

export interface SimulationAssumptions {
  runs: number;
  seed: number;
  elo_gain_per_hour: number;
  pressure_collapse_used: number;
  pressure_penalty_factor: number;
  correlated_subskill_draws: true;
}

export interface SimulationResult {
  profile_id: string;
  profile_name: string;
  overall_pass_probability: number;
  overall_ci95: WilsonInterval;
  rounds: RoundSimulationResult[];
  assumptions: SimulationAssumptions;
}

export interface SimulationOptions {
  runs?: number;
  elo_gain_per_hour?: number;
  elo_overrides?: Record<string, number>;
}

function getSectionSubskills(
  domain: Domain,
  explicitSubskills: readonly string[] | undefined,
  dag: SkillDag,
): string[] {
  if (explicitSubskills && explicitSubskills.length > 0) {
    return [...explicitSubskills];
  }
  return dag.nodes.filter((n) => n.domain === domain).map((n) => n.id);
}

function runMonteCarloInternal(
  state: EngineState,
  profile: LoopProfile,
  dag: SkillDag,
  options: SimulationOptions,
  precomputedPressureCollapse?: number,
): SimulationResult {
  const runs = Math.max(1, Math.floor(options.runs ?? SIMULATOR_CONSTANTS.RUNS));
  const eloGainPerHour = options.elo_gain_per_hour ?? SIMULATOR_CONSTANTS.ELO_GAIN_PER_HOUR;
  const seed = fnv1a32(`${state.state_version}:${profile.id}`);
  const rng = createMulberry32(seed);

  let pressureCollapse = precomputedPressureCollapse;
  if (pressureCollapse === undefined) {
    const cogProfile = computeCognitiveProfile(state.attempts, state.config.timezone);
    pressureCollapse =
      cogProfile.axes.pressure_collapse.status === "ok" &&
      cogProfile.axes.pressure_collapse.value !== null
        ? cogProfile.axes.pressure_collapse.value
        : 0;
  }
  const pressureFactor = 1 - SIMULATOR_CONSTANTS.PRESSURE_PENALTY_FACTOR * (pressureCollapse / 100);

  const allSkillIds = dag.nodes.map((n) => n.id);
  const roundPassCounts = new Array<number>(profile.rounds.length).fill(0);
  let overallPasses = 0;

  for (let runIdx = 0; runIdx < runs; runIdx += 1) {
    // Sample each subskill's latent ability once per run so uncertainty correlates across items
    const sampledElo: Record<string, number> = {};
    for (const id of allSkillIds) {
      const sk = state.skills[id];
      const baseElo = options.elo_overrides?.[id] ?? sk?.elo ?? 1200;
      const sigma = sk?.sigma ?? 300;
      sampledElo[id] = clamp(baseElo + sampleStandardNormal(rng) * sigma, 400, 2800);
    }

    const passedRoundIds = new Set<string>();
    for (let rIdx = 0; rIdx < profile.rounds.length; rIdx += 1) {
      const round = profile.rounds[rIdx];
      if (!round) continue;

      let itemsPassed = 0;
      for (const section of round.sections) {
        const pool = getSectionSubskills(section.domain, section.subskill_ids, dag);
        const [minD, maxD] = section.difficulty_range;
        for (let k = 0; k < section.item_count; k += 1) {
          const pickedIdx = pool.length > 0 ? Math.floor(rng.next() * pool.length) : 0;
          const subskillId = pool[pickedIdx] ?? allSkillIds[0] ?? "ah.frequency_maps";
          const difficulty = minD + rng.next() * (maxD - minD);

          const latentElo = sampledElo[subskillId] ?? 1200;
          const retrievability = state.skills[subskillId]?.skill_retrievability ?? 1.0;
          const pPass = clamp(
            expectedScore(latentElo, difficulty) *
              Math.sqrt(clamp(retrievability, 0, 1)) *
              pressureFactor,
            0,
            1,
          );
          if (rng.next() < pPass) {
            itemsPassed += 1;
          }
        }
      }

      if (itemsPassed >= round.pass_rule.min_items_passed) {
        roundPassCounts[rIdx] = (roundPassCounts[rIdx] ?? 0) + 1;
        passedRoundIds.add(round.id);
      }
    }

    const requiredOk = profile.overall_pass_rule.required_round_ids.every((id) =>
      passedRoundIds.has(id),
    );
    if (requiredOk && passedRoundIds.size >= profile.overall_pass_rule.min_rounds_passed) {
      overallPasses += 1;
    }
  }

  const roundResults: RoundSimulationResult[] = profile.rounds.map((round, idx) => {
    const passes = roundPassCounts[idx] ?? 0;
    return {
      round_id: round.id,
      round_name: round.name,
      pass_probability: passes / runs,
      ci95: wilsonInterval(passes, runs, PROFILER_CONSTANTS.WILSON_Z95),
      passes,
      runs,
    };
  });

  return {
    profile_id: profile.id,
    profile_name: profile.name,
    overall_pass_probability: overallPasses / runs,
    overall_ci95: wilsonInterval(overallPasses, runs, PROFILER_CONSTANTS.WILSON_Z95),
    rounds: roundResults,
    assumptions: {
      runs,
      seed,
      elo_gain_per_hour: eloGainPerHour,
      pressure_collapse_used: pressureCollapse,
      pressure_penalty_factor: SIMULATOR_CONSTANTS.PRESSURE_PENALTY_FACTOR,
      correlated_subskill_draws: true,
    },
  };
}

export function simulateLoop(
  state: EngineState,
  profile: LoopProfile,
  dag: SkillDag,
  options: SimulationOptions = {},
): SimulationResult {
  return runMonteCarloInternal(state, profile, dag, options);
}

/**
 * Common-random-numbers (CRN) sensitivity ranking (§4.12):
 * Raises each candidate subskill's Elo by +100 under the identical seed and ranks top 3 by deltaPass / hour.
 */
export function computeSensitivity(
  state: EngineState,
  profile: LoopProfile,
  dag: SkillDag,
  options: SimulationOptions = {},
): SensitivityItem[] {
  const cogProfile = computeCognitiveProfile(state.attempts, state.config.timezone);
  const pressureCollapse =
    cogProfile.axes.pressure_collapse.status === "ok" &&
    cogProfile.axes.pressure_collapse.value !== null
      ? cogProfile.axes.pressure_collapse.value
      : 0;
  const baseResult = runMonteCarloInternal(state, profile, dag, options, pressureCollapse);
  const eloGainPerHour = options.elo_gain_per_hour ?? SIMULATOR_CONSTANTS.ELO_GAIN_PER_HOUR;
  const deltaElo = SIMULATOR_CONSTANTS.SENSITIVITY_ELO_DELTA;
  const estimatedHours = deltaElo / Math.max(eloGainPerHour, 1);

  const relevantSubskillIds = new Set<string>();
  const relevantDomains = new Set<string>();
  for (const round of profile.rounds) {
    for (const section of round.sections) {
      if (section.subskill_ids && section.subskill_ids.length > 0) {
        for (const id of section.subskill_ids) {
          relevantSubskillIds.add(id);
        }
      } else {
        relevantDomains.add(section.domain);
      }
    }
  }
  const filteredNodes = dag.nodes.filter(
    (node) => relevantSubskillIds.has(node.id) || relevantDomains.has(node.domain),
  );
  const rawCandidates = filteredNodes.length > 0 ? filteredNodes : dag.nodes;
  const trackId = state.config.track_id;
  const candidateNodes = [...rawCandidates]
    .sort((a, b) => {
      const wa = a.interview_weights[trackId] ?? 0;
      const wb = b.interview_weights[trackId] ?? 0;
      if (wb !== wa) return wb - wa;
      return a.id.localeCompare(b.id);
    })
    .slice(0, 24);

  const items: SensitivityItem[] = [];
  for (const node of candidateNodes) {
    const sk = state.skills[node.id];
    const currentElo = sk?.elo ?? 1200;
    const bumpedElo = Math.min(2400, currentElo + deltaElo);
    if (bumpedElo - currentElo < 10) continue;

    const actualHours = (bumpedElo - currentElo) / Math.max(eloGainPerHour, 1);
    const bumpedResult = runMonteCarloInternal(
      state,
      profile,
      dag,
      {
        ...options,
        elo_overrides: {
          ...(options.elo_overrides ?? {}),
          [node.id]: bumpedElo,
        },
      },
      pressureCollapse,
    );
    const deltaPass = bumpedResult.overall_pass_probability - baseResult.overall_pass_probability;
    items.push({
      subskill_id: node.id,
      subskill_name: node.name,
      base_pass_probability: baseResult.overall_pass_probability,
      bumped_pass_probability: bumpedResult.overall_pass_probability,
      delta_pass: deltaPass,
      estimated_hours: actualHours > 0 ? actualHours : estimatedHours,
      delta_per_hour: deltaPass / (actualHours > 0 ? actualHours : estimatedHours),
    });
  }

  return items
    .sort(
      (a, b) => b.delta_per_hour - a.delta_per_hour || a.subskill_id.localeCompare(b.subskill_id),
    )
    .slice(0, SIMULATOR_CONSTANTS.TOP_SENSITIVITY_COUNT);
}
