import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import pack from "../../content/packs/dsa-problems.json";
import { gradeCases, type CaseOutput } from "@/infrastructure/sandbox/judge-grading";

/** Every stored expected value must be what a working solution produces. Needs python3. */
describe("DSA reference solutions", () => {
  const outputs = JSON.parse(
    execFileSync("python3", ["tests/content/run_solutions.py", "content/packs/dsa-problems.json"], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      timeout: 180_000,
    }),
  ) as Record<string, CaseOutput[]>;

  it("covers every problem", () => {
    expect(pack.items.filter((p) => !outputs[p.id]).map((p) => p.id)).toEqual([]);
  });

  it("passes every case of every problem", () => {
    const failures = pack.items.flatMap((p) => {
      const graded = gradeCases(outputs[p.id] ?? [], p.test_cases, p.judge_spec.comparator);
      return graded.verdict === "PASS" ? [] : [`${p.id}: ${graded.failureSummary}`];
    });
    expect(failures).toEqual([]);
  });
});
