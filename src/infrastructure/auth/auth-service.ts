import { eq } from "drizzle-orm";
import crypto from "node:crypto";
import { createInitialEngineState, type EngineConfig, type SkillDag } from "@/domain/engine";
import { isSignupTrialEnabled } from "@/domain/engine/entitlements";
import { grantSignupTrial } from "../billing/entitlement-service";
import type { CadenceEnv } from "../config/env";
import type { CadenceDb, DrizzleDb } from "../db/client";
import { users } from "../db/schema";
import { createPostgresRepositories } from "../repositories/postgres-repositories";
import { constantTimeEqual } from "./csrf";
import { MAX_PASSWORD_LENGTH, hashPassword, verifyDummyPassword, verifyPassword } from "./password";
import {
  RATE_LIMIT_EMAIL_MAX_FAILURES,
  RATE_LIMIT_SIGNUP_MAX_ATTEMPTS,
  PostgresRateLimiter,
  buildLoginEmailRateLimitKey,
  buildLoginRateLimitKey,
  buildSignupRateLimitKey,
} from "./rate-limiter";
import { createSession, type CreatedSession } from "./session";

export interface SignupInput {
  email: string;
  password: string;
  inviteCode?: string;
  timezone?: string;
  ip?: string;
}

export interface LoginInput {
  email: string;
  password: string;
  ip: string;
}

export type AuthResult =
  | {
      ok: true;
      userId: string;
      email: string;
      createdSession: CreatedSession;
      /** Set only when the signup trial was granted; the visible end date for signup. */
      trialEndsAt?: number | null;
    }
  | { ok: false; status: number; error: string; retryAfterSeconds?: number };

const DEFAULT_USER_CONFIG: EngineConfig = {
  track_id: "systems-backend",
  sprint_days: 15,
  sprint_daily_minutes: 120,
  maintenance_daily_minutes: 60,
  timezone: "UTC",
  rollover_hour: 4,
  target_language: "python",
};

function isInviteCodeValid(provided: string | undefined, validCodes: readonly string[]): boolean {
  if (!provided || validCodes.length === 0) return false;
  let matched = false;
  for (const code of validCodes) {
    if (constantTimeEqual(provided, code)) {
      matched = true;
    }
  }
  return matched;
}

export async function signupUser(
  db: CadenceDb,
  input: SignupInput,
  // The trial flag is optional here rather than required: it defaults to off everywhere else, and
  // making every existing caller pass it turns one feature into a change at nine call sites.
  env: Pick<CadenceEnv, "ALLOW_SIGNUP" | "INVITE_CODES"> & {
    TRIAL_SIGNUP_ENABLED?: CadenceEnv["TRIAL_SIGNUP_ENABLED"];
  },
  dag: SkillDag,
  nowMs: number,
): Promise<AuthResult> {
  if (env.ALLOW_SIGNUP === "false") {
    return { ok: false, status: 403, error: "Signups are disabled on this server." };
  }

  const rateLimiter = new PostgresRateLimiter(db);
  const signupKey = input.ip ? buildSignupRateLimitKey(input.ip) : null;
  if (signupKey) {
    const signupLimit = await rateLimiter.check(signupKey, nowMs, RATE_LIMIT_SIGNUP_MAX_ATTEMPTS);
    if (!signupLimit.allowed) {
      return {
        ok: false,
        status: 429,
        error: "Too many sign-up attempts. Wait a few minutes.",
        retryAfterSeconds: signupLimit.retryAfterSeconds,
      };
    }
  }

  if (env.ALLOW_SIGNUP === "invite" && !isInviteCodeValid(input.inviteCode, env.INVITE_CODES)) {
    if (signupKey) {
      await rateLimiter.recordFailure(signupKey, nowMs, RATE_LIMIT_SIGNUP_MAX_ATTEMPTS);
    }
    return { ok: false, status: 403, error: "Valid invite code is required." };
  }

  const normalizedEmail = input.email.trim().toLowerCase();
  const emailValid =
    normalizedEmail.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail);
  if (!emailValid || input.password.length < 8 || input.password.length > MAX_PASSWORD_LENGTH) {
    return { ok: false, status: 400, error: "Invalid signup details." };
  }

  const existing = await db.orm
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);
  if (existing[0]) {
    await verifyDummyPassword(input.password);
    if (signupKey) {
      await rateLimiter.recordFailure(signupKey, nowMs, RATE_LIMIT_SIGNUP_MAX_ATTEMPTS);
    }
    return { ok: false, status: 409, error: "Unable to create account with provided details." };
  }

  const userId = crypto.randomUUID();
  const passwordHash = await hashPassword(input.password);
  const config: EngineConfig = {
    ...DEFAULT_USER_CONFIG,
    timezone: input.timezone ?? "UTC",
  };
  const initialState = createInitialEngineState(dag, config, { nowMs: () => nowMs });
  const repos = createPostgresRepositories(db);

  let createdSession: CreatedSession;
  let trialEndsAt: number | null = null;
  const trialEnabled = isSignupTrialEnabled(env.TRIAL_SIGNUP_ENABLED);
  try {
    createdSession = await db.withTransaction(async (tx) => {
      await tx.insert(users).values({
        id: userId,
        email: normalizedEmail,
        passwordHash,
        targetLanguage: config.target_language,
        trackId: config.track_id,
        loopProfileId: "standard-swe-loop",
        sprintDays: config.sprint_days,
        sprintDailyMinutes: config.sprint_daily_minutes,
        maintenanceDailyMinutes: config.maintenance_daily_minutes,
        timezone: config.timezone,
        rolloverHour: config.rollover_hour,
        leetcodeUsername: null,
        onboardingCompleted: false,
        createdAt: nowMs,
        updatedAt: nowMs,
      });

      await repos.skills.upsertSkills(userId, Object.values(initialState.skills), tx);
      await repos.snapshot.upsertSnapshot(
        userId,
        {
          userId,
          stateVersion: initialState.state_version,
          engineVersion: initialState.engine_version,
          consecutiveSlips: initialState.consecutive_slips,
          throttlePercent: initialState.throttle_percent,
          sprintDayCounter: initialState.sprint_day_counter,
          lastActiveLocalDate: initialState.last_active_local_date,
          carryOver: initialState.carry_over_items,
          probeQueue: initialState.probe_queue,
          pairProbeTimestamps: initialState.pair_probe_timestamps,
          subskillProbeTimestamps: initialState.subskill_probe_timestamps,
          dailyProbeCounts: initialState.daily_probe_counts,
          planHints: initialState.plan_hints,
          updatedAt: nowMs,
        },
        tx,
      );

      // The trial is written inside the signup transaction, so an account that exists either
      // has its trial or the whole signup rolled back. Flag off writes no entitlement row at
      // all, which is exactly the behaviour before this feature.
      if (trialEnabled) {
        const granted = await grantSignupTrial(tx as unknown as DrizzleDb, { userId, nowMs });
        trialEndsAt = granted.trialEndsAt;
      }

      return createSession(db, userId, normalizedEmail, nowMs, tx);
    });
  } catch (err) {
    const pgErr = err as { code?: string; cause?: { code?: string } };
    if (pgErr?.code === "23505" || pgErr?.cause?.code === "23505") {
      if (signupKey) {
        await rateLimiter.recordFailure(signupKey, nowMs, RATE_LIMIT_SIGNUP_MAX_ATTEMPTS);
      }
      return { ok: false, status: 409, error: "Unable to create account with provided details." };
    }
    throw err;
  }

  if (signupKey) {
    await rateLimiter.recordFailure(signupKey, nowMs, RATE_LIMIT_SIGNUP_MAX_ATTEMPTS);
  }
  return { ok: true, userId, email: normalizedEmail, createdSession, trialEndsAt };
}

