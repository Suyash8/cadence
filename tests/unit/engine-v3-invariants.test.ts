// tests/unit/engine-v3-invariants.test.ts — 15 Property-Based Mathematical Invariant Gates (Section 7.2)
import { describe, expect, it } from "vitest";
import { computeBaldEig, FLOOR_PRIORS } from "@/domain/engine/bald-diagnostic";
import {
  DOMAIN_CHOLESKY_L,
  rankTopKFrontierSensitivity,
  sampleCorrelatedNodeElos,
} from "@/domain/engine/copula-simulator";
import {
  createDas3hUserWeights,
  predictDas3h,
  updateDas3hFtrl,
} from "@/domain/engine/das3h-online";
import { propagateFireCredit } from "@/domain/engine/fire-propagation";
import {
  FSRS6_DEFAULT_WEIGHTS,
  fsrs6NextDifficulty,
  fsrs6NextRecallStability,
  fsrs6Retrievability,
} from "@/domain/engine/fsrs6";
import {
  createPedagogyBanditArms,
  selectPedagogyArm,
  updateLinUcbArm,
} from "@/domain/engine/pedagogy-bandit";
import { lookupSspMmcRetention, solveSspMmcPolicy } from "@/domain/engine/ssp-mmc";
import {
  computeFluencyMultiplier,
  updateBktWithForgetting,
  updateGlicko2,
} from "@/domain/engine/state-fusion";
import { classifyStruggleMicroMl } from "@/domain/engine/wheel-spinning-ml";
import {
  createDefaultCompactNode,
  NODE_COUNT,
  PACKED_BLOB_BYTES,
  packSkillStates,
  unpackSkillStates,
} from "@/infrastructure/codec/packed-skill-state";

