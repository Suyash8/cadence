import { describe, expect, it } from "vitest";
import { capPlanPayload } from "../../src/app/api/_lib/cap-plan";

const day = {
  local_date: "2026-01-02",
  items: [{ completed: true }, ...Array.from({ length: 5 }, () => ({ completed: false }))],
};

describe("tier cap on today's queue", () => {
  it("leaves Starter only what can still be logged", () => {
    const out = capPlanPayload({ localDate: "2026-01-02", plan: day }, "starter", 1);
    expect(out.plan.items).toHaveLength(3); // the finished one plus two remaining
  });

  it("does not touch Pro", () => {
    const out = capPlanPayload({ localDate: "2026-01-02", plan: day }, "pro", 50);
    expect(out.plan.items).toHaveLength(6);
  });
});
