import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { checkPendingMigrations } from "../../scripts/verify-migrations";
import { serverErrorResponse } from "../../src/app/api/_lib/http";
import { createPgliteDb } from "../../src/infrastructure/db/client";
import { runMigrations } from "../../src/infrastructure/db/migrate";
import { WORKSPACE_COPY } from "../../src/lib/copy/dictionary";

describe("Block 1: Today hook order, crash copy, 500 request IDs & migration guard", () => {
  it("has zero React hooks after early skeleton returns in Today and all 6 other workspace pages", () => {
    const pages = [
      "src/app/(workspace)/today/page.tsx",
      "src/app/(workspace)/bridge/page.tsx",
      "src/app/(workspace)/practice/page.tsx",
      "src/app/(workspace)/profile/page.tsx",
      "src/app/(workspace)/roadmap/page.tsx",
      "src/app/(workspace)/settings/page.tsx",
      "src/app/(workspace)/settings/billing/page.tsx",
    ];
    for (const relPath of pages) {
      const content = fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
      const lines = content.split("\n");
      const skeletonIdx = lines.findIndex(
        (l) => l.includes("Skeleton") && l.includes("return"),
      );
      expect(skeletonIdx, `${relPath} should have skeleton return`).toBeGreaterThan(-1);
      const afterLines = lines.slice(skeletonIdx + 1);
      const hookAfter = afterLines.find((l) =>
        /\b(useMemo|useEffect|useCallback|useState|useRef)\s*\(/.test(l),
      );
      expect(hookAfter, `${relPath} must not call hooks after skeleton return`).toBeUndefined();
    }
  });

  it("does not mention a nonexistent code buffer in the crash boundary copy", () => {
    expect(WORKSPACE_COPY["err.crashBoundary"]).not.toContain("code buffer is safe");
  });

  it("attaches a matching requestId to 500 responses, headers, and structured JSON log lines", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const req = new Request("http://localhost:3000/api/attempts", { method: "POST" });
      const res = serverErrorResponse(req, new Error("forced db failure"), {
        code: "ATTEMPTS_WRITE_FAILED",
      });

      expect(res.status).toBe(500);
      const headerId = res.headers.get("x-request-id");
      expect(headerId).toBeTruthy();

      const body = (await res.json()) as { error: string; code: string; requestId: string };
      expect(body.requestId).toBe(headerId);
      expect(body.code).toBe("ATTEMPTS_WRITE_FAILED");

      expect(errSpy).toHaveBeenCalledTimes(1);
      const logged = JSON.parse(String(errSpy.mock.calls[0]?.[0])) as {
        level: string;
        requestId: string;
        path: string;
        method: string;
        code: string;
      };
      expect(logged.level).toBe("error");
      expect(logged.requestId).toBe(headerId);
      expect(logged.path).toBe("/api/attempts");
      expect(logged.method).toBe("POST");
      expect(logged.code).toBe("ATTEMPTS_WRITE_FAILED");
    } finally {
      errSpy.mockRestore();
    }
  });

  it("applies migrations idempotently and fails verification when a pending migration exists", async () => {
    const db = createPgliteDb();
    const tmpMigrations = fs.mkdtempSync(path.join(os.tmpdir(), "cadence-mig-check-"));
    try {
      const first = await runMigrations(db);
      expect(first.length).toBeGreaterThanOrEqual(8);
      const second = await runMigrations(db);
      expect(second).toEqual([]);

      const cleanCheck = await checkPendingMigrations(db);
      expect(cleanCheck.pending).toEqual([]);

      // Copy existing migrations + add one unapplied migration to prove drift detection
      for (const f of fs.readdirSync(path.join(process.cwd(), "drizzle"))) {
        if (f.endsWith(".sql")) {
          fs.copyFileSync(
            path.join(process.cwd(), "drizzle", f),
            path.join(tmpMigrations, f),
          );
        }
      }
      fs.writeFileSync(
        path.join(tmpMigrations, "9999_unapplied_test.sql"),
        "SELECT 1;\n",
      );

      const driftCheck = await checkPendingMigrations(db, tmpMigrations);
      expect(driftCheck.pending).toEqual(["9999_unapplied_test.sql"]);
    } finally {
      fs.rmSync(tmpMigrations, { recursive: true, force: true });
      await db.close();
    }
  });
});
