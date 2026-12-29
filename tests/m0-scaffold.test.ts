import { ESLint } from "eslint";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

async function lintTextAt(relativePath: string, code: string) {
  const eslint = new ESLint({ cwd: ROOT });
  const results = await eslint.lintText(code, {
    filePath: path.join(ROOT, relativePath),
  });
  return results[0]?.messages ?? [];
}

describe("M0 scaffold & ESLint invariants", () => {
  it("pins all dependencies without caret or tilde ranges in package.json", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const allDeps = {
      ...(pkg.dependencies ?? {}),
      ...(pkg.devDependencies ?? {}),
    };
    expect(Object.keys(allDeps).length).toBeGreaterThan(0);
    for (const [name, version] of Object.entries(allDeps)) {
      expect(version, `Dependency ${name} must be exact-pinned`).not.toMatch(/^[\^~*><=]/);
    }
  });

  it("enforces strict TypeScript compiler options", () => {
    const tsconfig = JSON.parse(fs.readFileSync(path.join(ROOT, "tsconfig.json"), "utf8")) as {
      compilerOptions: Record<string, unknown>;
    };
    expect(tsconfig.compilerOptions["strict"]).toBe(true);
    expect(tsconfig.compilerOptions["noUncheckedIndexedAccess"]).toBe(true);
    expect(tsconfig.compilerOptions["exactOptionalPropertyTypes"]).toBe(true);
  });

  it("rejects non-deterministic globals and forbidden imports in src/domain/", async () => {
    const violations = [
      `export const t = Date.now();`,
      `export const d = new Date();`,
      `export const r = Math.random();`,
      `export const id = crypto.randomUUID();`,
      `export const env = process.env["NODE_ENV"];`,
      `export const res = fetch("https://example.com");`,
      `import fs from "node:fs"; export const x = fs;`,
      `import fs from "fs"; export const x = fs;`,
      `import React from "react"; export const x = React;`,
      `import { NextResponse } from "next/server"; export const x = NextResponse;`,
      `import { eq } from "drizzle-orm"; export const x = eq;`,
    ];

    for (const snippet of violations) {
      const messages = await lintTextAt("src/domain/engine/fixture.ts", snippet);
      const determinismErrors = messages.filter(
        (m) => m.ruleId === "cadence/domain-determinism" && m.severity === 2,
      );
      expect(determinismErrors.length, `Expected violation for: ${snippet}`).toBeGreaterThan(0);
    }
  });

  it("accepts pure injected-clock and injected-rng code in src/domain/", async () => {
    const pureCode = `
export interface Clock {
  nowMs(): number;
}
export interface Rng {
  next(): number;
}
export function step(clock: Clock, rng: Rng): number {
  return clock.nowMs() + rng.next();
}
`;
    const messages = await lintTextAt("src/domain/engine/fixture.ts", pureCode);
    expect(messages).toHaveLength(0);
  });

  it("rejects outward layer imports across src/ via cadence/import-boundaries", async () => {
    const forbiddenCases: Array<{ file: string; code: string }> = [
      {
        file: "src/domain/engine/bad.ts",
        code: `import { x } from "@/application/usecase"; export const y = x;`,
      },
      {
        file: "src/domain/engine/bad-rel.ts",
        code: `import { x } from "../../application/usecase"; export const y = x;`,
      },
      {
        file: "src/application/bad.ts",
        code: `import { db } from "@/infrastructure/db"; export const y = db;`,
      },
      {
        file: "src/infrastructure/bad.ts",
        code: `import { Page } from "@/app/page"; export const y = Page;`,
      },
    ];

    for (const testCase of forbiddenCases) {
      const messages = await lintTextAt(testCase.file, testCase.code);
      const boundaryErrors = messages.filter(
        (m) => m.ruleId === "cadence/import-boundaries" && m.severity === 2,
      );
      expect(boundaryErrors.length, `Expected boundary error in ${testCase.file}`).toBeGreaterThan(
        0,
      );
    }
  });

  it("allows valid inward layer imports across src/", async () => {
    const allowedCases: Array<{ file: string; code: string }> = [
      {
        file: "src/application/good.ts",
        code: `import { step } from "@/domain/engine/fixture"; export const y = step;`,
      },
      {
        file: "src/infrastructure/good.ts",
        code: `import { run } from "../application/good"; export const y = run;`,
      },
      {
        file: "src/app/good.ts",
        code: `import { repo } from "@/infrastructure/repo"; export const y = repo;`,
      },
    ];

    for (const testCase of allowedCases) {
      const messages = await lintTextAt(testCase.file, testCase.code);
      const boundaryErrors = messages.filter((m) => m.ruleId === "cadence/import-boundaries");
      expect(boundaryErrors).toHaveLength(0);
    }
  });
});
