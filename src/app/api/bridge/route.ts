import { z } from "zod";
import { authedJsonResponse, parseJsonBody, requireAuth } from "../_lib/http";
import { resolveAppContext } from "../_lib/runtime";

const BridgeActionSchema = z
  .object({
    action: z.literal("dismiss"),
    promptId: z.string().min(1),
  })
  .strict();

export async function GET(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  const overview = await ctx.compileBridgePrompt.getOverview(auth.session.userId);
  return authedJsonResponse(auth, overview);
}

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req, BridgeActionSchema);
  if (!parsed.ok) return parsed.response;

  const updated = await ctx.compileBridgePrompt.dismissRequest(
    auth.session.userId,
    parsed.data.promptId,
  );
  if (!updated) {
    return authedJsonResponse(auth, { error: "Bridge request not found." }, 404);
  }
  return authedJsonResponse(auth, { request: updated });
}
