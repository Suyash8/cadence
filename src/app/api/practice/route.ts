import {
  computeCardRetrievability,
  rankRecallDueItems,
  type Domain,
  type FsrsCardPhase,
} from "@/domain/engine";
import { loadUserEngineStateTx } from "@/application";
import { authedJsonResponse, requireAuth } from "../_lib/http";
import { resolveAppContext } from "../_lib/runtime";

interface ItemMetadata {
  title: string;
  domain: Domain;
  url: string | null;
  verified_at: string | null;
  difficulty_elo: number;
  par_minutes: number;
}

export interface PracticeMistakeItem {
  event_id: string;
  item_id: string;
  item_title: string;
  domain: Domain;
  url: string | null;
  subskills: string[];
  archetype: string;
  difficulty_elo: number;
  par_minutes: number;
  tier: string;
  solved: boolean;
  hints_used: number;
  elapsed_minutes: number;
  timed: boolean;
  failure_tags: string[];
  pattern_correct: boolean | null;
  occurred_at: number;
}

export interface PracticeCardEntry {
  item_id: string;
  item_title: string;
  domain: Domain;
  subskills: string[];
  url: string | null;
  verified_at: string | null;
  difficulty_elo: number;
  par_minutes: number;
  reps: number;
  lapses: number;
  stability: number;
  difficulty: number;
  state: FsrsCardPhase;
  last_review_ms: number | null;
  due_ms: number;
  retrievability: number;
  urgency: number;
}

