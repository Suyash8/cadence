import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { POST as signup } from "@/app/api/auth/signup/route";
import {
  POST as refresherAiPost,
  setRefresherAiProviderForTests,
} from "@/app/api/refresher/ai/route";
import { GET as refresherAnkiGet } from "@/app/api/refresher/anki/route";
import { GET as refresherGet, POST as refresherPost } from "@/app/api/refresher/route";
import { getUserEntitlement } from "@/infrastructure/billing/entitlement-service";
import { parseEnv } from "@/infrastructure/config/env";
import { createPgliteDb } from "@/infrastructure/db/client";
import { runMigrations } from "@/infrastructure/db/migrate";

const db = createPgliteDb();
let ctx: AppContext;
let nowMs = 1_767_254_400_000; // 2026-01-01T08:00:00Z
let cookie = "";
let csrf = "";
let userId = "";

function req(urlPath: string, body?: unknown): Request {
  const headers = new Headers({
    origin: "http://localhost:3000",
    cookie,
    "x-csrf-token": csrf,
  });
  if (body !== undefined) headers.set("content-type", "application/json");
  return bindRequestContext(
    new Request(`http://localhost:3000${urlPath}`, {
      method: body === undefined ? "GET" : "POST",
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    ctx,
  );
}

beforeAll(async () => {
  await runMigrations(db);
  const env = parseEnv({
    DATABASE_URL: "pglite://memory",
    ALLOW_SIGNUP: "true",
    TRIAL_SIGNUP_ENABLED: "false",
    NODE_ENV: "test",
    APP_ORIGIN: "http://localhost:3000",
    COOKIE_SECURE: "false",
    SESSION_SECRET: "refresher-test-secret-at-least-32-chars!",
  });
  ctx = createAppContext({
    db,
    env,
    clock: { nowMs: () => nowMs },
  });
  const res = await signup(
    req("/api/auth/signup", {
      email: "starter-systems@example.com",
      password: "correct-horse-battery",
    }),
  );
  cookie = (res.headers.get("set-cookie") ?? "").split(";")[0]!;
  const body = (await res.json()) as { userId: string; csrfToken: string };
  csrf = body.csrfToken;
  userId = body.userId;
});

afterAll(async () => {
  setRefresherAiProviderForTests(null);
  await db.close();
});

describe("10-Week Systems, C++ & Linux Refresher (direct-link + plan-free AI)", () => {
  it("stays unlinked from main app navigation and command palette", () => {
    const root = process.cwd();
    const navSources = [
      "src/app/(workspace)/layout.tsx",
      "src/app/_components/CommandPalette.tsx",
      "src/app/page.tsx",
    ];
    for (const rel of navSources) {
      const content = fs.readFileSync(path.join(root, rel), "utf8");
      expect(content).not.toContain("/refresher");
    }
  });

  it("loads 5 modules, seeds baseline misconceptions, enforces lab proof-of-work, and resets daily loop on day rollover", async () => {
    const initRes = await refresherGet(req("/api/refresher"));
    expect(initRes.status).toBe(200);
    const init = (await initRes.json()) as {
      curriculum: { modules: unknown[] };
      misconceptions: Array<{ thought: string; source: string }>;
      progress: { overallPercent: number; totalTopicsCount: number; totalLabsCount: number };
    };
    expect(init.curriculum.modules).toHaveLength(5);
    expect(init.progress.totalTopicsCount).toBe(19);
    expect(init.progress.totalLabsCount).toBe(8);
    expect(init.misconceptions).toHaveLength(1);
    expect(init.misconceptions[0]?.source).toBe("seed");

    // Proof-of-Work gate: passive empty lab completion must be rejected with 400
    const emptyProofRes = await refresherPost(
      req("/api/refresher", {
        action: "submit_lab_proof",
        labId: "lab-1-custom-containers",
        commitUrl: "   ",
        benchmarkNote: "",
      }),
    );
    expect(emptyProofRes.status).toBe(400);
    const emptyErr = (await emptyProofRes.json()) as { code?: string };
    expect(emptyErr.code).toBe("PROOF_REQUIRED");

    // Submitting real proof succeeds and updates progress
    const validProofRes = await refresherPost(
      req("/api/refresher", {
        action: "submit_lab_proof",
        labId: "lab-1-custom-containers",
        commitUrl: "https://github.com/Suyash8/cpp-labs/commit/abc1234",
        benchmarkNote: "noexcept move verified: 0 copies across 1M push_backs under ASan",
      }),
    );
    expect(validProofRes.status).toBe(200);
    const afterLab = (await validProofRes.json()) as {
      progress: { completedLabsCount: number; overallPercent: number };
      xpGained?: number;
    };
    expect(afterLab.progress.completedLabsCount).toBe(1);
    expect(afterLab.progress.overallPercent).toBeGreaterThan(0);
    expect(afterLab.xpGained).toBe(40);

    // Daily loop step + tomorrow's exact first task
    await refresherPost(req("/api/refresher", { action: "toggle_daily_step", step: 1 }));
    await refresherPost(
      req("/api/refresher", {
        action: "set_tomorrow_task",
        task: "Inspect vptr layout in GDB with info vtbl",
      }),
    );

    // Complete a topic -> scheduled for +1d Leitner bucket 1
    await refresherPost(
      req("/api/refresher", {
        action: "complete_topic",
        topicId: "cpp-memory-layout",
        completed: true,
      }),
    );

    // Advance clock by 24 hours -> daily loop resets, tomorrowFirstTask persists, topic becomes due!
    nowMs += 24 * 60 * 60 * 1000;
    const nextDayRes = await refresherGet(req("/api/refresher"));
    const nextDay = (await nextDayRes.json()) as {
      state: { dailyLoopSteps: number[]; tomorrowFirstTask: string };
      progress: { dueReviews: Array<{ topicId: string; bucket: number }> };
    };
    expect(nextDay.state.dailyLoopSteps).toEqual([]);
    expect(nextDay.state.tomorrowFirstTask).toBe("Inspect vptr layout in GDB with info vtbl");
    expect(nextDay.progress.dueReviews.map((d) => d.topicId)).toContain("cpp-memory-layout");

    // Recalling advances bucket 1 -> bucket 2 (3d)
    const revRes = await refresherPost(
      req("/api/refresher", {
        action: "review_topic",
        topicId: "cpp-memory-layout",
        remembered: true,
      }),
    );
    const afterRev = (await revRes.json()) as {
      state: { topics: Record<string, { bucket: number }> };
      progress: { dueReviews: unknown[] };
    };
    expect(afterRev.state.topics["cpp-memory-layout"]?.bucket).toBe(2);
    expect(afterRev.progress.dueReviews).toHaveLength(0);
  });

  it("exports Anki CSV with misconceptions and topic keyChecks", async () => {
    await refresherPost(
      req("/api/refresher", {
        action: "add_misconception",
        moduleId: "m2-linux-os",
        topicId: "os-processes-threads",
        thought: "fork() copies all physical RAM pages immediately",
        reality:
          "fork() marks PTEs read-only and shares frames via Copy-on-Write until a write page fault",
        fix: "Expect page-table copy cost + TLB shootdown, not full RSS duplication, on fork()",
      }),
    );

    const csvRes = await refresherAnkiGet(req("/api/refresher/anki"));
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("content-type")).toContain("text/csv");
    const csv = await csvRes.text();
    expect(csv).toContain("Systems::m2-linux-os");
    expect(csv).toContain("Copy-on-Write");
    expect(csv).toContain("sizeof(Derived) calculation");
  });

  it("runs all Systems AI Mentor modes for a Starter user without plan gating or quota consumption", async () => {
    const beforeEnt = await getUserEntitlement(db.orm, userId, nowMs);
    expect(beforeEnt.tier).toBe("starter");
    expect(beforeEnt.aiGenerationsUsed).toBe(0);

    setRefresherAiProviderForTests({
      name: "mock-systems",
      model: "systems-mentor-test",
      async generate(aiReq) {
        if (aiReq.userPrompt.includes("Feynman Memory-Bullet Audit")) {
          return {
            ok: true,
            provider: "mock-systems",
            model: "systems-mentor-test",
            text: JSON.stringify({
              verdict: "misconception_detected",
              scorePct: 72,
              coveredChecks: ["Struct member reordering"],
              missingOrWeakChecks: ["alignof / alignas"],
              precisionCorrections: ["Tail padding aligns total sizeof to max member alignment."],
              followUpProbe: "What is sizeof(struct { char a; double b; char c; }) on x86-64?",
              extractedMisconceptions: [
                {
                  thought: "Struct size equals the sum of member sizes plus internal padding only",
                  reality:
                    "Compilers add tail padding so arrays of the struct keep every element aligned",
                  fix: "Round sizeof(T) up to a multiple of alignof(T)",
                },
              ],
            }),
          };
        }
        return {
          ok: true,
          provider: "mock-systems",
          model: "systems-mentor-test",
          text: JSON.stringify({
            headerSkeleton: "template <typename T> class Vector {};",
            milestones: ["Allocate raw aligned storage", "Move if noexcept"],
            compileCommand:
              "g++ -std=c++20 -O2 -Wall -Wextra -fsanitize=address,undefined lab1.cpp",
            verificationCommands: ["ASAN_OPTIONS=detect_leaks=1 ./a.out"],
            commonTraps: ["Calling T::~T() twice on moved-from slots"],
          }),
        };
      },
    });

    const auditRes = await refresherAiPost(
      req("/api/refresher/ai", {
        mode: "audit_bullets",
        topicId: "cpp-memory-layout",
        bullets: "- Reordering members from largest to smallest cuts internal padding.",
      }),
    );
    expect(auditRes.status).toBe(200);
    const auditBody = (await auditRes.json()) as {
      response: {
        verdict: string;
        extractedMisconceptions: Array<{ thought: string }>;
      };
    };
    expect(auditBody.response.verdict).toBe("misconception_detected");
    expect(auditBody.response.extractedMisconceptions).toHaveLength(1);

    const blueprintRes = await refresherAiPost(
      req("/api/refresher/ai", {
        mode: "lab_blueprint",
        labId: "lab-1-custom-containers",
      }),
    );
    expect(blueprintRes.status).toBe(200);

    // Confirm Starter entitlement & AI quota remain 100% untouched
    const afterEnt = await getUserEntitlement(db.orm, userId, nowMs);
    expect(afterEnt.tier).toBe("starter");
    expect(afterEnt.aiGenerationsUsed).toBe(0);
  });
});
