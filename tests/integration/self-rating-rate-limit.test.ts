import { describe, expect, it } from "vitest";
import fs from "node:fs";

describe("self-ratings do not share the code-execution rate limit", () => {
  const route = fs.readFileSync("src/app/api/judge/submit/route.ts", "utf8");
  const page = fs.readFileSync("src/app/(workspace)/today/page.tsx", "utf8");

  it("uses a separate, larger bucket for ratings that run no code", () => {
    expect(route).toContain('selfRating ? "self_rating" : "judge_submit"');
  });

  it("stops before logging the attempt when storing a pass rating fails", () => {
    expect(page).toContain("if (!sub.ok && solved)");
  });
});
