import { and, eq } from "drizzle-orm";
import { z } from "zod";
import {
  addDaysToDayKey,
  advanceLeitner,
  findLab,
  findTopic,
  LEITNER_INTERVAL_DAYS,
  SYSTEMS_10W_CURRICULUM,
  type TopicProgressState,
} from "@/domain/refresher/curriculum";
import { refresherMisconceptions } from "@/infrastructure/db/schema";
import {
  authedJsonResponse,
  jsonResponse,
  parseJsonBody,
  requireAuth,
  serverErrorResponse,
} from "../_lib/http";
import {
  awardRefresherXp,
  ensureAndLoadRefresher,
  newRefresherId,
  saveRefresherStateFields,
} from "../_lib/refresher";
import { resolveAppContext } from "../_lib/runtime";

const ActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("toggle_key_check"),
    topicId: z.string().min(1).max(80),
    checkIndex: z.number().int().min(0).max(50),
  }),
  z.object({
    action: z.literal("complete_topic"),
    topicId: z.string().min(1).max(80),
    completed: z.boolean(),
    notes: z.string().max(8000).optional(),
  }),
  z.object({
    action: z.literal("save_topic_notes"),
    topicId: z.string().min(1).max(80),
    notes: z.string().max(8000),
  }),
  z.object({
    action: z.literal("review_topic"),
    topicId: z.string().min(1).max(80),
    remembered: z.boolean(),
  }),
  z.object({
    action: z.literal("submit_lab_proof"),
    labId: z.string().min(1).max(80),
    commitUrl: z.string().max(600).default(""),
    benchmarkNote: z.string().max(6000).default(""),
  }),
  z.object({
    action: z.literal("reopen_lab"),
    labId: z.string().min(1).max(80),
  }),
  z.object({
    action: z.literal("update_dsa"),
    moduleId: z.string().min(1).max(80),
    delta: z.number().int().min(-20).max(20).optional(),
    solved: z.number().int().min(0).max(200).optional(),
    recentLog: z.string().max(2000).optional(),
  }),
  z.object({
    action: z.literal("toggle_daily_step"),
    step: z.number().int().min(1).max(5),
  }),
  z.object({
    action: z.literal("set_tomorrow_task"),
    task: z.string().max(600),
  }),
  z.object({
    action: z.literal("add_misconception"),
    moduleId: z.string().min(1).max(80),
    topicId: z.string().max(80).nullable().optional(),
    thought: z.string().trim().min(3).max(2000),
    reality: z.string().trim().min(3).max(3000),
    fix: z.string().trim().min(3).max(2000),
    source: z.enum(["manual", "ai"]).default("manual"),
  }),
  z.object({
    action: z.literal("delete_misconception"),
    id: z.string().min(1).max(160),
  }),
]);

function defaultTopicState(): TopicProgressState {
  return {
    checkedKeys: [],
    completed: false,
    bucket: 1,
    nextReviewDay: null,
    lastReviewedAt: null,
    notes: "",
  };
}

