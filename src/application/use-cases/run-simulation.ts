import {
  computeCognitiveProfile,
  computeSensitivity,
  simulateLoop,
  type CognitiveProfile,
  type EngineDecision,
  type SensitivityItem,
  type SimulationResult,
  type SubSkillState,
} from "@/domain/engine";
import type { ContentCatalogPort } from "../ports/adapters";
import type { UnitOfWork, UserProfileRecord } from "../ports/repositories";
import { loadUserEngineStateTx } from "../state-helpers";

export interface ProfileAndSimulationView {
  profile: UserProfileRecord;
  skills: SubSkillState[];
  cognitiveProfile: CognitiveProfile;
  simulation: SimulationResult;
  sensitivity: SensitivityItem[];
  decisions: EngineDecision[];
  cached: boolean;
}

interface CachedSimulationEntry {
  version: number;
  simulation: SimulationResult;
  sensitivity: SensitivityItem[];
}

const MAX_SIMULATION_CACHE_ENTRIES = 200;

export class RunSimulationQuery {
  private readonly cache = new Map<string, CachedSimulationEntry>();

  constructor(
    private readonly uow: UnitOfWork,
    private readonly catalog: ContentCatalogPort,
  ) {}

  async execute(userId: string, loopProfileId?: string): Promise<ProfileAndSimulationView> {
    // Keep DB read transaction short; release it BEFORE running CPU-heavy Monte Carlo.
    const { dag, profile, state } = await this.uow.withTransaction(async (repos) => {
      const [userNodes, userEdges] = await Promise.all([
        repos.userContent.listNodes(userId),
        repos.userContent.listEdges(userId),
      ]);
      const builtDag = this.catalog.buildEffectiveDag(userNodes, userEdges);
      const loaded = await loadUserEngineStateTx(userId, repos, builtDag);
      return { dag: builtDag, profile: loaded.profile, state: loaded.state };
    });

    const resolvedProfileId = loopProfileId ?? profile.loop_profile_id;
    const loopProfile =
      this.catalog.loopProfiles[resolvedProfileId] ??
      this.catalog.loopProfiles["standard-swe-loop"];
    if (!loopProfile) {
      throw new Error(`No loop profile available for "${resolvedProfileId}".`);
    }

    const cognitiveProfile = computeCognitiveProfile(state.attempts, profile.timezone);
    const cacheKey = `${userId}:${loopProfile.id}`;
    const hit = this.cache.get(cacheKey);

    let simulation: SimulationResult;
    let sensitivity: SensitivityItem[];
    let cached = false;

    if (hit && hit.version === state.state_version) {
      simulation = hit.simulation;
      sensitivity = hit.sensitivity;
      cached = true;
      // Refresh LRU insertion order
      this.cache.delete(cacheKey);
      this.cache.set(cacheKey, hit);
    } else {
      simulation = simulateLoop(state, loopProfile, dag);
      sensitivity = computeSensitivity(state, loopProfile, dag);
      if (this.cache.has(cacheKey)) {
        this.cache.delete(cacheKey);
      } else if (this.cache.size >= MAX_SIMULATION_CACHE_ENTRIES) {
        const oldestKey = this.cache.keys().next().value;
        if (oldestKey !== undefined) {
          this.cache.delete(oldestKey);
        }
      }
      this.cache.set(cacheKey, {
        version: state.state_version,
        simulation,
        sensitivity,
      });
    }

    return {
      profile,
      skills: Object.values(state.skills).sort((a, b) => a.id.localeCompare(b.id)),
      cognitiveProfile,
      simulation,
      sensitivity,
      decisions: [...state.decisions].reverse(),
      cached,
    };
  }
}
