// src/lib/ux/monteCarloReadiness.ts — Upgrade 4: Client-Side 1,000-Loop Hiring Readiness & ROI Delta

export interface SkillNodeProb {
  skillId: string;
  domain: "DSA" | "SQL" | "CS";
  weight: number;
  pKnown: number; // 0.0 - 1.0
}

export interface LoopTemplate {
  id: string;
  name: string;
  description: string;
  rounds: ("DSA" | "SQL" | "CS")[];
  passThreshold: number;
}

export const LOOP_TEMPLATES: LoopTemplate[] = [
  {
    id: "swe_4_round",
    name: "4-Round SWE",
    description: "2 algorithms, 1 SQL, 1 core CS · pass 3 of 4",
    rounds: ["DSA", "DSA", "SQL", "CS"],
    passThreshold: 3,
  },
  {
    id: "backend_heavy",
    name: "Backend Heavy",
    description: "1 algorithm, 2 SQL, 2 core CS · pass 4 of 5",
    rounds: ["DSA", "SQL", "SQL", "CS", "CS"],
    passThreshold: 4,
  },
  {
    id: "startup_2_round",
    name: "Startup 2-Round",
    description: "1 algorithm, 1 SQL · pass 2 of 2",
    rounds: ["DSA", "SQL"],
    passThreshold: 2,
  },
];

export interface SimulationOutput {
  passOddsPct: number;
  confidenceMarginPct: number;
  histogram: number[];
}

export function simulateHiringOdds(
  skills: SkillNodeProb[],
  tpl: LoopTemplate,
  loops = 1000,
  seed = 42,
): SimulationOutput {
  if (skills.length === 0 || tpl.rounds.length === 0) {
    return {
      passOddsPct: 0,
      confidenceMarginPct: 0,
      histogram: new Array(tpl.rounds.length + 1).fill(0),
    };
  }

  let s = seed >>> 0;
  const rand = () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };

  const pools: Record<"DSA" | "SQL" | "CS", SkillNodeProb[]> = {
    DSA: skills.filter((k) => k.domain === "DSA"),
    SQL: skills.filter((k) => k.domain === "SQL"),
    CS: skills.filter((k) => k.domain === "CS"),
  };

  const pickWeighted = (pool: SkillNodeProb[]): SkillNodeProb => {
    const activePool = pool.length > 0 ? pool : skills;
    const total = activePool.reduce((acc, k) => acc + Math.max(0.1, k.weight), 0);
    let r = rand() * total;
    for (const k of activePool) {
      r -= Math.max(0.1, k.weight);
      if (r <= 0) return k;
    }
    return activePool[activePool.length - 1]!;
  };

  const histogram = new Array<number>(tpl.rounds.length + 1).fill(0);
  let passes = 0;

  for (let i = 0; i < loops; i++) {
    let roundWins = 0;
    for (const domain of tpl.rounds) {
      const picked = pickWeighted(pools[domain]);
      if (rand() < picked.pKnown) roundWins++;
    }
    histogram[roundWins] = (histogram[roundWins] ?? 0) + 1;
    if (roundWins >= tpl.passThreshold) passes++;
  }

  const p = passes / loops;
  const ci95 = 1.96 * Math.sqrt((p * (1 - p)) / loops) * 100;

  return {
    passOddsPct: Number((p * 100).toFixed(1)),
    confidenceMarginPct: Number(ci95.toFixed(1)),
    histogram,
  };
}