export async function GET(req: Request): Promise<Response> {
  try {
    const ctx = await resolveAppContext(req);
    const auth = await requireAuth(req, ctx, { mutate: false });
    if (!auth.ok) return auth.response;

    const snapshot = await ensureAndLoadRefresher(ctx, auth.session.userId);
    return authedJsonResponse(auth, {
      ...snapshot,
      csrfToken: auth.session.csrfToken,
    });
  } catch (err) {
    return serverErrorResponse(req, err, {
      code: "REFRESHER_LOAD_FAILED",
      publicMessage: "Could not load the 10-week systems refresher.",
    });
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const ctx = await resolveAppContext(req);
    const auth = await requireAuth(req, ctx, { mutate: true });
    if (!auth.ok) return auth.response;

    const parsed = await parseJsonBody(req, ActionSchema);
    if (!parsed.ok) return parsed.response;

    const body = parsed.data;
    const userId = auth.session.userId;
    const nowMs = ctx.clock.nowMs();
    const current = await ensureAndLoadRefresher(ctx, userId);
    let xpGained = 0;

    if (body.action === "toggle_key_check") {
      const found = findTopic(body.topicId);
      if (!found || body.checkIndex >= found.topic.keyChecks.length) {
        return jsonResponse({ error: "Unknown topic or key check index." }, 400);
      }
      const prev = current.state.topics[body.topicId] ?? defaultTopicState();
      const set = new Set(prev.checkedKeys);
      if (set.has(body.checkIndex)) set.delete(body.checkIndex);
      else set.add(body.checkIndex);
      const nextTopics = {
        ...current.state.topics,
        [body.topicId]: {
          ...prev,
          checkedKeys: [...set].sort((a, b) => a - b),
        },
      };
      await saveRefresherStateFields(ctx, userId, { topicsJson: nextTopics });
    } else if (body.action === "complete_topic") {
      const found = findTopic(body.topicId);
      if (!found) return jsonResponse({ error: "Unknown topic." }, 400);
      const prev = current.state.topics[body.topicId] ?? defaultTopicState();
      const allIndices = found.topic.keyChecks.map((_, idx) => idx);
      const nextTopics = {
        ...current.state.topics,
        [body.topicId]: {
          ...prev,
          completed: body.completed,
          checkedKeys: body.completed ? allIndices : prev.checkedKeys,
          bucket: body.completed ? (prev.completed ? prev.bucket : 1) : 1,
          nextReviewDay: body.completed
            ? (prev.nextReviewDay ?? addDaysToDayKey(current.today, LEITNER_INTERVAL_DAYS[1]))
            : null,
          lastReviewedAt: body.completed ? nowMs : null,
          notes: body.notes !== undefined ? body.notes : prev.notes,
        },
      };
      await saveRefresherStateFields(ctx, userId, { topicsJson: nextTopics });
      if (body.completed) {
        xpGained = await awardRefresherXp(
          ctx,
          userId,
          `refresher:topic:${body.topicId}`,
          15,
          current.today,
        );
      }
    } else if (body.action === "save_topic_notes") {
      const found = findTopic(body.topicId);
      if (!found) return jsonResponse({ error: "Unknown topic." }, 400);
      const prev = current.state.topics[body.topicId] ?? defaultTopicState();
      const nextTopics = {
        ...current.state.topics,
        [body.topicId]: { ...prev, notes: body.notes },
      };
      await saveRefresherStateFields(ctx, userId, { topicsJson: nextTopics });
    } else if (body.action === "review_topic") {
      const found = findTopic(body.topicId);
      if (!found) return jsonResponse({ error: "Unknown topic." }, 400);
      const prev = current.state.topics[body.topicId] ?? defaultTopicState();
      if (!prev.completed) {
        return jsonResponse({ error: "Complete the topic before reviewing it." }, 400);
      }
      const nextLeitner = advanceLeitner(prev.bucket, body.remembered, current.today);
      const nextTopics = {
        ...current.state.topics,
        [body.topicId]: {
          ...prev,
          bucket: nextLeitner.bucket,
          nextReviewDay: nextLeitner.nextReviewDay,
          lastReviewedAt: nowMs,
        },
      };
      await saveRefresherStateFields(ctx, userId, { topicsJson: nextTopics });
      xpGained = await awardRefresherXp(
        ctx,
        userId,
        `refresher:review:${body.topicId}:${current.today}`,
        10,
        current.today,
      );
    } else if (body.action === "submit_lab_proof") {
      const found = findLab(body.labId);
      if (!found) return jsonResponse({ error: "Unknown lab." }, 400);
      const commitUrl = body.commitUrl.trim();
      const benchmarkNote = body.benchmarkNote.trim();
      if (found.lab.requiresProof && commitUrl.length === 0 && benchmarkNote.length === 0) {
        return jsonResponse(
          {
            code: "PROOF_REQUIRED",
            error:
              "Proof of work required: provide a Git commit URL or benchmark/sanitizer summary before signing off this lab.",
          },
          400,
        );
      }
      const prevLab = current.state.labs[body.labId];
      const nextLabs = {
        ...current.state.labs,
        [body.labId]: {
          completed: true,
          commitUrl,
          benchmarkNote,
          completedAt: nowMs,
          ...(prevLab?.aiCritique ? { aiCritique: prevLab.aiCritique } : {}),
        },
      };
      await saveRefresherStateFields(ctx, userId, { labsJson: nextLabs });
      xpGained = await awardRefresherXp(
        ctx,
        userId,
        `refresher:lab:${body.labId}`,
        40,
        current.today,
      );
    } else if (body.action === "reopen_lab") {
      const found = findLab(body.labId);
      if (!found) return jsonResponse({ error: "Unknown lab." }, 400);
      const prevLab = current.state.labs[body.labId];
      const nextLabs = {
        ...current.state.labs,
        [body.labId]: {
          completed: false,
          commitUrl: prevLab?.commitUrl ?? "",
          benchmarkNote: prevLab?.benchmarkNote ?? "",
          completedAt: null,
          ...(prevLab?.aiCritique ? { aiCritique: prevLab.aiCritique } : {}),
        },
      };
      await saveRefresherStateFields(ctx, userId, { labsJson: nextLabs });
    } else if (body.action === "update_dsa") {
      const mod = SYSTEMS_10W_CURRICULUM.modules.find((m) => m.id === body.moduleId);
      if (!mod) return jsonResponse({ error: "Unknown module." }, 400);
      const prev = current.state.dsa[body.moduleId] ?? { solved: 0, recentLog: "" };
      const solved =
        body.solved !== undefined
          ? Math.max(0, body.solved)
          : Math.max(0, prev.solved + (body.delta ?? 0));
      const nextDsa = {
        ...current.state.dsa,
        [body.moduleId]: {
          solved,
          recentLog: body.recentLog !== undefined ? body.recentLog : prev.recentLog,
        },
      };
      await saveRefresherStateFields(ctx, userId, { dsaCountsJson: nextDsa });
    } else if (body.action === "toggle_daily_step") {
      const set = new Set(current.state.dailyLoopSteps);
      if (set.has(body.step)) set.delete(body.step);
      else set.add(body.step);
      await saveRefresherStateFields(ctx, userId, {
        dailyLoopDay: current.today,
        dailyLoopStepsJson: [...set].sort((a, b) => a - b),
      });
    } else if (body.action === "set_tomorrow_task") {
      await saveRefresherStateFields(ctx, userId, {
        tomorrowFirstTask: body.task.trim(),
      });
    } else if (body.action === "add_misconception") {
      const mod = SYSTEMS_10W_CURRICULUM.modules.find((m) => m.id === body.moduleId);
      if (!mod) return jsonResponse({ error: "Unknown module." }, 400);
      await ctx.db.orm.insert(refresherMisconceptions).values({
        id: newRefresherId("misc"),
        userId,
        moduleId: body.moduleId,
        topicId: body.topicId || null,
        thought: body.thought,
        reality: body.reality,
        fix: body.fix,
        source: body.source,
        createdAt: nowMs,
      });
    } else if (body.action === "delete_misconception") {
      await ctx.db.orm
        .delete(refresherMisconceptions)
        .where(
          and(eq(refresherMisconceptions.id, body.id), eq(refresherMisconceptions.userId, userId)),
        );
    }

    const updated = await ensureAndLoadRefresher(ctx, userId);
    return authedJsonResponse(auth, {
      ...updated,
      ...(xpGained > 0 ? { xpGained } : {}),
      csrfToken: auth.session.csrfToken,
    });
  } catch (err) {
    return serverErrorResponse(req, err, {
      code: "REFRESHER_MUTATION_FAILED",
      publicMessage: "Could not save your refresher update.",
    });
  }
}