export async function loginUser(
  db: CadenceDb,
  input: LoginInput,
  nowMs: number,
): Promise<AuthResult> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const rateLimiter = new PostgresRateLimiter(db);
  const ipEmailKey = buildLoginRateLimitKey(input.ip, normalizedEmail);
  const emailOnlyKey = buildLoginEmailRateLimitKey(normalizedEmail);

  const [ipLimit, emailLimit] = await Promise.all([
    rateLimiter.check(ipEmailKey, nowMs),
    rateLimiter.check(emailOnlyKey, nowMs, RATE_LIMIT_EMAIL_MAX_FAILURES),
  ]);
  if (!ipLimit.allowed || !emailLimit.allowed) {
    return {
      ok: false,
      status: 429,
      error: "Too many sign-in attempts. Wait a few minutes.",
      retryAfterSeconds: Math.max(ipLimit.retryAfterSeconds, emailLimit.retryAfterSeconds),
    };
  }

  if (input.password.length > MAX_PASSWORD_LENGTH) {
    await Promise.all([
      rateLimiter.recordFailure(ipEmailKey, nowMs),
      rateLimiter.recordFailure(emailOnlyKey, nowMs, RATE_LIMIT_EMAIL_MAX_FAILURES),
    ]);
    return { ok: false, status: 401, error: "Invalid email or password." };
  }

  const rows = await db.orm.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
  const user = rows[0];

  if (!user) {
    await verifyDummyPassword(input.password);
    await Promise.all([
      rateLimiter.recordFailure(ipEmailKey, nowMs),
      rateLimiter.recordFailure(emailOnlyKey, nowMs, RATE_LIMIT_EMAIL_MAX_FAILURES),
    ]);
    return { ok: false, status: 401, error: "Invalid email or password." };
  }

  const valid = await verifyPassword(user.passwordHash, input.password);
  if (!valid) {
    await Promise.all([
      rateLimiter.recordFailure(ipEmailKey, nowMs),
      rateLimiter.recordFailure(emailOnlyKey, nowMs, RATE_LIMIT_EMAIL_MAX_FAILURES),
    ]);
    return { ok: false, status: 401, error: "Invalid email or password." };
  }

  await Promise.all([rateLimiter.reset(ipEmailKey), rateLimiter.reset(emailOnlyKey)]);
  const createdSession = await createSession(db, user.id, user.email, nowMs);
  return { ok: true, userId: user.id, email: user.email, createdSession };
}
