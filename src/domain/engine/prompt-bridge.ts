import { z } from "zod";
import type {
  BridgeRequest,
  BridgeTriggerType,
  Clock,
  ContentItemMeta,
  EngineState,
  PlanHint,
  SkillDag,
} from "../types";
import { BRIDGE_CONSTANTS, MS_PER_DAY } from "./constants";
import { detectInventoryGaps } from "./inventory";
import { checkLevelBelowFloor, type CodingProbeResult } from "./irt";
import { computeCognitiveProfile } from "./profiler";

export interface TriggerEvaluationInput {
  scheduledSubskillsNext7Days: readonly string[];
  items: readonly ContentItemMeta[];
  diagnosticSummary?: {
    dsaTheta: number | null;
    dsaSe: number | null;
    codingProbes: readonly CodingProbeResult[];
  };
  topicQuery?: string | null;
}

export interface DetectedBridgeGap {
  trigger: BridgeTriggerType;
  scope: string;
  reason: string;
}

const FORBIDDEN_SKILL_STATE_KEYS = new Set([
  "elo",
  "sigma",
  "p_mastery",
  "verification_state",
  "counted_solves",
  "assisted_solves",
  "distinct_archetypes",
  "op",
  "path",
]);

function hasHtmlTags(text: string): boolean {
  return /<\/?(?:script|iframe|img|svg|div|span|p|a|b|i|u|h[1-6]|ul|ol|li|table|tr|td|th|form|input|button|style|link|meta|object|embed|br|hr)\b[^>]*>/i.test(
    text,
  );
}

