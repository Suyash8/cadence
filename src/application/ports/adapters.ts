import type { ContentItemMeta, Domain, EngineConfig, LoopProfile, SkillDag } from "@/domain/engine";
import type {
  UserContentEdgeRecord,
  UserContentItemRecord,
  UserContentNodeRecord,
} from "./repositories";

export interface PlatformAcSubmission {
  id: string;
  title: string;
  titleSlug: string;
  timestampSec: number;
}

export type PlatformSyncResult =
  | {
      ok: true;
      username: string;
      submissions: PlatformAcSubmission[];
    }
  | {
      ok: false;
      unavailable: true;
      reason: string;
    };

export interface PlatformSyncAdapter {
  readonly platform: "leetcode";
  fetchRecentAccepted(username: string, limit?: number): Promise<PlatformSyncResult>;
}

export interface CodeTestCaseInput {
  name: string;
  input_json: string;
  expected_stdout: string;
}

export interface CodeTestCaseResult {
  name: string;
  passed: boolean;
  actual_stdout: string;
  expected_stdout: string;
  stderr: string | null;
  status_description: string;
}

export interface CodeExecutionRequest {
  language: EngineConfig["target_language"];
  source_code: string;
  test_cases: readonly CodeTestCaseInput[];
}

export type CodeExecutionResult =
  | {
      mode: "sandbox";
      execution_verified: true;
      all_passed: boolean;
      results: CodeTestCaseResult[];
    }
  | {
      mode: "manual";
      execution_verified: false;
      reason: string;
    };

export interface CodeExecutionAdapter {
  readonly mode: "sandbox" | "manual";
  execute(request: CodeExecutionRequest): Promise<CodeExecutionResult>;
}

export interface DiagnosticMcqRecord {
  id: string;
  domain: Domain;
  subskill_id: string;
  question: string;
  options: [string, string, string, string];
  correct_index: 0 | 1 | 2 | 3;
  rationale: string;
  irt: {
    a: number;
    b: number;
    c: number;
  };
  median_response_time_ms: number;
  verified_at: string | null;
  source: string;
}

export interface CodingProbeRecord {
  id: string;
  probe_group: "arrays_hashing" | "sliding_window_binary_search" | "recursion_graph_basics";
  subskills: string[];
  archetype: string;
  difficulty_elo: number;
  par_minutes: number;
  title: string;
  prompt: string;
  starter_templates: Record<EngineConfig["target_language"], string>;
  reference_solution_python: string;
  test_cases: CodeTestCaseInput[];
  verified_at: string | null;
  source: string;
}

export interface DsaProblemRecord {
  id: string;
  platform: "leetcode" | "cadence";
  slug: string;
  url: string;
  title: string;
  subskills: string[];
  archetype: string;
  difficulty_elo: number;
  par_minutes: number;
  tags: string[];
  testcases_ref: string | null;
  verified_at: string | null;
  source: string;
  // In-app problem content; absent for items that only link out.
  statement_md?: string | undefined;
  hints?: string[] | undefined;
  starter_code?: Record<string, string> | undefined;
  judge_spec?: { entry_fn: string; comparator: string } | undefined;
  test_cases?:
    | Array<{
        name: string;
        args?: unknown[] | undefined;
        input?: string | undefined;
        expected?: unknown;
        visibility: "public" | "hidden";
      }>
    | undefined;
}

export interface SqlDrillRecord {
  id: string;
  subskills: string[];
  archetype: string;
  difficulty_elo: number;
  par_minutes: number;
  title: string;
  prompt: string;
  schema_sql: string;
  seed_sql: string;
  reference_query: string;
  expected_columns?: string[] | undefined;
  expected_rows: Record<string, unknown>[];
  order_sensitive: boolean;
  tags: string[];
  verified_at: string | null;
  source: string;
}

export interface CoreCsCardRecord {
  id: string;
  subskill_id: string;
  language: "any" | EngineConfig["target_language"];
  difficulty_elo: number;
  prompt: string;
  answer: string;
  key_points: string[];
  tags: string[];
  verified_at: string | null;
  source: string;
}

export interface MachineCodingRecord {
  id: string;
  title: string;
  excluded_from_mastery: true;
  summary: string;
  functional_requirements: string[];
  non_functional_requirements: string[];
  design_checklist: string[];
  edge_cases: string[];
  verified_at: string | null;
  source: string;
}

export interface RoleTrackRecord {
  id: string;
  name: string;
  description: string;
  version: string;
  interview_weights: Record<string, number>;
}

export interface ContentCatalogPort {
  readonly dag: SkillDag;
  readonly tracks: Record<string, RoleTrackRecord>;
  readonly loopProfiles: Record<string, LoopProfile>;
  readonly dsaProblems: readonly DsaProblemRecord[];
  readonly sqlDrills: readonly SqlDrillRecord[];
  readonly coreCsCards: readonly CoreCsCardRecord[];
  readonly mcqDiagnostic: readonly DiagnosticMcqRecord[];
  readonly codingProbes: readonly CodingProbeRecord[];
  readonly machineCodingSpecs: readonly MachineCodingRecord[];
  getTrackWeights(trackId: string): Record<string, number>;
  buildEffectiveDag(
    userNodes: readonly UserContentNodeRecord[],
    userEdges: readonly UserContentEdgeRecord[],
  ): SkillDag;
  buildEffectiveItems(
    userItems: readonly UserContentItemRecord[],
    flaggedIds: readonly string[],
  ): ContentItemMeta[];
}

export interface IdGenerator {
  nextId(): string;
}
