import { describe, expect, it } from "vitest";
import {
  bindRequestContext,
  createAppContext,
  type AppContext,
} from "../../src/app/api/_lib/runtime";
import { POST as signupPostHandler } from "../../src/app/api/auth/signup/route";
import {
  GET as diagnosticGetHandler,
  POST as diagnosticPostHandler,
} from "../../src/app/api/diagnostic/route";
import { GET as profileGetHandler } from "../../src/app/api/profile/route";
import { parseEnv } from "../../src/infrastructure/config/env";
import { createPgliteDb } from "../../src/infrastructure/db/client";
import { runMigrations } from "../../src/infrastructure/db/migrate";
import { translateSkillTelemetry } from "../../src/lib/ux/telemetryTranslator";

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

function extractCookiePair(setCookie: string | null): string {
  if (!setCookie) throw new Error("Missing set-cookie header");
  return setCookie.split(";")[0] ?? "";
}

describe("P0-4: Evidence-gated pass odds and diagnostic calibration", () => {
  it("suppresses bare pass probability on empty evidence and marks probed diagnostic nodes as calibrated vs untouched", async () => {
    const db = createPgliteDb();
    await runMigrations(db);
    const env = parseEnv({
      DATABASE_URL: "pglite://memory",
      ALLOW_SIGNUP: "true",
      NODE_ENV: "test",
      APP_ORIGIN: "http://localhost:3000",
      COOKIE_SECURE: "false",
    });
    const ctx = createAppContext({ db, env });

    try {
      const signupRes = await signupPostHandler(
        makeReq(ctx, "/api/auth/signup", {
          method: "POST",
          body: {
            email: "odds-test@example.com",
            password: "correct-horse-battery",
            timezone: "UTC",
          },
        }),
      );
      expect(signupRes.status).toBe(201);
      const cookie = extractCookiePair(signupRes.headers.get("set-cookie"));
      const { csrfToken } = (await signupRes.json()) as { csrfToken: string };

      // 1. Fresh account: zero evidence -> simulation is null, status is insufficient_signal
      const emptyProfileRes = await profileGetHandler(makeReq(ctx, "/api/profile", { cookie }));
      expect(emptyProfileRes.status).toBe(200);
      const emptyProfile = (await emptyProfileRes.json()) as {
        calibratedSkillCount: number;
        evidenceThreshold: number;
        evidenceStatus: string;
        measurement: {
          totalSkills: number;
          assessedSkillCount: number;
          verifiedSkillCount: number;
          meanAssessedMasteryPct: number | null;
          evidenceThreshold: number;
          oddsUnlocked: boolean;
        };
        simulation: unknown;
        sensitivity: unknown[];
      };
      expect(emptyProfile.calibratedSkillCount).toBe(0);
      expect(emptyProfile.evidenceStatus).toBe("insufficient_signal");
      expect(emptyProfile.measurement.assessedSkillCount).toBe(0);
      expect(emptyProfile.measurement.meanAssessedMasteryPct).toBeNull();
      expect(emptyProfile.measurement.oddsUnlocked).toBe(false);
      expect(emptyProfile.simulation).toBeNull();
      expect(emptyProfile.sensitivity).toEqual([]);

      // 2. Answer 1 diagnostic MCQ and verify probed node becomes calibrated while untouched nodes remain Untouched
      const nextStepRes = await diagnosticGetHandler(
        makeReq(ctx, "/api/diagnostic?skipCoding=true", {
          method: "GET",
          cookie,
        }),
      );
      expect(nextStepRes.status).toBe(200);
      const nextStep = (await nextStepRes.json()) as {
        stepType: string;
        item?: { id: string; subskill_id: string };
      };
      expect(nextStep.stepType).toBe("mcq");
      expect(nextStep.item).toBeDefined();

      const answerRes = await diagnosticPostHandler(
        makeReq(ctx, "/api/diagnostic", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: {
            action: "answer_mcq",
            itemId: nextStep.item!.id,
            selectedIndex: 0,
            responseTimeMs: 4000,
            clientEventId: "diag-mcq-1",
          },
        }),
      );
      expect(answerRes.status).toBe(200);

      const afterProfileRes = await profileGetHandler(makeReq(ctx, "/api/profile", { cookie }));
      const afterProfile = (await afterProfileRes.json()) as {
        calibratedSkillCount: number;
        skills: Array<{
          id: string;
          p_mastery: number;
          counted_solves: number;
          last_evidence_at: number | null;
        }>;
      };
      expect(afterProfile.calibratedSkillCount).toBeGreaterThanOrEqual(1);
      const probed = afterProfile.skills.find((s) => s.id === nextStep.item!.subskill_id);
      const untouched = afterProfile.skills.find((s) => s.last_evidence_at === null);
      expect(probed?.last_evidence_at).not.toBeNull();
      expect(untouched).toBeDefined();

      const probedStatus = translateSkillTelemetry({
        pKnown: probed!.p_mastery,
        stabilityDays: 2,
        hoursUntilBelow80: 24,
        isTopBottleneck: false,
        marginalOddsGainPct: 2,
        attempts: probed!.counted_solves,
        hasEvidence: probed!.last_evidence_at !== null,
      });
      expect(probedStatus.kind).not.toBe("uncalibrated");

      const untouchedStatus = translateSkillTelemetry({
        pKnown: untouched!.p_mastery,
        stabilityDays: 0,
        hoursUntilBelow80: 0,
        isTopBottleneck: false,
        marginalOddsGainPct: 0,
        attempts: 0,
        hasEvidence: false,
      });
      expect(untouchedStatus.label).toBe("Not started");
    } finally {
      await db.close();
    }
  });
});
