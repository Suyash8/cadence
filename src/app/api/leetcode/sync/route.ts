import { z } from "zod";
import { buildApiRateLimitKey } from "@/infrastructure/auth/rate-limiter";
import {
  authedJsonResponse,
  enforceApiRateLimit,
  parseJsonBody,
  requireAuth,
} from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const SyncLeetCodeBodySchema = z
  .object({
    username: z.string().min(1).max(80).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const limited = await enforceApiRateLimit(
    ctx,
    buildApiRateLimitKey("leetcode_sync", auth.session.userId),
    10,
  );
  if (limited) return limited;

  const parsed = await parseJsonBody(req, SyncLeetCodeBodySchema);
  if (!parsed.ok) return parsed.response;

  const b = parsed.data;
  const result = await ctx.syncPlatform.execute({
    userId: auth.session.userId,
    ...(b.username !== undefined ? { username: b.username } : {}),
    ...(b.limit !== undefined ? { limit: b.limit } : {}),
  });

  return authedJsonResponse(auth, result);
}
