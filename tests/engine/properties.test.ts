import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createMulberry32 } from "../../src/domain/rng";
import type { AttemptEvent, EvidenceTier } from "../../src/domain/types";
import { MS_PER_HOUR } from "../../src/domain/engine/constants";
import { injectProbes, propagateFailure } from "../../src/domain/engine/propagation";
import { applyAttempt, replayEvents } from "../../src/domain/engine/skill-model";
import { loadSkillDag, makeAttempt, makeBaseState, makeClock } from "./helpers";

function isAcyclic(dag: ReturnType<typeof loadSkillDag>): boolean {
  const inDeg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const n of dag.nodes) {
    inDeg.set(n.id, n.prerequisites.length);
    adj.set(n.id, []);
  }
  for (const n of dag.nodes) {
    for (const p of n.prerequisites) {
      adj.get(p)?.push(n.id);
    }
  }
  const q: string[] = [];
  for (const [id, d] of inDeg.entries()) {
    if (d === 0) q.push(id);
  }
  let visited = 0;
  while (q.length > 0) {
    const cur = q.shift();
    if (!cur) continue;
    visited += 1;
    for (const nxt of adj.get(cur) ?? []) {
      const nd = (inDeg.get(nxt) ?? 0) - 1;
      inDeg.set(nxt, nd);
      if (nd === 0) q.push(nxt);
    }
  }
  return visited === dag.nodes.length;
}