export async function GET(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  const nowMs = ctx.clock.nowMs();
  const url = new URL(req.url);
  const rawLimit = Number(url.searchParams.get("limit") ?? "100");
  const itemLimit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(250, Math.floor(rawLimit)))
    : 100;

  return ctx.uow.withTransaction(async (repos) => {
    const [userNodes, userEdges, userItems, userCards, flaggedRows] = await Promise.all([
      repos.userContent.listNodes(auth.session.userId),
      repos.userContent.listEdges(auth.session.userId),
      repos.userContent.listItems(auth.session.userId),
      repos.userContent.listCards(auth.session.userId),
      repos.userContent.listFlaggedItems(auth.session.userId),
    ]);

    const flaggedIds = new Set(flaggedRows.map((f) => f.itemId));
    const dag = ctx.catalog.buildEffectiveDag(userNodes, userEdges);
    const { profile, state } = await loadUserEngineStateTx(auth.session.userId, repos, dag);
    const effectiveItems = ctx.catalog.buildEffectiveItems(userItems, [...flaggedIds]);

    const nodeDomainMap = new Map<string, Domain>();
    for (const node of dag.nodes) {
      nodeDomainMap.set(node.id, node.domain);
    }

    // Id-indexed lookups instead of a metadata object per catalog item: at 240 DSA + 78 SQL +
    // 460 Core CS the old map allocated ~780 objects per request, most never read. A lookup is
    // only materialised for an item that actually appears in one of the returned lists.
    const itemById = new Map(effectiveItems.map((item) => [item.id, item]));
    const dsaById = new Map(ctx.catalog.dsaProblems.map((p) => [p.id, p]));
    const sqlById = new Map(ctx.catalog.sqlDrills.map((d) => [d.id, d]));
    const coreById = new Map(ctx.catalog.coreCsCards.map((c) => [c.id, c]));
    const userCardById = new Map(userCards.map((c) => [c.cardId, c]));

    function metaFor(itemId: string): ItemMetadata | undefined {
      const item = itemById.get(itemId);
      if (item) {
        return {
          title: item.title,
          domain: item.domain,
          url: item.url ?? null,
          verified_at: null,
          difficulty_elo: item.difficulty_elo,
          par_minutes: item.par_minutes ?? 25,
        };
      }
      const problem = dsaById.get(itemId);
      if (problem && !flaggedIds.has(problem.id)) {
        return {
          title: problem.title,
          domain: "dsa",
          url: problem.url,
          verified_at: problem.verified_at,
          difficulty_elo: problem.difficulty_elo,
          par_minutes: problem.par_minutes,
        };
      }
      const drill = sqlById.get(itemId);
      if (drill && !flaggedIds.has(drill.id)) {
        return {
          title: drill.title,
          domain: "sql",
          url: null,
          verified_at: drill.verified_at,
          difficulty_elo: drill.difficulty_elo,
          par_minutes: drill.par_minutes,
        };
      }
      const card = coreById.get(itemId);
      if (card && !flaggedIds.has(card.id)) {
        return {
          title: card.prompt.length > 72 ? `${card.prompt.slice(0, 69)}...` : card.prompt,
          domain: "core_cs",
          url: null,
          verified_at: card.verified_at,
          difficulty_elo: card.difficulty_elo,
          par_minutes: 10,
        };
      }
      const userCard = userCardById.get(itemId);
      if (userCard && !flaggedIds.has(userCard.cardId)) {
        return {
          title:
            userCard.prompt.length > 72
              ? `${userCard.prompt.slice(0, 69)}...`
              : userCard.prompt,
          domain: nodeDomainMap.get(userCard.subskillId) ?? "core_cs",
          url: null,
          verified_at: null,
          difficulty_elo: 1400,
          par_minutes: 10,
        };
      }
      return undefined;
    }

    function resolveDomain(itemId: string, subskills: readonly string[]): Domain {
      const m = metaFor(itemId);
      if (m) return m.domain;
      for (const s of subskills) {
        const nd = nodeDomainMap.get(s);
        if (nd) return nd;
      }
      return "dsa";
    }

    const mistakeTotal = state.attempts.filter(
      (a) => !a.solved || a.failure_tags.length > 0 || a.hints_used > 0,
    ).length;
    const mistakes: PracticeMistakeItem[] = state.attempts
      .filter((a) => !a.solved || a.failure_tags.length > 0 || a.hints_used > 0)
      .sort((a, b) => b.occurred_at - a.occurred_at || a.event_id.localeCompare(b.event_id))
      .slice(0, itemLimit)
      .map((a) => {
        const m = metaFor(a.item_id);
        return {
          event_id: a.event_id,
          item_id: a.item_id,
          item_title: m?.title ?? a.item_id,
          domain: resolveDomain(a.item_id, a.subskills),
          url: m?.url ?? null,
          subskills: a.subskills,
          archetype: a.archetype,
          difficulty_elo: a.difficulty_elo,
          par_minutes: a.par_minutes,
          tier: a.tier,
          solved: a.solved,
          hints_used: a.hints_used,
          elapsed_minutes: a.elapsed_minutes,
          timed: a.timed,
          failure_tags: a.failure_tags,
          pattern_correct: a.pattern_correct,
          occurred_at: a.occurred_at,
        };
      });

    const trackWeights = ctx.catalog.getTrackWeights(profile.track_id);
    const dueRanked = rankRecallDueItems(state.cards, trackWeights, nowMs);
    const urgencyMap = new Map<string, number>();
    for (const d of dueRanked) {
      urgencyMap.set(d.item_id, d.urgency);
    }

    const buildCardEntry = (cardId: string, urgency: number): PracticeCardEntry | null => {
      const card = state.cards[cardId];
      if (!card) return null;
      const m = metaFor(cardId);
      const retrievability = computeCardRetrievability(card, nowMs);
      return {
        item_id: card.item_id,
        item_title: m?.title ?? card.item_id,
        domain: resolveDomain(card.item_id, card.subskills),
        subskills: card.subskills,
        url: m?.url ?? null,
        verified_at: m?.verified_at ?? null,
        difficulty_elo: m?.difficulty_elo ?? 1400,
        par_minutes: m?.par_minutes ?? 15,
        reps: card.reps,
        lapses: card.lapses,
        stability: card.stability,
        difficulty: card.difficulty,
        state: card.state,
        last_review_ms: card.last_review_ms,
        due_ms: card.due_ms,
        retrievability,
        urgency,
      };
    };

    const dueRecallItems: PracticeCardEntry[] = [];
    for (const ranked of dueRanked) {
      if (flaggedIds.has(ranked.item_id)) continue;
      const entry = buildCardEntry(ranked.item_id, ranked.urgency);
      if (entry) dueRecallItems.push(entry);
    }

    const reviewedCandidates = Object.values(state.cards)
      .filter((c) => c.reps > 0 && !flaggedIds.has(c.item_id))
      .map((c) => ({ card: c, retrievability: computeCardRetrievability(c, nowMs) }))
      .sort(
        (a, b) =>
          a.retrievability - b.retrievability || a.card.item_id.localeCompare(b.card.item_id),
      );
    const reviewedCards: PracticeCardEntry[] = reviewedCandidates
      .slice(0, itemLimit)
      .map(({ card }) => buildCardEntry(card.item_id, urgencyMap.get(card.item_id) ?? 0))
      .filter((e): e is PracticeCardEntry => e !== null);

    return authedJsonResponse(auth, {
      mistakes,
      dueRecallItems: dueRecallItems.slice(0, itemLimit),
      reviewedCards,
      stats: {
        totalAttempts: state.attempts.length,
        mistakeCount: mistakeTotal,
        dueCount: dueRecallItems.length,
        reviewedCount: reviewedCandidates.length,
      },
    });
  });
}
