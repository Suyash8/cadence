import fs from "node:fs";
import path from "node:path";
import type {
  AttemptEvent,
  Clock,
  ContentItemMeta,
  EngineConfig,
  LoopProfile,
  SkillDag,
} from "../../src/domain/types";
import { createInitialEngineState } from "../../src/domain/engine/skill-model";

const ROOT = process.cwd();

export function loadSkillDag(): SkillDag {
  return JSON.parse(
    fs.readFileSync(path.join(ROOT, "content", "skill-dag.json"), "utf8"),
  ) as SkillDag;
}

export function loadTrackWeights(trackId: string): Record<string, number> {
  const track = JSON.parse(
    fs.readFileSync(path.join(ROOT, "content", "tracks", `${trackId}.json`), "utf8"),
  ) as { interview_weights: Record<string, number> };
  return track.interview_weights;
}

export function loadLoopProfile(profileId: string): LoopProfile {
  return JSON.parse(
    fs.readFileSync(path.join(ROOT, "content", "loop-profiles", `${profileId}.json`), "utf8"),
  ) as LoopProfile;
}

export const DEFAULT_CONFIG: EngineConfig = {
  track_id: "systems-backend",
  sprint_days: 15,
  sprint_daily_minutes: 120,
  maintenance_daily_minutes: 60,
  timezone: "UTC",
  rollover_hour: 4,
  target_language: "python",
};

export function makeClock(epochMs: number): Clock {
  return { nowMs: () => epochMs };
}

export function makeBaseState(nowMs: number = 1_767_254_400_000) {
  const dag = loadSkillDag();
  return { dag, state: createInitialEngineState(dag, DEFAULT_CONFIG, makeClock(nowMs)) };
}

export function makeAttempt(overrides: Partial<AttemptEvent> = {}): AttemptEvent {
  return {
    event_id: "evt-1",
    item_id: "item-1",
    subskills: ["ah.frequency_maps"],
    archetype: "hash_lookup",
    difficulty_elo: 1300,
    par_minutes: 20,
    tier: "T1",
    solved: true,
    hints_used: 0,
    elapsed_minutes: 14,
    timed: true,
    is_mcq: false,
    response_time_ms: null,
    median_response_time_ms: null,
    confidence: 3,
    failure_tags: [],
    pattern_correct: true,
    tactic_arm: null,
    session_id: null,
    session_elapsed_minutes: null,
    is_probe_attempt: false,
    occurred_at: 1_767_254_400_000,
    ...overrides,
  };
}

export function makeItemsForDag(dag: SkillDag): ContentItemMeta[] {
  const items: ContentItemMeta[] = [];
  for (const node of dag.nodes) {
    items.push({
      id: `${node.id}-easy-1`,
      domain: node.domain,
      subskills: [node.id],
      archetype: "arch_a",
      difficulty_elo: 1200,
      par_minutes: 15,
      tags: ["implementation_bug"],
      tier_availability: ["T1", "T3"],
      title: `${node.name} Easy`,
    });
    items.push({
      id: `${node.id}-med-1`,
      domain: node.domain,
      subskills: [node.id],
      archetype: "arch_b",
      difficulty_elo: 1550,
      par_minutes: 30,
      tags: ["wrong_pattern"],
      tier_availability: ["T1"],
      title: `${node.name} Medium`,
    });
  }
  return items;
}
