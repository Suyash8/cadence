import {
  ENGINE_VERSION,
  validateContentBundle,
  type BundleDiffPreview,
  type BundleValidationResult,
  type Clock,
  type EngineDecision,
} from "@/domain/engine";
import type { ContentCatalogPort, IdGenerator } from "../ports/adapters";
import type { UnitOfWork } from "../ports/repositories";
import {
  applyBundleImportToState,
  loadUserEngineStateTx,
  persistEngineStateToRepos,
} from "../state-helpers";

export type ImportBundleDryRunOutput = BundleValidationResult;

export type ImportBundleCommitOutput =
  | {
      ok: true;
      duplicate: boolean;
      diffPreview: BundleDiffPreview;
      decisions: EngineDecision[];
    }
  | {
      ok: false;
      errors: string[];
    };

export class ImportContentBundleUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly catalog: ContentCatalogPort,
    private readonly allowedUrlHosts: readonly string[],
    private readonly clock: Clock,
    private readonly idGen: IdGenerator,
  ) {}

  async dryRun(userId: string, rawJsonText: string): Promise<ImportBundleDryRunOutput> {
    const nowMs = this.clock.nowMs();
    return this.uow.withTransaction(async (repos) => {
      const [userNodes, userEdges, userItems, userCards, flaggedRows, bridgeRequests, snapshot] =
        await Promise.all([
          repos.userContent.listNodes(userId),
          repos.userContent.listEdges(userId),
          repos.userContent.listItems(userId),
          repos.userContent.listCards(userId),
          repos.userContent.listFlaggedItems(userId),
          repos.bridge.listRequests(userId),
          repos.snapshot.getSnapshot(userId),
        ]);
      const effectiveDag = this.catalog.buildEffectiveDag([], []);
      const existingUserNodeIds = userNodes.map((n) => n.nodeId);
      const existingUserEdges = [
        ...userEdges.map((e) => ({
          from_prereq_id: e.fromPrereqId,
          to_node_id: e.toNodeId,
        })),
        ...userNodes.flatMap((n) =>
          n.prerequisites.map((p) => ({
            from_prereq_id: p,
            to_node_id: n.nodeId,
          })),
        ),
      ];
      const existingItemIds = [
        ...this.catalog
          .buildEffectiveItems(
            userItems,
            flaggedRows.map((f) => f.itemId),
          )
          .map((it) => it.id),
        ...flaggedRows.map((f) => f.itemId),
      ];

      return validateContentBundle(rawJsonText, {
        dag: effectiveDag,
        existingItemIds,
        existingCardIds: [
          ...this.catalog.coreCsCards.map((c) => c.id),
          ...userCards.map((c) => c.cardId),
        ],
        existingPlanHintIds: (snapshot?.planHints ?? []).map((h) => h.id),
        existingUserNodeIds,
        existingUserEdges,
        openRequests: bridgeRequests,
        allowedUrlHosts: this.allowedUrlHosts,
        clock: { nowMs: () => nowMs },
      });
    });
  }

  async commit(
    userId: string,
    rawJsonText: string,
    clientEventId: string,
  ): Promise<ImportBundleCommitOutput> {
    const nowMs = this.clock.nowMs();

    return this.uow.withTransaction(
      async (repos) => {
        const existingEvent = await repos.telemetry.getEventByClientId(userId, clientEventId);
        if (existingEvent) {
          const p = existingEvent.payloadJson as { diff_preview?: BundleDiffPreview };
          return {
            ok: true,
            duplicate: true,
            diffPreview: p.diff_preview ?? {
              added_nodes: [],
              added_edges: [],
              added_items: [],
              added_cards: [],
              added_plan_hints: [],
            },
            decisions: [],
          };
        }

        const [userNodes, userEdges, userItems, userCards, flaggedRows, bridgeRequests, snapshot] =
          await Promise.all([
            repos.userContent.listNodes(userId),
            repos.userContent.listEdges(userId),
            repos.userContent.listItems(userId),
            repos.userContent.listCards(userId),
            repos.userContent.listFlaggedItems(userId),
            repos.bridge.listRequests(userId),
            repos.snapshot.getSnapshot(userId),
          ]);

        const globalDag = this.catalog.dag;
        const effectiveItems = this.catalog.buildEffectiveItems(
          userItems,
          flaggedRows.map((f) => f.itemId),
        );

        const existingUserEdges = [
          ...userEdges.map((e) => ({
            from_prereq_id: e.fromPrereqId,
            to_node_id: e.toNodeId,
          })),
          ...userNodes.flatMap((n) =>
            n.prerequisites.map((p) => ({
              from_prereq_id: p,
              to_node_id: n.nodeId,
            })),
          ),
        ];

        const validation = validateContentBundle(rawJsonText, {
          dag: globalDag,
          existingItemIds: [
            ...effectiveItems.map((it) => it.id),
            ...flaggedRows.map((f) => f.itemId),
          ],
          existingCardIds: [
            ...this.catalog.coreCsCards.map((c) => c.id),
            ...userCards.map((c) => c.cardId),
          ],
          existingPlanHintIds: (snapshot?.planHints ?? []).map((h) => h.id),
          existingUserNodeIds: userNodes.map((n) => n.nodeId),
          existingUserEdges,
          openRequests: bridgeRequests,
          allowedUrlHosts: this.allowedUrlHosts,
          clock: { nowMs: () => nowMs },
        });

        if (!validation.ok) {
          return { ok: false, errors: validation.errors };
        }

        const effectiveDagBefore = this.catalog.buildEffectiveDag(userNodes, userEdges);
        const { state } = await loadUserEngineStateTx(userId, repos, effectiveDagBefore);

        await repos.userContent.importBundle(userId, validation.bundle, nowMs);

        const importRes = applyBundleImportToState(
          state,
          validation.diffPreview.added_nodes,
          validation.diffPreview.added_plan_hints,
          clientEventId,
          { nowMs: () => nowMs },
        );

        const updatedBridgeRequests = importRes.state.bridge_requests.map((r) =>
          r.prompt_id === validation.bundle.prompt_id ? { ...r, status: "imported" as const } : r,
        );
        const nextState = {
          ...importRes.state,
          bridge_requests: updatedBridgeRequests,
        };

        const appendRes = await repos.telemetry.appendEvent(userId, {
          id: this.idGen.nextId(),
          clientEventId,
          eventType: "bundle_import",
          payloadJson: {
            prompt_id: validation.bundle.prompt_id,
            added_nodes: validation.diffPreview.added_nodes,
            added_hints: validation.diffPreview.added_plan_hints,
            nodes: validation.bundle.nodes,
            edges: validation.bundle.edges,
            diff_preview: validation.diffPreview,
          },
          engineVersion: ENGINE_VERSION,
          occurredAt: nowMs,
          recordedAt: nowMs,
        });

        if (appendRes.duplicate) {
          return {
            ok: true,
            duplicate: true,
            diffPreview: validation.diffPreview,
            decisions: [],
          };
        }

        await persistEngineStateToRepos(
          userId,
          repos,
          state,
          nextState,
          importRes.decisions,
          nowMs,
        );

        return {
          ok: true,
          duplicate: false,
          diffPreview: validation.diffPreview,
          decisions: importRes.decisions,
        };
      },
      { lockUserId: userId },
    );
  }
}
