"use client";

import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../_components/api-client";
import { AppShell } from "../_components/AppShell";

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

interface CatalogSummaryPayload {
  dagNodes: Array<{ id: string; name: string; domain: "dsa" | "sql" | "core_cs" }>;
  loopProfiles: Array<{ id: string; name: string; description: string }>;
}

const AXIS_DEFINITIONS = [
  { key: "pattern_blindness", label: "Pattern Blindness" },
  { key: "implementation_friction", label: "Implementation Friction" },
  { key: "constraint_blindness", label: "Constraint / Complexity" },
  { key: "pressure_collapse", label: "Pressure Collapse" },
  { key: "calibration_drift", label: "Calibration Drift" },
] as const;

type SkillSortKey =
  | "id"
  | "elo_desc"
  | "elo_asc"
  | "sigma_desc"
  | "mastery_asc"
  | "retrievability_asc";

function statusColor(state: string): string {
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

function probBarColor(prob: number): string {
  if (prob >= 0.7) return "var(--status-confirmed)";
  if (prob >= 0.4) return "var(--status-provisional)";
  return "var(--status-weak)";
}

function formatTimestamp(ms: number, timezone: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString();
  }
}

export default function ProfilePage() {
  const [data, setData] = useState<ProfileFullPayload | null>(null);
  const [catalog, setCatalog] = useState<CatalogSummaryPayload | null>(null);
  const [selectedLoopId, setSelectedLoopId] = useState<string>("");
  const [loadingLoop, setLoadingLoop] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [skillQuery, setSkillQuery] = useState("");
  const [domainFilter, setDomainFilter] = useState<"all" | "dsa" | "sql" | "core_cs">("all");
  const [stateFilter, setStateFilter] = useState<
    "all" | "CONFIRMED" | "PROVISIONAL" | "DECAYING" | "UNVERIFIED"
  >("all");
  const [sortBy, setSortBy] = useState<SkillSortKey>("id");

  const [ruleFilter, setRuleFilter] = useState<string>("all");
  const [decisionQuery, setDecisionQuery] = useState<string>("");

  useEffect(() => {
    let active = true;
    (async () => {
      const [profRes, catRes] = await Promise.all([
        apiFetch<ProfileFullPayload>("/api/profile"),
        apiFetch<CatalogSummaryPayload>("/api/catalog"),
      ]);
      if (!active) return;
      if (catRes.ok && catRes.data) {
        setCatalog(catRes.data);
      }
      if (profRes.ok && profRes.data) {
        setData(profRes.data);
        setSelectedLoopId(profRes.data.simulation.profile_id);
      } else {
        setError(profRes.error ?? "Failed to load profile & simulation.");
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  async function handleLoopChange(loopId: string): Promise<void> {
    setSelectedLoopId(loopId);
    setLoadingLoop(true);
    setError(null);
    const res = await apiFetch<ProfileFullPayload>(
      `/api/profile?loopProfileId=${encodeURIComponent(loopId)}`,
    );
    setLoadingLoop(false);
    if (res.ok && res.data) {
      setData(res.data);
    } else {
      setError(res.error ?? "Failed to switch loop profile.");
    }
  }

  const nodeMetaMap = useMemo(() => {
    const map = new Map<string, { name: string; domain: "dsa" | "sql" | "core_cs" }>();
    if (catalog) {
      for (const n of catalog.dagNodes) {
        map.set(n.id, { name: n.name, domain: n.domain });
      }
    }
    return map;
  }, [catalog]);

  const filteredSkills = useMemo(() => {
    if (!data) return [];
    const q = skillQuery.trim().toLowerCase();
    const list = data.skills.filter((sk) => {
      const meta = nodeMetaMap.get(sk.id);
      if (domainFilter !== "all" && meta?.domain !== domainFilter) {
        return false;
      }
      if (stateFilter !== "all" && sk.verification_state !== stateFilter) {
        return false;
      }
      if (q) {
        const nameMatch = meta?.name.toLowerCase().includes(q) ?? false;
        const idMatch = sk.id.toLowerCase().includes(q);
        if (!nameMatch && !idMatch) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (sortBy) {
        case "elo_desc":
          return b.elo - a.elo || a.id.localeCompare(b.id);
        case "elo_asc":
          return a.elo - b.elo || a.id.localeCompare(b.id);
        case "sigma_desc":
          return b.sigma - a.sigma || a.id.localeCompare(b.id);
        case "mastery_asc":
          return a.p_mastery - b.p_mastery || a.id.localeCompare(b.id);
        case "retrievability_asc":
          return a.skill_retrievability - b.skill_retrievability || a.id.localeCompare(b.id);
        default:
          return a.id.localeCompare(b.id);
      }
    });
    return list;
  }, [data, nodeMetaMap, skillQuery, domainFilter, stateFilter, sortBy]);

  const trapRows = useMemo(() => {
    if (!data) return [];
    const entries: Array<{ subskillId: string; tags: Array<[string, number]>; total: number }> = [];
    for (const [subskillId, counts] of Object.entries(data.cognitiveProfile.trap_matrix)) {
      const tagPairs = Object.entries(counts)
        .filter(([, count]) => count > 0)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      if (tagPairs.length === 0) continue;
      const total = tagPairs.reduce((sum, [, count]) => sum + count, 0);
      entries.push({ subskillId, tags: tagPairs, total });
    }
    entries.sort((a, b) => b.total - a.total || a.subskillId.localeCompare(b.subskillId));
    return entries;
  }, [data]);

  const distinctRules = useMemo(() => {
    if (!data) return [];
    const rules = new Set<string>();
    for (const d of data.decisions) {
      rules.add(d.rule_name);
    }
    return [...rules].sort();
  }, [data]);

  const filteredDecisions = useMemo(() => {
    if (!data) return [];
    const q = decisionQuery.trim().toLowerCase();
    return data.decisions.filter((d) => {
      if (ruleFilter !== "all" && d.rule_name !== ruleFilter) {
        return false;
      }
      if (q) {
        const matchText =
          d.rule_name.toLowerCase().includes(q) ||
          d.action_taken.toLowerCase().includes(q) ||
          d.explanation.toLowerCase().includes(q) ||
          d.trigger_event_id.toLowerCase().includes(q);
        if (!matchText) return false;
      }
      return true;
    });
  }, [data, ruleFilter, decisionQuery]);

  return (
    <AppShell>
      {() => (
        <div className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-xl font-semibold m-0">Profile & Simulator</h1>
              <p className="text-xs mt-0.5 mb-0" style={{ color: "var(--text-muted)" }}>
                Mastery matrix, 5-axis behavioral telemetry, Monte Carlo loop pass estimate, and
                immutable decision trace.
              </p>
            </div>

            {catalog && data && (
              <div className="flex items-center gap-2 text-xs">
                <label htmlFor="loop-profile-select" className="font-medium">
                  Loop Profile:
                </label>
                <select
                  id="loop-profile-select"
                  value={selectedLoopId}
                  disabled={loadingLoop}
                  onChange={(e) => void handleLoopChange(e.target.value)}
                  className="px-2.5 py-1.5 rounded border"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-ink)",
                  }}
                >
                  {catalog.loopProfiles.map((lp) => (
                    <option key={lp.id} value={lp.id}>
                      {lp.name}
                    </option>
                  ))}
                </select>
                <span
                  className="font-mono-tabular px-2 py-1 rounded border"
                  style={{
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-muted)",
                  }}
                >
                  {data.cached ? "CACHED" : "COMPUTED"}
                </span>
              </div>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="cadence-card p-3 text-xs"
              style={{ color: "var(--status-weak)" }}
            >
              {error}
            </div>
          )}

          {!data ? (
            <div className="cadence-card p-4 text-sm" style={{ color: "var(--text-muted)" }}>
              Loading skill matrix & Monte Carlo simulation...
            </div>
          ) : (
            <>
              {/* Monte Carlo Simulator & Sensitivity */}
              <section className="cadence-card p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 id="sim-heading" className="text-sm font-semibold m-0">
                      Monte Carlo Hiring-Loop Simulator — {data.simulation.profile_name}
                    </h2>
                    <p
                      className="text-xs font-mono-tabular mt-0.5 mb-0"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {data.simulation.assumptions.runs} correlated runs · Seed{" "}
                      {data.simulation.assumptions.seed}
                    </p>
                  </div>
                  <div className="text-right">
                    <div
                      className="text-2xl font-bold font-mono-tabular"
                      style={{ color: probBarColor(data.simulation.overall_pass_probability) }}
                    >
                      {(data.simulation.overall_pass_probability * 100).toFixed(1)}%
                    </div>
                    <div
                      className="text-xs font-mono-tabular"
                      style={{ color: "var(--text-muted)" }}
                    >
                      95% CI {(data.simulation.overall_ci95.lower * 100).toFixed(1)}%–
                      {(data.simulation.overall_ci95.upper * 100).toFixed(1)}%
                    </div>
                  </div>
                </div>

                <div
                  className="w-full h-2.5 rounded overflow-hidden border"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <div
                    className="h-full"
                    style={{
                      width: `${Math.max(2, Math.round(data.simulation.overall_pass_probability * 100))}%`,
                      backgroundColor: probBarColor(data.simulation.overall_pass_probability),
                    }}
                  />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div>
                    <h3 id="rounds-table-caption" className="text-xs font-semibold m-0 mb-2">
                      Per-Round Pass Probabilities
                    </h3>
                    <div
                      tabIndex={0}
                      role="region"
                      aria-labelledby="rounds-table-caption"
                      className="cadence-table-wrap border rounded"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr
                            className="border-b"
                            style={{
                              borderColor: "var(--border-subtle)",
                              color: "var(--text-muted)",
                            }}
                          >
                            <th scope="col" className="py-1.5 px-2.5">
                              Round
                            </th>
                            <th scope="col" className="py-1.5 px-2.5">
                              Pass %
                            </th>
                            <th scope="col" className="py-1.5 px-2.5">
                              Wilson 95% CI
                            </th>
                            <th scope="col" className="py-1.5 px-2.5">
                              Passes / Runs
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.simulation.rounds.map((r) => (
                            <tr
                              key={r.round_id}
                              className="border-b last:border-b-0"
                              style={{ borderColor: "var(--border-subtle)" }}
                            >
                              <th scope="row" className="py-1.5 px-2.5 font-medium">
                                {r.round_name}
                              </th>
                              <td
                                className="py-1.5 px-2.5 font-mono-tabular font-semibold"
                                style={{ color: probBarColor(r.pass_probability) }}
                              >
                                {(r.pass_probability * 100).toFixed(1)}%
                              </td>
                              <td className="py-1.5 px-2.5 font-mono-tabular">
                                {(r.ci95.lower * 100).toFixed(1)}%–{(r.ci95.upper * 100).toFixed(1)}
                                %
                              </td>
                              <td className="py-1.5 px-2.5 font-mono-tabular">
                                {r.passes} / {r.runs}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div>
                    <h3 id="sensitivity-caption" className="text-xs font-semibold m-0 mb-2">
                      Top-3 High-Leverage Sensitivity Levers (+100 Elo CRN)
                    </h3>
                    {data.sensitivity.length === 0 ? (
                      <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
                        No sub-skill sensitivity deltas recorded.
                      </p>
                    ) : (
                      <div
                        tabIndex={0}
                        role="region"
                        aria-labelledby="sensitivity-caption"
                        className="cadence-table-wrap border rounded"
                        style={{ borderColor: "var(--border-subtle)" }}
                      >
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr
                              className="border-b"
                              style={{
                                borderColor: "var(--border-subtle)",
                                color: "var(--text-muted)",
                              }}
                            >
                              <th scope="col" className="py-1.5 px-2.5">
                                Sub-Skill
                              </th>
                              <th scope="col" className="py-1.5 px-2.5">
                                Delta Pass
                              </th>
                              <th scope="col" className="py-1.5 px-2.5">
                                Est. Hours
                              </th>
                              <th scope="col" className="py-1.5 px-2.5">
                                Gain / Hr
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {data.sensitivity.map((item) => (
                              <tr
                                key={item.subskill_id}
                                className="border-b last:border-b-0"
                                style={{ borderColor: "var(--border-subtle)" }}
                              >
                                <th scope="row" className="py-1.5 px-2.5 font-medium">
                                  <div>{item.subskill_name}</div>
                                  <div
                                    className="font-mono-tabular text-[11px]"
                                    style={{ color: "var(--text-muted)" }}
                                  >
                                    {item.subskill_id}
                                  </div>
                                </th>
                                <td
                                  className="py-1.5 px-2.5 font-mono-tabular font-semibold"
                                  style={{ color: "var(--status-confirmed)" }}
                                >
                                  +{(item.delta_pass * 100).toFixed(2)}%
                                </td>
                                <td className="py-1.5 px-2.5 font-mono-tabular">
                                  {item.estimated_hours.toFixed(1)}h
                                </td>
                                <td className="py-1.5 px-2.5 font-mono-tabular">
                                  +{(item.delta_per_hour * 100).toFixed(2)}%/h
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>

                <details className="text-xs">
                  <summary className="cursor-pointer font-medium">
                    Simulation Assumptions Panel
                  </summary>
                  <dl
                    className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-2 p-2.5 rounded border font-mono-tabular m-0"
                    style={{
                      backgroundColor: "var(--bg-canvas)",
                      borderColor: "var(--border-subtle)",
                    }}
                  >
                    <div>
                      <dt style={{ color: "var(--text-muted)" }}>Runs</dt>
                      <dd className="m-0 font-semibold">{data.simulation.assumptions.runs}</dd>
                    </div>
                    <div>
                      <dt style={{ color: "var(--text-muted)" }}>RNG Seed (FNV-1a)</dt>
                      <dd className="m-0 font-semibold">{data.simulation.assumptions.seed}</dd>
                    </div>
                    <div>
                      <dt style={{ color: "var(--text-muted)" }}>Elo Gain / Hour</dt>
                      <dd className="m-0 font-semibold">
                        {data.simulation.assumptions.elo_gain_per_hour}
                      </dd>
                    </div>
                    <div>
                      <dt style={{ color: "var(--text-muted)" }}>Pressure Collapse Used</dt>
                      <dd className="m-0 font-semibold">
                        {data.simulation.assumptions.pressure_collapse_used.toFixed(1)}
                      </dd>
                    </div>
                    <div>
                      <dt style={{ color: "var(--text-muted)" }}>Pressure Penalty Factor</dt>
                      <dd className="m-0 font-semibold">
                        {data.simulation.assumptions.pressure_penalty_factor}
                      </dd>
                    </div>
                    <div>
                      <dt style={{ color: "var(--text-muted)" }}>Correlated Skill Draws</dt>
                      <dd className="m-0 font-semibold">
                        {String(data.simulation.assumptions.correlated_subskill_draws)}
                      </dd>
                    </div>
                  </dl>
                </details>
              </section>

              {/* 5-Axis Cognitive Archetype */}
              <section className="cadence-card p-4 space-y-3">
                <h2 className="text-sm font-semibold m-0">5-Axis Cognitive Archetype</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  {AXIS_DEFINITIONS.map((axisDef) => {
                    const metric = data.cognitiveProfile.axes[axisDef.key];
                    const hasData = metric.status === "ok" && metric.value !== null;
                    return (
                      <div
                        key={axisDef.key}
                        className="p-3 rounded border space-y-1.5"
                        style={{
                          backgroundColor: "var(--bg-canvas)",
                          borderColor: "var(--border-subtle)",
                        }}
                      >
                        <div className="text-xs font-semibold">{axisDef.label}</div>
                        {hasData && metric.value !== null ? (
                          <>
                            <div className="text-lg font-bold font-mono-tabular">
                              {metric.value.toFixed(1)}
                            </div>
                            <div
                              className="w-full h-1.5 rounded overflow-hidden"
                              style={{ backgroundColor: "var(--border-subtle)" }}
                            >
                              <div
                                className="h-full"
                                style={{
                                  width: `${Math.min(100, Math.max(0, metric.value))}%`,
                                  backgroundColor:
                                    metric.value >= 50
                                      ? "var(--status-weak)"
                                      : metric.value >= 30
                                        ? "var(--status-provisional)"
                                        : "var(--status-confirmed)",
                                }}
                              />
                            </div>
                            <div
                              className="text-[11px] font-mono-tabular"
                              style={{ color: "var(--text-muted)" }}
                            >
                              Raw {metric.raw !== null ? metric.raw.toFixed(1) : "—"}% · n={metric.n}
                            </div>
                          </>
                        ) : (
                          <div
                            className="text-xs font-mono-tabular pt-1"
                            style={{ color: "var(--text-muted)" }}
                          >
                            INSUFFICIENT DATA (n={metric.n})
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Circadian, Fatigue, What Works */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <section className="cadence-card p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold m-0">Circadian & Fatigue Inflection</h2>
                    <span
                      className="text-xs font-mono-tabular"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {data.profile.timezone}
                    </span>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    {data.cognitiveProfile.circadian_bins.map((bin) => (
                      <div key={bin.bin_index} className="grid grid-cols-12 items-center gap-2">
                        <span className="col-span-4 font-mono-tabular">{bin.label}</span>
                        {bin.shown && bin.clean_rate !== null ? (
                          <>
                            <div
                              className="col-span-5 h-2 rounded overflow-hidden"
                              style={{ backgroundColor: "var(--border-subtle)" }}
                            >
                              <div
                                className="h-full"
                                style={{
                                  width: `${Math.round(bin.clean_rate * 100)}%`,
                                  backgroundColor: probBarColor(bin.clean_rate),
                                }}
                              />
                            </div>
                            <span className="col-span-3 text-right font-mono-tabular">
                              {(bin.clean_rate * 100).toFixed(0)}% (n={bin.n})
                            </span>
                          </>
                        ) : (
                          <span
                            className="col-span-8 font-mono-tabular"
                            style={{ color: "var(--text-muted)" }}
                          >
                            Insufficient data (n={bin.n}/8)
                          </span>
                        )}
                      </div>
                    ))}
                  </div>

                  <div
                    className="p-2.5 rounded border text-xs"
                    style={{
                      backgroundColor: "var(--bg-canvas)",
                      borderColor: "var(--border-subtle)",
                    }}
                  >
                    <div className="font-semibold mb-1">Session Fatigue Inflection</div>
                    {data.cognitiveProfile.fatigue_inflection.status === "ok" &&
                    data.cognitiveProfile.fatigue_inflection.inflection_minutes !== null ? (
                      <div className="font-mono-tabular">
                        Clean rate shifts at{" "}
                        <strong>
                          {data.cognitiveProfile.fatigue_inflection.inflection_minutes} min
                        </strong>{" "}
                        (pre{" "}
                        {(
                          (data.cognitiveProfile.fatigue_inflection.pre_clean_rate ?? 0) * 100
                        ).toFixed(0)}
                        % vs. post{" "}
                        {(
                          (data.cognitiveProfile.fatigue_inflection.post_clean_rate ?? 0) * 100
                        ).toFixed(0)}
                        %)
                      </div>
                    ) : (
                      <div className="font-mono-tabular" style={{ color: "var(--text-muted)" }}>
                        Insufficient data ({data.cognitiveProfile.fatigue_inflection.attempts_count}
                        /30 attempts across{" "}
                        {data.cognitiveProfile.fatigue_inflection.sessions_count}/3 sessions)
                      </div>
                    )}
                  </div>
                </section>

                <section className="cadence-card p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold m-0">What Works (Tactic Comparison)</h2>
                    <span
                      className="text-[11px] font-mono-tabular px-2 py-0.5 rounded border font-semibold"
                      style={{
                        borderColor: "var(--status-provisional)",
                        color: "var(--status-provisional)",
                      }}
                    >
                      OBSERVATIONAL, NOT CAUSAL
                    </span>
                  </div>

                  {data.cognitiveProfile.what_works.length === 0 ? (
                    <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
                      No separated tactic arms yet. Findings appear once two tactic arms each have
                      n &gt;= 10 attempts with non-overlapping Wilson 80% confidence intervals.
                    </p>
                  ) : (
                    <ul className="space-y-2 list-none m-0 p-0 text-xs">
                      {data.cognitiveProfile.what_works.map((finding, idx) => (
                        <li
                          key={`${finding.better_arm}-${finding.baseline_arm}-${idx}`}
                          className="p-2.5 rounded border space-y-1"
                          style={{
                            backgroundColor: "var(--bg-canvas)",
                            borderColor: "var(--border-subtle)",
                          }}
                        >
                          <div className="font-semibold">
                            {finding.better_arm} outperformed {finding.baseline_arm}
                          </div>
                          <div className="font-mono-tabular" style={{ color: "var(--text-muted)" }}>
                            {finding.better_arm}: {(finding.better_interval.rate * 100).toFixed(0)}%
                            [80% CI {(finding.better_interval.lower * 100).toFixed(0)}%–
                            {(finding.better_interval.upper * 100).toFixed(0)}%, n={finding.better_n}
                            ] vs {finding.baseline_arm}:{" "}
                            {(finding.baseline_interval.rate * 100).toFixed(0)}% [80% CI{" "}
                            {(finding.baseline_interval.lower * 100).toFixed(0)}%–
                            {(finding.baseline_interval.upper * 100).toFixed(0)}%, n=
                            {finding.baseline_n}] · {finding.disclaimer}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="pt-2 space-y-2">
                    <h3 id="trap-matrix-caption" className="text-xs font-semibold m-0">
                      Top Failure Tags & Trap Matrix
                    </h3>
                    {data.cognitiveProfile.top_trap_tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {data.cognitiveProfile.top_trap_tags.map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-0.5 rounded border text-[11px] font-mono-tabular"
                            style={{
                              borderColor: "var(--status-weak)",
                              color: "var(--status-weak)",
                            }}
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                    {trapRows.length === 0 ? (
                      <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
                        No failure tags logged yet.
                      </p>
                    ) : (
                      <div
                        tabIndex={0}
                        role="region"
                        aria-labelledby="trap-matrix-caption"
                        className="cadence-table-wrap border rounded max-h-48"
                        style={{ borderColor: "var(--border-subtle)" }}
                      >
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr
                              className="border-b"
                              style={{
                                borderColor: "var(--border-subtle)",
                                color: "var(--text-muted)",
                              }}
                            >
                              <th scope="col" className="py-1.5 px-2.5">
                                Sub-Skill
                              </th>
                              <th scope="col" className="py-1.5 px-2.5">
                                Tagged Failures
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {trapRows.map((row) => (
                              <tr
                                key={row.subskillId}
                                className="border-b last:border-b-0"
                                style={{ borderColor: "var(--border-subtle)" }}
                              >
                                <th scope="row" className="py-1.5 px-2.5 font-mono-tabular">
                                  {row.subskillId}
                                </th>
                                <td className="py-1.5 px-2.5 font-mono-tabular">
                                  {row.tags.map(([tag, cnt]) => `${tag}:${cnt}`).join(", ")}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </section>
              </div>

              {/* Full Filterable Skill Matrix */}
              <section className="cadence-card p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 id="skill-matrix-caption" className="text-sm font-semibold m-0">
                    Skill Matrix ({filteredSkills.length} / {data.skills.length} sub-skills)
                  </h2>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <input
                      type="search"
                      data-cadence-search="true"
                      aria-label="Search sub-skills"
                      placeholder="Filter sub-skills (/)..."
                      value={skillQuery}
                      onChange={(e) => setSkillQuery(e.target.value)}
                      className="px-2.5 py-1 rounded border"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-ink)",
                      }}
                    />
                    <select
                      aria-label="Filter by domain"
                      value={domainFilter}
                      onChange={(e) =>
                        setDomainFilter(e.target.value as "all" | "dsa" | "sql" | "core_cs")
                      }
                      className="px-2 py-1 rounded border"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <option value="all">All domains</option>
                      <option value="dsa">DSA</option>
                      <option value="sql">SQL</option>
                      <option value="core_cs">Core CS</option>
                    </select>
                    <select
                      aria-label="Filter by verification state"
                      value={stateFilter}
                      onChange={(e) =>
                        setStateFilter(
                          e.target.value as
                            | "all"
                            | "CONFIRMED"
                            | "PROVISIONAL"
                            | "DECAYING"
                            | "UNVERIFIED",
                        )
                      }
                      className="px-2 py-1 rounded border"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <option value="all">All states</option>
                      <option value="CONFIRMED">CONFIRMED</option>
                      <option value="PROVISIONAL">PROVISIONAL</option>
                      <option value="DECAYING">DECAYING</option>
                      <option value="UNVERIFIED">UNVERIFIED</option>
                    </select>
                    <select
                      aria-label="Sort skills"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as SkillSortKey)}
                      className="px-2 py-1 rounded border"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <option value="id">Sort: ID (A–Z)</option>
                      <option value="elo_desc">Sort: Highest Elo</option>
                      <option value="elo_asc">Sort: Lowest Elo</option>
                      <option value="sigma_desc">Sort: Highest Uncertainty (σ)</option>
                      <option value="mastery_asc">Sort: Lowest P(mastery)</option>
                      <option value="retrievability_asc">Sort: Lowest Retrievability</option>
                    </select>
                  </div>
                </div>

                <div
                  tabIndex={0}
                  role="region"
                  aria-labelledby="skill-matrix-caption"
                  className="cadence-table-wrap border rounded max-h-[28rem]"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr
                        className="border-b"
                        style={{
                          borderColor: "var(--border-subtle)",
                          color: "var(--text-muted)",
                        }}
                      >
                        <th scope="col" className="py-1.5 px-2.5">
                          Sub-Skill
                        </th>
                        <th scope="col" className="py-1.5 px-2.5">
                          Domain
                        </th>
                        <th scope="col" className="py-1.5 px-2.5">
                          State
                        </th>
                        <th scope="col" className="py-1.5 px-2.5">
                          Elo ± σ
                        </th>
                        <th scope="col" className="py-1.5 px-2.5">
                          P(mastery)
                        </th>
                        <th scope="col" className="py-1.5 px-2.5">
                          Clean / Arch
                        </th>
                        <th scope="col" className="py-1.5 px-2.5">
                          R(skill)
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredSkills.map((sk) => {
                        const meta = nodeMetaMap.get(sk.id);
                        return (
                          <tr
                            key={sk.id}
                            className="border-b last:border-b-0"
                            style={{ borderColor: "var(--border-subtle)" }}
                          >
                            <th scope="row" className="py-1.5 px-2.5 font-normal">
                              <div className="font-mono-tabular font-medium">{sk.id}</div>
                              {meta && (
                                <div
                                  className="text-[11px]"
                                  style={{ color: "var(--text-muted)" }}
                                >
                                  {meta.name}
                                </div>
                              )}
                            </th>
                            <td className="py-1.5 px-2.5 font-mono-tabular uppercase">
                              {meta?.domain ?? "—"}
                            </td>
                            <td
                              className="py-1.5 px-2.5 font-mono-tabular font-medium"
                              style={{ color: statusColor(sk.verification_state) }}
                            >
                              {sk.verification_state}
                            </td>
                            <td className="py-1.5 px-2.5 font-mono-tabular">
                              {Math.round(sk.elo)} ± {Math.round(sk.sigma)}
                            </td>
                            <td className="py-1.5 px-2.5 font-mono-tabular">
                              {(sk.p_mastery * 100).toFixed(1)}%
                            </td>
                            <td className="py-1.5 px-2.5 font-mono-tabular">
                              {sk.counted_solves} ({sk.distinct_archetypes.length} arch)
                            </td>
                            <td className="py-1.5 px-2.5 font-mono-tabular">
                              {(sk.skill_retrievability * 100).toFixed(0)}%
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Engine Decision Audit Log */}
              <section className="cadence-card p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold m-0">
                    Engine Decision Audit Log ({filteredDecisions.length} / {data.decisions.length})
                  </h2>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <select
                      aria-label="Filter decisions by rule"
                      value={ruleFilter}
                      onChange={(e) => setRuleFilter(e.target.value)}
                      className="px-2 py-1 rounded border font-mono-tabular"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <option value="all">All rules</option>
                      {distinctRules.map((rule) => (
                        <option key={rule} value={rule}>
                          {rule}
                        </option>
                      ))}
                    </select>
                    <input
                      type="search"
                      aria-label="Filter decision text"
                      placeholder="Search decision trace..."
                      value={decisionQuery}
                      onChange={(e) => setDecisionQuery(e.target.value)}
                      className="px-2.5 py-1 rounded border"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    />
                  </div>
                </div>

                {filteredDecisions.length === 0 ? (
                  <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
                    No engine decisions match the current filter.
                  </p>
                ) : (
                  <ul className="space-y-2 list-none m-0 p-0 text-xs">
                    {filteredDecisions.slice(0, 60).map((d, idx) => (
                      <li
                        key={`${d.timestamp}-${d.rule_name}-${idx}`}
                        className="p-2.5 rounded border space-y-1"
                        style={{
                          backgroundColor: "var(--bg-canvas)",
                          borderColor: "var(--border-subtle)",
                        }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular">
                          <span>
                            <strong>{d.rule_name}</strong> · {d.action_taken}
                          </span>
                          <span style={{ color: "var(--text-muted)" }}>
                            {formatTimestamp(d.timestamp, data.profile.timezone)} · v
                            {d.engine_version}
                          </span>
                        </div>
                        <p className="m-0" style={{ color: "var(--text-muted)" }}>
                          {d.explanation}
                        </p>
                        <details>
                          <summary
                            className="cursor-pointer font-mono-tabular"
                            style={{ color: "var(--accent-text)" }}
                          >
                            Inputs JSON ({d.trigger_event_id})
                          </summary>
                          <pre
                            className="mt-1 p-2 rounded border overflow-x-auto font-mono-tabular text-[11px]"
                            style={{
                              backgroundColor: "var(--bg-surface)",
                              borderColor: "var(--border-subtle)",
                            }}
                          >
                            {JSON.stringify(d.inputs_json, null, 2)}
                          </pre>
                        </details>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      )}
    </AppShell>
  );
}
