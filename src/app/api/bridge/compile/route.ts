import { z } from "zod";
import { jsonResponse, parseJsonBody, requireAuth } from "../../_lib/http";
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
    return jsonResponse(compiled);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Failed to compile bridge prompt." },
      400,
    );
  }
}
