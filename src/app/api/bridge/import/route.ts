import { eq } from "drizzle-orm";
import { z } from "zod";
import { assertSafePlainMarkdown, extractAndHealJson } from "@/domain/engine/bridge-ingest-v2";
import { buildApiRateLimitKey } from "@/infrastructure/auth/rate-limiter";
import { userContentCards, userContentItems, userContentNodes } from "@/infrastructure/db/schema";
import { ContentBundleV2Schema } from "@/lib/schemas/content-v3";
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

function hasForbiddenKey(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = hasForbiddenKey(item);
      if (hit) return hit;
    }
    return null;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") return k;
    const hit = hasForbiddenKey(v);
    if (hit) return hit;
  }
  return null;
}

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

  // Option A: Support ContentBundleV2 directly without weakening v1 ContentBundleSchema validation.
  if (
    healed.data !== null &&
    typeof healed.data === "object" &&
    !Array.isArray(healed.data) &&
    (healed.data as Record<string, unknown>).bundle_version === 2
  ) {
    const forbidden = hasForbiddenKey(healed.data);
    if (forbidden) {
      return authedJsonResponse(
        auth,
        {
          ok: false,
          errors: [`Forbidden key "${forbidden}" detected.`],
          autoFixes: healed.autoFixes,
        },
        400,
      );
    }

    const v2 = ContentBundleV2Schema.safeParse(healed.data);
    if (!v2.success) {
      return authedJsonResponse(
        auth,
        {
          ok: false,
          errors: v2.error.issues.map((i) => `${i.path.join(".") || "$"}: ${i.message}`),
          autoFixes: healed.autoFixes,
        },
        400,
      );
    }

    const bundle = v2.data;
    const existingNodes = await ctx.db.orm
      .select()
      .from(userContentNodes)
      .where(eq(userContentNodes.userId, auth.session.userId));
    const validSkillIds = new Set<string>([
      ...ctx.catalog.dag.nodes.map((n) => n.id),
      ...existingNodes.map((n) => n.nodeId),
      ...bundle.nodes.map((n) => n.id),
    ]);

    const errors: string[] = [];
    for (const p of bundle.dsa_problems) {
      if (!validSkillIds.has(p.skill_id)) {
        errors.push(`DSA problem "${p.id}" references unknown skill_id "${p.skill_id}".`);
      }
    }
    for (const s of bundle.sql_drills) {
      if (!validSkillIds.has(s.skill_id)) {
        errors.push(`SQL drill "${s.id}" references unknown skill_id "${s.skill_id}".`);
      }
    }
    for (const c of bundle.core_cs_cards) {
      if (!validSkillIds.has(c.subskill_id)) {
        errors.push(`Core CS card "${c.id}" references unknown subskill_id "${c.subskill_id}".`);
      }
    }
    for (const h of bundle.plan_hints) {
      if (!validSkillIds.has(h.subskill_id)) {
        errors.push(`Plan hint "${h.id}" references unknown subskill_id "${h.subskill_id}".`);
      }
    }

    if (errors.length > 0) {
      return authedJsonResponse(auth, { ok: false, errors, autoFixes: healed.autoFixes }, 400);
    }

    const diffPreview = {
      added_nodes: bundle.nodes.map((n) => n.id),
      added_edges: [],
      added_items: bundle.dsa_problems.map((p) => p.id),
      added_cards: bundle.core_cs_cards.map((c) => c.id),
      added_plan_hints: bundle.plan_hints.map((h) => h.id),
    };

    if (b.mode === "dry_run") {
      return authedJsonResponse(auth, {
        ok: true,
        errors: [],
        autoFixes: healed.autoFixes,
        diffPreview,
      });
    }

    const nowMs = ctx.clock.nowMs();
    for (const n of bundle.nodes) {
      await ctx.db.orm
        .insert(userContentNodes)
        .values({
          userId: auth.session.userId,
          nodeId: n.id,
          name: n.name,
          domain: n.domain,
          category: n.category,
          prerequisites: [...n.prerequisites],
          aliases: [...n.aliases],
          createdAt: nowMs,
        })
        .onConflictDoNothing();
    }
    for (const p of bundle.dsa_problems) {
      const notes = `${p.statement_md}\n\n### Constraints\n${p.constraints.map((c) => `- ${c}`).join("\n")}`;
      await ctx.db.orm
        .insert(userContentItems)
        .values({
          userId: auth.session.userId,
          itemId: p.id,
          domain: "dsa",
          title: p.title,
          url: null,
          subskills: [p.skill_id],
          archetype: p.archetype,
          difficultyElo: p.difficulty_elo,
          parMinutes: p.par_minutes,
          tags: [p.archetype, "bridge_v2", "ai_generated"],
          notes,
          createdAt: nowMs,
        })
        .onConflictDoNothing();
    }
    for (const c of bundle.core_cs_cards) {
      await ctx.db.orm
        .insert(userContentCards)
        .values({
          userId: auth.session.userId,
          cardId: c.id,
          subskillId: c.subskill_id,
          prompt: c.scenario_md,
          answer: c.interviewer_followup,
          createdAt: nowMs,
        })
        .onConflictDoNothing();
    }

    return authedJsonResponse(auth, {
      ok: true,
      duplicate: false,
      autoFixes: healed.autoFixes,
      diffPreview,
    });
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
