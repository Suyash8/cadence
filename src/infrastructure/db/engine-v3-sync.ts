// src/infrastructure/db/engine-v3-sync.ts
// CQRS projection writer: syncs every logged attempt into user_engine_state_v3 (3,840B packed blob)
// and appends to attempt_ledger_v3 while invoking Engine v3 pure modules (FSRS-6, SSP-MMC, DAS3H,
// State Fusion, FIRe propagation).
import { eq, sql } from "drizzle-orm";
import type { AttemptEvent } from "@/domain/engine";
import {
  createDas3hUserWeights,
  type Das3hUserWeights,
  predictDas3h,
  updateDas3hFtrl,
} from "@/domain/engine/das3h-online";
import {
  type EncompassingEdge,
  type FireNodeState,
  propagateFireCredit,
} from "@/domain/engine/fire-propagation";
import {
  FSRS6_DEFAULT_WEIGHTS,
  type Fsrs6Rating,
  fsrs6InitDifficulty,
  fsrs6InitStability,
  fsrs6NextDifficulty,
  fsrs6NextForgetStability,
  fsrs6NextRecallStability,
  fsrs6OptimalInterval,
  fsrs6Retrievability,
} from "@/domain/engine/fsrs6";
import {
  lookupSspMmcRetention,
  type SspMmcPolicyTable,
  solveSspMmcPolicy,
} from "@/domain/engine/ssp-mmc";
import {
  computeFluencyMultiplier,
  updateBktWithForgetting,
  updateGlicko2,
} from "@/domain/engine/state-fusion";
import {
  type CompactNodeState,
  createDefaultCompactNode,
  NODE_COUNT,
  PACKED_BLOB_BYTES,
  packSkillStates,
  unpackSkillStates,
} from "../codec/packed-skill-state";
import type { DrizzleDb } from "./client";
import { attemptLedgerV3, userEngineStateV3 } from "./schema";

function deserializeDas3hWeights(blob: Buffer | Uint8Array | null | undefined): Das3hUserWeights {
  const fresh = createDas3hUserWeights();
  if (!blob || blob.byteLength < 10) return fresh;
  try {
    const parsed = JSON.parse(Buffer.from(blob).toString("utf8")) as {
      alphaUser?: number;
      wCorrect?: number[];
      wAttempt?: number[];
      zCorrect?: number[];
      nCorrect?: number[];
      zAttempt?: number[];
      nAttempt?: number[];
    };
    if (typeof parsed.alphaUser === "number" && Number.isFinite(parsed.alphaUser)) {
      fresh.alphaUser = parsed.alphaUser;
    }
    if (Array.isArray(parsed.wCorrect)) fresh.wCorrect.set(parsed.wCorrect.slice(0, 5));
    if (Array.isArray(parsed.wAttempt)) fresh.wAttempt.set(parsed.wAttempt.slice(0, 5));
    if (Array.isArray(parsed.zCorrect)) fresh.zCorrect.set(parsed.zCorrect.slice(0, 5));
    if (Array.isArray(parsed.nCorrect)) fresh.nCorrect.set(parsed.nCorrect.slice(0, 5));
    if (Array.isArray(parsed.zAttempt)) fresh.zAttempt.set(parsed.zAttempt.slice(0, 5));
    if (Array.isArray(parsed.nAttempt)) fresh.nAttempt.set(parsed.nAttempt.slice(0, 5));
  } catch {
    // Legacy zero-padded buffer: start from clean weights and overwrite on next save
  }
  return fresh;
}

function serializeDas3hWeights(u: Das3hUserWeights): Buffer {
  return Buffer.from(
    JSON.stringify({
      alphaUser: u.alphaUser,
      wCorrect: Array.from(u.wCorrect),
      wAttempt: Array.from(u.wAttempt),
      zCorrect: Array.from(u.zCorrect),
      nCorrect: Array.from(u.nCorrect),
      zAttempt: Array.from(u.zAttempt),
      nAttempt: Array.from(u.nAttempt),
    }),
    "utf8",
  );
}

let cachedSspPolicy: SspMmcPolicyTable | null = null;

function getSspMmcPolicy(): SspMmcPolicyTable {
  if (!cachedSspPolicy) {
    cachedSspPolicy = solveSspMmcPolicy(FSRS6_DEFAULT_WEIGHTS, 28, 4.0, 9.5);
  }
  return cachedSspPolicy;
}

/** Deterministic slot mapping [0..119] for any subskill id */
export function resolveSkillSlotIndex(
  subskillId: string,
  orderedNodeIds: readonly string[],
): number {
  const directIdx = orderedNodeIds.indexOf(subskillId);
  if (directIdx >= 0 && directIdx < NODE_COUNT) return directIdx;
  let hash = 0;
  for (let i = 0; i < subskillId.length; i++) {
    hash = (hash * 31 + subskillId.charCodeAt(i)) >>> 0;
  }
  return hash % NODE_COUNT;
}