describe("§4.6 Anti-false-mastery property invariants", () => {
  it("1. A pass on an advanced node never changes any prerequisite's elo, p_mastery, or verification_state", () => {
    const { dag, state: init } = makeBaseState();
    const advancedId = "gr.shortest_path";
    const prereqs = ["hp.top_k", "gr.traversal_grid"];

    fc.assert(
      fc.property(
        fc.integer({ min: 800, max: 2400 }),
        fc.integer({ min: 1, max: 60 }),
        fc.constantFrom<EvidenceTier>("T1", "T2", "T3", "T4"),
        (difficulty, elapsed, tier) => {
          const ev = makeAttempt({
            event_id: "adv-pass",
            item_id: "adv-item",
            subskills: [advancedId],
            difficulty_elo: difficulty,
            elapsed_minutes: elapsed,
            tier,
            solved: true,
            hints_used: 0,
          });
          const afterAttempt = applyAttempt(init, ev, { dag }, makeClock(ev.occurred_at)).state;
          const afterProbes = injectProbes(
            afterAttempt,
            dag,
            advancedId,
            ev.event_id,
            makeClock(ev.occurred_at),
          ).state;

          for (const p of prereqs) {
            expect(afterProbes.skills[p]?.elo).toBe(init.skills[p]?.elo);
            expect(afterProbes.skills[p]?.p_mastery).toBe(init.skills[p]?.p_mastery);
            expect(afterProbes.skills[p]?.verification_state).toBe(
              init.skills[p]?.verification_state,
            );
          }
        },
      ),
    );
  });

  it("2. No sequence of T3/T4 evidence ever yields CONFIRMED", () => {
    const { dag, state: init } = makeBaseState();

    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            tier: fc.constantFrom<EvidenceTier>("T3", "T4"),
            solved: fc.boolean(),
            archetype: fc.constantFrom("a", "b", "c"),
            difficulty: fc.integer({ min: 1100, max: 2300 }),
            dtHours: fc.integer({ min: 1, max: 120 }),
          }),
          { minLength: 1, maxLength: 25 },
        ),
        (seq) => {
          let st = init;
          let t = init.created_at;
          seq.forEach((step, idx) => {
            t += step.dtHours * MS_PER_HOUR;
            st = applyAttempt(
              st,
              makeAttempt({
                event_id: `t34-${idx}`,
                item_id: `item-${idx}`,
                tier: step.tier,
                solved: step.solved,
                archetype: step.archetype,
                difficulty_elo: step.difficulty,
                occurred_at: t,
              }),
              { dag },
              makeClock(t),
            ).state;
          });
          expect(st.skills["ah.frequency_maps"]?.verification_state).not.toBe("CONFIRMED");
        },
      ),
    );
  });

  it("3. A single solve never yields CONFIRMED", () => {
    const { dag, state: init } = makeBaseState();
    fc.assert(
      fc.property(
        fc.constantFrom<EvidenceTier>("T1", "T2", "T3", "T4"),
        fc.integer({ min: 800, max: 2400 }),
        fc.integer({ min: 1, max: 60 }),
        (tier, difficulty, elapsed) => {
          const st = applyAttempt(
            init,
            makeAttempt({
              tier,
              difficulty_elo: difficulty,
              elapsed_minutes: elapsed,
              solved: true,
              hints_used: 0,
            }),
            { dag },
            makeClock(init.created_at),
          ).state;
          expect(st.skills["ah.frequency_maps"]?.verification_state).not.toBe("CONFIRMED");
        },
      ),
    );
  });

  it("4. Probabilities stay in [0, 1], elo in [800, 2400], sigma in [60, 300], and DAG stays acyclic", () => {
    const { dag, state: init } = makeBaseState();
    expect(isAcyclic(dag)).toBe(true);

    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            tier: fc.constantFrom<EvidenceTier>("T1", "T2", "T3", "T4"),
            solved: fc.boolean(),
            hints: fc.integer({ min: 0, max: 3 }),
            difficulty: fc.integer({ min: 800, max: 2400 }),
            isMcq: fc.boolean(),
            archetype: fc.constantFrom("a", "b", "c"),
          }),
          { minLength: 1, maxLength: 20 },
        ),
        (seq) => {
          let st = init;
          let t = init.created_at;
          seq.forEach((step, idx) => {
            t += 24 * MS_PER_HOUR;
            const ev = makeAttempt({
              event_id: `inv-${idx}`,
              item_id: `inv-item-${idx}`,
              subskills: ["gr.shortest_path"],
              tier: step.tier,
              solved: step.solved,
              hints_used: step.hints,
              difficulty_elo: step.difficulty,
              is_mcq: step.isMcq,
              archetype: step.archetype,
              occurred_at: t,
            });
            st = applyAttempt(st, ev, { dag }, makeClock(t)).state;
            if (!step.solved) {
              st = propagateFailure(
                st,
                dag,
                "gr.shortest_path",
                step.difficulty,
                false,
                ev.event_id,
                makeClock(t),
              ).state;
            }
          });
          for (const sk of Object.values(st.skills)) {
            expect(sk.p_mastery).toBeGreaterThanOrEqual(0);
            expect(sk.p_mastery).toBeLessThanOrEqual(1);
            expect(sk.elo).toBeGreaterThanOrEqual(800);
            expect(sk.elo).toBeLessThanOrEqual(2400);
            expect(sk.sigma).toBeGreaterThanOrEqual(60);
            expect(sk.sigma).toBeLessThanOrEqual(300);
            expect(sk.skill_retrievability).toBeGreaterThanOrEqual(0);
            expect(sk.skill_retrievability).toBeLessThanOrEqual(1);
          }
        },
      ),
    );
  });

  it("5. Replaying the same events yields byte-identical state", () => {
    const { dag, state: init } = makeBaseState();
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            solved: fc.boolean(),
            hints: fc.integer({ min: 0, max: 3 }),
            archetype: fc.constantFrom("a", "b", "c"),
            tier: fc.constantFrom<EvidenceTier>("T1", "T2", "T3", "T4"),
          }),
          { minLength: 1, maxLength: 12 },
        ),
        (seq) => {
          let t = init.created_at;
          const events: AttemptEvent[] = seq.map((s, idx) => {
            t += 12 * MS_PER_HOUR;
            return makeAttempt({
              event_id: `rep-${idx}`,
              item_id: `rep-item-${idx % 4}`,
              solved: s.solved,
              hints_used: s.hints,
              archetype: s.archetype,
              tier: s.tier,
              occurred_at: t,
            });
          });
          const r1 = replayEvents(init, events, { dag });
          const r2 = replayEvents(init, events, { dag });
          expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));
        },
      ),
    );
  });

  it(
    "6. A learner who guesses at chance is never CONFIRMED across 10,000 seeded runs",
    { timeout: 15_000 },
    () => {
      const { dag, state: init } = makeBaseState();
      let confirmedCount = 0;

      for (let seed = 1; seed <= 10_000; seed += 1) {
        const rng = createMulberry32(seed);
        let st = init;
        let t = init.created_at;
        for (let step = 0; step < 6; step += 1) {
          t += 24 * MS_PER_HOUR;
          // True guessing probability on 4-option MCQ is 0.25 (T3), or random T1 coding guess ~0.05
          const isMcq = step % 2 === 0;
          const solved = rng.next() < (isMcq ? 0.25 : 0.05);
          st = applyAttempt(
            st,
            makeAttempt({
              event_id: `g-${seed}-${step}`,
              item_id: `g-item-${step}`,
              tier: isMcq ? "T3" : "T1",
              is_mcq: isMcq,
              solved,
              archetype: Math.floor(step / 2) % 2 === 0 ? "a" : "b",
              occurred_at: t,
            }),
            { dag },
            makeClock(t),
          ).state;
        }
        if (st.skills["ah.frequency_maps"]?.verification_state === "CONFIRMED") {
          confirmedCount += 1;
        }
      }

      expect(confirmedCount).toBe(0);
    },
  );
});
