import { z } from "zod";
import { authedJsonResponse, parseJsonBody, requireAuth, serverErrorResponse } from "../_lib/http";
import { resolveAppContext } from "../_lib/runtime";

const BridgeActionSchema = z
  .object({
    action: z.literal("dismiss"),
    promptId: z.string().min(1),
  })
  .strict();

async function handleGet(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  const overview = await ctx.compileBridgePrompt.getOverview(auth.session.userId);
  return authedJsonResponse(auth, overview);
}

async function handlePost(req: Request): Promise<Response> {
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

export async function GET(req: Request): Promise<Response> {
  try {
    return await handleGet(req);
  } catch (err) {
    return serverErrorResponse(req, err, {
      code: "BRIDGE_OVERVIEW_ERROR",
      publicMessage: "Failed to load bridge requests.",
    });
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    return await handlePost(req);
  } catch (err) {
    return serverErrorResponse(req, err, {
      code: "BRIDGE_ACTION_ERROR",
      publicMessage: "Failed to update the bridge request.",
    });
  }
}