const PlainTextString = (maxLen: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(maxLen)
    .refine((val) => !hasHtmlTags(val), "Raw HTML tags are not permitted in plain text fields.");

const BundleNodeSchema = z
  .object({
    id: PlainTextString(80),
    name: PlainTextString(120),
    domain: z.enum(["dsa", "sql", "core_cs"]),
    category: PlainTextString(80),
    prerequisites: z.array(PlainTextString(80)).max(3),
    aliases: z.array(PlainTextString(80)).min(1),
  })
  .strict();

const BundleEdgeSchema = z
  .object({
    from_prereq_id: PlainTextString(80),
    to_node_id: PlainTextString(80),
  })
  .strict();

const BundleItemSchema = z
  .object({
    id: PlainTextString(100),
    domain: z.enum(["dsa", "sql", "core_cs"]),
    title: PlainTextString(160),
    url: z.string().url().max(500).optional(),
    subskills: z.array(PlainTextString(80)).min(1).max(5),
    archetype: PlainTextString(80),
    difficulty_elo: z.number().int().min(800).max(2400),
    par_minutes: z.number().int().min(5).max(120),
    tags: z.array(PlainTextString(60)).max(12),
    notes: PlainTextString(500).optional(),
  })
  .strict();

const BundleCardSchema = z
  .object({
    id: PlainTextString(100),
    subskill_id: PlainTextString(80),
    prompt: PlainTextString(500),
    answer: PlainTextString(1000),
  })
  .strict();

const BundlePlanHintSchema = z
  .object({
    id: PlainTextString(100),
    subskill_id: PlainTextString(80),
    priority_multiplier: z.number().min(BRIDGE_CONSTANTS.HINT_MIN).max(BRIDGE_CONSTANTS.HINT_MAX),
    expires_in_days: z.number().int().min(1).max(30),
    reason: PlainTextString(300),
  })
  .strict();

export const ContentBundleSchema = z
  .object({
    prompt_id: PlainTextString(120),
    nodes: z.array(BundleNodeSchema).max(BRIDGE_CONSTANTS.MAX_NODES).default([]),
    edges: z.array(BundleEdgeSchema).max(30).default([]),
    items: z.array(BundleItemSchema).max(BRIDGE_CONSTANTS.MAX_ITEMS).default([]),
    cards: z.array(BundleCardSchema).max(BRIDGE_CONSTANTS.MAX_ITEMS).default([]),
    plan_hints: z.array(BundlePlanHintSchema).max(10).default([]),
  })
  .strict();

export type ValidatedContentBundle = z.infer<typeof ContentBundleSchema>;

export function getContentBundleJsonSchema(): Record<string, unknown> {
  const name = "CadenceContentBundle";
  // "input": fields with defaults stay optional for the model writing the bundle.
  const schema = z.toJSONSchema(ContentBundleSchema, { target: "draft-7", io: "input" });
  return { $ref: `#/definitions/${name}`, definitions: { [name]: schema } };
}

function isBridgeSuppressed(
  requests: readonly BridgeRequest[],
  trigger: BridgeTriggerType,
  scope: string,
  nowMs: number,
): boolean {
  for (const req of requests) {
    if (req.trigger !== trigger || req.scope !== scope) continue;
    if (req.status === "open" && req.expires_at > nowMs) {
      return true;
    }
    if (
      req.status === "dismissed" &&
      req.dismissed_at !== null &&
      nowMs - req.dismissed_at < BRIDGE_CONSTANTS.DISMISS_COOLDOWN_DAYS * MS_PER_DAY
    ) {
      return true;
    }
  }
  return false;
}

function matchesAnyNodeOrItem(
  topicQuery: string,
  dag: SkillDag,
  items: readonly ContentItemMeta[],
): boolean {
  const q = topicQuery.trim().toLowerCase();
  if (!q) return true;
  for (const node of dag.nodes) {
    if (node.id.toLowerCase() === q || node.name.toLowerCase().includes(q)) return true;
    if (node.aliases.some((a) => a.toLowerCase().includes(q) || q.includes(a.toLowerCase()))) {
      return true;
    }
  }
  for (const item of items) {
    if (
      item.title.toLowerCase().includes(q) ||
      item.tags.some((t) => t.toLowerCase().includes(q))
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Evaluates all four deterministic Prompt-Bridge triggers (§4.13).
 */
export function evaluateBridgeTriggers(
  state: EngineState,
  dag: SkillDag,
  input: TriggerEvaluationInput,
  clock: Clock,
): DetectedBridgeGap[] {
  const nowMs = clock.nowMs();
  const gaps: DetectedBridgeGap[] = [];

  // 1. LOW_INVENTORY / MATERIAL_EXHAUSTED
  const invGaps = detectInventoryGaps(
    input.scheduledSubskillsNext7Days,
    input.items,
    state.seen_item_ids,
    clock,
  );
  for (const g of invGaps) {
    if (!isBridgeSuppressed(state.bridge_requests, g.status, g.subskill_id, nowMs)) {
      gaps.push({
        trigger: g.status,
        scope: g.subskill_id,
        reason: `Subskill ${g.subskill_id} scheduled within 7 days has ${g.unseen_count} unseen items.`,
      });
    }
  }

  // 2. LEVEL_BELOW_FLOOR
  if (
    input.diagnosticSummary &&
    checkLevelBelowFloor(
      input.diagnosticSummary.dsaTheta,
      input.diagnosticSummary.dsaSe,
      input.diagnosticSummary.codingProbes,
    )
  ) {
    if (!isBridgeSuppressed(state.bridge_requests, "LEVEL_BELOW_FLOOR", "dsa_floor", nowMs)) {
      gaps.push({
        trigger: "LEVEL_BELOW_FLOOR",
        scope: "dsa_floor",
        reason: "Diagnostic indicates foundational DSA readiness below standard floor.",
      });
    }
  }

  // 3. ANOMALOUS_PROFILE: |z| > 2.5 over >= 5 attempts OR advanced Elo > prereq Elo + 400
  const attemptsBySkill = new Map<string, typeof state.attempts>();
  for (const att of state.attempts) {
    for (const s of att.subskills) {
      const list = attemptsBySkill.get(s) ?? [];
      list.push(att);
      attemptsBySkill.set(s, list);
    }
  }
  for (const [subId, list] of attemptsBySkill.entries()) {
    if (list.length < BRIDGE_CONSTANTS.ANOMALY_MIN_ATTEMPTS) continue;
    const sk = state.skills[subId];
    if (!sk) continue;
    // Standardized residual over recent attempts relative to expected Elo pass rate
    let residualSum = 0;
    let varSum = 0;
    for (const a of list) {
      const p = 1 / (1 + Math.pow(10, (a.difficulty_elo - sk.elo) / 400));
      const obs = a.solved ? 1 : 0;
      residualSum += obs - p;
      varSum += p * (1 - p);
    }
    const z = varSum > 1e-6 ? Math.abs(residualSum) / Math.sqrt(varSum) : 0;
    if (z > BRIDGE_CONSTANTS.ANOMALY_Z_THRESHOLD) {
      if (!isBridgeSuppressed(state.bridge_requests, "ANOMALOUS_PROFILE", subId, nowMs)) {
        gaps.push({
          trigger: "ANOMALOUS_PROFILE",
          scope: subId,
          reason: `Standardized residual |z|=${z.toFixed(2)} exceeds 2.5 over ${list.length} attempts on ${subId}.`,
        });
      }
    }
  }
  for (const node of dag.nodes) {
    const sk = state.skills[node.id];
    if (!sk || sk.last_evidence_at === null) continue;
    for (const prereqId of node.prerequisites) {
      const pSk = state.skills[prereqId];
      if (!pSk || pSk.last_evidence_at === null) continue;
      if (sk.elo - pSk.elo > BRIDGE_CONSTANTS.ANOMALY_ELO_GAP) {
        const scope = `${prereqId}->${node.id}`;
        if (!isBridgeSuppressed(state.bridge_requests, "ANOMALOUS_PROFILE", scope, nowMs)) {
          gaps.push({
            trigger: "ANOMALOUS_PROFILE",
            scope,
            reason: `Advanced node ${node.id} Elo (${sk.elo.toFixed(0)}) exceeds prerequisite ${prereqId} (${pSk.elo.toFixed(0)}) by > 400.`,
          });
        }
      }
    }
  }

  // 4. UNCOVERED_TOPIC
  if (input.topicQuery && !matchesAnyNodeOrItem(input.topicQuery, dag, input.items)) {
    const scope = input.topicQuery.trim().toLowerCase();
    if (!isBridgeSuppressed(state.bridge_requests, "UNCOVERED_TOPIC", scope, nowMs)) {
      gaps.push({
        trigger: "UNCOVERED_TOPIC",
        scope,
        reason: `Topic "${input.topicQuery.trim()}" did not match any skill DAG node or pack item.`,
      });
    }
  }

  return gaps;
}

/**
 * Pure Prompt Compiler (§4.13): emits an anonymized, token-capped prompt containing zero PII,
 * the trigger gap, one-time prompt_id nonce, and the exact Zod JSON Schema.
 */
export function compileBridgePrompt(
  state: EngineState,
  dag: SkillDag,
  gap: DetectedBridgeGap,
  promptId: string,
  clock: Clock,
): { prompt: string; estimated_tokens: number } {
  const nowMs = clock.nowMs();
  const cogProfile = computeCognitiveProfile(state.attempts, state.config.timezone);
  const fullSkills = dag.nodes.map((node) => {
    const sk = state.skills[node.id];
    const ageDays =
      sk && sk.last_evidence_at !== null
        ? Math.max(0, Math.floor((nowMs - sk.last_evidence_at) / MS_PER_DAY))
        : null;
    return {
      id: node.id,
      domain: node.domain,
      elo: Math.round(sk?.elo ?? 1200),
      sigma: Math.round(sk?.sigma ?? 300),
      state: sk?.verification_state ?? "UNVERIFIED",
      counted_solves: sk?.counted_solves ?? 0,
      days_since_evidence: ageDays,
    };
  });

  // Summarize low-signal (UNVERIFIED & untouched) subskills if profile exceeds ~6k token cap
  const highSignal = fullSkills.filter((s) => s.state !== "UNVERIFIED" || s.counted_solves > 0);
  const lowSignalCount = fullSkills.length - highSignal.length;

  let profileObj: Record<string, unknown> = {
    track_id: state.config.track_id,
    target_language: state.config.target_language,
    sprint_day: state.sprint_day_counter,
    skills: fullSkills,
    trap_signatures: cogProfile.top_trap_tags,
    axes: cogProfile.axes,
    fatigue: cogProfile.fatigue_inflection,
  };

  let profileJson = JSON.stringify(profileObj);
  if (profileJson.length > BRIDGE_CONSTANTS.MAX_PROFILE_CHARS) {
    const trimmedHighSignal = [...highSignal];
    while (
      JSON.stringify({
        track_id: state.config.track_id,
        target_language: state.config.target_language,
        sprint_day: state.sprint_day_counter,
        high_signal_skills: trimmedHighSignal,
        unverified_low_signal_count:
          lowSignalCount + (highSignal.length - trimmedHighSignal.length),
        trap_signatures: cogProfile.top_trap_tags,
        axes: cogProfile.axes,
        fatigue: cogProfile.fatigue_inflection,
      }).length > BRIDGE_CONSTANTS.MAX_PROFILE_CHARS &&
      trimmedHighSignal.length > 0
    ) {
      trimmedHighSignal.pop();
    }
    profileObj = {
      track_id: state.config.track_id,
      target_language: state.config.target_language,
      sprint_day: state.sprint_day_counter,
      high_signal_skills: trimmedHighSignal,
      unverified_low_signal_count: lowSignalCount + (highSignal.length - trimmedHighSignal.length),
      trap_signatures: cogProfile.top_trap_tags,
      axes: cogProfile.axes,
      fatigue: cogProfile.fatigue_inflection,
    };
    profileJson = JSON.stringify(profileObj);
  }

  const schemaJson = JSON.stringify(getContentBundleJsonSchema());
  const prompt = [
    `CADENCE CONTENT BRIDGE REQUEST`,
    `prompt_id: ${promptId}`,
    `trigger: ${gap.trigger}`,
    `scope: ${gap.scope}`,
    `reason: ${gap.reason}`,
    ``,
    `ANONYMIZED LEARNER PROFILE (zero PII):`,
    profileJson,
    ``,
    `INSTRUCTIONS:`,
    `Return ONLY valid JSON matching the schema below.`,
    `Include prompt_id="${promptId}". Do NOT include HTML tags, skill mastery scores (elo, sigma, p_mastery, verification_state), or JSON Patch ops.`,
    `Keep <= ${BRIDGE_CONSTANTS.MAX_ITEMS} items, <= ${BRIDGE_CONSTANTS.MAX_NODES} nodes, and use https URLs only.`,
    ``,
    `RESPONSE JSON SCHEMA:`,
    schemaJson,
  ].join("\n");

  return {
    prompt,
    estimated_tokens: Math.ceil(prompt.length / 4),
  };
}

export interface BundleValidationContext {
  dag: SkillDag;
  existingItemIds: readonly string[];
  existingCardIds?: readonly string[];
  existingPlanHintIds?: readonly string[];
  existingUserNodeIds: readonly string[];
  existingUserEdges: ReadonlyArray<{ from_prereq_id: string; to_node_id: string }>;
  openRequests: readonly BridgeRequest[];
  allowedUrlHosts: readonly string[];
  clock: Clock;
}

export interface BundleDiffPreview {
  added_nodes: string[];
  added_edges: Array<{ from_prereq_id: string; to_node_id: string }>;
  added_items: string[];
  added_cards: string[];
  added_plan_hints: PlanHint[];
}

export type BundleValidationResult =
  | { ok: true; bundle: ValidatedContentBundle; diffPreview: BundleDiffPreview }
  | { ok: false; errors: string[] };

function scanForbiddenKeys(value: unknown, path: string, errors: string[]): void {
  if (Array.isArray(value)) {
    value.forEach((v, idx) => scanForbiddenKeys(v, `${path}[${idx}]`, errors));
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_SKILL_STATE_KEYS.has(k)) {
        errors.push(
          `Forbidden field "${path}.${k}": bundles cannot mutate skill state or use JSON Patch.`,
        );
      }
      scanForbiddenKeys(v, `${path}.${k}`, errors);
    }
  }
}

function isGraphAcyclic(nodeIds: Set<string>, edges: Array<{ from: string; to: string }>): boolean {
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const id of nodeIds) {
    inDegree.set(id, 0);
    adj.set(id, []);
  }
  for (const e of edges) {
    if (!nodeIds.has(e.from) || !nodeIds.has(e.to)) return false;
    adj.get(e.from)?.push(e.to);
    inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
  }
  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  let visited = 0;
  while (queue.length > 0) {
    const curr = queue.shift();
    if (!curr) continue;
    visited += 1;
    for (const next of adj.get(curr) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) queue.push(next);
    }
  }
  return visited === nodeIds.size;
}

