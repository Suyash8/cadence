import type { Clock, Domain, EngineDecision, EngineState, SkillDag } from "../types";
import { ELO_CONSTANTS, ENGINE_VERSION, IRT_CONSTANTS, SIGMA_CONSTANTS } from "./constants";
import { clamp } from "./elo";
import { cloneEngineState } from "./skill-model";

export interface IrtItem {
  id: string;
  domain: Domain;
  subskill_id: string;
  b: number;
  a?: number;
  c?: number;
}

export interface IrtResponse {
  b: number;
  correct: boolean;
  a?: number;
  c?: number;
}

export interface EapEstimate {
  theta: number;
  se: number;
  posterior: number[];
}

export interface CodingProbeResult {
  subskill_id: string;
  difficulty_elo: number;
  solved: boolean;
}

/**
 * 3PL IRT probability P(correct | theta, a, b, c) (§4.9).
 */
export function irtProbability(
  theta: number,
  b: number,
  a: number = IRT_CONSTANTS.A,
  c: number = IRT_CONSTANTS.C_MCQ,
): number {
  const expTerm = Math.exp(-a * (theta - b));
  return c + (1 - c) / (1 + expTerm);
}

/**
 * 3PL Fisher information I(theta) for item selection (§4.9).
 */
export function fisherInformation(
  theta: number,
  b: number,
  a: number = IRT_CONSTANTS.A,
  c: number = IRT_CONSTANTS.C_MCQ,
): number {
  const p = irtProbability(theta, b, a, c);
  if (p <= 0 || p >= 1 || c >= 1) {
    return 0;
  }
  const num = a * a * Math.pow(p - c, 2) * (1 - p);
  const den = Math.pow(1 - c, 2) * p;
  return den > 0 ? num / den : 0;
}

function getThetaGrid(): number[] {
  const grid: number[] = [];
  const step = (IRT_CONSTANTS.GRID_MAX - IRT_CONSTANTS.GRID_MIN) / (IRT_CONSTANTS.GRID_POINTS - 1);
  for (let i = 0; i < IRT_CONSTANTS.GRID_POINTS; i += 1) {
    grid.push(+(IRT_CONSTANTS.GRID_MIN + i * step).toFixed(6));
  }
  return grid;
}

/**
 * Estimates theta and SE(theta) via EAP over the 61-point grid [-3, 3] with N(0, 1) prior.
 */
export function estimateThetaEap(responses: readonly IrtResponse[]): EapEstimate {
  const grid = getThetaGrid();
  const unnormalized: number[] = [];
  let sumWeight = 0;

  for (const theta of grid) {
    // N(0, 1) prior density (constant factor cancels on normalization)
    let logWeight = -0.5 * theta * theta;
    for (const resp of responses) {
      const a = resp.a ?? IRT_CONSTANTS.A;
      const c = resp.c ?? IRT_CONSTANTS.C_MCQ;
      const p = clamp(irtProbability(theta, resp.b, a, c), 1e-12, 1 - 1e-12);
      logWeight += Math.log(resp.correct ? p : 1 - p);
    }
    unnormalized.push(logWeight);
  }

  const maxLog = Math.max(...unnormalized);
  const weights = unnormalized.map((lw) => Math.exp(lw - maxLog));
  for (const w of weights) {
    sumWeight += w;
  }

  const posterior = weights.map((w) => (sumWeight > 0 ? w / sumWeight : 1 / grid.length));

  let thetaHat = 0;
  for (let i = 0; i < grid.length; i += 1) {
    thetaHat += (grid[i] ?? 0) * (posterior[i] ?? 0);
  }

  let variance = 0;
  for (let i = 0; i < grid.length; i += 1) {
    const diff = (grid[i] ?? 0) - thetaHat;
    variance += diff * diff * (posterior[i] ?? 0);
  }

  return {
    theta: thetaHat,
    se: Math.sqrt(Math.max(0, variance)),
    posterior,
  };
}

/**
 * Selects the unseen item in the domain maximizing Fisher information at current theta.
 * Ties are broken deterministically by lexicographical item.id.
 */
