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
  simulation: SimulationResult;
  sensitivity: SensitivityItem[];
}

export class RunSimulationQuery {
  private readonly cache = new Map<string, CachedSimulationEntry>();

  constructor(
    private readonly uow: UnitOfWork,
    private readonly catalog: ContentCatalogPort,
  ) {}

  async execute(userId: string, loopProfileId?: string): Promise<ProfileAndSimulationView> {
    return this.uow.withTransaction(async (repos) => {
      const [userNodes, userEdges] = await Promise.all([
        repos.userContent.listNodes(userId),
        repos.userContent.listEdges(userId),
      ]);
      const dag = this.catalog.buildEffectiveDag(userNodes, userEdges);
      const { profile, state } = await loadUserEngineStateTx(userId, repos, dag);

      const resolvedProfileId = loopProfileId ?? profile.loop_profile_id;
      const loopProfile =
        this.catalog.loopProfiles[resolvedProfileId] ??
        this.catalog.loopProfiles["standard-swe-loop"];
      if (!loopProfile) {
        throw new Error(`No loop profile available for "${resolvedProfileId}".`);
      }

      const cognitiveProfile = computeCognitiveProfile(state.attempts, profile.timezone);
      const cacheKey = `${userId}:${state.state_version}:${loopProfile.id}`;
      const hit = this.cache.get(cacheKey);

      let simulation: SimulationResult;
      let sensitivity: SensitivityItem[];
      let cached = false;

      if (hit) {
        simulation = hit.simulation;
        sensitivity = hit.sensitivity;
        cached = true;
      } else {
        simulation = simulateLoop(state, loopProfile, dag);
        sensitivity = computeSensitivity(state, loopProfile, dag);
        this.cache.set(cacheKey, { simulation, sensitivity });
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
    });
  }
}
