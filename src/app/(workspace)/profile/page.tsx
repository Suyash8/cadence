"use client";

import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  Clock,
  Flame,
  GitBranch,
  LayoutGrid,
  List,
  Search,
  Sparkles,
  Sun,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "../../_components/api-client";
import { WorkspaceSkeleton } from "../../_components/Skeleton";
import { SkillDagExplorer } from "../../_components/SkillDagExplorer";
import {
  formatAxisHint,
  formatAxisLabel,
  formatDomainLabel,
  formatDomainShort,
  formatFailureTag,
  formatVerificationState,
} from "../../_components/ui-labels";
import { useWorkspace } from "../../_components/WorkspaceContext";

interface WilsonIntervalDto {
  lower: number;
  upper: number;
  rate: number;
}

interface AxisMetricDto {
  status: "ok" | "insufficient_data";
  raw: number | null;
  value: number | null;
  n: number;
}

interface ProfileFullPayload {
  profile: {
    id: string;
    timezone: string;
    track_id: string;
    loop_profile_id: string;
    target_language: string;
  };
  skills: Array<{
    id: string;
    elo: number;
    sigma: number;
    p_mastery: number;
    distinct_archetypes: string[];
    counted_solves: number;
    assisted_solves: number;
    verification_state: "UNVERIFIED" | "PROVISIONAL" | "CONFIRMED" | "DECAYING";
    skill_retrievability: number;
    remedial_flagged: boolean;
  }>;
  cognitiveProfile: {
    axes: {
      pattern_blindness: AxisMetricDto;
      implementation_friction: AxisMetricDto;
      constraint_blindness: AxisMetricDto;
      pressure_collapse: AxisMetricDto;
      calibration_drift: AxisMetricDto;
    };
    circadian_bins: Array<{
      bin_index: number;
      label: string;
      n: number;
      clean_rate: number | null;
      shown: boolean;
    }>;
    fatigue_inflection: {
      status: "ok" | "insufficient_data";
      inflection_minutes: number | null;
      pre_clean_rate: number | null;
      post_clean_rate: number | null;
      attempts_count: number;
      sessions_count: number;
    };
    trap_matrix: Record<string, Record<string, number>>;
    top_trap_tags: string[];
    what_works: Array<{
      better_arm: string;
      baseline_arm: string;
      better_interval: WilsonIntervalDto;
      baseline_interval: WilsonIntervalDto;
      better_n: number;
      baseline_n: number;
      disclaimer: "observational, not causal";
    }>;
  };
  simulation: {
    profile_id: string;
    profile_name: string;
    overall_pass_probability: number;
    overall_ci95: WilsonIntervalDto;
    rounds: Array<{
      round_id: string;
      round_name: string;
      pass_probability: number;
      ci95: WilsonIntervalDto;
      passes: number;
      runs: number;
    }>;
    assumptions: {
      runs: number;
      seed: number;
      elo_gain_per_hour: number;
      pressure_collapse_used: number;
      pressure_penalty_factor: number;
      correlated_subskill_draws: true;
    };
  };
  sensitivity: Array<{
    subskill_id: string;
    subskill_name: string;
    base_pass_probability: number;
    bumped_pass_probability: number;
    delta_pass: number;
    estimated_hours: number;
    delta_per_hour: number;
  }>;
  decisions: Array<{
    timestamp: number;
    trigger_event_id: string;
    rule_name: string;
    inputs_json: Record<string, unknown>;
    action_taken: string;
    explanation: string;
    engine_version: string;
  }>;
  cached: boolean;
}

const AXIS_KEYS = [
  "pattern_blindness",
  "implementation_friction",
  "constraint_blindness",
  "pressure_collapse",
  "calibration_drift",
] as const;

function stateColor(state: string): string {
  switch (state) {
    case "CONFIRMED":
      return "var(--status-confirmed)";
    case "PROVISIONAL":
      return "var(--status-provisional)";
    case "DECAYING":
      return "var(--status-weak)";
    default:
      return "var(--text-muted)";
  }
}

