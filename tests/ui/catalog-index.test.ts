import { describe, expect, it } from "vitest";
import { GET as catalogGetHandler } from "../../src/app/api/catalog/route";
import { GET as itemGetHandler } from "../../src/app/api/content/item/route";
import { POST as signupPostHandler } from "../../src/app/api/auth/signup/route";
import {
  bindRequestContext,
  createAppContext,
  type AppContext,
} from "../../src/app/api/_lib/runtime";
import { createFileContentCatalog } from "../../src/infrastructure/adapters/content-catalog";
import { parseEnv } from "../../src/infrastructure/config/env";
import { createPgliteDb } from "../../src/infrastructure/db/client";
import { runMigrations } from "../../src/infrastructure/db/migrate";

function makeReq(
  ctx: AppContext,
  urlPath: string,
  options: { method?: string; body?: unknown; cookie?: string } = {},
): Request {
  const headers = new Headers({ origin: "http://localhost:3000", host: "localhost:3000" });
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.body !== undefined) headers.set("content-type", "application/json");
  const init: RequestInit = { method: options.method ?? "GET", headers };
  if (options.body !== undefined) {
    init.body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
  }
  return bindRequestContext(new Request(`http://localhost:3000${urlPath}`, init), ctx);
}

function cookiePair(setCookieHeader: string | null): string {
  if (!setCookieHeader) throw new Error("Missing Set-Cookie header");
  return setCookieHeader.split(";")[0]!;
}

interface CatalogBody {
  items: Array<Record<string, unknown>>;
  dagNodes: Array<Record<string, unknown>>;
  coreCsCards: Array<Record<string, unknown>>;
  sqlDrills: Array<Record<string, unknown>>;
}

describe("catalog index and per-item content", () => {
  it(
    "ships the index without per-item content, and serves that content for one unlocked item",
    { timeout: 30_000 },
    async () => {
      const db = createPgliteDb();
      try {
        await runMigrations(db);
        const catalog = createFileContentCatalog();
        const env = parseEnv({
          DATABASE_URL: "pglite://mem",
          APP_URL: "http://localhost:3000",
          COOKIE_SECURE: "false",
          ALLOW_SIGNUP: "true",
        });
        let seq = 0;
        const ctx = createAppContext({
          db,
          env,
          catalog,
          clock: { nowMs: () => 1_767_260_000_000 },
          idGen: { nextId: () => `catalog-index-${++seq}` },
        });

        const signup = await signupPostHandler(
          makeReq(ctx, "/api/auth/signup", {
            method: "POST",
            body: { email: "catalog@example.com", password: "password-123", timezone: "UTC" },
          }),
        );
        expect(signup.status).toBe(201);
        const cookie = cookiePair(signup.headers.get("set-cookie"));

        const catalogRes = await catalogGetHandler(makeReq(ctx, "/api/catalog", { cookie }));
        expect(catalogRes.status).toBe(200);
        const body = (await catalogRes.json()) as CatalogBody;

        // The index carries every item across all three domains, and none of the per-item payload.
        expect(body.items.length).toBe(
          catalog.dsaProblems.length + catalog.sqlDrills.length + catalog.coreCsCards.length,
        );
        for (const item of body.items) {
          expect(item).not.toHaveProperty("statement_md");
          expect(item).not.toHaveProperty("starter_code");
          expect(item).not.toHaveProperty("judge_spec");
          expect(item).not.toHaveProperty("test_cases");
        }
        // What a list actually needs is still there.
        const sample = body.items[0]!;
        for (const key of ["id", "title", "domain", "subskills", "difficulty_elo", "locked"]) {
          expect(sample).toHaveProperty(key);
        }

        // Core CS cards keep their answer: the review loop reveals it without a round trip.
        expect(body.coreCsCards.length).toBeGreaterThan(0);
        expect(body.coreCsCards[0]).toHaveProperty("answer");

        // An unlocked problem's content comes back from the item route, public cases only.
        const unlockedDsaId = body.items.find(
          (i) => i["domain"] === "dsa" && i["locked"] === false,
        )!["id"] as string;
        const heaviest = catalog.dsaProblems.find((p) => p.id === unlockedDsaId)!;
        const heaviestStatement = (
          heaviest as unknown as { statement_md?: string }
        ).statement_md;
        const itemRes = await itemGetHandler(
          makeReq(ctx, `/api/content/item?id=${encodeURIComponent(heaviest.id)}`, { cookie }),
        );
        expect(itemRes.status).toBe(200);
        const content = (await itemRes.json()) as {
          id: string;
          statement_md?: string;
          test_cases?: Array<{ visibility?: string }>;
        };
        expect(content.id).toBe(heaviest.id);
        expect(content.statement_md).toBe(heaviestStatement);
        for (const tc of content.test_cases ?? []) {
          expect(tc.visibility).not.toBe("hidden");
        }

        // Unknown id is a 404, missing id is a 400.
        const missing = await itemGetHandler(makeReq(ctx, "/api/content/item", { cookie }));
        expect(missing.status).toBe(400);
        const unknown = await itemGetHandler(
          makeReq(ctx, "/api/content/item?id=dsa.does.not.exist", { cookie }),
        );
        expect(unknown.status).toBe(404);
      } finally {
        await db.close();
      }
    },
  );

  it(
    "refuses per-item content for a node the caller's tier cannot open",
    { timeout: 30_000 },
    async () => {
      const db = createPgliteDb();
      try {
        await runMigrations(db);
        const catalog = createFileContentCatalog();
        const env = parseEnv({
          DATABASE_URL: "pglite://mem",
          APP_URL: "http://localhost:3000",
          COOKIE_SECURE: "false",
          ALLOW_SIGNUP: "true",
        });
        let seq = 0;
        const ctx = createAppContext({
          db,
          env,
          catalog,
          clock: { nowMs: () => 1_767_260_000_000 },
          idGen: { nextId: () => `catalog-lock-${++seq}` },
        });

        const signup = await signupPostHandler(
          makeReq(ctx, "/api/auth/signup", {
            method: "POST",
            body: { email: "catalog-lock@example.com", password: "password-123", timezone: "UTC" },
          }),
        );
        expect(signup.status).toBe(201);
        const cookie = cookiePair(signup.headers.get("set-cookie"));

        const catalogRes = await catalogGetHandler(makeReq(ctx, "/api/catalog", { cookie }));
        const body = (await catalogRes.json()) as CatalogBody;
        const lockedItem = body.items.find((i) => i["locked"] === true);
        // The DAG has tiers above Starter, so a fresh Starter account must see one.
        expect(lockedItem).toBeDefined();

        const res = await itemGetHandler(
          makeReq(ctx, `/api/content/item?id=${encodeURIComponent(String(lockedItem!["id"]))}`, {
            cookie,
          }),
        );
        expect(res.status).toBe(403);
        const payload = (await res.json()) as { error: string; requiredTier?: string };
        expect(payload.error).toBe("locked");
        expect(payload.requiredTier).toBeTruthy();
      } finally {
        await db.close();
      }
    },
  );
});
