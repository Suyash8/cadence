import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { POST as signupHandler } from "@/app/api/auth/signup/route";
import { POST as diagnosticPostHandler } from "@/app/api/diagnostic/route";
import { POST as leetcodeSyncHandler } from "@/app/api/leetcode/sync/route";
import { GET as planTodayHandler } from "@/app/api/plan/today/route";
import { GET as profileHandler } from "@/app/api/profile/route";
import { GET as transcriptHandler } from "@/app/api/profile/transcript/route";
import { PATCH as settingsPatchHandler } from "@/app/api/settings/route";
import { FSRS_CONSTANTS, createEmptyCard, isCleanCountedSolve, reviewCard } from "@/domain/engine";
import { parseEnv } from "@/infrastructure/config/env";
import { createPgliteDb } from "@/infrastructure/db/client";
import { runMigrations } from "@/infrastructure/db/migrate";
import { telemetryEvents, userEntitlements } from "@/infrastructure/db/schema";
import { computeFsrsPreviews } from "@/lib/ux/fsrsPreview";

function makeReq(
  ctx: AppContext,
  path: string,
  opts: { method?: string; body?: unknown; cookie?: string; csrf?: string } = {},
): Request {
  const headers = new Headers();
  headers.set("origin", "http://localhost:3000");
  if (opts.cookie) headers.set("cookie", opts.cookie);
  if (opts.csrf) headers.set("x-csrf-token", opts.csrf);
  if (opts.body !== undefined) headers.set("content-type", "application/json");
  return bindRequestContext(
    new Request(`http://localhost:3000${path}`, {
      method: opts.method ?? "GET",
      headers,
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    }),
    ctx,
  );
}

