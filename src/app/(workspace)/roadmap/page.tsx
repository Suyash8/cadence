"use client";

import {
  ArrowRight,
  BookOpen,
  ExternalLink,
  Lock,
  Maximize2,
  Minus,
  Plus,
  Search,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { UpgradeModal } from "@/components/billing/UpgradeModal";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { Card } from "@/components/ui/Card";
import { IconButton } from "@/components/ui/IconButton";
import { LearningPath, type LearningPathGroup } from "@/components/ui/LearningPath";
import { Kbd } from "@/components/ui/Kbd";
import { CardProgressBar, MasteryRing } from "@/components/ui/Progress";
import { hoursUntilRetrievabilityBelow } from "@/domain/engine";
import { getPrimarySourcesForSkill } from "@/lib/content/readingMap";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";
import type { MeasurementSummary } from "@/lib/ux/measurement";
import { translateSkillTelemetry, type HumanSkillStatus } from "@/lib/ux/telemetryTranslator";
import { apiFetch } from "../../_components/api-client";
import { formatDomainShort } from "../../_components/ui-labels";
import { WorkspaceSkeleton } from "../../_components/Skeleton";
import { useWorkspace, type DagNodeDto } from "../../_components/WorkspaceContext";

interface ProfileSkillDto {
  id: string;
  elo: number;
  p_mastery: number;
  counted_solves: number;
  assisted_solves?: number;
  last_evidence_at?: number | null;
  verification_state?: string;
}

interface ProfileApiMinimal {
  skills?: ProfileSkillDto[];
  measurement?: MeasurementSummary;
  simulation?: {
    topLevers?: Array<{ subskillId: string; deltaPassProb: number }>;
  };
}

interface PositionedNode {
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

const NODE_W = 190;
const NODE_H = 80;
const COL_GAP = 40;
const ROW_GAP = 32;
const GRAPH_INSET = 16;
const GRAPH_MIN_ZOOM = 0.22;

function computeTopologicalLayout(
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

function RoadmapDagInner() {
  const searchParams = useSearchParams();
  const initialSkill = searchParams.get("skill");
  const { authLoading, catalog, planToday, profileCache, setProfileCache } = useWorkspace();

  const [profile, setProfile] = useState<ProfileApiMinimal | null>(
    (profileCache as ProfileApiMinimal | null) ?? null,
  );
  const [domainFilter, setDomainFilter] = useState<"all" | "dsa" | "sql" | "core_cs">("all");
  const [bottlenecksOnly, setBottlenecksOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(initialSkill);
  const [lockedModal, setLockedModal] = useState<{
    open: boolean;
    nodeName: string;
    requiredTier: "pro" | "elite";
  }>({ open: false, nodeName: "", requiredTier: "pro" });
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [tier0Collapsed, setTier0Collapsed] = useState(false);
  // The chosen view is a preference, not a page visit: it survives leaving the
  // page and coming back, which is what a learner who reads in List expects.
  const [view, setViewState] = useState<"road" | "graph" | "list">("road");
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("cadence-roadmap-view");
      if (saved === "road" || saved === "graph" || saved === "list") setViewState(saved);
    } catch {
      // private mode, storage disabled: keep the default
    }
  }, []);
  const setView = useCallback((next: "road" | "graph" | "list") => {
    setViewState(next);
    try {
      window.localStorage.setItem("cadence-roadmap-view", next);
    } catch {
      // ignore
    }
  }, []);

  // Hardware-composited pan & zoom state
  const [zoom, setZoom] = useState(0.92);
  const paneRef = useRef<HTMLDivElement | null>(null);
  const [pan, setPan] = useState({ x: 24, y: 72 });
  const draggingRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await apiFetch<ProfileApiMinimal>("/api/profile");
      if (!active || !res.ok || !res.data) return;
      setProfile(res.data);
      setProfileCache(res.data);
    })();
    return () => {
      active = false;
    };
  }, [setProfileCache]);

  const skillMap = useMemo(() => {
    const m = new Map<string, ProfileSkillDto>();
    for (const s of profile?.skills ?? []) m.set(s.id, s);
    return m;
  }, [profile?.skills]);

  const leverMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const lv of profile?.simulation?.topLevers ?? []) {
      m.set(lv.subskillId, Number((lv.deltaPassProb * 100).toFixed(1)));
    }
    return m;
  }, [profile?.simulation?.topLevers]);

  const allNodes = useMemo(() => catalog?.dagNodes ?? [], [catalog?.dagNodes]);
  const stabilityBySkill = useMemo(() => {
    const map = new Map<string, number>();
    const cards = planToday?.cards;
    if (!cards || !catalog?.items) return map;
    for (const item of catalog.items) {
      const card = cards[item.id];
      if (!card || !Number.isFinite(card.stability) || card.stability <= 0) continue;
      for (const sid of item.subskills) {
        const prev = map.get(sid) ?? 0;
        if (card.stability > prev) map.set(sid, card.stability);
      }
    }
    return map;
  }, [catalog?.items, planToday?.cards]);

  const {
    positioned,
    width: canvasW,
    height: canvasH,
  } = useMemo(
    () => computeTopologicalLayout(allNodes, skillMap, leverMap, stabilityBySkill),
    [allNodes, leverMap, skillMap, stabilityBySkill],
  );

  const posById = useMemo(() => new Map(positioned.map((p) => [p.node.id, p])), [positioned]);

  // The road reads the same layout the graph does: a skill is done when its
  // mastery is confirmed, current when it is the first thing still open, and
  // locked until its prerequisites are met.
  // The road shows the whole curriculum, grouped by stage. It used to slice(0, 7),
  // which is why the learning path showed seven of 120 skills and then a void.
  const pathGroups = useMemo<LearningPathGroup[]>(() => {
    // The catalog's tier, not the graph's layout column: the column is where the
    // solver had room, the tier is what the plan gates on.
    const tierOf = (p: PositionedNode) => (typeof p.node.tier === "number" ? p.node.tier : p.tier);
    const ordered = [...positioned].sort((a, b) => tierOf(a) - tierOf(b) || a.y - b.y);
    const firstOpen = ordered.find((p) => p.pKnown < 0.8 && !p.locked)?.node.id ?? null;
    const nameById = new Map(allNodes.map((node) => [node.id, node.name]));
    const byTier = new Map<number, PositionedNode[]>();
    for (const p of ordered) {
      const tier = tierOf(p);
      if (tier0Collapsed && tier === 0) continue;
      const list = byTier.get(tier) ?? [];
      list.push(p);
      byTier.set(tier, list);
    }
    return [...byTier.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([tier, items]): LearningPathGroup => {
        // "CS Foundations" and "Foundations" are one heading to a reader.
        const categories = [...new Set(items.map((p) => p.node.category.replace(/^CS /, "")))]
          .slice(0, 2)
          .join(", ");
        return {
          id: `tier-${tier}`,
          title: `Tier ${tier} · ${items.length} ${items.length === 1 ? "skill" : "skills"}${categories ? ` · ${categories}` : ""}`,
          nodes: items.map((p) => {
            const complete = p.pKnown >= 0.8;
            const current = p.node.id === firstOpen;
            const unmetNames = p.unmetPrereqs.map((pid) => nameById.get(pid) ?? pid);
            return {
              id: p.node.id,
              label: p.node.name,
              state: complete ? "completed" : current ? "current" : p.locked ? "locked" : "open",
              caption: complete
                ? "Complete"
                : current
                  ? `Up next · ${formatDomainShort(p.node.domain)}`
                  : p.planLocked
                    ? `Locked · ${p.requiredTier === "elite" ? "Elite" : "Pro"} set`
                    : p.locked && unmetNames.length > 0
                      ? `Locked · needs ${unmetNames[0]}${unmetNames.length > 1 ? ` +${unmetNames.length - 1}` : ""}`
                      : p.status.label,
              ...(p.attempts > 0 ? { meta: `${p.masteryPct}%` } : {}),
            };
          }),
        };
      });
  }, [positioned, allNodes, tier0Collapsed]);

  // Visible filter
  const visibleIds = useMemo(() => {
    const q = search.trim().toLowerCase();
    return new Set(
      positioned
        .filter((p) => {
          if (domainFilter !== "all" && p.node.domain !== domainFilter) return false;
          if (bottlenecksOnly && p.status.kind !== "bottleneck" && p.status.kind !== "weak") {
            return false;
          }
          if (
            q &&
            !p.node.name.toLowerCase().includes(q) &&
            !p.node.category.toLowerCase().includes(q)
          ) {
            return false;
          }
          return true;
        })
        .map((p) => p.node.id),
    );
  }, [bottlenecksOnly, domainFilter, positioned, search]);

  // Active ancestor + descendant chain for hover/select focus
  const focusId = hoveredId ?? selectedId;
  const focusChain = useMemo(() => {
    if (!focusId) return null;
    const set = new Set<string>([focusId]);
    // Ancestors
    const upQueue = [focusId];
    while (upQueue.length > 0) {
      const cur = upQueue.pop()!;
      const n = posById.get(cur)?.node;
      for (const p of n?.prerequisites ?? []) {
        if (!set.has(p) && posById.has(p)) {
          set.add(p);
          upQueue.push(p);
        }
      }
    }
    // Descendants
    const downQueue = [focusId];
    while (downQueue.length > 0) {
      const cur = downQueue.pop()!;
      for (const candidate of positioned) {
        if (candidate.node.prerequisites.includes(cur) && !set.has(candidate.node.id)) {
          set.add(candidate.node.id);
          downQueue.push(candidate.node.id);
        }
      }
    }
    return set;
  }, [focusId, posById, positioned]);

  // Fit the whole graph, legend excluded: the right-hand column was clipped
  // because the canvas is wider than the pane at any fixed zoom.
  const fitView = useCallback(() => {
    const pane = paneRef.current;
    const available = (pane?.clientWidth ?? 0) - GRAPH_INSET * 2;
    if (available <= 0) return;
    setZoom(Math.min(1, Math.max(GRAPH_MIN_ZOOM, available / canvasW)));
    setPan({ x: GRAPH_INSET, y: GRAPH_INSET });
  }, [canvasW]);

  useEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    fitView();
    let width = pane.clientWidth;
    const observer = new ResizeObserver(() => {
      if (pane.clientWidth !== width) {
        width = pane.clientWidth;
        fitView();
      }
    });
    observer.observe(pane);
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom((z) => Math.min(1.6, Math.max(GRAPH_MIN_ZOOM, z - e.deltaY * 0.001)));
    };
    pane.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      observer.disconnect();
      pane.removeEventListener("wheel", onWheel);
    };
  }, [fitView, view, authLoading, catalog]);

  // Keyboard zoom: +, -, 0
  useEffect(() => {
    if (view !== "graph") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("input,textarea,select")) return;
      if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        setZoom((z) => Math.min(1.6, Number((z + 0.12).toFixed(2))));
      } else if (e.key === "-") {
        e.preventDefault();
        setZoom((z) => Math.max(GRAPH_MIN_ZOOM, Number((z - 0.12).toFixed(2))));
      } else if (e.key === "0") {
        e.preventDefault();
        fitView();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fitView, view]);

  const selectedNode = selectedId ? (posById.get(selectedId) ?? null) : null;
  const unlockedBySelected = useMemo(() => {
    if (!selectedNode) return [];
    return positioned.filter((p) => p.node.prerequisites.includes(selectedNode.node.id));
  }, [positioned, selectedNode]);

  if (authLoading || !catalog) {
    return <WorkspaceSkeleton label="Loading" />;
  }

  const domainCounts = {
    all: allNodes.length,
    dsa: allNodes.filter((n) => n.domain === "dsa").length,
    sql: allNodes.filter((n) => n.domain === "sql").length,
    core_cs: allNodes.filter((n) => n.domain === "core_cs").length,
  };

  function resetFilters() {
    setSearch("");
    setDomainFilter("all");
    setBottlenecksOnly(false);
    setTier0Collapsed(false);
  }

  function openNode(node: PositionedNode) {
    if (node.planLocked) {
      setLockedModal({
        open: true,
        nodeName: node.node.name,
        requiredTier: node.requiredTier === "elite" ? "elite" : "pro",
      });
      return;
    }
    setSelectedId(node.node.id);
  }

  return (
    <div className="relative flex min-w-0 w-full flex-col bg-ground">
      {/* Floating Filter Toolbar */}
      <div
        role="toolbar"
        aria-label="Filters"
        className="z-sticky flex flex-wrap items-center justify-between gap-2 border-b border-line bg-ground px-4 py-2"
      >
        <div role="group" aria-label="Roadmap view" className="flex flex-wrap gap-1.5">
          {(["road", "graph", "list"] as const).map((mode) => (
            <Button
              key={mode}
              size="sm"
              variant={view === mode ? "secondary" : "quiet"}
              aria-pressed={view === mode}
              onClick={() => setView(mode)}
            >
              {mode === "road" ? "Road" : mode === "graph" ? "Graph" : "List"}
            </Button>
          ))}
        </div>
        {view !== "road" && (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: `All (${domainCounts.all})` },
                  { id: "dsa", label: `DSA (${domainCounts.dsa})` },
                  { id: "sql", label: `SQL (${domainCounts.sql})` },
                  { id: "core_cs", label: `Core CS (${domainCounts.core_cs})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={domainFilter === f.id}
                  onClick={() => setDomainFilter(f.id)}
                  className="cadence-pill"
                >
                  {f.label}
                </button>
              ))}

              <button
                type="button"
                aria-pressed={bottlenecksOnly}
                onClick={() => setBottlenecksOnly((v) => !v)}
                className="cadence-pill"
              >
                {WORKSPACE_COPY["dag.filter.bottle"]}
              </button>

              <button
                type="button"
                aria-pressed={tier0Collapsed}
                onClick={() => setTier0Collapsed((v) => !v)}
                className="cadence-pill"
              >
                {tier0Collapsed ? "Show tier 0" : "Hide tier 0"}
              </button>

              <Badge variant="neutral">
                {profile?.measurement?.meanAssessedMasteryPct !== null &&
                profile?.measurement?.meanAssessedMasteryPct !== undefined
                  ? `Assessed mastery ${profile.measurement.meanAssessedMasteryPct}%`
                  : "Not assessed yet"}
              </Badge>
            </div>

            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <div className="relative min-w-0 flex-1 sm:flex-none">
                <Search
                  size={13}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted"
                  aria-hidden="true"
                />
                <input
                  data-cadence-search="true"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={`Filter ${allNodes.length} skills...`}
                  aria-label="Filter skills"
                  className="h-8 w-full min-w-0 rounded-sm border border-line-strong bg-card pl-7 pr-2.5 text-caption sm:w-45 text-ink placeholder:text-ink-muted focus:outline-none focus:border-ink focus:bg-ground"
                />
              </div>

              {view === "graph" && (
                <div className="flex items-center gap-1">
                  <IconButton
                    label="Zoom out"
                    onClick={() =>
                      setZoom((z) => Math.max(GRAPH_MIN_ZOOM, Number((z - 0.12).toFixed(2))))
                    }
                  >
                    <Minus size={16} />
                  </IconButton>
                  <Button variant="secondary" size="sm" onClick={fitView} title="Fit View (0)">
                    <Maximize2 size={12} />
                    <span className="font-mono-tabular text-micro">
                      Zoom {Math.round(zoom * 100)}%
                    </span>
                  </Button>
                  <IconButton
                    label="Zoom in"
                    onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.12).toFixed(2))))}
                  >
                    <Plus size={16} />
                  </IconButton>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {view === "graph" && (
        <div className="flex lg:hidden flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-ground px-4 py-1.5 font-mono-tabular text-micro uppercase  text-ink-muted">
          {[
            { label: "Mastered", color: "var(--status-confirmed)" },
            { label: "Due", color: "var(--status-provisional)" },
            { label: "Gap", color: "var(--brand-fill)" },
            { label: "Weak", color: "var(--status-weak)" },
            { label: "Not started", color: "var(--ink-muted)" },
          ].map((item) => (
            <span key={item.label} className="inline-flex items-center gap-1.5">
              <span className="inline-block h-1.5 w-1.5" style={{ backgroundColor: item.color }} />
              {item.label}
            </span>
          ))}
        </div>
      )}

      {/* The learning road: the plan as a single vertical path. */}
      {view === "road" && (
        <section aria-label="Learning path" className="border-b border-line bg-ground px-4 py-5">
          <Card variant="plain" className="mx-auto w-full max-w-5xl">
            <LearningPath
              groups={pathGroups}
              ariaLabel="Learning path"
              onSelect={(id) => setSelectedId(id)}
            />
          </Card>
        </section>
      )}

      {view === "list" && (
        <div aria-label="Skill list" className="space-y-4 p-4">
          {(!visibleIds.size ||
            (tier0Collapsed &&
              positioned.every((p) => p.tier === 0 || !visibleIds.has(p.node.id)))) && (
            <div className="rounded-md border border-line bg-card p-4">
              <p className="m-0 text-caption text-ink-soft">
                No skill matches {search.trim() ? `"${search.trim()}"` : "these filters"}.
              </p>
              <Button variant="secondary" size="sm" className="mt-3" onClick={resetFilters}>
                Reset filters
              </Button>
            </div>
          )}
          {[0, 1, 2, 3, 4, 5].map((tier) => {
            const tierNodes = positioned.filter(
              (p) =>
                p.tier === tier && visibleIds.has(p.node.id) && !(tier0Collapsed && tier === 0),
            );
            if (tierNodes.length === 0) return null;
            return (
              <section key={tier} className="space-y-2">
                <div className="type-micro text-ink-muted">
                  Tier {tier} · {tierNodes.length} {tierNodes.length === 1 ? "skill" : "skills"}
                </div>
                <div className="space-y-2">
                  {tierNodes.map((p) => (
                    <button
                      key={p.node.id}
                      type="button"
                      onClick={() => openNode(p)}
                      className={`w-full rounded-sm border p-3 text-left cursor-pointer ${
                        p.status.kind === "bottleneck"
                          ? "border-action bg-action-soft"
                          : "border-line bg-card"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-caption font-semibold text-ink">{p.node.name}</span>
                        <span className="font-mono text-micro tabular-nums text-ink-soft">
                          {p.attempts > 0 ? `${p.masteryPct}%` : ""}
                        </span>
                      </div>
                      <div className="mt-2">
                        <CardProgressBar
                          valuePct={p.masteryPct}
                          tone={
                            p.status.kind === "mastered"
                              ? "confirmed"
                              : p.status.kind === "bottleneck"
                                ? "brand"
                                : p.status.kind === "fading"
                                  ? "provisional"
                                  : "neutral"
                          }
                          label={`${p.node.name} mastery`}
                          ariaLabel={`${p.node.name} mastery`}
                        />
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-micro text-ink-muted">
                        <span>{p.status.label}</span>
                        {p.status.kind === "bottleneck" && (
                          <span className="font-mono font-semibold text-action-text">
                            +{p.roiPct.toFixed(1)}% pass odds
                          </span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* The legend is outside the measured, clipped graph viewport. */}
      {view === "graph" && (
        <div className="cd-roadmap-graph">
          <div
            aria-label={`Skill graph, ${allNodes.length} skills`}
            onPointerDown={(e) => {
              if (!(e.target instanceof Element) || e.target.closest("button") || e.button !== 0)
                return;
              e.currentTarget.setPointerCapture(e.pointerId);
              draggingRef.current = {
                startX: e.clientX,
                startY: e.clientY,
                origX: pan.x,
                origY: pan.y,
              };
            }}
            onPointerMove={(e) => {
              if (!draggingRef.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
              setPan({
                x: draggingRef.current.origX + (e.clientX - draggingRef.current.startX),
                y: draggingRef.current.origY + (e.clientY - draggingRef.current.startY),
              });
            }}
            onPointerUp={() => {
              draggingRef.current = null;
            }}
            onLostPointerCapture={() => {
              draggingRef.current = null;
            }}
            ref={paneRef}
            className="cadence-dag-grid cd-roadmap-graph__viewport relative min-w-0 touch-none overflow-hidden cursor-grab active:cursor-grabbing"
          >
            {visibleIds.size === 0 && (
              <div className="absolute inset-x-4 top-4 z-10 rounded-md border border-line bg-card p-4">
                <p className="m-0 text-caption text-ink-soft">
                  No skill matches {search.trim() ? `"${search.trim()}"` : "these filters"}.
                </p>
                <Button variant="secondary" size="sm" className="mt-3" onClick={resetFilters}>
                  Reset filters
                </Button>
              </div>
            )}
            <div
              style={{
                width: canvasW,
                height: canvasH,
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                transformOrigin: "0 0",
              }}
              className="relative"
            >
              {/* Cubic Bezier Prerequisite Edges */}
              <svg
                width={canvasW}
                height={canvasH}
                className="pointer-events-none absolute inset-0 z-0"
                aria-hidden="true"
              >
                <defs>
                  <mask
                    id="roadmap-card-knockout"
                    maskUnits="userSpaceOnUse"
                    width={canvasW}
                    height={canvasH}
                  >
                    <rect width={canvasW} height={canvasH} fill="white" />
                    {positioned
                      .filter((p) => visibleIds.has(p.node.id) && !(tier0Collapsed && p.tier === 0))
                      .map((p) => (
                        <rect
                          key={p.node.id}
                          x={p.x}
                          y={p.y}
                          width={NODE_W}
                          height={NODE_H}
                          fill="black"
                        />
                      ))}
                  </mask>
                </defs>
                <g mask="url(#roadmap-card-knockout)">
                  {positioned.map((target) =>
                    target.node.prerequisites.map((preId) => {
                      const src = posById.get(preId);
                      if (!src) return null;
                      if (!visibleIds.has(src.node.id) || !visibleIds.has(target.node.id))
                        return null;
                      const x1 = src.x + NODE_W;
                      const y1 = src.y + NODE_H / 2;
                      const x2 = target.x;
                      const y2 = target.y + NODE_H / 2;
                      const cx = (x1 + x2) / 2;
                      const inChain =
                        focusChain !== null &&
                        focusChain.has(src.node.id) &&
                        focusChain.has(target.node.id);
                      const dimmed = focusChain !== null && !inChain;

                      return (
                        <path
                          key={`${src.node.id}->${target.node.id}`}
                          d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                          fill="none"
                          stroke={inChain ? "var(--text-ink)" : "var(--dag-edge-idle)"}
                          strokeWidth={inChain ? 1.5 : 1}
                          opacity={dimmed ? 0.2 : 1}
                          style={{
                            transition:
                              "opacity 150ms var(--ease-out), stroke 150ms var(--ease-out)",
                          }}
                        />
                      );
                    }),
                  )}
                </g>
              </svg>

              {/* Tier-0 Collapsed Vertical Pill (Delta 04) */}
              {tier0Collapsed && (
                <button
                  type="button"
                  onClick={() => setTier0Collapsed(false)}
                  style={{ left: 24, top: 40, width: 48, height: 280 }}
                  className="absolute flex items-center justify-center rounded-sm border border-action-deep bg-action-soft text-action-text cursor-pointer"
                  title="Show tier 0"
                >
                  <span className="-rotate-90 whitespace-nowrap font-mono text-micro font-semibold">
                    Tier 0 · foundations, mastered
                  </span>
                </button>
              )}

              {/* Topological skill nodes share the layout and mask geometry. */}
              {positioned.map((p) => {
                if (!visibleIds.has(p.node.id)) return null;
                if (tier0Collapsed && p.tier === 0) return null;
                const dimmed = focusChain !== null && !focusChain.has(p.node.id);
                const isSelected = selectedId === p.node.id;
                const leftBarColor =
                  p.status.kind === "mastered"
                    ? "var(--status-confirmed)"
                    : p.status.kind === "fading"
                      ? "var(--status-provisional)"
                      : p.status.kind === "bottleneck"
                        ? "var(--brand-fill)"
                        : p.status.kind === "weak"
                          ? "var(--status-weak)"
                          : "transparent";

                return (
                  <button
                    key={p.node.id}
                    type="button"
                    onClick={() => openNode(p)}
                    title={p.node.name}
                    onMouseEnter={() => setHoveredId(p.node.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    style={{
                      left: p.x,
                      top: p.y,
                      width: NODE_W,
                      height: NODE_H,
                    }}
                    className={`absolute z-10 flex flex-col justify-between gap-1 overflow-hidden rounded-sm border px-2.5 py-2 text-left cursor-pointer shadow-lift-1 transition-colors ${
                      p.status.kind === "bottleneck" || isSelected
                        ? "border-action-deep bg-action-soft"
                        : p.status.kind === "uncalibrated"
                          ? "border-dashed border-line-strong bg-card"
                          : "border-line bg-card hover:bg-sunk"
                    }`}
                  >
                    <div className={dimmed ? "opacity-40" : undefined}>
                      <span className="line-clamp-2 text-caption font-semibold leading-normal text-ink">
                        {p.node.name}
                      </span>
                    </div>
                    <div
                      className={`space-y-1 ${
                        dimmed ? "opacity-40" : p.planLocked || p.locked ? "opacity-75" : ""
                      }`}
                    >
                      <div className="h-0.5 w-full overflow-hidden bg-line">
                        <div
                          className="h-full"
                          style={{
                            width: `${p.masteryPct}%`,
                            backgroundColor:
                              leftBarColor !== "transparent" ? leftBarColor : "var(--text-muted)",
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2 font-mono-tabular text-micro uppercase text-ink-muted">
                        <span className="flex min-w-0 items-center gap-1">
                          {p.locked && <Lock size={10} className="shrink-0 text-ink-muted" />}
                          <span className="truncate">
                            {p.node.domain === "core_cs" ? "CS" : p.node.domain} · {p.masteryPct}%
                          </span>
                        </span>
                        <span className="shrink-0">{p.status.label}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Legend and minimap rail */}
          <aside
            aria-label="Graph legend and overview"
            className="hidden min-w-0 flex-col justify-between border-l border-line bg-ground p-3 lg:flex"
          >
            <div className="space-y-2">
              <div className="type-micro border-b border-line pb-1.5">Legend</div>
              <div className="space-y-1.5 font-mono-tabular text-micro uppercase  text-ink-muted">
                {[
                  { label: "Mastered", color: "var(--status-confirmed)" },
                  { label: "Due", color: "var(--status-provisional)" },
                  { label: "Gap", color: "var(--brand-fill)" },
                  { label: "Weak", color: "var(--status-weak)" },
                  { label: "Not started", color: "var(--ink-muted)" },
                ].map((item) => (
                  <div key={item.label} className="flex items-center gap-2">
                    <span
                      className="inline-block h-1.5 w-1.5 shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span>{item.label}</span>
                  </div>
                ))}
              </div>
            </div>

            <div aria-hidden="true" className="border-t border-line pt-2">
              <div className="type-micro text-micro mb-1.5">
                {allNodes.length} skills · {Math.round(zoom * 100)}%
              </div>
              <div className="relative h-16.5 w-full overflow-hidden border border-line bg-sunk">
                {positioned.map((p) => (
                  <span
                    key={p.node.id}
                    className="absolute"
                    style={{
                      left: `${(p.x / canvasW) * 100}%`,
                      top: `${(p.y / canvasH) * 100}%`,
                      width: 4,
                      height: 3,
                      backgroundColor:
                        p.status.kind === "bottleneck"
                          ? "var(--brand-fill)"
                          : p.status.kind === "mastered"
                            ? "var(--status-confirmed)"
                            : "var(--ink-muted)",
                    }}
                  />
                ))}
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* 340px Right-Side Floating Inspector (C10) */}
      <Drawer
        open={Boolean(selectedNode)}
        onClose={() => setSelectedId(null)}
        title={selectedNode?.node.name ?? ""}
        subtitle={
          selectedNode
            ? `${selectedNode.node.domain === "core_cs" ? "Core CS" : selectedNode.node.domain.toUpperCase()} · tier ${selectedNode.tier + 1}`
            : undefined
        }
        width={340}
        modal={false}
        footer={
          selectedNode && (
            <Button asChild variant="primary" size="md" full>
              <Link href={`/today?skill=${encodeURIComponent(selectedNode.node.id)}`}>
                {WORKSPACE_COPY["dag.inspector.cta"]}
                <ArrowRight size={16} />
              </Link>
            </Button>
          )
        }
      >
        {selectedNode && (
          <div className="space-y-5">
            <div className="flex items-center gap-4">
              <MasteryRing
                valuePct={selectedNode.masteryPct}
                size={68}
                strokeWidth={6}
                color={`var(${selectedNode.status.token})`}
                label={`${selectedNode.node.name} mastery percentage`}
              >
                <span className="font-mono text-body font-bold tabular-nums text-ink">
                  {selectedNode.masteryPct}%
                </span>
              </MasteryRing>
              <div className="space-y-1.5 min-w-0">
                <Badge
                  variant={
                    selectedNode.status.kind === "mastered"
                      ? "confirmed"
                      : selectedNode.status.kind === "bottleneck"
                        ? "bottleneck"
                        : selectedNode.status.kind === "fading"
                          ? "provisional"
                          : selectedNode.status.kind === "weak"
                            ? "weak"
                            : "neutral"
                  }
                >
                  {selectedNode.status.label}
                </Badge>
                <p className="m-0 text-caption leading-normal text-ink-soft">
                  {selectedNode.status.detail}
                </p>
              </div>
            </div>

            <div className="rounded-sm border border-action-deep bg-action-soft px-3 py-2.5">
              <div className="type-micro text-action-text">Effect on pass odds</div>
              <div className="mt-0.5 font-mono text-caption font-semibold tabular-nums text-ink">
                +{selectedNode.roiPct.toFixed(1)}% pass odds if you master it
              </div>
            </div>

            {/* Prerequisites */}
            <div className="space-y-2">
              <div className="type-micro text-ink-muted">
                Prerequisites ({selectedNode.node.prerequisites.length})
              </div>
              {selectedNode.node.prerequisites.length === 0 ? (
                <p className="m-0 text-caption text-ink-muted">
                  A root skill. Nothing comes before it.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {selectedNode.node.prerequisites.map((pid) => {
                    const pNode = posById.get(pid);
                    if (!pNode) return null;
                    return (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => setSelectedId(pid)}
                        className="flex w-full items-center justify-between rounded-sm border border-line bg-sunk px-3 py-2 text-left text-caption hover:border-line-strong cursor-pointer"
                      >
                        <span className="truncate font-medium text-ink">{pNode.node.name}</span>
                        <span className="font-mono text-micro text-ink-muted">
                          {pNode.masteryPct}%
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Unlocks */}
            <div className="space-y-2">
              <div className="type-micro text-ink-muted">Unlocks ({unlockedBySelected.length})</div>
              {unlockedBySelected.length === 0 ? (
                <p className="m-0 text-caption text-ink-muted">Nothing sits above this one.</p>
              ) : (
                <div className="space-y-1.5">
                  {unlockedBySelected.map((child) => (
                    <button
                      key={child.node.id}
                      type="button"
                      onClick={() => setSelectedId(child.node.id)}
                      className="flex w-full items-center justify-between rounded-sm border border-line bg-sunk px-3 py-2 text-left text-caption hover:border-line-strong cursor-pointer"
                    >
                      <span className="truncate font-medium text-ink">{child.node.name}</span>
                      <span className="font-mono text-micro text-ink-muted">
                        Tier {child.tier + 1}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Go Deeper: Curated Primary-Source Reading Shelf (Delta 07) */}
            <div className="space-y-2 border-t border-line pt-4">
              <div className="flex items-center gap-1.5 type-micro text-ink-muted">
                <BookOpen size={12} aria-hidden="true" />
                <span>Sources</span>
              </div>
              <div className="space-y-1.5">
                {getPrimarySourcesForSkill(selectedNode.node.id, selectedNode.node.domain).map(
                  (src) => (
                    <a
                      key={src.url}
                      href={src.url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-start justify-between gap-2 rounded-sm border border-line bg-sunk px-3 py-2 no-underline hover:border-line-strong transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-caption font-semibold text-ink">{src.authority}</div>
                        <div className="text-micro text-ink-soft">
                          {src.citation} · {src.minutes}m
                        </div>
                      </div>
                      <ExternalLink
                        size={12}
                        className="mt-1 shrink-0 text-ink-muted"
                        aria-hidden="true"
                      />
                    </a>
                  ),
                )}
              </div>
            </div>

            <div className="cadence-kbd-desktop pt-1 font-mono text-micro text-ink-muted">
              <Kbd>Esc</Kbd> closes this. <Kbd>G</Kbd> then <Kbd>T</Kbd> opens today&apos;s queue.
            </div>
          </div>
        )}
      </Drawer>

      <UpgradeModal
        open={lockedModal.open}
        onClose={() => setLockedModal((prev) => ({ ...prev, open: false }))}
        requiredTier={lockedModal.requiredTier}
        featureTitle={`"${lockedModal.nodeName}" is in the ${lockedModal.requiredTier === "elite" ? "Elite" : "Pro"} set`}
        message={`"${lockedModal.nodeName}" is in the ${lockedModal.requiredTier === "elite" ? "Elite" : "Pro"} set. Upgrading adds its full statement, hints and scheduling.`}
      />
    </div>
  );
}

export default function RoadmapPage() {
  return (
    <Suspense fallback={<WorkspaceSkeleton label="Loading" />}>
      <h1 className="sr-only">Skill graph</h1>
      <RoadmapDagInner />
    </Suspense>
  );
}