export function selectNextIrtItem<T extends IrtItem>(
  domain: Domain,
  theta: number,
  bank: readonly T[],
  answeredIds: readonly string[],
): T | null {
  const answeredSet = new Set(answeredIds);
  const candidates = bank.filter((item) => item.domain === domain && !answeredSet.has(item.id));
  if (candidates.length === 0) {
    return null;
  }

  let best: T | null = null;
  let bestInfo = -1;

  for (const item of candidates) {
    const info = fisherInformation(
      theta,
      item.b,
      item.a ?? IRT_CONSTANTS.A,
      item.c ?? IRT_CONSTANTS.C_MCQ,
    );
    if (
      best === null ||
      info > bestInfo + 1e-12 ||
      (Math.abs(info - bestInfo) <= 1e-12 && item.id.localeCompare(best.id) < 0)
    ) {
      best = item;
      bestInfo = info;
    }
  }

  return best;
}

export function shouldStopDomainDiagnostic(
  domain: Domain,
  answeredCount: number,
  se: number,
): boolean {
  const cap = IRT_CONSTANTS.CAPS[domain];
  return se < IRT_CONSTANTS.STOP_SE || answeredCount >= cap;
}

export function thetaToElo(theta: number): number {
  return clamp(
    IRT_CONSTANTS.ELO_BASE + IRT_CONSTANTS.ELO_SCALE * theta,
    ELO_CONSTANTS.MIN,
    ELO_CONSTANTS.MAX,
  );
}

export function bToDifficulty(b: number): number {
  return IRT_CONSTANTS.ELO_BASE + IRT_CONSTANTS.ELO_SCALE * b;
}

export function checkLevelBelowFloor(
  dsaTheta: number | null,
  dsaSe: number | null,
  codingProbeResults: readonly CodingProbeResult[],
): boolean {
  if (
    dsaTheta !== null &&
    dsaSe !== null &&
    dsaTheta < IRT_CONSTANTS.BELOW_FLOOR_THETA &&
    dsaSe < IRT_CONSTANTS.BELOW_FLOOR_SE
  ) {
    return true;
  }
  const easyCodingFails = codingProbeResults.filter(
    (probe) => !probe.solved && probe.difficulty_elo <= IRT_CONSTANTS.BELOW_FLOOR_CODING_DIFF,
  ).length;
  return easyCodingFails >= IRT_CONSTANTS.BELOW_FLOOR_CODING_FAILS;
}

/**
 * Seeds untested subskills in each diagnosed domain using domain theta_hat,
 * keeping sigma = 300 and verification_state = UNVERIFIED (§4.9).
 */
export function applyDiagnosticDomainSeeds(
  state: EngineState,
  dag: SkillDag,
  domainEstimates: Partial<Record<Domain, number>>,
  clock: Clock,
): { state: EngineState; decisions: EngineDecision[] } {
  const nowMs = clock.nowMs();
  const next = cloneEngineState(state);
  const newDecisions: EngineDecision[] = [];

  for (const node of dag.nodes) {
    const thetaHat = domainEstimates[node.domain];
    if (thetaHat === undefined) continue;
    const skill = next.skills[node.id];
    if (!skill || skill.last_evidence_at !== null) {
      continue;
    }
    const seededElo = thetaToElo(thetaHat);
    next.skills[node.id] = {
      ...skill,
      elo: seededElo,
      sigma: SIGMA_CONSTANTS.INIT,
      verification_state: "UNVERIFIED",
    };
  }

  if (Object.keys(domainEstimates).length > 0) {
    newDecisions.push({
      timestamp: nowMs,
      trigger_event_id: `diagnostic-seed:${nowMs}`,
      rule_name: "applyDiagnosticDomainSeeds",
      inputs_json: { domain_estimates: domainEstimates },
      action_taken: `seeded untested subskills across ${Object.keys(domainEstimates).join(", ")}`,
      explanation:
        "Seeded initial Elo for untested subskills from domain IRT theta_hat (sigma=300, UNVERIFIED).",
      engine_version: ENGINE_VERSION,
    });
    next.decisions.push(...newDecisions);
    next.state_version += 1;
  }

  return { state: next, decisions: newDecisions };
}
