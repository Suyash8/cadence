/** Node positions for the skill graph. Pure: no React. */
import { hoursUntilRetrievabilityBelow } from "@/domain/engine";
import { type HumanSkillStatus, translateSkillTelemetry } from "@/lib/ux/telemetryTranslator";
import { type DagNodeDto } from "../../_components/WorkspaceContext";

export interface ProfileSkillDto {
  id: string;
  elo: number;
  p_mastery: number;
  counted_solves: number;
  assisted_solves?: number;
  last_evidence_at?: number | null;
  verification_state?: string;
}

export interface PositionedNode {
  node: DagNodeDto;
  tier: 0 | 1 | 2 | 3 | 4 | 5; // 6 topological depth tiers (Tier 0 Foundations -> Tier 5 Staff)
  x: number;
  y: number;
  pKnown: number;
  /** What every surface prints and draws: zero until there is a first attempt. */
  masteryPct: number;
  attempts: number;
  roiPct: number;
  isTopBottleneck: boolean;
  locked: boolean;
  planLocked: boolean;
  requiredTier: "pro" | "elite" | null;
  status: HumanSkillStatus;
  /** Prerequisites still below the unlock threshold, by node id. */
  unmetPrereqs: string[];
}

export const NODE_W = 190;
export const NODE_H = 80;
export const COL_GAP = 40;
export const ROW_GAP = 32;
export const GRAPH_INSET = 16;
export const GRAPH_MIN_ZOOM = 0.22;

export function computeTopologicalLayout(
  nodes: DagNodeDto[],
  skillMap: Map<string, ProfileSkillDto>,
  leverMap: Map<string, number>,
  stabilityBySkill: Map<string, number>,
): { positioned: PositionedNode[]; width: number; height: number } {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const depthMemo = new Map<string, number>();

  function getDepth(id: string, stack = new Set<string>()): 0 | 1 | 2 | 3 | 4 | 5 {
    if (depthMemo.has(id)) return depthMemo.get(id)! as 0 | 1 | 2 | 3 | 4 | 5;
    if (stack.has(id)) return 0;
    stack.add(id);
    const n = byId.get(id);
    if (!n || n.prerequisites.length === 0) {
      depthMemo.set(id, 0);
      return 0;
    }
    let maxParent = 0;
    for (const p of n.prerequisites) {
      if (byId.has(p)) {
        maxParent = Math.max(maxParent, getDepth(p, stack) + 1);
      }
    }
    const clamped = Math.min(5, maxParent) as 0 | 1 | 2 | 3 | 4 | 5;
    depthMemo.set(id, clamped);
    return clamped;
  }

  const columns: DagNodeDto[][] = [[], [], [], [], [], []];
  for (const n of nodes) {
    const d = getDepth(n.id);
    columns[d]!.push(n);
  }

  // Layered layout, Sugiyama-lite. Two rules keep the edges short: a column is
  // ordered by the median height of its prerequisites, and every node is then
  // pulled to that median, pushed down only as far as the row gap requires.
  // Alphabetical order alone spread connected skills across the whole canvas,
  // which is what drew long curves straight over unrelated cards.
  const alpha = (a: DagNodeDto, b: DagNodeDto) =>
    a.domain.localeCompare(b.domain) || a.name.localeCompare(b.name);
  const rows: DagNodeDto[][] = columns.map((col) => [...col].sort(alpha));
  const yById = new Map<string, number>();
  rows.forEach((col) =>
    col.forEach((node, index) => yById.set(node.id, 40 + index * (NODE_H + ROW_GAP))),
  );

  const medianOf = (values: number[]): number | null => {
    if (values.length === 0) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  };
  const parentMedianY = (node: DagNodeDto): number | null =>
    medianOf(
      node.prerequisites
        .map((id) => yById.get(id))
        .filter((y): y is number => typeof y === "number"),
    );

  for (let pass = 0; pass < 6; pass++) {
    for (let tier = 1; tier < rows.length; tier++) {
      const entries = rows[tier]!.map((node, index) => ({
        node,
        index,
        want: parentMedianY(node) ?? yById.get(node.id)!,
      }));
      entries.sort((a, b) => a.want - b.want || a.index - b.index);
      let previous = Number.NEGATIVE_INFINITY;
      for (const entry of entries) {
        const y = Math.max(entry.want, previous + NODE_H + ROW_GAP);
        yById.set(entry.node.id, y);
        previous = y;
      }
      rows[tier] = entries.map((entry) => entry.node);
    }
  }

  // Start the canvas at the top inset once the pull has settled.
  const minY = Math.min(...Array.from(yById.values()));
  if (Number.isFinite(minY) && minY !== 40) {
    const shift = 40 - minY;
    for (const [id, y] of yById) yById.set(id, y + shift);
  }

  const topBottleneckId = Array.from(leverMap.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];

  const positioned: PositionedNode[] = [];
  let maxBottom = 0;

  columns.forEach((_, tier) => {
    rows[tier]!.forEach((node) => {
      const y = yById.get(node.id) ?? 40;
      maxBottom = Math.max(maxBottom, y + NODE_H);
      const s = skillMap.get(node.id);
      const pKnown = s ? s.p_mastery : 0.1;
      const attempts = s ? s.counted_solves : 0;
      const hasEvidence = Boolean(
        s &&
        ((s.last_evidence_at !== null && s.last_evidence_at !== undefined) ||
          s.counted_solves > 0 ||
          (s.assisted_solves ?? 0) > 0),
      );
      const serverRoi = leverMap.get(node.id);
      const roiPct = serverRoi !== undefined ? Number(serverRoi.toFixed(1)) : 0;
      const isTopBottleneck = node.id === topBottleneckId && roiPct > 0 && hasEvidence;
      const planLocked = Boolean(node.locked);
      const locked =
        planLocked ||
        (node.prerequisites.length > 0 &&
          node.prerequisites.every((pid) => (skillMap.get(pid)?.p_mastery ?? 0.1) < 0.45));

      const stabilityDays = stabilityBySkill.get(node.id) ?? 0;
      const hoursUntilBelow80 = hoursUntilRetrievabilityBelow(stabilityDays, 0.8);

      const status = translateSkillTelemetry({
        pKnown,
        stabilityDays,
        hoursUntilBelow80,
        isTopBottleneck,
        marginalOddsGainPct: roiPct,
        attempts,
        hasEvidence,
      });

      positioned.push({
        node,
        tier: tier as 0 | 1 | 2 | 3 | 4 | 5,
        x: 40 + tier * (NODE_W + COL_GAP),
        y,
        pKnown,
        masteryPct: attempts > 0 ? Math.round(pKnown * 100) : 0,
        attempts,
        roiPct,
        isTopBottleneck,
        locked,
        planLocked,
        requiredTier: node.requiredTier ?? null,
        status,
        unmetPrereqs: node.prerequisites.filter(
          (pid) => (skillMap.get(pid)?.p_mastery ?? 0.1) < 0.45,
        ),
      });
    });
  });

  return {
    positioned,
    width: 80 + 6 * (NODE_W + COL_GAP),
    height: Math.max(maxBottom + 40, 80),
  };
}