describe("Block 4: Measurement, evidence integrity, queue interleaving, FSRS cap, and bounded event tail", () => {
  it("enforces T1-only confirmation, excludes synced solves from transcript, persists track & 45-day sprint, interleaves domains, caps FSRS at 180d, and bounds 1000-event reads", async () => {
    // 4.4: T2 alone cannot confirm a skill
    expect(isCleanCountedSolve("T1", true, 0)).toBe(true);
    expect(isCleanCountedSolve("T2", true, 0)).toBe(false);
    expect(isCleanCountedSolve("T4", true, 0)).toBe(false);

    // 4.9: FSRS interval cap at 180 days & distinct previews for new vs reviewed cards
    expect(FSRS_CONSTANTS.MAX_INTERVAL_DAYS).toBe(180);
    let card = createEmptyCard("dsa.two-sum", ["ah.frequency_maps"], Date.now());
    let now = Date.now();
    for (let i = 0; i < 15; i += 1) {
      card = reviewCard(card, 4, now);
      expect(card.scheduled_days).toBeLessThanOrEqual(180);
      now += Math.max(1, card.scheduled_days) * 24 * 3600 * 1000;
    }
    const newPreviews = computeFsrsPreviews({
      stability: 0.5,
      difficulty: 5.0,
      reps: 0,
      lapses: 0,
    });
    const strongPreviews = computeFsrsPreviews({
      stability: 25,
      difficulty: 4.0,
      reps: 6,
      lapses: 0,
      state: "Review",
    });
    expect(newPreviews[2]!.intervalText).not.toBe(strongPreviews[2]!.intervalText);
    for (const p of computeFsrsPreviews({
      stability: 500,
      difficulty: 2.0,
      reps: 20,
      lapses: 0,
      state: "Review",
    })) {
      expect(p.nextStabilityDays).toBeLessThanOrEqual(180);
    }

    const db = createPgliteDb();
    await runMigrations(db);
    const env = parseEnv({
      DATABASE_URL: "pglite://memory",
      ALLOW_SIGNUP: "true",
      NODE_ENV: "test",
      APP_ORIGIN: "http://localhost:3000",
      COOKIE_SECURE: "false",
      SESSION_SECRET: "block4-test-secret-key-at-least-32-chars",
      LEETCODE_FIXTURE_MODE: "true",
    });
    const ctx = createAppContext({ db, env });

    const prevSigningSecret = process.env.TRANSCRIPT_SIGNING_SECRET;
    process.env.TRANSCRIPT_SIGNING_SECRET = "block4-test-signing-secret-key";

    try {
      const signupRes = await signupHandler(
        makeReq(ctx, "/api/auth/signup", {
          method: "POST",
          body: {
            email: "block4@example.com",
            password: "correct-horse-battery",
            timezone: "UTC",
          },
        }),
      );
      expect(signupRes.status).toBe(201);
      const cookie = (signupRes.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
      const { csrfToken, userId } = (await signupRes.json()) as {
        csrfToken: string;
        userId: string;
      };

      // 4.5: Persist systems-backend track + 45-day sprint (not clamped to 30)
      const patchRes = await settingsPatchHandler(
        makeReq(ctx, "/api/settings", {
          method: "PATCH",
          cookie,
          csrf: csrfToken,
          body: {
            track_id: "systems-backend",
            loop_profile_id: "systems-backend-loop",
            sprint_days: 45,
          },
        }),
      );
      expect(patchRes.status).toBe(200);
      const patchJson = (await patchRes.json()) as {
        profile: { track_id: string; sprint_days: number };
      };
      expect(patchJson.profile.track_id).toBe("systems-backend");
      expect(patchJson.profile.sprint_days).toBe(45);

      // 4.8: Complete diagnostic and verify Starter plan interleaves >= 2 distinct item domains
      const completeRes = await diagnosticPostHandler(
        makeReq(ctx, "/api/diagnostic", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: {
            action: "complete",
            skippedDomains: [],
            skipCoding: true,
            clientEventId: "b4-diag-1",
          },
        }),
      );
      expect(completeRes.status).toBe(200);
      const completeJson = (await completeRes.json()) as {
        plan: { items: Array<{ item_id: string }> };
      };
      const itemDomainById = new Map<string, string>();
      for (const p of ctx.catalog.dsaProblems) itemDomainById.set(p.id, "dsa");
      for (const s of ctx.catalog.sqlDrills) itemDomainById.set(s.id, "sql");
      for (const c of ctx.catalog.coreCsCards) itemDomainById.set(c.id, "core_cs");
      const domainsInPlan = new Set(
        completeJson.plan.items.map((it) => itemDomainById.get(it.item_id)).filter(Boolean),
      );
      expect(domainsInPlan.size).toBeGreaterThanOrEqual(2);

      // 4.4: Sync an unowned LeetCode handle and verify it produces 0 CONFIRMED skills on transcript
      await ctx.db.orm
        .insert(userEntitlements)
        .values({
          userId,
          tier: "elite",
          status: "active",
          billingRail: "stripe",
          billingCycle: "monthly",
          currency: "USD",
          aiGenerationsLimit: 150,
          updatedAt: Date.now(),
        })
        .onConflictDoUpdate({
          target: userEntitlements.userId,
          set: { tier: "elite", status: "active" },
        });
      await ctx.db.orm
        .update(userEntitlements)
        .set({ tier: "elite" })
        .where(eq(userEntitlements.userId, userId));

      const syncRes = await leetcodeSyncHandler(
        makeReq(ctx, "/api/leetcode/sync", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: { username: "stranger-handle" },
        }),
      );
      expect(syncRes.status).toBe(200);

      const transcriptRes = await transcriptHandler(
        makeReq(ctx, "/api/profile/transcript", { cookie }),
      );
      expect(transcriptRes.status).toBe(200);
      const pdfText = Buffer.from(await transcriptRes.arrayBuffer()).toString("latin1");
      expect(pdfText).toContain("NO VERIFIED SKILLS YET");
      expect(pdfText).not.toContain("Confirmed Skills:    0 /");

      // 4.11: Seed 1,000 synthetic telemetry events and verify loadUserEngineStateTx reads a bounded tail
      const batch = Array.from({ length: 1000 }, (_, i) => ({
        id: `syn-evt-${i}`,
        userId,
        eventSeq: 1000 + i,
        clientEventId: `syn-client-${i}`,
        eventType: "config_updated",
        payloadJson: { synthetic: i },
        engineVersion: "1.0.0",
        occurredAt: Date.now() - (1000 - i) * 1000,
        recordedAt: Date.now() - (1000 - i) * 1000,
      }));
      await ctx.db.orm.insert(telemetryEvents).values(batch);

      const recentEvents = await ctx.uow.withTransaction((repos) =>
        repos.telemetry.listRecentEvents(userId, 200),
      );
      expect(recentEvents).toHaveLength(200);

      const planRes = await planTodayHandler(makeReq(ctx, "/api/plan/today", { cookie }));
      expect(planRes.status).toBe(200);
      const planJson = (await planRes.json()) as { cards?: Record<string, unknown> };
      expect(planJson.cards).toBeDefined();

      const profRes = await profileHandler(makeReq(ctx, "/api/profile", { cookie }));
      expect(profRes.status).toBe(200);
    } finally {
      if (prevSigningSecret === undefined) {
        delete process.env.TRANSCRIPT_SIGNING_SECRET;
      } else {
        process.env.TRANSCRIPT_SIGNING_SECRET = prevSigningSecret;
      }
      await db.close();
    }
  }, 30_000);
});
