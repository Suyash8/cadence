import { z } from "zod";
import { authedJsonResponse, parseJsonBody, requireAuth } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const FlagItemBodySchema = z
  .object({
    itemId: z.string().min(1).max(200),
    reason: z.string().trim().min(1).max(500),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req, FlagItemBodySchema);
  if (!parsed.ok) return parsed.response;

  await ctx.compileBridgePrompt.flagItem(
    auth.session.userId,
    parsed.data.itemId,
    parsed.data.reason,
  );
  return authedJsonResponse(auth, { ok: true, itemId: parsed.data.itemId });
}