function StateIcon({ state, size = 14 }: { state: string; size?: number }) {
  const color = stateColor(state);
  switch (state) {
    case "CONFIRMED":
      return <CheckCircle2 size={size} strokeWidth={2} style={{ color }} />;
    case "PROVISIONAL":
      return <Clock size={size} strokeWidth={1.75} style={{ color }} />;
    case "DECAYING":
      return <AlertTriangle size={size} strokeWidth={1.75} style={{ color }} />;
    default:
      return <CircleDashed size={size} strokeWidth={1.75} style={{ color }} />;
  }
}

function ReadinessGauge({ probability }: { probability: number }) {
  const pct = Math.max(0, Math.min(100, Math.round(probability * 100)));
  const r = 64;
  const circumference = Math.PI * r;
  const dashOffset = circumference * (1 - pct / 100);
  const strokeColor =
    pct >= 70
      ? "var(--status-confirmed)"
      : pct >= 40
        ? "var(--status-provisional)"
        : "var(--status-weak)";

  return (
    <div className="relative w-44 h-28 flex flex-col items-center justify-end shrink-0">
      <svg
        viewBox="0 0 160 90"
        className="w-full h-full overflow-visible"
        role="img"
        aria-label={`Interview readiness ${pct} percent`}
      >
        <path
          d="M 16 80 A 64 64 0 0 1 144 80"
          fill="none"
          stroke="var(--bg-subtle)"
          strokeWidth="12"
          strokeLinecap="round"
        />
        <path
          d="M 16 80 A 64 64 0 0 1 144 80"
          fill="none"
          stroke={strokeColor}
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{ transition: "stroke-dashoffset 500ms cubic-bezier(0.22, 1, 0.36, 1)" }}
        />
      </svg>
      <div className="absolute bottom-1 text-center">
        <div className="text-3xl font-bold font-mono-tabular leading-none text-ink">{pct}%</div>
        <div className="text-[11px] font-medium mt-1 text-muted">Pass Likelihood</div>
      </div>
    </div>
  );
}

