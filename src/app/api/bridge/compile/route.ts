import { z } from "zod";
import { buildApiRateLimitKey } from "@/infrastructure/auth/rate-limiter";
import {
  authedJsonResponse,
  enforceApiRateLimit,
  parseJsonBody,
  requireAuth,
} from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const CompileBridgeBodySchema = z
  .object({
    trigger: z
      .enum([
        "LOW_INVENTORY",
        "MATERIAL_EXHAUSTED",
        "LEVEL_BELOW_FLOOR",
        "ANOMALOUS_PROFILE",
        "UNCOVERED_TOPIC",
      ])
      .optional(),
    scope: z.string().min(1).max(200).optional(),
    topicQuery: z.string().min(1).max(200).optional(),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const limited = await enforceApiRateLimit(
    ctx,
    buildApiRateLimitKey("bridge_compile", auth.session.userId),
    30,
  );
  if (limited) return limited;

  const parsed = await parseJsonBody(req, CompileBridgeBodySchema);
  if (!parsed.ok) return parsed.response;

  try {
    const b = parsed.data;
    const compiled = await ctx.compileBridgePrompt.compile({
      userId: auth.session.userId,
      ...(b.trigger !== undefined ? { trigger: b.trigger } : {}),
      ...(b.scope !== undefined ? { scope: b.scope } : {}),
      ...(b.topicQuery !== undefined ? { topicQuery: b.topicQuery } : {}),
    });
    return authedJsonResponse(auth, compiled);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    const isClientError =
      msg.includes("Unknown") || msg.includes("Invalid") || msg.includes("required");
    if (isClientError) {
      return authedJsonResponse(auth, { error: msg }, 400);
    }
    console.error("bridge/compile failed:", err);
    return authedJsonResponse(auth, { error: "Internal server error." }, 500);
  }
}
