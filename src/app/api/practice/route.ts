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
  prompt: string | null;
  answer: string | null;
  key_points: string[];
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
  prompt: string | null;
  answer: string | null;
  key_points: string[];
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

    const metaMap = new Map<string, ItemMetadata>();

    for (const item of effectiveItems) {
      metaMap.set(item.id, {
        title: item.title,
        domain: item.domain,
        url: item.url ?? null,
        verified_at: null,
        difficulty_elo: item.difficulty_elo,
        par_minutes: item.par_minutes ?? 25,
        prompt: null,
        answer: null,
        key_points: [],
      });
    }

    for (const p of ctx.catalog.dsaProblems) {
      if (flaggedIds.has(p.id)) continue;
      metaMap.set(p.id, {
        title: p.title,
        domain: "dsa",
        url: p.url,
        verified_at: p.verified_at,
        difficulty_elo: p.difficulty_elo,
        par_minutes: p.par_minutes,
        prompt: null,
        answer: null,
        key_points: [],
      });
    }

    for (const d of ctx.catalog.sqlDrills) {
      if (flaggedIds.has(d.id)) continue;
      metaMap.set(d.id, {
        title: d.title,
        domain: "sql",
        url: null,
        verified_at: d.verified_at,
        difficulty_elo: d.difficulty_elo,
        par_minutes: d.par_minutes,
        prompt: d.prompt,
        answer: d.reference_query,
        key_points: [],
      });
    }

    for (const c of ctx.catalog.coreCsCards) {
      if (flaggedIds.has(c.id)) continue;
      metaMap.set(c.id, {
        title: c.prompt.length > 72 ? `${c.prompt.slice(0, 69)}...` : c.prompt,
        domain: "core_cs",
        url: null,
        verified_at: c.verified_at,
        difficulty_elo: c.difficulty_elo,
        par_minutes: 10,
        prompt: c.prompt,
        answer: c.answer,
        key_points: c.key_points,
      });
    }

    for (const uc of userCards) {
      if (flaggedIds.has(uc.cardId)) continue;
      metaMap.set(uc.cardId, {
        title: uc.prompt.length > 72 ? `${uc.prompt.slice(0, 69)}...` : uc.prompt,
        domain: nodeDomainMap.get(uc.subskillId) ?? "core_cs",
        url: null,
        verified_at: null,
        difficulty_elo: 1400,
        par_minutes: 10,
        prompt: uc.prompt,
        answer: uc.answer,
        key_points: [],
      });
    }

    function resolveDomain(itemId: string, subskills: readonly string[]): Domain {
      const m = metaMap.get(itemId);
      if (m) return m.domain;
      for (const s of subskills) {
        const nd = nodeDomainMap.get(s);
        if (nd) return nd;
      }
      return "dsa";
    }

    const mistakes: PracticeMistakeItem[] = state.attempts
      .filter((a) => !a.solved || a.failure_tags.length > 0 || a.hints_used > 0)
      .sort((a, b) => b.occurred_at - a.occurred_at || a.event_id.localeCompare(b.event_id))
      .map((a) => {
        const m = metaMap.get(a.item_id);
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
      const m = metaMap.get(cardId);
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
        prompt: m?.prompt ?? null,
        answer: m?.answer ?? null,
        key_points: m?.key_points ?? [],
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

    const reviewedCards: PracticeCardEntry[] = Object.values(state.cards)
      .filter((c) => c.reps > 0 && !flaggedIds.has(c.item_id))
      .map((c) => buildCardEntry(c.item_id, urgencyMap.get(c.item_id) ?? 0))
      .filter((e): e is PracticeCardEntry => e !== null)
      .sort((a, b) => a.retrievability - b.retrievability || a.item_id.localeCompare(b.item_id));

    return authedJsonResponse(auth, {
      mistakes: mistakes.slice(0, itemLimit),
      dueRecallItems: dueRecallItems.slice(0, itemLimit),
      reviewedCards: reviewedCards.slice(0, itemLimit),
      stats: {
        totalAttempts: state.attempts.length,
        mistakeCount: mistakes.length,
        dueCount: dueRecallItems.length,
        reviewedCount: reviewedCards.length,
      },
    });
  });
}
