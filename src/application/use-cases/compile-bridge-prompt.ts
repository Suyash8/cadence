import {
  MS_PER_DAY,
  compileBridgePrompt,
  detectInventoryGaps,
  evaluateBridgeTriggers,
  type BridgeRequest,
  type BridgeTriggerType,
  type Clock,
  type DetectedBridgeGap,
} from "@/domain/engine";
import type { ContentCatalogPort, IdGenerator } from "../ports/adapters";
import type { UnitOfWork } from "../ports/repositories";
import { loadUserEngineStateTx } from "../state-helpers";

export interface CompileBridgePromptInput {
  userId: string;
  trigger?: BridgeTriggerType;
  scope?: string;
  topicQuery?: string;
}

export interface CompileBridgePromptOutput {
  request: BridgeRequest;
  prompt: string;
  estimated_tokens: number;
  reusedOpenRequest: boolean;
}

export interface BridgeHubOverview {
  requests: BridgeRequest[];
  detectedGaps: DetectedBridgeGap[];
  inventoryHealth: ReturnType<typeof detectInventoryGaps>;
  flaggedItems: Array<{ itemId: string; reason: string; createdAt: number }>;
}

export class CompileBridgePromptUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly catalog: ContentCatalogPort,
    private readonly clock: Clock,
    private readonly idGen: IdGenerator,
  ) {}

  async getOverview(userId: string): Promise<BridgeHubOverview> {
    const nowMs = this.clock.nowMs();
    return this.uow.withTransaction(async (repos) => {
      const [userNodes, userEdges, userItems, flaggedRows, requests] = await Promise.all([
        repos.userContent.listNodes(userId),
        repos.userContent.listEdges(userId),
        repos.userContent.listItems(userId),
        repos.userContent.listFlaggedItems(userId),
        repos.bridge.listRequests(userId),
      ]);
      const dag = this.catalog.buildEffectiveDag(userNodes, userEdges);
      const effectiveItems = this.catalog.buildEffectiveItems(
        userItems,
        flaggedRows.map((f) => f.itemId),
      );
      const { state } = await loadUserEngineStateTx(userId, repos, dag);

      const scheduledSubskills = Object.values(state.plan_days)
        .filter((p) => !p.closed)
        .flatMap((p) => p.items.flatMap((i) => i.subskills));
      const subskillsToInspect =
        scheduledSubskills.length > 0 ? scheduledSubskills : dag.nodes.map((n) => n.id);

      const inventoryHealth = detectInventoryGaps(
        subskillsToInspect,
        effectiveItems,
        state.seen_item_ids,
        { nowMs: () => nowMs },
      );

      const detectedGaps = evaluateBridgeTriggers(
        state,
        dag,
        {
          scheduledSubskillsNext7Days: subskillsToInspect,
          items: effectiveItems,
        },
        { nowMs: () => nowMs },
      );

      return {
        requests,
        detectedGaps,
        inventoryHealth,
        flaggedItems: flaggedRows,
      };
    });
  }

  async compile(input: CompileBridgePromptInput): Promise<CompileBridgePromptOutput> {
    const nowMs = this.clock.nowMs();

    return this.uow.withTransaction(
      async (repos) => {
        const [userNodes, userEdges, userItems, flaggedRows] = await Promise.all([
          repos.userContent.listNodes(input.userId),
          repos.userContent.listEdges(input.userId),
          repos.userContent.listItems(input.userId),
          repos.userContent.listFlaggedItems(input.userId),
        ]);
        const dag = this.catalog.buildEffectiveDag(userNodes, userEdges);
        const effectiveItems = this.catalog.buildEffectiveItems(
          userItems,
          flaggedRows.map((f) => f.itemId),
        );
        const { state } = await loadUserEngineStateTx(input.userId, repos, dag);

        const scheduledSubskills = Object.values(state.plan_days)
          .filter((p) => !p.closed)
          .flatMap((p) => p.items.flatMap((i) => i.subskills));

        const detectedGaps = evaluateBridgeTriggers(
          state,
          dag,
          {
            scheduledSubskillsNext7Days: scheduledSubskills,
            items: effectiveItems,
            topicQuery: input.topicQuery ?? null,
          },
          { nowMs: () => nowMs },
        );

        let chosenGap: DetectedBridgeGap | undefined = input.trigger
          ? detectedGaps.find(
              (g) => g.trigger === input.trigger && (!input.scope || g.scope === input.scope),
            )
          : input.topicQuery && input.topicQuery.trim()
            ? detectedGaps.find((g) => g.trigger === "UNCOVERED_TOPIC")
            : detectedGaps[0];

        if (!chosenGap && input.topicQuery && input.topicQuery.trim()) {
          chosenGap = {
            trigger: "UNCOVERED_TOPIC",
            scope: input.topicQuery.trim().toLowerCase(),
            reason: `Requested targeted practice pack for "${input.topicQuery.trim()}".`,
          };
        }

        if (!chosenGap) {
          chosenGap = {
            trigger: input.trigger ?? "LOW_INVENTORY",
            scope: input.scope ?? "general",
            reason: "Requested fresh practice material for upcoming blocks.",
          };
        }

        // Check dismissed 7-day cooldown
        const dismissedRecent = state.bridge_requests.find(
          (r) =>
            r.trigger === chosenGap.trigger &&
            r.scope === chosenGap.scope &&
            r.status === "dismissed" &&
            r.dismissed_at !== null &&
            nowMs - r.dismissed_at < 7 * MS_PER_DAY,
        );
        if (dismissedRecent && !input.topicQuery) {
          throw new Error(
            `Bridge request (${chosenGap.trigger}, ${chosenGap.scope}) is in 7-day dismissal cooldown.`,
          );
        }

        // Reuse open unexpired request if present for (trigger, scope)
        let request = state.bridge_requests.find(
          (r) =>
            r.trigger === chosenGap.trigger &&
            r.scope === chosenGap.scope &&
            r.status === "open" &&
            r.expires_at > nowMs,
        );
        let reusedOpenRequest = true;

        if (!request) {
          reusedOpenRequest = false;
          request = {
            prompt_id: this.idGen.nextId(),
            trigger: chosenGap.trigger,
            scope: chosenGap.scope,
            status: "open",
            created_at: nowMs,
            expires_at: nowMs + 7 * MS_PER_DAY,
            dismissed_at: null,
          };
          await repos.bridge.upsertRequest(input.userId, request);
        }

        const compiled = compileBridgePrompt(state, dag, chosenGap, request.prompt_id, {
          nowMs: () => nowMs,
        });

        return {
          request,
          prompt: compiled.prompt,
          estimated_tokens: compiled.estimated_tokens,
          reusedOpenRequest,
        };
      },
      { lockUserId: input.userId },
    );
  }

  async dismissRequest(userId: string, promptId: string): Promise<BridgeRequest | null> {
    const nowMs = this.clock.nowMs();
    return this.uow.withTransaction(async (repos) => {
      const existing = await repos.bridge.getRequest(userId, promptId);
      if (!existing) return null;
      const updated: BridgeRequest = {
        ...existing,
        status: "dismissed",
        dismissed_at: nowMs,
      };
      await repos.bridge.upsertRequest(userId, updated);
      return updated;
    });
  }

  async flagItem(userId: string, itemId: string, reason: string): Promise<void> {
    const nowMs = this.clock.nowMs();
    await this.uow.withTransaction(async (repos) => {
      await repos.userContent.flagItem(userId, itemId, reason, nowMs);
    });
  }
}
