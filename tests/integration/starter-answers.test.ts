import { GET as contentItemGetHandler } from "@/app/api/content/item/route";
import { describe, expect, it } from "vitest";
import {
  bindRequestContext,
  createAppContext,
  type AppContext,
} from "../../src/app/api/_lib/runtime";
import { POST as signupPostHandler } from "../../src/app/api/auth/signup/route";
import { GET as catalogGetHandler } from "../../src/app/api/catalog/route";
import { parseEnv } from "../../src/infrastructure/config/env";
import { createPgliteDb } from "../../src/infrastructure/db/client";
import { runMigrations } from "../../src/infrastructure/db/migrate";

function makeReq(
  ctx: AppContext,
  urlPath: string,
  options: { method?: string; cookie?: string; body?: unknown } = {},
): Request {
  const headers = new Headers({ origin: "http://localhost:3000" });
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.body !== undefined) headers.set("content-type", "application/json");
  const req = new Request(`http://localhost:3000${urlPath}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  return bindRequestContext(req, ctx);
}

describe("P1-1: Starter tier receives real model answers and rubric checkpoints", () => {
  it("never withholds Core CS model answers or key_points on Starter", async () => {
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
            email: "starter-ans@example.com",
            password: "correct-horse-battery",
            timezone: "UTC",
          },
        }),
      );
      expect(signupRes.status).toBe(201);
      const cookie = (signupRes.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

      const catRes = await catalogGetHandler(makeReq(ctx, "/api/catalog", { cookie }));
      expect(catRes.status).toBe(200);
      const catJson = (await catRes.json()) as {
        entitlementTier: string;
        coreCsCards: Array<{ id: string; locked?: boolean }>;
      };
      expect(catJson.entitlementTier).toBe("starter");
      expect(catJson.coreCsCards.length).toBeGreaterThan(100);
      for (const { id, locked } of catJson.coreCsCards.slice(0, 40)) {
        expect(locked).toBe(false);
        const res = await contentItemGetHandler(
          makeReq(ctx, `/api/content/item?id=${encodeURIComponent(id)}`, { cookie }),
        );
        expect(res.status).toBe(200);
        const card = (await res.json()) as { answer: string; key_points: string[] };
        expect(card.answer).not.toContain("Upgrade to unlock");
        expect(card.answer.length).toBeGreaterThan(10);
        expect(card.key_points.length).toBeGreaterThan(0);
      }
    } finally {
      await db.close();
    }
  });
});
