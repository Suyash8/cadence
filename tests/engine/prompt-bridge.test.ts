import { describe, expect, it } from "vitest";
import { MS_PER_DAY } from "../../src/domain/engine/constants";
import {
  compileBridgePrompt,
  evaluateBridgeTriggers,
  getContentBundleJsonSchema,
  validateContentBundle,
} from "../../src/domain/engine/prompt-bridge";
import { applyAttempt } from "../../src/domain/engine/skill-model";
import type { BridgeRequest } from "../../src/domain/types";
import { makeAttempt, makeBaseState, makeClock, makeItemsForDag } from "./helpers";

describe("Prompt-Bridge triggers, compiler & Content Bundle importer", () => {
  it("evaluates all 4 triggers and respects open requests and 7-day dismissal cooldowns", () => {
    const { dag, state: init } = makeBaseState();
    const items = makeItemsForDag(dag);
    const t0 = init.created_at;

    // 1. Anomalous profile (advanced node Elo > prereq Elo + 400)
    // 2. Inventory gap (seen all items for dp.one_d)
    // 3. LEVEL_BELOW_FLOOR
    // 4. UNCOVERED_TOPIC
    const st = init;
    st.skills["gr.shortest_path"] = {
      ...st.skills["gr.shortest_path"]!,
      elo: 1750,
      last_evidence_at: t0,
    };
    st.skills["hp.top_k"] = {
      ...st.skills["hp.top_k"]!,
      elo: 1200,
      last_evidence_at: t0,
    };
    st.seen_item_ids.push("dp.one_d-easy-1", "dp.one_d-med-1");

    const gaps = evaluateBridgeTriggers(
      st,
      dag,
      {
        scheduledSubskillsNext7Days: ["dp.one_d"],
        items,
        diagnosticSummary: { dsaTheta: -1.4, dsaSe: 0.35, codingProbes: [] },
        topicQuery: "Quantum Suffix Automata",
      },
      makeClock(t0),
    );
    expect(gaps.some((g) => g.trigger === "MATERIAL_EXHAUSTED" && g.scope === "dp.one_d")).toBe(
      true,
    );
    expect(gaps.some((g) => g.trigger === "LEVEL_BELOW_FLOOR")).toBe(true);
    expect(
      gaps.some(
        (g) => g.trigger === "ANOMALOUS_PROFILE" && g.scope === "hp.top_k->gr.shortest_path",
      ),
    ).toBe(true);
    expect(gaps.some((g) => g.trigger === "UNCOVERED_TOPIC")).toBe(true);

    // Dismissed request suppresses same (trigger, scope) for 7 days
    st.bridge_requests.push({
      prompt_id: "p-dismissed",
      trigger: "UNCOVERED_TOPIC",
      scope: "quantum suffix automata",
      status: "dismissed",
      created_at: t0 - MS_PER_DAY,
      expires_at: t0 + 6 * MS_PER_DAY,
      dismissed_at: t0 - MS_PER_DAY,
    });
    const suppressed = evaluateBridgeTriggers(
      st,
      dag,
      { scheduledSubskillsNext7Days: [], items, topicQuery: "Quantum Suffix Automata" },
      makeClock(t0),
    );
    expect(suppressed.some((g) => g.trigger === "UNCOVERED_TOPIC")).toBe(false);

    // Open unexpired request also suppresses duplicate trigger, while matching item tag or empty query does not trigger UNCOVERED_TOPIC
    st.bridge_requests.push({
      prompt_id: "p-open-inv",
      trigger: "MATERIAL_EXHAUSTED",
      scope: "dp.one_d",
      status: "open",
      created_at: t0 - 1000,
      expires_at: t0 + MS_PER_DAY,
      dismissed_at: null,
    });
    const coveredByTag = evaluateBridgeTriggers(
      st,
      dag,
      { scheduledSubskillsNext7Days: ["dp.one_d"], items, topicQuery: "implementation_bug" },
      makeClock(t0),
    );
    expect(coveredByTag.some((g) => g.trigger === "UNCOVERED_TOPIC")).toBe(false);
    expect(coveredByTag.some((g) => g.trigger === "MATERIAL_EXHAUSTED")).toBe(false);

    const emptyTopic = evaluateBridgeTriggers(
      st,
      dag,
      { scheduledSubskillsNext7Days: [], items, topicQuery: "   " },
      makeClock(t0),
    );
    expect(emptyTopic.some((g) => g.trigger === "UNCOVERED_TOPIC")).toBe(false);

    const aliasTopic = evaluateBridgeTriggers(
      st,
      dag,
      { scheduledSubskillsNext7Days: [], items, topicQuery: "dijkstra" },
      makeClock(t0),
    );
    expect(aliasTopic.some((g) => g.trigger === "UNCOVERED_TOPIC")).toBe(false);

    // Suppress LEVEL_BELOW_FLOOR and ANOMALOUS_PROFILE when open
    st.bridge_requests.push(
      {
        prompt_id: "p-floor",
        trigger: "LEVEL_BELOW_FLOOR",
        scope: "dsa_floor",
        status: "open",
        created_at: t0,
        expires_at: t0 + MS_PER_DAY,
        dismissed_at: null,
      },
      {
        prompt_id: "p-anom-gap",
        trigger: "ANOMALOUS_PROFILE",
        scope: "hp.top_k->gr.shortest_path",
        status: "open",
        created_at: t0,
        expires_at: t0 + MS_PER_DAY,
        dismissed_at: null,
      },
    );
    const suppressedAll = evaluateBridgeTriggers(
      st,
      dag,
      {
        scheduledSubskillsNext7Days: [],
        items,
        diagnosticSummary: { dsaTheta: -1.4, dsaSe: 0.35, codingProbes: [] },
      },
      makeClock(t0),
    );
    expect(suppressedAll).toHaveLength(0);

    // Also test |z| > 2.5 residual anomaly trigger
    let stZ = init;
    for (let i = 0; i < 6; i += 1) {
      stZ = applyAttempt(
        stZ,
        makeAttempt({
          event_id: `z-${i}`,
          item_id: `z-item-${i}`,
          subskills: ["tb.trie"],
          difficulty_elo: 2300,
          solved: true,
          occurred_at: t0 + i * 1000,
        }),
        { dag },
        makeClock(t0 + i * 1000),
      ).state;
    }
    const zGaps = evaluateBridgeTriggers(
      stZ,
      dag,
      { scheduledSubskillsNext7Days: [], items },
      makeClock(t0 + 10_000),
    );
    expect(zGaps.some((g) => g.trigger === "ANOMALOUS_PROFILE" && g.scope === "tb.trie")).toBe(
      true,
    );
  });

  it("compiles anonymized prompt with Zod JSON schema and zero PII", () => {
    const { dag, state: init } = makeBaseState();
    const compiled = compileBridgePrompt(
      init,
      dag,
      { trigger: "LOW_INVENTORY", scope: "dp.one_d", reason: "Need more 1D DP items" },
      "nonce-123",
      makeClock(init.created_at),
    );
    expect(compiled.prompt).toContain("nonce-123");
    expect(compiled.prompt).toContain("CadenceContentBundle");
    expect(compiled.prompt).not.toContain("user_id");
    expect(compiled.estimated_tokens).toBeGreaterThan(100);
    expect(getContentBundleJsonSchema()).toHaveProperty("definitions");
  });

  it("validates Content Bundles strictly, rejecting skill-state writes, cycles, bad URLs, HTML, and RFC 6902 patches", () => {
    const { dag, state: init } = makeBaseState();
    const t0 = init.created_at;
    const openRequests: BridgeRequest[] = [
      {
        prompt_id: "open-nonce",
        trigger: "LOW_INVENTORY",
        scope: "dp.one_d",
        status: "open",
        created_at: t0,
        expires_at: t0 + MS_PER_DAY,
        dismissed_at: null,
      },
    ];
    const ctx = {
      dag,
      existingItemIds: ["existing-1"],
      existingUserNodeIds: [],
      existingUserEdges: [],
      openRequests,
      allowedUrlHosts: ["leetcode.com"],
      clock: makeClock(t0 + 1000),
    };

    // Valid bundle -> ok + Dry-Run Diff Preview
    const validRes = validateContentBundle(
      JSON.stringify({
        prompt_id: "open-nonce",
        nodes: [
          {
            id: "dp.bitmask",
            name: "Bitmask DP",
            domain: "dsa",
            category: "Dynamic Programming",
            prerequisites: ["dp.one_d", "tb.bit_ops"],
            aliases: ["bitmask dp"],
          },
        ],
        edges: [],
        items: [
          {
            id: "user-dp-1",
            domain: "dsa",
            title: "Subsets DP Drill",
            url: "https://leetcode.com/problems/subsets/",
            subskills: ["dp.bitmask"],
            archetype: "bitmask_subset",
            difficulty_elo: 1650,
            par_minutes: 30,
            tags: ["bitmask"],
          },
        ],
        cards: [
          {
            id: "card-1",
            subskill_id: "dp.bitmask",
            prompt: "When does bitmask DP apply?",
            answer: "When n <= 20 and state tracks visited subset.",
          },
        ],
        plan_hints: [
          {
            id: "hint-1",
            subskill_id: "dp.bitmask",
            priority_multiplier: 1.5,
            expires_in_days: 7,
            reason: "Address bitmask DP gap",
          },
        ],
      }),
      ctx,
    );
    expect(validRes.ok).toBe(true);
    if (validRes.ok) {
      expect(validRes.diffPreview.added_nodes).toEqual(["dp.bitmask"]);
      expect(validRes.diffPreview.added_items).toEqual(["user-dp-1"]);
      expect(validRes.diffPreview.added_plan_hints[0]?.priority_multiplier).toBe(1.5);
    }

    // Reject skill-state mutation attempt
    const stateWrite = validateContentBundle(
      JSON.stringify({ prompt_id: "open-nonce", elo: 2200 }),
      ctx,
    );
    expect(stateWrite.ok).toBe(false);

    // Reject RFC 6902 patch
    const patchAttempt = validateContentBundle(
      JSON.stringify([{ op: "replace", path: "/skills/dp.one_d/elo", value: 2400 }]),
      ctx,
    );
    expect(patchAttempt.ok).toBe(false);

    // Reject cycle (ah.frequency_maps -> dp.one_d when dp.one_d -> ah.prefix_sums -> ... or dp.one_d -> dp.knapsack -> dp.one_d)
    const cyclic = validateContentBundle(
      JSON.stringify({
        prompt_id: "open-nonce",
        edges: [{ from_prereq_id: "dp.knapsack", to_node_id: "dp.one_d" }],
      }),
      ctx,
    );
    expect(cyclic.ok).toBe(false);

    // Reject non-HTTPS or disallowed host & HTML tags & wrong prompt_id
    const badUrl = validateContentBundle(
      JSON.stringify({
        prompt_id: "wrong-nonce",
        items: [
          {
            id: "bad-1",
            domain: "dsa",
            title: "<script>alert(1)</script>",
            url: "http://evil.example.com/x",
            subskills: ["dp.one_d"],
            archetype: "a",
            difficulty_elo: 1200,
            par_minutes: 15,
            tags: [],
          },
        ],
      }),
      ctx,
    );
    expect(badUrl.ok).toBe(false);

    const httpAndDisallowedHost = validateContentBundle(
      JSON.stringify({
        prompt_id: "open-nonce",
        items: [
          {
            id: "http-1",
            domain: "dsa",
            title: "HTTP URL Item",
            url: "http://leetcode.com/problems/two-sum/",
            subskills: ["dp.one_d"],
            archetype: "a",
            difficulty_elo: 1200,
            par_minutes: 15,
            tags: [],
          },
          {
            id: "host-1",
            domain: "dsa",
            title: "Disallowed Host Item",
            url: "https://evil.example.com/problems/two-sum/",
            subskills: ["dp.one_d"],
            archetype: "a",
            difficulty_elo: 1200,
            par_minutes: 15,
            tags: [],
          },
        ],
      }),
      ctx,
    );
    expect(httpAndDisallowedHost.ok).toBe(false);
    if (!httpAndDisallowedHost.ok) {
      expect(httpAndDisallowedHost.errors.some((e) => e.includes("https:"))).toBe(true);
      expect(httpAndDisallowedHost.errors.some((e) => e.includes("allowlist"))).toBe(true);
    }

    // Additional validation failure branches & profile truncation path
    const tooLarge = validateContentBundle("x".repeat(102_500), ctx);
    expect(tooLarge.ok).toBe(false);

    const invalidJson = validateContentBundle("{not-json", ctx);
    expect(invalidJson.ok).toBe(false);

    // Reject empty allowlist (fail-closed), userinfo (@), and non-default port
    const emptyAllowlist = validateContentBundle(
      JSON.stringify({
        prompt_id: "open-nonce",
        items: [
          {
            id: "empty-allow-1",
            domain: "dsa",
            title: "Allowlist Empty",
            url: "https://leetcode.com/problems/two-sum/",
            subskills: ["dp.one_d"],
            archetype: "a",
            difficulty_elo: 1200,
            par_minutes: 15,
            tags: [],
          },
        ],
      }),
      { ...ctx, allowedUrlHosts: [] },
    );
    expect(emptyAllowlist.ok).toBe(false);

    const userinfoAndPort = validateContentBundle(
      JSON.stringify({
        prompt_id: "open-nonce",
        items: [
          {
            id: "userinfo-1",
            domain: "dsa",
            title: "Userinfo URL",
            url: "https://evil.example@leetcode.com/problems/two-sum/",
            subskills: ["dp.one_d"],
            archetype: "a",
            difficulty_elo: 1200,
            par_minutes: 15,
            tags: [],
          },
          {
            id: "port-1",
            domain: "dsa",
            title: "Port URL",
            url: "https://leetcode.com:8443/problems/two-sum/",
            subskills: ["dp.one_d"],
            archetype: "a",
            difficulty_elo: 1200,
            par_minutes: 15,
            tags: [],
          },
        ],
      }),
      ctx,
    );
    expect(userinfoAndPort.ok).toBe(false);
    if (!userinfoAndPort.ok) {
      expect(userinfoAndPort.errors.some((e) => e.includes("userinfo"))).toBe(true);
      expect(userinfoAndPort.errors.some((e) => e.includes("port"))).toBe(true);
    }

    // Cross-bundle user node prerequisite cycle rejected
    const crossBundleCycle = validateContentBundle(
      JSON.stringify({
        prompt_id: "open-nonce",
        edges: [{ from_prereq_id: "user.node_a", to_node_id: "ah.frequency_maps" }],
      }),
      {
        ...ctx,
        existingUserNodeIds: ["user.node_a"],
        existingUserEdges: [{ from_prereq_id: "ah.frequency_maps", to_node_id: "user.node_a" }],
      },
    );
    expect(crossBundleCycle.ok).toBe(false);

    const dupAndMissing = validateContentBundle(
      JSON.stringify({
        prompt_id: "open-nonce",
        nodes: [
          {
            id: "ah.frequency_maps",
            name: "Dup Node",
            domain: "dsa",
            category: "Arrays",
            prerequisites: ["missing.prereq"],
            aliases: ["dup"],
          },
        ],
        edges: [
          { from_prereq_id: "ah.frequency_maps", to_node_id: "ah.frequency_maps" },
          { from_prereq_id: "missing.a", to_node_id: "missing.b" },
        ],
        items: [
          {
            id: "existing-1",
            domain: "dsa",
            title: "Dup Item",
            url: "https://other.example.com/p",
            subskills: ["missing.skill"],
            archetype: "a",
            difficulty_elo: 1200,
            par_minutes: 15,
            tags: [],
          },
        ],
        cards: [{ id: "c1", subskill_id: "missing.skill", prompt: "Q", answer: "A" }],
        plan_hints: [
          {
            id: "h1",
            subskill_id: "missing.skill",
            priority_multiplier: 1.2,
            expires_in_days: 5,
            reason: "Test",
          },
        ],
      }),
      {
        ...ctx,
        existingUserNodeIds: ["user.node"],
        existingUserEdges: [{ from_prereq_id: "ah.frequency_maps", to_node_id: "user.node" }],
      },
    );
    expect(dupAndMissing.ok).toBe(false);

    // Force >24,000 char profile summarization in compileBridgePrompt
    const bigState = {
      ...init,
      skills: Object.fromEntries(
        Object.entries(init.skills).map(([k, v]) => [
          k,
          { ...v, id: `${k}${"_extra".repeat(40)}`, last_evidence_at: t0 },
        ]),
      ),
    };
    const bigDag = {
      ...dag,
      nodes: dag.nodes.map((n) => ({ ...n, id: `${n.id}${"_extra".repeat(40)}` })),
    };
    const summarized = compileBridgePrompt(
      bigState,
      bigDag,
      { trigger: "UNCOVERED_TOPIC", scope: "x", reason: "Large profile test" },
      "nonce-big",
      makeClock(t0),
    );
    expect(summarized.prompt).toContain("high_signal_skills");
  });
});