function ProfileWorkspace() {
  const searchParams = useSearchParams();
  const initialSkill = searchParams.get("skill") ?? "";
  const { authLoading, catalog, profileCache, setProfileCache, developerMode } = useWorkspace();

  const [data, setData] = useState<ProfileFullPayload | null>(
    (profileCache as ProfileFullPayload | null) ?? null,
  );
  const [selectedLoopId, setSelectedLoopId] = useState<string>(
    (profileCache as ProfileFullPayload | null)?.simulation.profile_id ?? "",
  );
  const [loadingLoop, setLoadingLoop] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loopReqIdRef = useRef(0);

  const [viewMode, setViewMode] = useState<"graph" | "map" | "table">(
    initialSkill ? "map" : "graph",
  );
  const [domainFilter, setDomainFilter] = useState<"all" | "dsa" | "sql" | "core_cs">("all");
  const [skillQuery, setSkillQuery] = useState(initialSkill);
  const [showAllSkills, setShowAllSkills] = useState(Boolean(initialSkill));
  const [collapsedDomains, setCollapsedDomains] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await apiFetch<ProfileFullPayload>("/api/profile");
      if (!active) return;
      if (res.ok && res.data) {
        setData(res.data);
        setProfileCache(res.data);
        setSelectedLoopId(res.data.simulation.profile_id);
      } else {
        setError(res.error ?? "Failed to load your readiness profile.");
      }
    })();
    return () => {
      active = false;
    };
  }, [setProfileCache]);

  async function handleLoopChange(loopId: string): Promise<void> {
    const reqId = loopReqIdRef.current + 1;
    loopReqIdRef.current = reqId;
    setSelectedLoopId(loopId);
    setLoadingLoop(true);
    setError(null);
    const res = await apiFetch<ProfileFullPayload>(
      `/api/profile?loopProfileId=${encodeURIComponent(loopId)}`,
    );
    if (loopReqIdRef.current !== reqId) return;
    setLoadingLoop(false);
    if (res.ok && res.data) {
      setData(res.data);
      setProfileCache(res.data);
    } else {
      setError(res.error ?? "Could not switch interview loop.");
    }
  }

  const nodeMetaMap = useMemo(() => {
    const map = new Map<
      string,
      { name: string; domain: "dsa" | "sql" | "core_cs"; category: string }
    >();
    if (catalog) {
      for (const n of catalog.dagNodes) {
        map.set(n.id, { name: n.name, domain: n.domain, category: n.category });
      }
    }
    return map;
  }, [catalog]);

  const filteredSkills = useMemo(() => {
    if (!data) return [];
    const q = skillQuery.trim().toLowerCase();
    return data.skills.filter((sk) => {
      const meta = nodeMetaMap.get(sk.id);
      if (domainFilter !== "all" && meta?.domain !== domainFilter) return false;
      if (q) {
        const nameMatch = meta?.name.toLowerCase().includes(q) ?? false;
        const idMatch = sk.id.toLowerCase().includes(q);
        if (!nameMatch && !idMatch) return false;
      }
      return true;
    });
  }, [data, domainFilter, nodeMetaMap, skillQuery]);

  const groupedByDomain = useMemo(() => {
    const groups: Record<"dsa" | "sql" | "core_cs", typeof filteredSkills> = {
      dsa: [],
      sql: [],
      core_cs: [],
    };
    for (const sk of filteredSkills) {
      const dom = nodeMetaMap.get(sk.id)?.domain ?? "dsa";
      groups[dom].push(sk);
    }
    return groups;
  }, [filteredSkills, nodeMetaMap]);

  const trapRows = useMemo(() => {
    if (!data) return [];
    const entries: Array<{ skillId: string; skillName: string; tag: string; count: number }> = [];
    for (const [skillId, tagCounts] of Object.entries(data.cognitiveProfile.trap_matrix)) {
      for (const [tag, count] of Object.entries(tagCounts)) {
        if (count > 0) {
          entries.push({
            skillId,
            skillName: nodeMetaMap.get(skillId)?.name ?? skillId,
            tag,
            count,
          });
        }
      }
    }
    return entries.sort((a, b) => b.count - a.count).slice(0, 8);
  }, [data, nodeMetaMap]);

  if (authLoading || (!data && !error)) {
    return <WorkspaceSkeleton />;
  }

  const loopProfiles = catalog?.loopProfiles ?? [];
  const circadianBins = data?.cognitiveProfile.circadian_bins ?? [];
  const shownCircadian = circadianBins.filter((b) => b.shown && b.clean_rate !== null);
  const peakBin = shownCircadian.reduce<(typeof shownCircadian)[number] | null>(
    (best, b) => (!best || (b.clean_rate ?? 0) > (best.clean_rate ?? 0) ? b : best),
    null,
  );

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight m-0 text-ink">
          Readiness &amp; Skill Graph
        </h1>
        <p className="text-sm text-muted m-0">
          Simulated hiring-loop pass odds, cognitive telemetry, and your interactive 72-skill
          dependency map.
        </p>
      </div>

      {error && (
        <div role="alert" className="cadence-card p-4 text-sm text-weak border-weak bg-weak-soft">
          {error}
        </div>
      )}

      {data && (
        <>
          {/* Readiness Gauge Hero */}
          <section className="cadence-card p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-6">
              <div className="flex flex-wrap items-center gap-6">
                <ReadinessGauge probability={data.simulation.overall_pass_probability} />
                <div className="space-y-2 max-w-md">
                  <div className="text-xs font-semibold uppercase tracking-wider text-muted">
                    Simulated Interview Loop
                  </div>
                  <h2 className="text-lg font-semibold m-0 text-ink">
                    {data.simulation.profile_name}
                  </h2>
                  <p className="text-sm text-muted m-0">
                    95% confidence interval:{" "}
                    <span className="font-mono-tabular font-semibold text-ink">
                      {Math.round(data.simulation.overall_ci95.lower * 100)}%–
                      {Math.round(data.simulation.overall_ci95.upper * 100)}%
                    </span>{" "}
                    across {data.simulation.assumptions.runs.toLocaleString()} simulated loops.
                  </p>
                </div>
              </div>

              {loopProfiles.length > 0 && (
                <div
                  className="flex flex-wrap gap-1.5"
                  role="group"
                  aria-label="Interview loop presets"
                >
                  {loopProfiles.map((lp) => (
                    <button
                      key={lp.id}
                      type="button"
                      disabled={loadingLoop}
                      aria-pressed={selectedLoopId === lp.id}
                      onClick={() => void handleLoopChange(lp.id)}
                      className="cadence-pill text-xs py-1.5 px-3"
                    >
                      {lp.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Per-round Bars */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-hairline">
              {data.simulation.rounds.map((r) => {
                const pct = Math.round(r.pass_probability * 100);
                return (
                  <div key={r.round_id} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-ink truncate">{r.round_name}</span>
                      <span className="font-mono-tabular font-semibold text-ink">{pct}%</span>
                    </div>
                    <div className="cadence-progress-track">
                      <div
                        className={`cadence-progress-fill ${
                          pct >= 70 ? "bg-confirmed" : pct >= 40 ? "bg-provisional" : "bg-weak"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Top 3 Highest-ROI Skills */}
          {data.sensitivity.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <TrendingUp size={17} strokeWidth={1.75} className="text-accent" />
                <h2 className="text-base font-semibold m-0 text-ink">
                  Top 3 highest-impact skills next
                </h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {data.sensitivity.slice(0, 3).map((lev, idx) => (
                  <Link
                    key={lev.subskill_id}
                    href={`/today?skill=${encodeURIComponent(lev.subskill_id)}`}
                    className="cadence-card p-4 no-underline space-y-2.5 text-ink hover:border-hairline-strong transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <span className="cadence-badge cadence-badge-brand">
                        #{idx + 1} Highest ROI
                      </span>
                      <span className="text-xs font-mono-tabular font-semibold text-confirmed">
                        +{(lev.delta_pass * 100).toFixed(1)}% pass
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-ink">{lev.subskill_name}</div>
                    <div className="flex items-center justify-between text-xs text-muted">
                      <span>~{lev.estimated_hours.toFixed(0)}h focused practice</span>
                      <span className="inline-flex items-center gap-1 font-medium text-accent">
                        Practice <ArrowRight size={12} />
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* 5 Cognitive Habit Axes with Unlock Progress */}
          <section className="space-y-3">
            <h2 className="text-base font-semibold m-0 text-ink">
              Cognitive habits &amp; blind spots
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {AXIS_KEYS.map((key) => {
                const metric = data.cognitiveProfile.axes[key];
                const score =
                  metric.status === "ok" && metric.value !== null ? Math.round(metric.value) : null;
                const unlockPct = Math.min(100, Math.round((metric.n / 5) * 100));
                return (
                  <div key={key} className="cadence-card p-4 space-y-2">
                    <div className="text-xs font-semibold text-ink">{formatAxisLabel(key)}</div>
                    {score !== null ? (
                      <>
                        <div className="text-2xl font-bold font-mono-tabular text-ink leading-none">
                          {score}
                          <span className="text-xs font-normal text-muted">/100</span>
                        </div>
                        <div className="cadence-progress-track">
                          <div
                            className={`cadence-progress-fill ${
                              score <= 35
                                ? "bg-confirmed"
                                : score <= 65
                                  ? "bg-provisional"
                                  : "bg-weak"
                            }`}
                            style={{ width: `${score}%` }}
                          />
                        </div>
                        <p className="text-[11px] text-muted m-0 leading-snug">
                          {formatAxisHint(key)}
                        </p>
                      </>
                    ) : (
                      <>
                        <div className="text-xs font-mono-tabular text-muted">
                          {metric.n}/5 attempts to unlock
                        </div>
                        <div className="cadence-progress-track">
                          <div
                            className="cadence-progress-fill bg-brand"
                            style={{ width: `${Math.max(8, unlockPct)}%` }}
                          />
                        </div>
                        <p className="text-[11px] text-muted m-0 leading-snug">
                          Log a few timed solves to calibrate this habit signal.
                        </p>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            {data.cognitiveProfile.top_trap_tags.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs pt-1">
                <span className="text-muted">Most common slips:</span>
                {data.cognitiveProfile.top_trap_tags.map((t) => (
                  <span key={t} className="cadence-badge cadence-badge-weak">
                    {formatFailureTag(t)}
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* Cognitive Telemetry Panels (Circadian, Fatigue, Trap Matrix, What Works) */}
          <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Circadian Performance */}
            <div className="cadence-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sun size={15} className="text-accent" />
                  <h3 className="text-sm font-semibold m-0 text-ink">Peak focus window</h3>
                </div>
                {peakBin && (
                  <span className="cadence-badge cadence-badge-confirmed font-mono-tabular">
                    {peakBin.label}
                  </span>
                )}
              </div>

              {shownCircadian.length > 0 ? (
                <div className="space-y-2.5 pt-1">
                  {circadianBins.map((bin) => {
                    const pct = bin.clean_rate !== null ? Math.round(bin.clean_rate * 100) : 0;
                    return (
                      <div key={bin.bin_index} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted">{bin.label}</span>
                          <span className="font-mono-tabular text-ink font-medium">
                            {bin.shown && bin.clean_rate !== null
                              ? `${pct}% (${bin.n})`
                              : `${bin.n} logged`}
                          </span>
                        </div>
                        <div className="cadence-progress-track">
                          <div
                            className={`cadence-progress-fill ${
                              bin.shown ? "bg-brand" : "bg-subtle"
                            }`}
                            style={{ width: `${bin.shown ? pct : 0}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-muted m-0 leading-relaxed">
                  Practice across different times of day to reveal when your clean-solve accuracy
                  peaks.
                </p>
              )}
            </div>

            {/* Session Fatigue Inflection */}
            <div className="cadence-card p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Flame size={15} className="text-provisional" />
                <h3 className="text-sm font-semibold m-0 text-ink">Session fatigue threshold</h3>
              </div>

              {data.cognitiveProfile.fatigue_inflection.status === "ok" &&
              data.cognitiveProfile.fatigue_inflection.inflection_minutes !== null ? (
                <div className="space-y-3">
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-bold font-mono-tabular text-ink">
                      {Math.round(data.cognitiveProfile.fatigue_inflection.inflection_minutes)}m
                    </span>
                    <span className="text-xs text-muted">before accuracy drops</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="p-2.5 rounded-lg bg-surface border border-hairline">
                      <div className="text-muted">Early session</div>
                      <div className="text-sm font-semibold font-mono-tabular text-confirmed">
                        {Math.round(
                          (data.cognitiveProfile.fatigue_inflection.pre_clean_rate ?? 0) * 100,
                        )}
                        % clean
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-surface border border-hairline">
                      <div className="text-muted">After threshold</div>
                      <div className="text-sm font-semibold font-mono-tabular text-weak">
                        {Math.round(
                          (data.cognitiveProfile.fatigue_inflection.post_clean_rate ?? 0) * 100,
                        )}
                        % clean
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-muted m-0 leading-relaxed">
                    Detects the exact minute mark where your error rate climbs during longer study
                    blocks.
                  </p>
                  <div className="text-[11px] font-mono-tabular text-muted">
                    {data.cognitiveProfile.fatigue_inflection.sessions_count} sessions ·{" "}
                    {data.cognitiveProfile.fatigue_inflection.attempts_count} attempts logged
                  </div>
                </div>
              )}
            </div>

            {/* Recurring Traps & Observational Signals */}
            <div className="cadence-card p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Activity size={15} className="text-accent" />
                <h3 className="text-sm font-semibold m-0 text-ink">Recurring trap matrix</h3>
              </div>

              {trapRows.length > 0 ? (
                <ul className="list-none m-0 p-0 divide-y divide-hairline text-xs">
                  {trapRows.slice(0, 4).map((row) => (
                    <li
                      key={`${row.skillId}-${row.tag}`}
                      className="py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-ink truncate">{row.skillName}</div>
                        <div className="text-[11px] text-muted">{formatFailureTag(row.tag)}</div>
                      </div>
                      <span className="cadence-badge cadence-badge-weak font-mono-tabular shrink-0">
                        {row.count}x
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted m-0 leading-relaxed">
                  Tagging &ldquo;Got Stuck&rdquo; attempts maps which specific failure modes cluster
                  on each skill.
                </p>
              )}

              {data.cognitiveProfile.what_works.length > 0 && (
                <div className="pt-2 border-t border-hairline space-y-1.5">
                  <div className="text-[11px] font-medium text-ink flex items-center gap-1">
                    <Sparkles size={12} className="text-confirmed" />
                    What works for you (observational)
                  </div>
                  {data.cognitiveProfile.what_works.slice(0, 2).map((w, i) => (
                    <p key={i} className="text-[11px] text-muted m-0">
                      <strong className="text-ink">{w.better_arm}</strong> (
                      {Math.round(w.better_interval.rate * 100)}%) outperformed {w.baseline_arm} (
                      {Math.round(w.baseline_interval.rate * 100)}%).
                    </p>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Interactive Skill Graph + Grid + Table Switcher */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold m-0 text-ink">72-Skill Dependency Map</h2>

              <div className="flex flex-wrap items-center gap-2">
                {viewMode !== "graph" && (
                  <div className="relative">
                    <Search
                      size={13}
                      strokeWidth={1.75}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-muted"
                    />
                    <input
                      type="search"
                      data-cadence-search="true"
                      value={skillQuery}
                      onChange={(e) => setSkillQuery(e.target.value)}
                      placeholder="Find a skill (/)"
                      className="cadence-input pl-7 py-1.5 text-xs w-44"
                    />
                  </div>
                )}

                <div className="flex rounded-lg border border-hairline bg-surface p-0.5">
                  <button
                    type="button"
                    aria-label="Interactive skill graph view"
                    aria-pressed={viewMode === "graph"}
                    onClick={() => setViewMode("graph")}
                    className={`px-2.5 py-1 rounded-md border-0 cursor-pointer text-xs inline-flex items-center gap-1.5 transition-colors ${
                      viewMode === "graph"
                        ? "bg-elevated text-ink font-semibold"
                        : "bg-transparent text-muted hover:text-ink"
                    }`}
                  >
                    <GitBranch size={13} />
                    Graph
                  </button>
                  <button
                    type="button"
                    aria-label="Skill map cards view"
                    aria-pressed={viewMode === "map"}
                    onClick={() => setViewMode("map")}
                    className={`px-2.5 py-1 rounded-md border-0 cursor-pointer text-xs inline-flex items-center gap-1.5 transition-colors ${
                      viewMode === "map"
                        ? "bg-elevated text-ink font-semibold"
                        : "bg-transparent text-muted hover:text-ink"
                    }`}
                  >
                    <LayoutGrid size={13} />
                    Grid
                  </button>
                  <button
                    type="button"
                    aria-label="Table view"
                    aria-pressed={viewMode === "table"}
                    onClick={() => setViewMode("table")}
                    className={`px-2.5 py-1 rounded-md border-0 cursor-pointer text-xs inline-flex items-center gap-1.5 transition-colors ${
                      viewMode === "table"
                        ? "bg-elevated text-ink font-semibold"
                        : "bg-transparent text-muted hover:text-ink"
                    }`}
                  >
                    <List size={13} />
                    Table
                  </button>
                </div>
              </div>
            </div>

            {viewMode === "graph" && catalog ? (
              <SkillDagExplorer dagNodes={catalog.dagNodes} skills={data.skills} />
            ) : viewMode === "map" ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(["all", "dsa", "sql", "core_cs"] as const).map((dom) => (
                      <button
                        key={dom}
                        type="button"
                        aria-pressed={domainFilter === dom}
                        onClick={() => setDomainFilter(dom)}
                        className="cadence-pill text-xs py-1 px-2.5"
                      >
                        {dom === "all" ? "All Skills" : formatDomainShort(dom)}
                      </button>
                    ))}
                  </div>
                  {!skillQuery.trim() && (
                    <button
                      type="button"
                      onClick={() => setShowAllSkills((v) => !v)}
                      className="text-xs font-medium text-ink hover:underline bg-transparent border-0 cursor-pointer p-0"
                    >
                      {showAllSkills ? "Show active only" : `Show all ${data.skills.length}`}
                    </button>
                  )}
                </div>

                {(["dsa", "sql", "core_cs"] as const).map((dom) => {
                  const fullList = groupedByDomain[dom];
                  if (fullList.length === 0) return null;
                  const activeList = fullList.filter((s) => s.verification_state !== "UNVERIFIED");
                  const list =
                    showAllSkills || skillQuery.trim()
                      ? fullList
                      : activeList.length > 0
                        ? activeList
                        : fullList.slice(0, 6);
                  const mastered = fullList.filter(
                    (s) => s.verification_state === "CONFIRMED",
                  ).length;
                  const domPct = Math.round((mastered / fullList.length) * 100);
                  const isCollapsed = Boolean(collapsedDomains[dom]);

                  return (
                    <div key={dom} className="border-t border-hairline pt-4 space-y-3">
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedDomains((prev) => ({ ...prev, [dom]: !prev[dom] }))
                        }
                        aria-expanded={!isCollapsed}
                        className="w-full flex items-center justify-between gap-4 bg-transparent border-0 cursor-pointer p-0 text-left"
                      >
                        <div className="flex items-center gap-2">
                          {isCollapsed ? (
                            <ChevronRight size={15} className="text-muted" />
                          ) : (
                            <ChevronDown size={15} className="text-muted" />
                          )}
                          <h3 className="text-sm font-semibold m-0 text-ink">
                            {formatDomainLabel(dom)}
                          </h3>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-xs font-mono-tabular text-muted">
                            {mastered}/{fullList.length} mastered
                          </span>
                          <div className="w-20 cadence-progress-track">
                            <div
                              className={`cadence-progress-fill ${
                                domPct >= 80 ? "bg-confirmed" : "bg-brand"
                              }`}
                              style={{ width: `${domPct}%` }}
                            />
                          </div>
                        </div>
                      </button>

                      {!isCollapsed && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                          {list.map((sk) => {
                            const meta = nodeMetaMap.get(sk.id);
                            const pct = Math.round(sk.p_mastery * 100);
                            return (
                              <Link
                                key={sk.id}
                                href={`/today?skill=${encodeURIComponent(sk.id)}`}
                                className="cadence-card p-3.5 space-y-2 no-underline hover:border-hairline-strong transition-colors"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="text-sm font-medium truncate text-ink">
                                      {meta?.name ?? sk.id}
                                    </div>
                                    {developerMode && (
                                      <div className="text-[11px] font-mono-tabular text-muted">
                                        {sk.id} · σ={Math.round(sk.sigma)}
                                      </div>
                                    )}
                                  </div>
                                  <span className="inline-flex items-center gap-1.5 text-[11px] text-muted shrink-0">
                                    <span
                                      className="cadence-dot"
                                      style={{ backgroundColor: stateColor(sk.verification_state) }}
                                    />
                                    {formatVerificationState(sk.verification_state)}
                                  </span>
                                </div>
                                <div className="cadence-progress-track">
                                  <div
                                    className="cadence-progress-fill"
                                    style={{
                                      width: `${pct}%`,
                                      backgroundColor: stateColor(sk.verification_state),
                                    }}
                                  />
                                </div>
                                <div className="flex items-center justify-between text-[11px] font-mono-tabular text-muted">
                                  <span>{pct}%</span>
                                  <span>Elo {Math.round(sk.elo)}</span>
                                </div>
                              </Link>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div
                className="cadence-card cadence-table-wrap"
                tabIndex={0}
                role="region"
                aria-label="Skill mastery table"
              >
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="text-muted">
                      <th scope="col" className="py-2.5 px-3 font-medium">
                        Skill
                      </th>
                      <th scope="col" className="py-2.5 px-3 font-medium">
                        Domain
                      </th>
                      <th scope="col" className="py-2.5 px-3 font-medium">
                        Status
                      </th>
                      <th scope="col" className="py-2.5 px-3 font-medium text-right">
                        Mastery
                      </th>
                      <th scope="col" className="py-2.5 px-3 font-medium text-right">
                        Elo
                      </th>
                      {developerMode && (
                        <th scope="col" className="py-2.5 px-3 font-medium text-right">
                          Uncertainty (σ)
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSkills.map((sk) => {
                      const meta = nodeMetaMap.get(sk.id);
                      return (
                        <tr key={sk.id} className="border-t border-hairline">
                          <td className="py-2 px-3 font-medium text-ink">
                            <Link
                              href={`/today?skill=${encodeURIComponent(sk.id)}`}
                              className="text-ink hover:text-accent no-underline"
                            >
                              {meta?.name ?? sk.id}
                            </Link>
                          </td>
                          <td className="py-2 px-3 text-muted">
                            {formatDomainShort(meta?.domain ?? "dsa")}
                          </td>
                          <td className="py-2 px-3">
                            <span className="inline-flex items-center gap-1.5 text-muted">
                              <StateIcon state={sk.verification_state} size={12} />
                              {formatVerificationState(sk.verification_state)}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right font-mono-tabular">
                            {Math.round(sk.p_mastery * 100)}%
                          </td>
                          <td className="py-2 px-3 text-right font-mono-tabular">
                            {Math.round(sk.elo)}
                          </td>
                          {developerMode && (
                            <td className="py-2 px-3 text-right font-mono-tabular text-muted">
                              {Math.round(sk.sigma)}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Engine Decision Log — visible only when Developer Mode is enabled in Settings */}
          {developerMode && (
            <div className="pt-4 border-t border-hairline space-y-3">
              <div className="text-xs font-semibold text-ink">
                Engine Decision Log ({data.decisions.length})
              </div>
              <ul className="space-y-2 list-none m-0 p-0 text-xs max-h-80 overflow-y-auto">
                {data.decisions.slice(0, 30).map((d, idx) => (
                  <li
                    key={`${d.timestamp}-${d.rule_name}-${idx}`}
                    className="p-2.5 rounded-md border border-hairline bg-surface space-y-1"
                  >
                    <div className="flex flex-wrap justify-between gap-2 font-mono-tabular">
                      <strong>{d.rule_name}</strong>
                      <span className="text-muted">v{d.engine_version}</span>
                    </div>
                    <p className="m-0 text-muted">{d.explanation}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <ProfileWorkspace />
    </Suspense>
  );
}