/**
 * Validates a Prompt-Bridge Content Bundle JSON payload and produces a Dry-Run Diff Preview (§4.13).
 */
export function validateContentBundle(
  rawJsonText: string,
  context: BundleValidationContext,
): BundleValidationResult {
  const nowMs = context.clock.nowMs();
  const payloadBytes = new TextEncoder().encode(rawJsonText).length;
  if (payloadBytes > BRIDGE_CONSTANTS.MAX_BYTES) {
    return {
      ok: false,
      errors: [
        `Payload size ${payloadBytes} bytes exceeds ${BRIDGE_CONSTANTS.MAX_BYTES} byte limit.`,
      ],
    };
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(rawJsonText);
  } catch (err) {
    return {
      ok: false,
      errors: [`Invalid JSON: ${err instanceof Error ? err.message : "parse error"}`],
    };
  }

  const forbiddenErrors: string[] = [];
  scanForbiddenKeys(parsedRaw, "$", forbiddenErrors);
  if (forbiddenErrors.length > 0) {
    return { ok: false, errors: forbiddenErrors };
  }

  const zodRes = ContentBundleSchema.safeParse(parsedRaw);
  if (!zodRes.success) {
    return {
      ok: false,
      errors: zodRes.error.issues.map((i) => `${i.path.join(".") || "$"}: ${i.message}`),
    };
  }

  const bundle = zodRes.data;
  const errors: string[] = [];

  // 1. Verify matching open unexpired prompt_id
  const matchingReq = context.openRequests.find(
    (r) => r.prompt_id === bundle.prompt_id && r.status === "open" && r.expires_at > nowMs,
  );
  if (!matchingReq) {
    errors.push(
      `prompt_id "${bundle.prompt_id}" does not match any open unexpired bridge request.`,
    );
  }

  // 2. Unique node/item/card IDs across global + existing user + bundle
  const allNodeIds = new Set<string>([
    ...context.dag.nodes.map((n) => n.id),
    ...context.existingUserNodeIds,
  ]);
  for (const node of bundle.nodes) {
    if (allNodeIds.has(node.id)) {
      errors.push(`Duplicate node id "${node.id}".`);
    } else {
      allNodeIds.add(node.id);
    }
  }

  const existingItems = new Set(context.existingItemIds);
  const bundleItemIds = new Set<string>();
  for (const item of bundle.items) {
    if (existingItems.has(item.id) || bundleItemIds.has(item.id)) {
      errors.push(`Duplicate item id "${item.id}".`);
    }
    bundleItemIds.add(item.id);
    for (const s of item.subskills) {
      if (!allNodeIds.has(s)) {
        errors.push(`Item "${item.id}" references unknown subskill "${s}".`);
      }
    }
    if (item.url !== undefined) {
      let urlObj: URL;
      try {
        urlObj = new URL(item.url);
      } catch {
        errors.push(`Item "${item.id}" has invalid URL.`);
        continue;
      }
      if (urlObj.protocol !== "https:") {
        errors.push(`Item "${item.id}" URL must use https: protocol.`);
      } else if (urlObj.username || urlObj.password) {
        errors.push(`Item "${item.id}" URL must not contain userinfo credentials.`);
      } else if (urlObj.port !== "") {
        errors.push(`Item "${item.id}" URL must not specify a non-default port.`);
      } else if (context.allowedUrlHosts.length === 0) {
        errors.push(`Item "${item.id}" URL rejected: BRIDGE_ALLOWED_HOSTS allowlist is empty.`);
      } else if (!context.allowedUrlHosts.includes(urlObj.hostname.toLowerCase())) {
        errors.push(`Item "${item.id}" host "${urlObj.hostname}" is not on allowlist.`);
      }
    }
  }

  const existingCards = new Set(context.existingCardIds ?? []);
  const bundleCardIds = new Set<string>();
  for (const card of bundle.cards) {
    if (existingCards.has(card.id) || bundleCardIds.has(card.id)) {
      errors.push(`Duplicate card id "${card.id}".`);
    }
    bundleCardIds.add(card.id);
    if (!allNodeIds.has(card.subskill_id)) {
      errors.push(`Card "${card.id}" references unknown subskill "${card.subskill_id}".`);
    }
  }

  const existingHints = new Set(context.existingPlanHintIds ?? []);
  const bundleHintIds = new Set<string>();
  for (const hint of bundle.plan_hints) {
    if (existingHints.has(hint.id) || bundleHintIds.has(hint.id)) {
      errors.push(`Duplicate plan hint id "${hint.id}".`);
    }
    bundleHintIds.add(hint.id);
    if (!allNodeIds.has(hint.subskill_id)) {
      errors.push(`Plan hint "${hint.id}" references unknown subskill "${hint.subskill_id}".`);
    }
  }

  // 3. Validate edges & acyclicity over global union user union bundle
  const combinedEdges: Array<{ from: string; to: string }> = [];
  for (const node of context.dag.nodes) {
    for (const prereq of node.prerequisites) {
      combinedEdges.push({ from: prereq, to: node.id });
    }
  }
  for (const ue of context.existingUserEdges) {
    combinedEdges.push({ from: ue.from_prereq_id, to: ue.to_node_id });
  }
  for (const node of bundle.nodes) {
    for (const prereq of node.prerequisites) {
      if (!allNodeIds.has(prereq)) {
        errors.push(`Node "${node.id}" references missing prerequisite "${prereq}".`);
      }
      combinedEdges.push({ from: prereq, to: node.id });
    }
  }
  for (const edge of bundle.edges) {
    if (!allNodeIds.has(edge.from_prereq_id) || !allNodeIds.has(edge.to_node_id)) {
      errors.push(`Edge "${edge.from_prereq_id} -> ${edge.to_node_id}" references missing node.`);
    }
    if (edge.from_prereq_id === edge.to_node_id) {
      errors.push(`Self-loop edge on "${edge.from_prereq_id}" is forbidden.`);
    }
    combinedEdges.push({ from: edge.from_prereq_id, to: edge.to_node_id });
  }

  if (errors.length === 0 && !isGraphAcyclic(allNodeIds, combinedEdges)) {
    errors.push("Resulting global + user skill graph contains a cycle.");
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const diffPreview: BundleDiffPreview = {
    added_nodes: bundle.nodes.map((n) => n.id),
    added_edges: [
      ...bundle.nodes.flatMap((n) =>
        n.prerequisites.map((p) => ({ from_prereq_id: p, to_node_id: n.id })),
      ),
      ...bundle.edges,
    ],
    added_items: bundle.items.map((i) => i.id),
    added_cards: bundle.cards.map((c) => c.id),
    added_plan_hints: bundle.plan_hints.map((h) => ({
      id: h.id,
      subskill_id: h.subskill_id,
      priority_multiplier: h.priority_multiplier,
      expires_at: nowMs + h.expires_in_days * MS_PER_DAY,
      reason: h.reason,
    })),
  };

  return { ok: true, bundle, diffPreview };
}
