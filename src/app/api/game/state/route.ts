import { authedJsonResponse, requireAuth, serverErrorResponse } from "../../_lib/http";
import { loadGame, MAX_STARS, questionBank, skillAccess } from "../../_lib/game";
import { resolveAppContext } from "../../_lib/runtime";

export async function GET(req: Request): Promise<Response> {
  try {
    const ctx = await resolveAppContext(req);
    const auth = await requireAuth(req, ctx, { mutate: false });
    if (!auth.ok) return auth.response;

    const [game, { access }] = await Promise.all([
      loadGame(ctx, auth.session.userId),
      skillAccess(ctx, auth.session.userId),
    ]);
    const bank = questionBank(ctx.catalog);
    const { stars, missed, ...rest } = game;

    const path = ctx.catalog.dag.nodes
      .filter((n) => bank.bySkill.has(n.id))
      .map((n) => ({
        id: n.id,
        name: n.name,
        category: n.category,
        domain: n.domain,
        tier: n.tier ?? 0,
        stars: stars.get(n.id) ?? 0,
        locked: access.get(n.id)?.locked ?? false,
      }))
      .sort((a, b) => a.tier - b.tier);

    return authedJsonResponse(auth, {
      ...rest,
      maxStars: MAX_STARS,
      missedCount: missed.length,
      path,
    });
  } catch (err) {
    return serverErrorResponse(req, err, {
      code: "GAME_STATE_FAILED",
      publicMessage: "Your progress could not be loaded.",
    });
  }
}
