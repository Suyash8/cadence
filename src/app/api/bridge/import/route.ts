import { z } from "zod";
import { buildApiRateLimitKey } from "@/infrastructure/auth/rate-limiter";
import {
  authedJsonResponse,
  enforceApiRateLimit,
  parseJsonBody,
  requireAuth,
} from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const ImportBridgeBodySchema = z
  .object({
    mode: z.enum(["dry_run", "commit"]),
    payloadJson: z.string().min(2).max(120_000),
    clientEventId: z.string().min(1).max(200).optional(),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const limited = await enforceApiRateLimit(
    ctx,
    buildApiRateLimitKey("bridge_import", auth.session.userId),
    20,
  );
  if (limited) return limited;

  const parsed = await parseJsonBody(req, ImportBridgeBodySchema);
  if (!parsed.ok) return parsed.response;

  const b = parsed.data;
  if (b.mode === "dry_run") {
    const preview = await ctx.importContentBundle.dryRun(auth.session.userId, b.payloadJson);
    return authedJsonResponse(auth, preview, preview.ok ? 200 : 400);
  }

  const clientEventId = b.clientEventId ?? ctx.idGen.nextId();
  const committed = await ctx.importContentBundle.commit(
    auth.session.userId,
    b.payloadJson,
    clientEventId,
  );
  return authedJsonResponse(auth, committed, committed.ok ? 200 : 400);
}
