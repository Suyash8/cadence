import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import {
  bindRequestContext,
  createAppContext,
  type AppContext,
} from "../../src/app/api/_lib/runtime";
import { POST as signupPostHandler } from "../../src/app/api/auth/signup/route";
import { GET as billingStatusGet } from "../../src/app/api/billing/status/route";
import { GET as capabilitiesGet } from "../../src/app/api/capabilities/route";
import {
  MS_PER_DAY_BILLING,
  PLAN_CATALOG,
  TRIAL_DURATION_DAYS,
} from "../../src/domain/engine/entitlements";
import {
  getUserEntitlement,
  grantSignupTrial,
} from "../../src/infrastructure/billing/entitlement-service";
import { parseEnv } from "../../src/infrastructure/config/env";
import { createPgliteDb } from "../../src/infrastructure/db/client";
import { runMigrations } from "../../src/infrastructure/db/migrate";
import {
  itemState,
  profileSnapshot,
  skillState,
  userEntitlements,
  users,
} from "../../src/infrastructure/db/schema";

function makeReq(
  ctx: AppContext,
  urlPath: string,
  options: { method?: string; cookie?: string; csrf?: string; body?: unknown } = {},
): Request {
  const headers = new Headers({ origin: "http://localhost:3000" });
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.csrf) headers.set("x-csrf-token", options.csrf);
  if (options.body !== undefined) headers.set("content-type", "application/json");
  const req = new Request(`http://localhost:3000${urlPath}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  return bindRequestContext(req, ctx);
}

function makeEnv(trialFlag: "true" | "false" | undefined) {
  return parseEnv({
    DATABASE_URL: "pglite://memory",
    ALLOW_SIGNUP: "true",
    NODE_ENV: "test",
    COOKIE_SECURE: "false",
    ...(trialFlag === undefined ? {} : { TRIAL_SIGNUP_ENABLED: trialFlag }),
  });
}

interface SignupBody {
  userId: string;
  email: string;
  csrfToken: string;
  trialEndsAt: number | null;
}

async function signup(
  ctx: AppContext,
  email: string,
): Promise<{ status: number; cookie: string; body: SignupBody }> {
  const res = await signupPostHandler(
    makeReq(ctx, "/api/auth/signup", {
      method: "POST",
      body: { email, password: "correct-horse-battery", timezone: "UTC" },
    }),
  );
  const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  const body = (await res.json()) as SignupBody;
  return { status: res.status, cookie, body };
}

describe("Signup trial: 14 days of Pro, no card, degrading to Starter", () => {
  const saved = {
    TRIAL_SIGNUP_ENABLED: process.env.TRIAL_SIGNUP_ENABLED,
    LOCAL_OWNER_ELITE_BYPASS: process.env.LOCAL_OWNER_ELITE_BYPASS,
  };

  afterEach(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("flag on: a new account gets Pro with an end date shown at signup and on the paywall", async () => {
    delete process.env.LOCAL_OWNER_ELITE_BYPASS;
    process.env.TRIAL_SIGNUP_ENABLED = "true";

    const db = createPgliteDb();
    await runMigrations(db);
    const nowMs = Date.UTC(2026, 11, 1, 9, 0, 0);
    const expectedEnd = nowMs + TRIAL_DURATION_DAYS * MS_PER_DAY_BILLING;
    const ctx = createAppContext({ db, env: makeEnv("true"), clock: { nowMs: () => nowMs } });

    try {
      const { status, cookie, body } = await signup(ctx, "trial@example.com");
      expect(status).toBe(201);
      // The end date is returned by signup itself, so it is on screen at signup.
      expect(body.trialEndsAt).toBe(expectedEnd);

      const ent = await getUserEntitlement(db.orm, body.userId, nowMs);
      expect(ent.tier).toBe("pro");
      expect(ent.storedTier).toBe("pro");
      expect(ent.trialState).toBe("active");
      expect(ent.trialStartedAt).toBe(nowMs);
      expect(ent.trialEndsAt).toBe(expectedEnd);
      expect(ent.trialConsumedAt).toBe(nowMs);
      expect(ent.trialDaysRemaining).toBe(TRIAL_DURATION_DAYS);
      expect(ent.billingRail).toBe("none");
      expect(ent.currentPeriodEnd).toBe(expectedEnd);
      // Pro quotas, not Starter's, for the length of the trial.
      expect(ent.aiGenerationsLimit).toBe(PLAN_CATALOG.pro.directAiMonthlyLimit);
      expect(ent.remoteRunsLimit).toBe(PLAN_CATALOG.pro.remoteSandboxDailyLimit);

      // Same end date reaches the paywall and settings through the existing billing payload.
      const statusRes = await billingStatusGet(
        makeReq(ctx, "/api/billing/status", { cookie }),
      );
      expect(statusRes.status).toBe(200);
      const payload = (await statusRes.json()) as {
        entitlement: { tier: string; trialState: string; trialEndsAt: number | null };
      };
      expect(payload.entitlement.tier).toBe("pro");
      expect(payload.entitlement.trialState).toBe("active");
      expect(payload.entitlement.trialEndsAt).toBe(expectedEnd);

      // And the signup page can state the offer before the account exists.
      const caps = (await (await capabilitiesGet()).json()) as {
        trialEnabled: boolean;
        trialDays: number;
      };
      expect(caps.trialEnabled).toBe(true);
      expect(caps.trialDays).toBe(TRIAL_DURATION_DAYS);
    } finally {
      await db.close();
    }
  });

  it("one trial per account: a second grant is refused and the end date never moves", async () => {
    delete process.env.LOCAL_OWNER_ELITE_BYPASS;
    process.env.TRIAL_SIGNUP_ENABLED = "true";

    const db = createPgliteDb();
    await runMigrations(db);
    const nowMs = Date.UTC(2026, 11, 1, 9, 0, 0);
    const ctx = createAppContext({ db, env: makeEnv("true"), clock: { nowMs: () => nowMs } });

    try {
      const { status, body } = await signup(ctx, "once@example.com");
      expect(status).toBe(201);
      const firstEnd = body.trialEndsAt;
      expect(firstEnd).not.toBeNull();

      // Five days later the same account asks again, by any path.
      const laterMs = nowMs + 5 * MS_PER_DAY_BILLING;
      const second = await grantSignupTrial(db.orm, { userId: body.userId, nowMs: laterMs });
      expect(second.granted).toBe(false);
      expect(second.trialEndsAt).toBe(firstEnd);

      const ent = await getUserEntitlement(db.orm, body.userId, laterMs);
      expect(ent.trialEndsAt).toBe(firstEnd);
      expect(ent.trialStartedAt).toBe(nowMs);

      // One row per account, so the trial cannot be re-earned by clearing a browser.
      const rows = await db.orm
        .select()
        .from(userEntitlements)
        .where(eq(userEntitlements.userId, body.userId));
      expect(rows.length).toBe(1);

      // And a second account cannot be created over the same email to start over.
      const duplicate = await signup(ctx, "once@example.com");
      expect(duplicate.status).toBe(409);
    } finally {
      await db.close();
    }
  });

  it("at expiry the tier is Starter and the plan, streak, mastery and card rows are untouched", async () => {
    delete process.env.LOCAL_OWNER_ELITE_BYPASS;
    process.env.TRIAL_SIGNUP_ENABLED = "true";

    const db = createPgliteDb();
    await runMigrations(db);
    const nowMs = Date.UTC(2026, 11, 1, 9, 0, 0);
    const endsAt = nowMs + TRIAL_DURATION_DAYS * MS_PER_DAY_BILLING;
    const ctx = createAppContext({ db, env: makeEnv("true"), clock: { nowMs: () => nowMs } });

    try {
      const { status, body } = await signup(ctx, "expiry@example.com");
      expect(status).toBe(201);
      const userId = body.userId;

      // Give the account real work to preserve: a streak state, a review card, and its plan
      // settings (track, sprint length) on the user row.
      await db.orm
        .update(profileSnapshot)
        .set({ consecutiveSlips: 3, sprintDayCounter: 4, throttlePercent: 100 })
        .where(eq(profileSnapshot.userId, userId));
      await db.orm.insert(itemState).values({
        userId,
        itemId: "item-1",
        subskills: ["sql.joins"],
        stability: 4.2,
        difficulty: 5.1,
        elapsedDays: 2,
        scheduledDays: 6,
        reps: 3,
        lapses: 1,
        state: "Review",
        lastReviewMs: nowMs,
        dueMs: endsAt + 6 * MS_PER_DAY_BILLING,
      });

      const snapshot = async () => ({
        user: await db.orm.select().from(users).where(eq(users.id, userId)),
        streak: await db.orm
          .select()
          .from(profileSnapshot)
          .where(eq(profileSnapshot.userId, userId)),
        mastery: await db.orm.select().from(skillState).where(eq(skillState.userId, userId)),
        cards: await db.orm.select().from(itemState).where(eq(itemState.userId, userId)),
      });

      const before = await snapshot();
      expect(before.mastery.length).toBeGreaterThan(0);
      expect(before.cards.length).toBe(1);
      expect(before.streak[0]?.consecutiveSlips).toBe(3);

      // Still Pro at the instant the trial ends.
      expect((await getUserEntitlement(db.orm, userId, endsAt)).tier).toBe("pro");

      // First millisecond after it ends: Starter, with no lockout and no data loss.
      const after = await getUserEntitlement(db.orm, userId, endsAt + 1);
      expect(after.tier).toBe("starter");
      expect(after.status).toBe("active");
      expect(after.trialState).toBe("expired");
      expect(after.trialEndsAt).toBe(endsAt);
      expect(after.aiGenerationsLimit).toBe(PLAN_CATALOG.starter.directAiMonthlyLimit);
      expect(after.remoteRunsLimit).toBe(PLAN_CATALOG.starter.remoteSandboxDailyLimit);

      // Resolving the downgrade writes nothing: plan, streak, mastery and cards are identical.
      expect(await snapshot()).toEqual(before);
    } finally {
      await db.close();
    }
  });

  it("flag off: signup behaves exactly as it does today and writes no entitlement row", async () => {
    delete process.env.LOCAL_OWNER_ELITE_BYPASS;
    delete process.env.TRIAL_SIGNUP_ENABLED;

    const db = createPgliteDb();
    await runMigrations(db);
    const nowMs = Date.UTC(2026, 11, 1, 9, 0, 0);
    const ctx = createAppContext({ db, env: makeEnv(undefined), clock: { nowMs: () => nowMs } });

    try {
      const { status, cookie, body } = await signup(ctx, "no-trial@example.com");
      expect(status).toBe(201);
      expect(body.trialEndsAt).toBeNull();

      const rows = await db.orm
        .select()
        .from(userEntitlements)
        .where(eq(userEntitlements.userId, body.userId));
      expect(rows.length).toBe(0);

      const ent = await getUserEntitlement(db.orm, body.userId, nowMs);
      expect(ent.tier).toBe("starter");
      expect(ent.storedTier).toBe("starter");
      expect(ent.trialState).toBe("none");
      expect(ent.trialEndsAt).toBeNull();
      expect(ent.trialConsumedAt).toBeNull();
      expect(ent.aiGenerationsLimit).toBe(PLAN_CATALOG.starter.directAiMonthlyLimit);

      const statusRes = await billingStatusGet(
        makeReq(ctx, "/api/billing/status", { cookie }),
      );
      const payload = (await statusRes.json()) as {
        entitlement: { tier: string; trialState: string; trialEndsAt: number | null };
      };
      expect(payload.entitlement.tier).toBe("starter");
      expect(payload.entitlement.trialState).toBe("none");
      expect(payload.entitlement.trialEndsAt).toBeNull();

      const caps = (await (await capabilitiesGet()).json()) as { trialEnabled: boolean };
      expect(caps.trialEnabled).toBe(false);
    } finally {
      await db.close();
    }
  });
});
