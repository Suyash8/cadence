import { z } from "zod";
import { assertSafePlainMarkdown, extractAndHealJson } from "@/domain/engine/bridge-ingest-v2";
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

  // Bridge 2.0 Stage-1 Resilient Extractor + Safe HTML-vs-Generics Guard (CNT-P0-02)
  const healed = extractAndHealJson(b.payloadJson);
  if (!healed.ok) {
    return authedJsonResponse(auth, { ok: false, errors: [healed.error], autoFixes: [] }, 400);
  }
  if (!assertSafePlainMarkdown(healed.healedText)) {
    return authedJsonResponse(
      auth,
      {
        ok: false,
        errors: ["Unsafe executable HTML tag (<script>, <iframe>, or on*= handler) detected."],
        autoFixes: healed.autoFixes,
      },
      400,
    );
  }

  const normalizedPayload = healed.healedText;

  if (b.mode === "dry_run") {
    const preview = await ctx.importContentBundle.dryRun(auth.session.userId, normalizedPayload);
    return authedJsonResponse(
      auth,
      { ...preview, autoFixes: healed.autoFixes },
      preview.ok ? 200 : 400,
    );
  }

  const clientEventId = b.clientEventId ?? ctx.idGen.nextId();
  const committed = await ctx.importContentBundle.commit(
    auth.session.userId,
    normalizedPayload,
    clientEventId,
  );
  return authedJsonResponse(
    auth,
    { ...committed, autoFixes: healed.autoFixes },
    committed.ok ? 200 : 400,
  );
}
