import { describe, expect, it } from "vitest";
import { resolveNodeAccess, STARTER_PREVIEW_NODE_COUNT } from "@/domain/engine/entitlements";

describe("resolveNodeAccess", () => {
  it("previews only the first tier-1 nodes on starter", () => {
    const nodes = Array.from({ length: STARTER_PREVIEW_NODE_COUNT + 1 }, (_, i) => ({
      id: `n${i}`,
      tier: 1,
    }));
    const access = resolveNodeAccess(nodes, "starter");
    expect(access.get("n0")).toEqual({ tier: 1, locked: false, requiredTier: null });
    expect(access.get(`n${STARTER_PREVIEW_NODE_COUNT}`)).toMatchObject({
      locked: true,
      requiredTier: "pro",
    });
  });

  it("takes prerequisite depth when a node has no tier, capped at 5", () => {
    const nodes = Array.from({ length: 8 }, (_, i) => ({
      id: `d${i}`,
      prerequisites: i === 0 ? [] : [`d${i - 1}`],
    }));
    const access = resolveNodeAccess(nodes, "pro");
    expect(access.get("d0")).toMatchObject({ tier: 0, locked: false });
    expect(access.get("d3")).toMatchObject({ tier: 3, locked: false });
    expect(access.get("d7")).toMatchObject({ tier: 5, locked: true, requiredTier: "elite" });
  });

  it("does not recurse forever on a prerequisite cycle or an unknown id", () => {
    const access = resolveNodeAccess(
      [
        { id: "a", prerequisites: ["b"] },
        { id: "b", prerequisites: ["a", "missing"] },
      ],
      "elite",
    );
    expect([...access.values()].every((a) => !a.locked)).toBe(true);
  });
});
