// src/app/api/refresher/ai/route.ts
// Standalone Systems, C++20 & Linux AI Mentor for /refresher.
// Intentionally completely independent of plan tiers, entitlements, and monthly AI quotas.
import { z } from "zod";
import { findLab, findTopic, SYSTEMS_10W_CURRICULUM } from "@/domain/refresher/curriculum";
import { createAiProvider, type AiProvider } from "@/infrastructure/ai/provider";
import { refresherAiThreads } from "@/infrastructure/db/schema";
import {
  authedJsonResponse,
  enforceApiRateLimit,
  jsonResponse,
  parseJsonBody,
  requireAuth,
  serverErrorResponse,
} from "../../_lib/http";
import {
  ensureAndLoadRefresher,
  newRefresherId,
  saveRefresherStateFields,
} from "../../_lib/refresher";
import { resolveAppContext } from "../../_lib/runtime";

let providerOverride: AiProvider | null = null;

export function setRefresherAiProviderForTests(provider: AiProvider | null): void {
  providerOverride = provider;
}

const ExtractedMisconceptionSchema = z.object({
  thought: z.string().min(3),
  reality: z.string().min(3),
  fix: z.string().min(3),
});

const AiRequestSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("audit_bullets"),
    topicId: z.string().min(1).max(80),
    bullets: z.string().trim().min(10).max(8000),
  }),
  z.object({
    mode: z.literal("viva_question"),
    topicId: z.string().min(1).max(80),
    difficulty: z.enum(["warmup", "standard", "low_latency_grill"]).default("standard"),
  }),
  z.object({
    mode: z.literal("grade_viva"),
    topicId: z.string().min(1).max(80),
    question: z.string().trim().min(5).max(3000),
    answer: z.string().trim().min(3).max(8000),
  }),
  z.object({
    mode: z.literal("lab_blueprint"),
    labId: z.string().min(1).max(80),
  }),
  z.object({
    mode: z.literal("review_lab_proof"),
    labId: z.string().min(1).max(80),
    codeOrOutput: z.string().trim().min(10).max(16_000),
  }),
  z.object({
    mode: z.literal("dsa_cpp_coach"),
    moduleId: z.string().min(1).max(80),
    submode: z.enum(["generate_rep", "review_code"]).default("generate_rep"),
    userInput: z.string().max(12_000).default(""),
  }),
]);

const SYSTEMS_SYSTEM_PROMPT = `You are a Principal Systems, Low-Latency C++20, Linux Kernel/Userland, and Networking Mentor coaching an engineer targeting Systems/Storage/Networking roles (Rubrik, Canonical, NetApp, Cisco, FlexTrade, Nutanix).
Rules:
1. Be technically exact on C++20 standard rules (object lifetime, alignment, vptr/vtable, value categories, noexcept move guarantees, atomic memory orders, UB under -O2/-O3) and Linux x86-64 internals (fork CoW page tables, TLB shootdowns, VFS/FD tables, mmap page cache, futexes, O_NONBLOCK, epoll level vs edge triggered).
2. Never use filler praise. Point out subtle bugs, race conditions, cache-line false sharing, syscall overhead, and missing error handling (EINTR, EAGAIN, partial read/write).
3. Whenever the learner's text reveals a fuzzy mental model or wrong assumption, populate "extractedMisconceptions" with concise { "thought", "reality", "fix" } entries so they can save them directly to their Misconception Log.
4. Return strictly valid JSON matching the requested schema, with no markdown fences.`;

function safeParseAiJson(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        // fall through
      }
    }
  }
  return { summary: raw };
}

function normalizeMisconceptions(
  raw: unknown,
): Array<z.infer<typeof ExtractedMisconceptionSchema>> {
  if (!Array.isArray(raw)) return [];
  const out: Array<z.infer<typeof ExtractedMisconceptionSchema>> = [];
  for (const item of raw) {
    const parsed = ExtractedMisconceptionSchema.safeParse(item);
    if (parsed.success) out.push(parsed.data);
  }
  return out.slice(0, 5);
}

function toStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
}

export async function POST(req: Request): Promise<Response> {
  try {
    const ctx = await resolveAppContext(req);
    // Authenticated session check ONLY — zero plan/tier/entitlement gating.
    const auth = await requireAuth(req, ctx, { mutate: true });
    if (!auth.ok) return auth.response;

    const limited = await enforceApiRateLimit(ctx, `refresher-ai:${auth.session.userId}`, 30);
    if (limited) return limited;

    const parsed = await parseJsonBody(req, AiRequestSchema);
    if (!parsed.ok) return parsed.response;

    const provider = providerOverride ?? createAiProvider();
    if (!provider) {
      return jsonResponse(
        {
          code: "AI_NOT_CONFIGURED",
          error:
            "AI provider is not configured on this server. Set AI_API_KEY or GEMINI_API_KEY in .env.local.",
        },
        503,
      );
    }

    const body = parsed.data;
    const userId = auth.session.userId;
    const snapshot = await ensureAndLoadRefresher(ctx, userId);

    const recentMisconceptionContext = snapshot.misconceptions
      .slice(0, 5)
      .map((m) => `- Thought: "${m.thought}" -> Fix: "${m.fix}"`)
      .join("\n");

    let targetId = "";
    let moduleId = "";
    let promptSummary = "";
    let userPrompt = "";

    if (body.mode === "audit_bullets") {
      const found = findTopic(body.topicId);
      if (!found) return jsonResponse({ error: "Unknown topic." }, 400);
      targetId = found.topic.id;
      moduleId = found.module.id;
      promptSummary = `Bullet Audit: ${found.topic.title}`;
      userPrompt = `Mode: Feynman Memory-Bullet Audit
Module: ${found.module.title} (Weeks ${found.module.weeks})
Topic: ${found.topic.title} (Diagnostic baseline: ${found.topic.baseline})
Required Key Checks:
${found.topic.keyChecks.map((k, i) => `${i + 1}. ${k}`).join("\n")}

Learner's past logged misconceptions (watch for recurrence):
${recentMisconceptionContext || "(none yet)"}

Learner's memory bullets written from recall:
"""
${body.bullets}
"""

Audit these bullets strictly against C++20 / Linux x86-64 internals and the Required Key Checks.
Return JSON with keys:
{
  "verdict": "solid" | "gaps_remain" | "misconception_detected",
  "scorePct": number (0-100),
  "coveredChecks": string[],
  "missingOrWeakChecks": string[],
  "precisionCorrections": string[],
  "followUpProbe": string,
  "extractedMisconceptions": [{ "thought": string, "reality": string, "fix": string }]
}`;
    } else if (body.mode === "viva_question") {
      const found = findTopic(body.topicId);
      if (!found) return jsonResponse({ error: "Unknown topic." }, 400);
      targetId = found.topic.id;
      moduleId = found.module.id;
      promptSummary = `Oral Viva (${body.difficulty}): ${found.topic.title}`;
      userPrompt = `Mode: Systems / C++20 Oral Viva Question Generator
Module: ${found.module.title}
Topic: ${found.topic.title} (Baseline: ${found.topic.baseline})
Difficulty: ${body.difficulty}
Key Checks to probe: ${found.topic.keyChecks.join(" | ")}

Generate ONE concrete, scenario-based or short-code-snippet interview probe (like Rubrik, Canonical, NetApp, or FlexTrade) that tests deep mechanical understanding rather than textbook definitions.
Return JSON:
{
  "question": string,
  "codeSnippet": string (optional C++20 or Linux syscall snippet, or ""),
  "whatThisProbes": string[],
  "nudgeHint": string
}`;
    } else if (body.mode === "grade_viva") {
      const found = findTopic(body.topicId);
      if (!found) return jsonResponse({ error: "Unknown topic." }, 400);
      targetId = found.topic.id;
      moduleId = found.module.id;
      promptSummary = `Viva Grade: ${found.topic.title}`;
      userPrompt = `Mode: Grade Oral Viva Answer
Topic: ${found.topic.title}
Key Checks: ${found.topic.keyChecks.join(" | ")}

Interviewer Question:
"""
${body.question}
"""

Learner's Answer:
"""
${body.answer}
"""

Grade strictly like a Staff Systems interviewer.
Return JSON:
{
  "scoreOutOf5": number (1-5),
  "hireSignal": "strong_pass" | "borderline" | "needs_rebuild",
  "whatWasAccurate": string[],
  "whatBrokeOrWasMissed": string[],
  "exemplarAnswer": string,
  "extractedMisconceptions": [{ "thought": string, "reality": string, "fix": string }]
}`;
    } else if (body.mode === "lab_blueprint") {
      const found = findLab(body.labId);
      if (!found) return jsonResponse({ error: "Unknown lab." }, 400);
      targetId = found.lab.id;
      moduleId = found.module.id;
      promptSummary = `Lab Blueprint: ${found.lab.title}`;
      userPrompt = `Mode: Hands-On Systems Lab Blueprint (Do NOT write the full solution; give an engineering spec & verification harness)
Module: ${found.module.title}
Lab: ${found.lab.title}
Proof Requirement: ${found.lab.proofRequirement}

Design a focused 80-minute execution plan for a 30-120 line C++20 / Linux lab.
Return JSON:
{
  "headerSkeleton": string (minimal C++20 struct/class signatures or syscall headers only, <= 25 lines),
  "milestones": string[],
  "compileCommand": string (exact g++/clang++ -std=c++20 flags with -Wall -Wextra and ASan/UBSan/TSan as appropriate),
  "verificationCommands": string[] (exact gdb, strace, tcpdump, perf, or benchmark commands to produce proof),
  "commonTraps": string[]
}`;
    } else if (body.mode === "review_lab_proof") {
      const found = findLab(body.labId);
      if (!found) return jsonResponse({ error: "Unknown lab." }, 400);
      targetId = found.lab.id;
      moduleId = found.module.id;
      promptSummary = `Lab Proof Critique: ${found.lab.title}`;
      userPrompt = `Mode: Systems Lab Code & Proof-of-Work Reviewer
Module: ${found.module.title}
Lab: ${found.lab.title}
Required Proof Bar: ${found.lab.proofRequirement}

Learner's Pasted C++20 Code / Sanitizer / GDB / strace / Benchmark Output:
"""
${body.codeOrOutput}
"""

Review for UB, memory leaks, missing noexcept, race conditions, EINTR/EAGAIN bugs, fd leaks, zombie processes, and benchmark validity.
Return JSON:
{
  "meetsProofBar": boolean,
  "verdictSummary": string,
  "bugsAndUbRisks": string[],
  "systemsPolishSuggestions": string[],
  "nextExperiment": string,
  "extractedMisconceptions": [{ "thought": string, "reality": string, "fix": string }]
}`;
    } else {
      const mod = SYSTEMS_10W_CURRICULUM.modules.find((m) => m.id === body.moduleId);
      if (!mod) return jsonResponse({ error: "Unknown module." }, 400);
      targetId = mod.id;
      moduleId = mod.id;
      promptSummary =
        body.submode === "review_code"
          ? `C++20 DSA Review: ${mod.title}`
          : `C++20 Cold Rep: ${mod.dsaTrack.patterns.join(", ")}`;
      userPrompt =
        body.submode === "review_code"
          ? `Mode: C++20 Timed DSA Cold-Rep Code Review
Module Weeks ${mod.weeks} Patterns: ${mod.dsaTrack.patterns.join(", ")}
Learner's C++20 Code / Notes:
"""
${body.userInput || "(empty)"}
"""
Review for correctness, edge cases, time/space complexity, and idiomatic C++20 STL usage (unnecessary copies, reserve(), structured bindings, comparator pitfalls, signed/unsigned bugs).
Return JSON:
{
  "submode": "review_code",
  "title": string,
  "verdict": string,
  "timeAndSpace": string,
  "cpp20Improvements": string[],
  "edgeCasesMissed": string[],
  "extractedMisconceptions": [{ "thought": string, "reality": string, "fix": string }]
}`
          : `Mode: Generate 1 Timed 20-Minute C++20 DSA Cold-Rep Drill
Module Weeks ${mod.weeks} Patterns: ${mod.dsaTrack.patterns.join(", ")}
Optional learner focus: ${body.userInput || "Pick a high-signal OA medium problem matching these patterns."}

Return JSON:
{
  "submode": "generate_rep",
  "title": string,
  "pattern": string,
  "problemStatement": string,
  "cppSignature": string,
  "sampleCases": string[],
  "cpp20Watchouts": string[],
  "twentyMinStuckHint": string
}`;
    }

    const aiRes = await provider.generate({
      systemPrompt: SYSTEMS_SYSTEM_PROMPT,
      userPrompt,
      jsonMode: true,
      temperature: 0.3,
      timeoutMs: 35_000,
    });

    if (!aiRes.ok || !aiRes.text) {
      return jsonResponse(
        {
          code: "AI_UPSTREAM_ERROR",
          error: aiRes.error ?? "AI mentor call failed. Please retry.",
        },
        502,
      );
    }

    const rawObj = safeParseAiJson(aiRes.text);
    const extractedMisconceptions = normalizeMisconceptions(rawObj.extractedMisconceptions);
    const structured: Record<string, unknown> = {
      ...rawObj,
      mode: body.mode,
      moduleId,
      targetId,
      model: aiRes.model,
      provider: aiRes.provider,
      extractedMisconceptions,
      coveredChecks: toStringList(rawObj.coveredChecks),
      missingOrWeakChecks: toStringList(rawObj.missingOrWeakChecks),
      precisionCorrections: toStringList(rawObj.precisionCorrections),
      whatThisProbes: toStringList(rawObj.whatThisProbes),
      whatWasAccurate: toStringList(rawObj.whatWasAccurate),
      whatBrokeOrWasMissed: toStringList(rawObj.whatBrokeOrWasMissed),
      milestones: toStringList(rawObj.milestones),
      verificationCommands: toStringList(rawObj.verificationCommands),
      commonTraps: toStringList(rawObj.commonTraps),
      bugsAndUbRisks: toStringList(rawObj.bugsAndUbRisks),
      systemsPolishSuggestions: toStringList(rawObj.systemsPolishSuggestions),
      cpp20Improvements: toStringList(rawObj.cpp20Improvements),
      edgeCasesMissed: toStringList(rawObj.edgeCasesMissed),
      sampleCases: toStringList(rawObj.sampleCases),
      cpp20Watchouts: toStringList(rawObj.cpp20Watchouts),
    };

    const nowMs = ctx.clock.nowMs();
    const threadId = newRefresherId("rai");
    await ctx.db.orm.insert(refresherAiThreads).values({
      id: threadId,
      userId,
      mode: body.mode,
      targetId,
      promptSummary,
      responseJson: structured,
      createdAt: nowMs,
    });

    if (body.mode === "review_lab_proof" && typeof rawObj.verdictSummary === "string") {
      const prevLab = snapshot.state.labs[body.labId];
      if (prevLab) {
        await saveRefresherStateFields(ctx, userId, {
          labsJson: {
            ...snapshot.state.labs,
            [body.labId]: {
              ...prevLab,
              aiCritique: rawObj.verdictSummary,
            },
          },
        });
      }
    }

    return authedJsonResponse(auth, {
      id: threadId,
      mode: body.mode,
      targetId,
      moduleId,
      promptSummary,
      response: structured,
      createdAt: nowMs,
    });
  } catch (err) {
    return serverErrorResponse(req, err, {
      code: "REFRESHER_AI_FAILED",
      publicMessage: "AI mentor request failed.",
    });
  }
}
