"use client";

import {
  ArrowRight,
  CheckCircle2,
  Clock,
  AlertTriangle,
  CircleDashed,
  GitBranch,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { formatDomainShort, formatVerificationState } from "./ui-labels";

export interface DagNodeView {
  id: string;
  name: string;
  domain: "dsa" | "sql" | "core_cs";
  category: string;
  prerequisites: string[];
}

export interface DagSkillState {
  id: string;
  elo: number;
  sigma: number;
  p_mastery: number;
  distinct_archetypes: string[];
  counted_solves: number;
  verification_state: "UNVERIFIED" | "PROVISIONAL" | "CONFIRMED" | "DECAYING";
}

interface PositionedNode {
  node: DagNodeView;
  skill: DagSkillState | undefined;
  depth: number;
  x: number;
  y: number;
}

const NODE_W = 196;
const NODE_H = 62;
const COL_GAP = 64;
const ROW_GAP = 16;
const PAD_X = 24;
const PAD_Y = 24;

function stateStroke(state: string | undefined): string {
  switch (state) {
    case "CONFIRMED":
      return "var(--status-confirmed)";
    case "PROVISIONAL":
      return "var(--status-provisional)";
    case "DECAYING":
      return "var(--status-weak)";
    default:
      return "var(--border-strong)";
  }
}

function stateBadgeClass(state: string | undefined): string {
  switch (state) {
    case "CONFIRMED":
      return "cadence-badge cadence-badge-confirmed";
    case "PROVISIONAL":
      return "cadence-badge cadence-badge-provisional";
    case "DECAYING":
      return "cadence-badge cadence-badge-weak";
    default:
      return "cadence-badge cadence-badge-neutral";
  }
}

function StateGlyph({ state }: { state: string | undefined }) {
  switch (state) {
    case "CONFIRMED":
      return <CheckCircle2 size={13} className="text-confirmed shrink-0" />;
    case "PROVISIONAL":
      return <Clock size={13} className="text-provisional shrink-0" />;
    case "DECAYING":
      return <AlertTriangle size={13} className="text-weak shrink-0" />;
    default:
      return <CircleDashed size={13} className="text-muted shrink-0" />;
  }
}

export function SkillDagExplorer({
  dagNodes,
  skills,
  initialDomain = "dsa",
}: {
  dagNodes: ReadonlyArray<DagNodeView>;
  skills: ReadonlyArray<DagSkillState>;
  initialDomain?: "dsa" | "sql" | "core_cs";
}) {
  const [domain, setDomain] = useState<"dsa" | "sql" | "core_cs">(initialDomain);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const skillMap = useMemo(() => {
    const m = new Map<string, DagSkillState>();
    for (const s of skills) m.set(s.id, s);
    return m;
  }, [skills]);

  const domainCounts = useMemo(() => {
    const counts = { dsa: 0, sql: 0, core_cs: 0 };
    for (const n of dagNodes) counts[n.domain] += 1;
    return counts;
  }, [dagNodes]);

  const { positioned, edges, width, height, dependentsMap } = useMemo(() => {
    const domainNodes = dagNodes.filter((n) => n.domain === domain);
    const byId = new Map(domainNodes.map((n) => [n.id, n]));
    const depthCache = new Map<string, number>();

    function getDepth(id: string, stack = new Set<string>()): number {
      const cached = depthCache.get(id);
      if (cached !== undefined) return cached;
      if (stack.has(id)) return 0;
      stack.add(id);
      const node = byId.get(id);
      if (!node || node.prerequisites.length === 0) {
        depthCache.set(id, 0);
        return 0;
      }
      let maxP = 0;
      for (const p of node.prerequisites) {
        if (byId.has(p)) {
          maxP = Math.max(maxP, getDepth(p, stack) + 1);
        }
      }
      depthCache.set(id, maxP);
      return maxP;
    }

    const columns = new Map<number, DagNodeView[]>();
    let maxDepth = 0;
    for (const n of domainNodes) {
      const d = getDepth(n.id);
      maxDepth = Math.max(maxDepth, d);
      const col = columns.get(d) ?? [];
      col.push(n);
      columns.set(d, col);
    }

    const posMap = new Map<string, PositionedNode>();
    let maxRows = 1;
    for (let d = 0; d <= maxDepth; d += 1) {
      const col = (columns.get(d) ?? []).sort((a, b) => a.category.localeCompare(b.category));
      maxRows = Math.max(maxRows, col.length);
      col.forEach((node, rowIdx) => {
        posMap.set(node.id, {
          node,
          skill: skillMap.get(node.id),
          depth: d,
          x: PAD_X + d * (NODE_W + COL_GAP),
          y: PAD_Y + rowIdx * (NODE_H + ROW_GAP),
        });
      });
    }

    const edgeList: Array<{ from: PositionedNode; to: PositionedNode }> = [];
    const depMap = new Map<string, string[]>();
    for (const n of domainNodes) {
      const to = posMap.get(n.id);
      if (!to) continue;
      for (const pId of n.prerequisites) {
        const from = posMap.get(pId);
        if (from) {
          edgeList.push({ from, to });
          const list = depMap.get(pId) ?? [];
          list.push(n.id);
          depMap.set(pId, list);
        }
      }
    }

    const w = PAD_X * 2 + (maxDepth + 1) * NODE_W + maxDepth * COL_GAP;
    const h = PAD_Y * 2 + maxRows * NODE_H + Math.max(0, maxRows - 1) * ROW_GAP;
    return {
      positioned: Array.from(posMap.values()),
      edges: edgeList,
      width: Math.max(640, w),
      height: Math.max(260, h),
      dependentsMap: depMap,
    };
  }, [dagNodes, domain, skillMap]);

  const activeId = hoveredId ?? selectedId;
  const activeNode = useMemo(
    () => positioned.find((p) => p.node.id === (selectedId ?? positioned[0]?.node.id)) ?? null,
    [positioned, selectedId],
  );

  const relatedSet = useMemo(() => {
    if (!activeId) return null;
    const set = new Set<string>([activeId]);
    const current = positioned.find((p) => p.node.id === activeId);
    if (current) {
      for (const pre of current.node.prerequisites) set.add(pre);
    }
    for (const dep of dependentsMap.get(activeId) ?? []) set.add(dep);
    return set;
  }, [activeId, dependentsMap, positioned]);

  return (
    <div className="space-y-4">
      {/* Header & Domain Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="DAG domain">
          {(["dsa", "sql", "core_cs"] as const).map((dom) => (
            <button
              key={dom}
              type="button"
              aria-pressed={domain === dom}
              onClick={() => {
                setDomain(dom);
                setSelectedId(null);
              }}
              className="cadence-pill text-xs py-1.5 px-3"
            >
              {formatDomainShort(dom)}
              <span className="font-mono-tabular text-[11px] opacity-75">
                ({domainCounts[dom]})
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="cadence-dot bg-confirmed" />
            Mastered
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="cadence-dot bg-provisional" />
            Building
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="cadence-dot bg-weak" />
            Needs Review
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="cadence-dot bg-hairline-strong" />
            Not Tested
          </span>
        </div>
      </div>

      {/* Main Split: Scrollable Interactive SVG Graph + Selected Skill Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-8 cadence-card overflow-x-auto bg-surface">
          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={`${formatDomainShort(domain)} prerequisite skill graph`}
            className="block"
          >
            {/* Prerequisite Edges */}
            {edges.map(({ from, to }) => {
              const x1 = from.x + NODE_W;
              const y1 = from.y + NODE_H / 2;
              const x2 = to.x;
              const y2 = to.y + NODE_H / 2;
              const cx = (x1 + x2) / 2;
              const isHighlighted =
                activeId !== null && (from.node.id === activeId || to.node.id === activeId);
              const dimmed = activeId !== null && !isHighlighted;
              return (
                <path
                  key={`${from.node.id}->${to.node.id}`}
                  d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke={isHighlighted ? "var(--brand-fill)" : "var(--border-strong)"}
                  strokeWidth={isHighlighted ? 2 : 1.25}
                  opacity={dimmed ? 0.16 : isHighlighted ? 0.95 : 0.55}
                />
              );
            })}

            {/* Skill Nodes */}
            {positioned.map((item) => {
              const pct = Math.round((item.skill?.p_mastery ?? 0) * 100);
              const isSelected = activeNode?.node.id === item.node.id;
              const dimmed = relatedSet !== null && !relatedSet.has(item.node.id);
              const strokeColor = isSelected
                ? "var(--brand-fill)"
                : stateStroke(item.skill?.verification_state);
              const titleText =
                item.node.name.length > 24 ? `${item.node.name.slice(0, 23)}…` : item.node.name;

              return (
                <g
                  key={item.node.id}
                  transform={`translate(${item.x}, ${item.y})`}
                  opacity={dimmed ? 0.3 : 1}
                  className="cursor-pointer transition-opacity duration-150"
                  onClick={() => setSelectedId(item.node.id)}
                  onMouseEnter={() => setHoveredId(item.node.id)}
                  onMouseLeave={() => setHoveredId(null)}
                >
                  <title>
                    {item.node.name} ({pct}% mastery · Elo {Math.round(item.skill?.elo ?? 1200)})
                  </title>
                  <rect
                    width={NODE_W}
                    height={NODE_H}
                    rx={8}
                    fill="var(--bg-elevated)"
                    stroke={strokeColor}
                    strokeWidth={isSelected ? 2 : 1}
                  />
                  {/* Category */}
                  <text
                    x={12}
                    y={19}
                    fontSize={10}
                    fill="var(--text-muted)"
                    fontFamily="var(--font-sans), Inter, sans-serif"
                  >
                    {item.node.category.length > 26
                      ? `${item.node.category.slice(0, 25)}…`
                      : item.node.category}
                  </text>
                  {/* Skill Name */}
                  <text
                    x={12}
                    y={36}
                    fontSize={12}
                    fontWeight={600}
                    fill="var(--text-ink)"
                    fontFamily="var(--font-sans), Inter, sans-serif"
                  >
                    {titleText}
                  </text>
                  {/* Mini Mastery Track */}
                  <rect x={12} y={47} width={132} height={4} rx={2} fill="var(--bg-subtle)" />
                  <rect
                    x={12}
                    y={47}
                    width={Math.max(4, Math.round((pct / 100) * 132))}
                    height={4}
                    rx={2}
                    fill={stateStroke(item.skill?.verification_state)}
                  />
                  <text
                    x={NODE_W - 12}
                    y={52}
                    textAnchor="end"
                    fontSize={10}
                    fontWeight={600}
                    fill="var(--text-muted)"
                    fontFamily="var(--font-mono), monospace"
                  >
                    {pct}%
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Selected Skill Inspector Panel */}
        <aside className="xl:col-span-4 cadence-card p-5 space-y-4">
          {activeNode ? (
            <>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-muted">
                    {activeNode.node.category}
                  </span>
                  <span className={stateBadgeClass(activeNode.skill?.verification_state)}>
                    <StateGlyph state={activeNode.skill?.verification_state} />
                    {formatVerificationState(activeNode.skill?.verification_state ?? "UNVERIFIED")}
                  </span>
                </div>
                <h3 className="text-base font-semibold m-0 text-ink">{activeNode.node.name}</h3>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1">
                <div className="p-2.5 rounded-lg bg-surface border border-hairline">
                  <div className="text-[11px] text-muted">Mastery</div>
                  <div className="text-base font-bold font-mono-tabular text-ink">
                    {Math.round((activeNode.skill?.p_mastery ?? 0) * 100)}%
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-surface border border-hairline">
                  <div className="text-[11px] text-muted">Skill Elo</div>
                  <div className="text-base font-bold font-mono-tabular text-ink">
                    {Math.round(activeNode.skill?.elo ?? 1200)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-surface border border-hairline">
                  <div className="text-[11px] text-muted">Solves</div>
                  <div className="text-base font-bold font-mono-tabular text-ink">
                    {activeNode.skill?.counted_solves ?? 0}
                  </div>
                </div>
              </div>

              {/* Prerequisites */}
              <div className="space-y-1.5 pt-1 border-t border-hairline">
                <div className="text-xs font-medium text-ink flex items-center gap-1.5">
                  <GitBranch size={13} className="text-muted" />
                  Prerequisites
                </div>
                {activeNode.node.prerequisites.length === 0 ? (
                  <p className="text-xs text-muted m-0">Foundational skill — no prerequisites.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {activeNode.node.prerequisites.map((pId) => {
                      const target = dagNodes.find((n) => n.id === pId);
                      return (
                        <button
                          key={pId}
                          type="button"
                          onClick={() => {
                            if (target && target.domain !== domain) setDomain(target.domain);
                            setSelectedId(pId);
                          }}
                          className="cadence-pill text-xs py-1 px-2.5"
                        >
                          {target?.name ?? pId}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Unlocks */}
              {(dependentsMap.get(activeNode.node.id)?.length ?? 0) > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-hairline">
                  <div className="text-xs font-medium text-ink">Unlocks next</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(dependentsMap.get(activeNode.node.id) ?? []).map((depId) => {
                      const target = dagNodes.find((n) => n.id === depId);
                      return (
                        <button
                          key={depId}
                          type="button"
                          onClick={() => setSelectedId(depId)}
                          className="cadence-pill text-xs py-1 px-2.5"
                        >
                          {target?.name ?? depId}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <Link
                href={`/today?skill=${encodeURIComponent(activeNode.node.id)}`}
                className="cadence-btn-primary w-full py-2 px-4 text-xs no-underline inline-flex items-center justify-center gap-1.5"
              >
                Practice {activeNode.node.name}
                <ArrowRight size={13} />
              </Link>
            </>
          ) : (
            <p className="text-xs text-muted m-0">
              Select any node on the graph to inspect its mastery, prerequisites, and unlocked
              skills.
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