export interface EngineV3SyncResult {
  synced: boolean;
  stateVersion: number;
  recommendedRetention: number;
  optimalIntervalDays: number;
  das3hPredictedProb: number;
  firePropagatedCount: number;
}

export async function syncAttemptToEngineV3(
  orm: DrizzleDb,
  params: {
    userId: string;
    attempt: AttemptEvent;
    orderedNodeIds: readonly string[];
    prerequisitesByNode: ReadonlyMap<string, readonly string[]>;
  },
): Promise<EngineV3SyncResult> {
  const { userId, attempt, orderedNodeIds, prerequisitesByNode } = params;
  const nowMs = attempt.occurred_at;
  const epochMin = Math.floor(nowMs / 60_000);

  const [existing] = await orm
    .select()
    .from(userEngineStateV3)
    .where(eq(userEngineStateV3.userId, userId))
    .limit(1);

  let nodes: CompactNodeState[];
  if (existing?.skillBlob3840b && existing.skillBlob3840b.byteLength >= PACKED_BLOB_BYTES) {
    nodes = unpackSkillStates(new Uint8Array(existing.skillBlob3840b));
  } else {
    nodes = Array.from({ length: NODE_COUNT }, () => createDefaultCompactNode());
  }

  const fluency = computeFluencyMultiplier(
    attempt.solved,
    attempt.elapsed_minutes * 60,
    Math.max(60, attempt.par_minutes * 40),
    Math.max(120, attempt.par_minutes * 60),
    attempt.hints_used,
  );

  const grade: Fsrs6Rating = !attempt.solved
    ? 1
    : attempt.hints_used >= 2
      ? 2
      : fluency >= 1.05
        ? 4
        : 3;

  const policy = getSspMmcPolicy();
  // BUG-11: Hydrate persisted online DAS3H weights instead of recreating & discarding per attempt
  const das3h = deserializeDas3hWeights(existing?.mlWeightsBlob);
  let lastRetention = 0.9;
  let lastIntervalDays = 1;
  let lastDas3hProb = 0.5;
  let totalFirePropagated = 0;

  // Build FireNodeState map for prerequisite propagation on solved attempts
  const fireStates: Record<string, FireNodeState> = {};
  const edgesByChild = new Map<string, EncompassingEdge[]>();
  for (const nodeId of orderedNodeIds) {
    const slot = resolveSkillSlotIndex(nodeId, orderedNodeIds);
    const st = nodes[slot]!;
    fireStates[nodeId] = {
      s: Math.max(0.1, st.fsrsS),
      d: Math.max(1, Math.min(10, st.fsrsD)),
      pMastery: st.pMastery,
      lastMs: st.lastEpochMin * 60_000,
    };
    const prereqs = prerequisitesByNode.get(nodeId) ?? [];
    if (prereqs.length > 0) {
      edgesByChild.set(
        nodeId,
        prereqs.map((parentId) => ({ childId: nodeId, parentId, weight: 0.45 })),
      );
    }
  }

  for (const subId of attempt.subskills) {
    const slot = resolveSkillSlotIndex(subId, orderedNodeIds);
    const cur = nodes[slot]!;
    const elapsedDays =
      cur.lastEpochMin > 0 ? Math.max(0, (epochMin - cur.lastEpochMin) / 1440) : 0;
    const rNow =
      cur.reps > 0 ? fsrs6Retrievability(elapsedDays, cur.fsrsS, FSRS6_DEFAULT_WEIGHTS) : 0.85;

    const nextS =
      cur.reps === 0
        ? fsrs6InitStability(grade, FSRS6_DEFAULT_WEIGHTS)
        : attempt.solved
          ? fsrs6NextRecallStability(cur.fsrsD, cur.fsrsS, rNow, grade, FSRS6_DEFAULT_WEIGHTS)
          : fsrs6NextForgetStability(cur.fsrsD, cur.fsrsS, rNow, FSRS6_DEFAULT_WEIGHTS);
    const nextD =
      cur.reps === 0
        ? fsrs6InitDifficulty(grade, FSRS6_DEFAULT_WEIGHTS)
        : fsrs6NextDifficulty(cur.fsrsD, grade, FSRS6_DEFAULT_WEIGHTS);

    lastRetention = lookupSspMmcRetention(policy, nextD, nextS);
    lastIntervalDays = fsrs6OptimalInterval(nextS, lastRetention, FSRS6_DEFAULT_WEIGHTS);

    // Online DAS3H knowledge tracing update
    const winCorrect = [attempt.solved ? 1 : 0, cur.reps, cur.reps, cur.reps, cur.reps];
    const winAttempt = [
      1,
      cur.reps + cur.lapses,
      cur.reps + cur.lapses,
      cur.reps + cur.lapses,
      cur.reps + cur.lapses,
    ];
    lastDas3hProb = predictDas3h(
      das3h,
      (attempt.difficulty_elo - 1400) / 400,
      (cur.elo - 1400) / 400,
      winCorrect,
      winAttempt,
    );
    updateDas3hFtrl(das3h, lastDas3hProb, attempt.solved ? 1 : 0, winCorrect, winAttempt);

    // State fusion: BKT-F + Glicko-2
    const jolSurprise = !attempt.solved && (attempt.confidence ?? 0) >= 4 ? 2.0 : 1.0;
    const bktMastery = updateBktWithForgetting(
      cur.pMastery,
      rNow,
      attempt.solved,
      fluency,
      attempt.is_mcq,
      jolSurprise,
    );
    const fusedMastery = Math.max(0.02, Math.min(0.995, 0.75 * bktMastery + 0.25 * lastDas3hProb));
    const glicko = updateGlicko2(
      cur.elo,
      cur.rd,
      cur.vol,
      attempt.difficulty_elo,
      attempt.solved ? Math.min(1, 0.55 + 0.45 * fluency) : 0,
    );

    nodes[slot] = {
      elo: glicko.elo,
      rd: glicko.rd,
      pMastery: fusedMastery,
      fsrsS: nextS,
      fsrsD: nextD,
      lastEpochMin: epochMin,
      reps: Math.min(255, cur.reps + (attempt.solved ? 1 : 0)),
      lapses: Math.min(255, cur.lapses + (attempt.solved ? 0 : 1)),
      vol: glicko.vol,
      archetypeMask: cur.archetypeMask,
      flags: fusedMastery >= 0.8 ? cur.flags | 1 : cur.flags,
    };

    if (attempt.solved && fluency > 0.35) {
      const credits = propagateFireCredit(
        subId,
        fluency,
        edgesByChild,
        fireStates,
        nowMs,
        FSRS6_DEFAULT_WEIGHTS,
      );
      totalFirePropagated += credits.length;
      for (const c of credits) {
        const pSlot = resolveSkillSlotIndex(c.targetId, orderedNodeIds);
        const pNode = nodes[pSlot]!;
        nodes[pSlot] = {
          ...pNode,
          fsrsS: c.newStability,
          pMastery: c.newMastery,
          lastEpochMin: epochMin,
        };
      }
    }
  }

  const activeSlots = Math.min(NODE_COUNT, Math.max(1, orderedNodeIds.length));
  let masterySum = 0;
  let confirmedCount = 0;
  for (let i = 0; i < activeSlots; i++) {
    const n = nodes[i]!;
    masterySum += n.pMastery;
    if (n.pMastery >= 0.8) confirmedCount++;
  }
  const overallMasteryBp = Math.round((masterySum / activeSlots) * 10000);
  const packed = Buffer.from(packSkillStates(nodes));
  const nextVersion = (existing?.stateVersion ?? 0) + 1;

  const persistedMlWeights = serializeDas3hWeights(das3h);

  await orm
    .insert(userEngineStateV3)
    .values({
      userId,
      stateVersion: nextVersion,
      skillBlob3840b: packed,
      mlWeightsBlob: persistedMlWeights,
      confirmedCount,
      overallMasteryBp,
      todayPlanCompact: (existing?.todayPlanCompact as Record<string, unknown> | undefined) ?? {},
      recentFailuresTop8:
        (existing?.recentFailuresTop8 as Record<string, unknown> | undefined) ?? {},
      updatedAt: nowMs,
    })
    .onConflictDoUpdate({
      target: userEngineStateV3.userId,
      set: {
        stateVersion: sql`${userEngineStateV3.stateVersion} + 1`,
        skillBlob3840b: packed,
        mlWeightsBlob: persistedMlWeights,
        confirmedCount,
        overallMasteryBp,
        updatedAt: nowMs,
      },
    });

  const primarySkillIdx =
    attempt.subskills[0] !== undefined
      ? resolveSkillSlotIndex(attempt.subskills[0], orderedNodeIds)
      : 0;
  let itemHash = 0;
  for (let i = 0; i < attempt.item_id.length; i++) {
    itemHash = (itemHash * 31 + attempt.item_id.charCodeAt(i)) | 0;
  }
  const outcomeFlags =
    (attempt.solved ? 1 : 0) |
    (attempt.timed ? 2 : 0) |
    (attempt.is_mcq ? 4 : 0) |
    ((Math.min(7, attempt.hints_used) & 7) << 3);

  await orm
    .insert(attemptLedgerV3)
    .values({
      userId,
      clientEventId: attempt.event_id,
      nodeSlot: primarySkillIdx,
      itemHash,
      outcomeFlags,
      elapsedSec: Math.max(0, Math.min(32767, Math.round(attempt.elapsed_minutes * 60))),
      prePredBp: Math.max(0, Math.min(10000, Math.round(lastDas3hProb * 10000))),
      occurredAt: nowMs,
    })
    .onConflictDoNothing({ target: [attemptLedgerV3.userId, attemptLedgerV3.clientEventId] });

  return {
    synced: true,
    stateVersion: nextVersion,
    recommendedRetention: lastRetention,
    optimalIntervalDays: lastIntervalDays,
    das3hPredictedProb: lastDas3hProb,
    firePropagatedCount: totalFirePropagated,
  };
}
