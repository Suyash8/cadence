import fs from "node:fs";
import path from "node:path";
import type { LoopProfile, SkillDag } from "@/domain/engine";
import {
  CodingProbePackSchema,
  CoreCsCardPackSchema,
  DsaProblemPackSchema,
  LoopProfilePackSchema,
  MachineCodingPackSchema,
  McqDiagnosticPackSchema,
  RoleTrackPackSchema,
  SkillDagPackSchema,
  SqlDrillPackSchema,
  type CodingProbeItem,
  type CoreCsCardItem,
  type DsaProblemItem,
  type MachineCodingSpec,
  type McqDiagnosticItem,
  type SqlDrillItem,
} from "./schemas";

export interface RoleTrackPack {
  id: string;
  name: string;
  description: string;
  version: string;
  interview_weights: Record<string, number>;
}

export interface LoadedContentPacks {
  dag: SkillDag;
  tracks: Record<string, RoleTrackPack>;
  loopProfiles: Record<string, LoopProfile>;
  dsaProblems: DsaProblemItem[];
  sqlDrills: SqlDrillItem[];
  coreCsCards: CoreCsCardItem[];
  mcqDiagnostic: McqDiagnosticItem[];
  codingProbes: CodingProbeItem[];
  machineCodingSpecs: MachineCodingSpec[];
}

function readJson(filePath: string): unknown {
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
}

export function loadAllContentPacks(rootDir: string = process.cwd()): LoadedContentPacks {
  const contentDir = path.join(rootDir, "content");

  const dag = SkillDagPackSchema.parse(readJson(path.join(contentDir, "skill-dag.json")));

  const tracks: Record<string, RoleTrackPack> = {};
  const tracksDir = path.join(contentDir, "tracks");
  for (const file of fs
    .readdirSync(tracksDir)
    .filter((f) => f.endsWith(".json"))
    .sort()) {
    const parsed = RoleTrackPackSchema.parse(readJson(path.join(tracksDir, file)));
    tracks[parsed.id] = parsed;
  }

  const loopProfiles: Record<string, LoopProfile> = {};
  const profilesDir = path.join(contentDir, "loop-profiles");
  for (const file of fs
    .readdirSync(profilesDir)
    .filter((f) => f.endsWith(".json"))
    .sort()) {
    const raw = LoopProfilePackSchema.parse(readJson(path.join(profilesDir, file)));
    loopProfiles[raw.id] = {
      ...raw,
      rounds: raw.rounds.map((r) => ({
        ...r,
        sections: r.sections.map((s) =>
          s.subskill_ids !== undefined
            ? {
                domain: s.domain,
                subskill_ids: s.subskill_ids,
                item_count: s.item_count,
                difficulty_range: s.difficulty_range,
                time_budget_minutes: s.time_budget_minutes,
              }
            : {
                domain: s.domain,
                item_count: s.item_count,
                difficulty_range: s.difficulty_range,
                time_budget_minutes: s.time_budget_minutes,
              },
        ),
      })),
    };
  }

  const packsDir = path.join(contentDir, "packs");
  const dsaProblems = DsaProblemPackSchema.parse(
    readJson(path.join(packsDir, "dsa-problems.json")),
  ).items;
  const sqlDrills = SqlDrillPackSchema.parse(
    readJson(path.join(packsDir, "sql-drills.json")),
  ).drills;
  const coreCsCards = CoreCsCardPackSchema.parse(
    readJson(path.join(packsDir, "core-cs-cards.json")),
  ).cards;
  const mcqDiagnostic = McqDiagnosticPackSchema.parse(
    readJson(path.join(packsDir, "mcq-diagnostic.json")),
  ).items;
  const codingProbes = CodingProbePackSchema.parse(
    readJson(path.join(packsDir, "coding-probes.json")),
  ).probes;
  const machineCodingSpecs = MachineCodingPackSchema.parse(
    readJson(path.join(packsDir, "machine-coding.json")),
  ).specs;

  return {
    dag,
    tracks,
    loopProfiles,
    dsaProblems,
    sqlDrills,
    coreCsCards,
    mcqDiagnostic,
    codingProbes,
    machineCodingSpecs,
  };
}