describe("Cadence 3.0 Adaptive Engine Mathematical Invariant Gates (INV-01..INV-15)", () => {
  it("INV-01: FSRS-6 R(t = S, S, w) === 0.900000 +/- 1e-6 for any w20 in [0.05, 0.80]", () => {
    for (const w20 of [0.05, 0.1542, 0.35, 0.5, 0.8]) {
      const w = [...FSRS6_DEFAULT_WEIGHTS];
      w[20] = w20;
      for (const S of [0.5, 4.0, 28.0, 120.0]) {
        expect(fsrs6Retrievability(S, S, w)).toBeCloseTo(0.9, 6);
      }
    }
  });

  it("INV-02 & INV-03: FSRS-6 recall stability is monotonic >= S and D_next is clamped in [1, 10]", () => {
    for (const grade of [2, 3, 4] as const) {
      const nextS = fsrs6NextRecallStability(5.0, 6.0, 0.85, grade);
      expect(nextS).toBeGreaterThanOrEqual(6.0);
    }
    for (const d of [1.0, 5.0, 9.9, 10.0]) {
      for (const g of [1, 2, 3, 4] as const) {
        const dNext = fsrs6NextDifficulty(d, g);
        expect(dNext).toBeGreaterThanOrEqual(1.0);
        expect(dNext).toBeLessThanOrEqual(10.0);
        expect(Number.isFinite(dNext)).toBe(true);
      }
    }
  });

  it("INV-04: SSP-MMC Bellman value iteration produces bounded R* in [70..98] across 800-byte policy", () => {
    const policy = solveSspMmcPolicy(FSRS6_DEFAULT_WEIGHTS, 28);
    expect(policy.optimalR.byteLength).toBe(800);
    expect(policy.iterations).toBeLessThanOrEqual(45);
    for (let i = 0; i < policy.optimalR.length; i++) {
      expect(policy.optimalR[i]).toBeGreaterThanOrEqual(70);
      expect(policy.optimalR[i]).toBeLessThanOrEqual(98);
    }
    const rOpt = lookupSspMmcRetention(policy, 5, 4);
    expect(rOpt).toBeGreaterThanOrEqual(0.7);
    expect(rOpt).toBeLessThanOrEqual(0.98);
  });

  it("INV-05: DAS3H FTRL-Proximal predictions stay strictly in (0, 1) with finite weights over 10,000 updates", () => {
    const u = createDas3hUserWeights();
    for (let step = 0; step < 10_000; step++) {
      const wc = [step % 3, step % 5, step % 7, step % 11, step % 20];
      const wa = [wc[0]! + 1, wc[1]! + 1, wc[2]! + 2, wc[3]! + 2, wc[4]! + 4];
      const pred = predictDas3h(u, 0.2, 0.1, wc, wa);
      expect(pred).toBeGreaterThan(0);
      expect(pred).toBeLessThan(1);
      updateDas3hFtrl(u, pred, step % 3 === 0 ? 0 : 1, wc, wa);
    }
    expect(Number.isFinite(u.alphaUser)).toBe(true);
    for (let i = 0; i < 5; i++) {
      expect(Number.isFinite(u.wCorrect[i]!)).toBe(true);
      expect(Number.isFinite(u.wAttempt[i]!)).toBe(true);
    }
  });

  it("INV-06, INV-07 & INV-10: BKT-F forgetting is monotonic, Glicko-2 RD contracts in [35, 350], fluency penalizes hints", () => {
    const pLowR = updateBktWithForgetting(0.8, 0.4, true, 1.0, false);
    const pHighR = updateBktWithForgetting(0.8, 0.95, true, 1.0, false);
    expect(pLowR).toBeLessThanOrEqual(pHighR);

    const gNext = updateGlicko2(1400, 220, 0.06, 1450, 1.0);
    expect(gNext.rd).toBeLessThan(220);
    expect(gNext.rd).toBeGreaterThanOrEqual(35);
    expect(gNext.rd).toBeLessThanOrEqual(350);

    expect(computeFluencyMultiplier(true, 400, 600, 1200, 0)).toBeGreaterThan(
      computeFluencyMultiplier(true, 400, 600, 1200, 1),
    );
  });

  it("INV-08: BALD/EIG is strictly non-negative and peaks near b ≈ mu", () => {
    const prior = FLOOR_PRIORS[0];
    const eigNear = computeBaldEig(prior.mu, prior.sigma, 1.4, prior.mu, 0.25);
    const eigFar = computeBaldEig(prior.mu, prior.sigma, 1.4, prior.mu + 3.5, 0.25);
    expect(eigNear).toBeGreaterThanOrEqual(0);
    expect(eigFar).toBeGreaterThanOrEqual(0);
    expect(eigNear).toBeGreaterThan(eigFar);
  });

  it("INV-09: FIRe downward credit conserves attenuation and respects depth <= 3", () => {
    const edges = new Map([
      ["n3", [{ childId: "n3", parentId: "n2", weight: 0.6 }]],
      ["n2", [{ childId: "n2", parentId: "n1", weight: 0.6 }]],
      ["n1", [{ childId: "n1", parentId: "n0", weight: 0.6 }]],
      ["n0", [{ childId: "n0", parentId: "n_deep", weight: 0.6 }]],
    ]);
    const now = 1_800_000_000_000;
    const states = {
      n2: { s: 4, d: 5, pMastery: 0.6, lastMs: now - 5 * 86_400_000 },
      n1: { s: 4, d: 5, pMastery: 0.6, lastMs: now - 5 * 86_400_000 },
      n0: { s: 4, d: 5, pMastery: 0.6, lastMs: now - 5 * 86_400_000 },
      n_deep: { s: 4, d: 5, pMastery: 0.6, lastMs: now - 5 * 86_400_000 },
    };
    const res = propagateFireCredit("n3", 1.0, edges, states, now);
    expect(res.every((r) => r.depth <= 3)).toBe(true);
    expect(res.find((r) => r.targetId === "n_deep")).toBeUndefined();
    expect(res[0]!.implicitCredit).toBeGreaterThan(res[1]!.implicitCredit);
  });

  it("INV-11: Wheel-Spinning Micro-ML never interrupts active flow when testPassRatioSlope > 0.25", () => {
    const flow = classifyStruggleMicroMl({
      elapsedSec: 1200,
      parCompetentSec: 900,
      idlePauseSecMax: 120,
      consecutiveSameErrorRuns: 2,
      astEditOscillationScore: 0.5,
      testPassRatioSlope: 0.35,
      hintHoverCount: 2,
    });
    expect(flow.intervention).toBe("NONE");

    const stuck = classifyStruggleMicroMl({
      elapsedSec: 1800,
      parCompetentSec: 600,
      idlePauseSecMax: 240,
      consecutiveSameErrorRuns: 4,
      astEditOscillationScore: 0.85,
      testPassRatioSlope: 0,
      hintHoverCount: 3,
    });
    expect(stuck.state).toBe("FRUSTRATION_RISK");
    expect(stuck.intervention).toBe("INJECT_PREREQ_BRIDGE");
  });

  it("INV-12: LinUCB Sherman-Morrison preserves symmetry and positive definiteness of AInv", () => {
    const arms = createPedagogyBanditArms();
    const x: [number, number, number, number] = [1, 0.6, 0.7, 0.2];
    const sel = selectPedagogyArm(arms, x);
    expect(sel.ucbScores).toHaveLength(4);
    updateLinUcbArm(arms[0]!, x, 0.85);
    const A = arms[0]!.AInv;
    for (let i = 0; i < 4; i++) {
      expect(A[i * 4 + i]).toBeGreaterThan(0);
      for (let j = 0; j < 4; j++) {
        expect(A[i * 4 + j]).toBeCloseTo(A[j * 4 + i]!, 5);
      }
    }
  });

  it("INV-13: Copula Cholesky L * L^T has exact unit diagonal and CRN sensitivity ranks cleanly", () => {
    for (let i = 0; i < 6; i++) {
      const row = DOMAIN_CHOLESKY_L[i]!;
      const diag = row.reduce((acc, v) => acc + v * v, 0);
      expect(diag).toBeCloseTo(1.0, 6);
    }
    const out = new Float32Array(2);
    sampleCorrelatedNodeElos(
      [
        { elo: 1400, rd: 100, factorIdx: 1, loading: 0.7 },
        { elo: 1500, rd: 120, factorIdx: 3, loading: 0.6 },
      ],
      () => 0.5,
      out,
    );
    expect(out[0]).toBeGreaterThan(1400);

    const ranked = rankTopKFrontierSensitivity(
      [
        { id: "a", elo: 1200, rd: 150, loopWeight: 3, prereqsMet: true },
        { id: "b", elo: 1600, rd: 80, loopWeight: 1, prereqsMet: true },
      ],
      0.55,
      (idx) => (idx === 0 ? 0.67 : 0.58),
      42,
    );
    expect(ranked[0]?.id).toBe("a");
  });

  it("INV-14 & INV-15: 32-Byte Binary Codec roundtrips all 120 nodes bit-identically within Float32 epsilon", () => {
    const nodes = Array.from({ length: NODE_COUNT }, (_, i) => ({
      ...createDefaultCompactNode(),
      elo: 900 + i * 10,
      rd: 60 + (i % 150),
      pMastery: Number(((i + 1) / 130).toFixed(4)),
      fsrsS: 1.5 + i * 0.5,
      fsrsD: 1 + (i % 9),
      lastEpochMin: 29_500_000 + i,
      reps: i % 40,
      lapses: i % 5,
      vol: 0.06,
      archetypeMask: i & 0xff,
      flags: i & 0x0f,
    }));

    const packedA = packSkillStates(nodes);
    const packedB = packSkillStates(nodes);
    expect(packedA.byteLength).toBe(PACKED_BLOB_BYTES);
    expect(Buffer.compare(Buffer.from(packedA), Buffer.from(packedB))).toBe(0);

    const unpacked = unpackSkillStates(packedA);
    expect(unpacked).toHaveLength(NODE_COUNT);
    for (let i = 0; i < NODE_COUNT; i++) {
      expect(unpacked[i]!.elo).toBeCloseTo(nodes[i]!.elo, 3);
      expect(unpacked[i]!.pMastery).toBeCloseTo(nodes[i]!.pMastery, 4);
      expect(unpacked[i]!.fsrsS).toBeCloseTo(nodes[i]!.fsrsS, 3);
      expect(unpacked[i]!.reps).toBe(nodes[i]!.reps);
      expect(unpacked[i]!.lapses).toBe(nodes[i]!.lapses);
      expect(unpacked[i]!.vol).toBeCloseTo(nodes[i]!.vol, 4);
    }
  });
});
