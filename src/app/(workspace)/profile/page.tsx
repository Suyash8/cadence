"use client";

import { AlertTriangle, ArrowRight, Clock, Download, Lock, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { UpgradeModal } from "@/components/billing/UpgradeModal";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { CardProgressBar, MasteryRing } from "@/components/ui/Progress";
import { SegmentedTabs } from "@/components/ui/Tabs";
import {
  BKT_CONSTANTS,
} from "@/domain/engine";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";
import type { MeasurementSummary } from "@/lib/ux/measurement";
import { apiFetch } from "../../_components/api-client";
import { WorkspaceSkeleton } from "../../_components/Skeleton";
import { useToast } from "../../_components/ToastProvider";
import { formatFailureTag } from "../../_components/ui-labels";
import { useWorkspace } from "../../_components/WorkspaceContext";

const SERVER_LOOP_PROFILES = [
  {
    id: "standard-swe-loop",
    name: "Standard SWE",
    description: "Phone screen + 3 DSA rounds + Core CS & SQL fundamentals.",
  },
  {
    id: "systems-backend-loop",
    name: "Systems & Backend",
    description: "Algorithms, concurrency, OS/DBMS internals, and SQL query plans.",
  },
  {
    id: "fast-track-startup-loop",
    name: "Startup Practical",
    description: "Compact 3-round loop mixing practical coding, SQL, and runtime fundamentals.",
  },
] as const;

interface ProfileFullPayload {
  entitlementTier?: "starter" | "pro" | "elite";
  simulationGated?: boolean;
  calibratedSkillCount?: number;
  evidenceThreshold?: number;
  evidenceStatus?: "insufficient_signal" | "calibrated";
  measurement?: MeasurementSummary;
  priorRangePct?: [number, number] | null;
  skills: Array<{
    id: string;
    p_mastery: number;
    counted_solves: number;
    assisted_solves?: number;
    last_evidence_at?: number | null;
    verification_state: string;
  }>;
  cognitiveProfile?: {
    circadian_bins?: Array<{
      bin_index: number;
      label: string;
      n: number;
      clean_rate: number | null;
      shown: boolean;
    }>;
    failure_tag_counts?: Record<string, number>;
  };
  simulation?: {
    profile_id: string;
    profile_name: string;
    overall_pass_probability: number;
    overall_ci95: { lower: number; upper: number };
    rounds: Array<{
      round_id: string;
      name: string;
      pass_probability: number;
      ci95: { lower: number; upper: number };
    }>;
  } | null;
  sensitivity?: Array<{
    subskill_id: string;
    delta_pass: number;
    delta_per_hour: number;
  }>;
}

export default function ProfileReadinessPage() {
  const { authLoading, catalog, planToday, profileCache, setProfileCache } = useWorkspace();
  const { pushToast } = useToast();
  const [transcriptBusy, setTranscriptBusy] = useState(false);
  const [data, setData] = useState<ProfileFullPayload | null>(
    (profileCache as ProfileFullPayload | null) ?? null,
  );
  const [templateId, setTemplateId] = useState<string>(SERVER_LOOP_PROFILES[0].id);
  const [upgradeModal, setUpgradeModal] = useState<{
    open: boolean;
    requiredTier: "pro" | "elite";
    title: string;
    message: string;
  }>({ open: false, requiredTier: "pro", title: "", message: "" });
  const [transcriptConfigured, setTranscriptConfigured] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    apiFetch<{ transcriptConfigured?: boolean }>("/api/capabilities")
      .then((res) => {
        if (!active || !res.ok) return;
        setTranscriptConfigured(Boolean(res.data?.transcriptConfigured));
      })
      .catch(() => {
        if (active) setTranscriptConfigured(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const entitlementTier = data?.entitlementTier ?? catalog?.entitlementTier ?? "starter";
  const isStarterGated = Boolean(data?.simulationGated) || entitlementTier === "starter";

  async function handleExportTranscript() {
    if (!transcriptConfigured || transcriptBusy) return;
    if (entitlementTier !== "elite") {
      setUpgradeModal({
        open: true,
        requiredTier: "elite",
        title: "Export Verifiable Skill Transcript PDF",
        message:
          "Verifiable Skill Transcript PDFs with FSRS-6 domain mastery are included in Cadence Elite.",
      });
      return;
    }
    setTranscriptBusy(true);
    try {
      const res = await fetch("/api/profile/transcript", { credentials: "same-origin" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          message?: string;
          error?: string;
          requestId?: string;
        } | null;
        pushToast({
          title: "Transcript export failed",
          description: [
            body?.message ?? body?.error ?? `HTTP ${res.status}`,
            body?.requestId ? `ref ${body.requestId}` : null,
          ]
            .filter(Boolean)
            .join(" · "),
          tone: "error",
        });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cadence-skill-transcript-${new Date().toISOString().slice(0, 10)}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast({ title: "Transcript downloaded", tone: "success" });
    } catch {
      pushToast({
        title: "Transcript export failed",
        description: "Network error while downloading transcript PDF.",
        tone: "error",
      });
    } finally {
      setTranscriptBusy(false);
    }
  }

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await apiFetch<ProfileFullPayload>(
        `/api/profile?loopProfileId=${encodeURIComponent(templateId)}`,
      );
      if (!active || !res.ok || !res.data) return;
      setData(res.data);
      setProfileCache(res.data);
    })();
    return () => {
      active = false;
    };
  }, [setProfileCache, templateId]);

  const activeTemplate = useMemo(
    () => SERVER_LOOP_PROFILES.find((t) => t.id === templateId) ?? SERVER_LOOP_PROFILES[0],
    [templateId],
  );

  const skillNameMap = useMemo(() => new Map((catalog?.dagNodes ?? []).map((n) => [n.id, n.name])), [catalog?.dagNodes]);

  const skillNodes = useMemo(() => {
    const byId = new Map((data?.skills ?? []).map((s) => [s.id, s]));
    return (catalog?.dagNodes ?? []).map((node) => {
      const s = byId.get(node.id);
      return {
        skillId: node.id,
        domain: node.domain === "dsa" ? ("DSA" as const) : node.domain === "sql" ? ("SQL" as const) : ("CS" as const),
        pKnown: s ? s.p_mastery : BKT_CONSTANTS.P_INIT,
      };
    });
  }, [catalog?.dagNodes, data?.skills]);

  const serverSim = data?.simulation ?? null;
  const serverPassPct = serverSim ? Math.round(serverSim.overall_pass_probability * 100) : null;
  const serverCiMarginPct = serverSim
    ? Math.max(
        1,
        Math.round(((serverSim.overall_ci95.upper - serverSim.overall_ci95.lower) / 2) * 100),
      )
    : null;
  const topLevers = useMemo(
    () => (data?.sensitivity ?? []).slice(0, 5),
    [data?.sensitivity],
  );

  const domainBreakdown = useMemo(() => {
    const domains: Array<{ key: "DSA" | "SQL" | "CS"; label: string }> = [
      { key: "DSA", label: "Algorithms & DSA" },
      { key: "SQL", label: "PostgreSQL SQL" },
      { key: "CS", label: "Core CS & Systems" },
    ];
    return domains.map(({ key, label }) => {
      const list = skillNodes.filter((n) => n.domain === key);
      const mastered = list.filter((n) => n.pKnown >= 0.8).length;
      const avgPct =
        list.length > 0
          ? Math.round((list.reduce((acc, n) => acc + n.pKnown, 0) / list.length) * 100)
          : 0;
      return { key, label, mastered, total: list.length, avgPct };
    });
  }, [skillNodes]);

  // 16-week (112-day) Consistency Heatmap from plan history
  const heatmapCells = useMemo(() => {
    const byDate = new Map<string, number>();
    for (const p of planToday?.plans ?? []) {
      byDate.set(p.local_date, p.completed_minutes);
    }
    const today = new Date();
    const cells: Array<{ date: string; minutes: number; level: 0 | 1 | 2 | 3 | 4; grace: boolean }> =
      [];
    for (let i = 111; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const mins = byDate.get(key) ?? 0;
      const level: 0 | 1 | 2 | 3 | 4 =
        mins === 0 ? 0 : mins < 20 ? 1 : mins < 45 ? 2 : mins < 75 ? 3 : 4;
      cells.push({ date: key, minutes: mins, level, grace: false });
    }
    return cells;
  }, [planToday?.plans]);

  const circadianBins = data?.cognitiveProfile?.circadian_bins ?? [];
  const totalSessions = circadianBins.reduce((acc, b) => acc + b.n, 0);
  const traps = useMemo(() => {
    const counts = data?.cognitiveProfile?.failure_tag_counts ?? {};
    return Object.entries(counts)
      .filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  }, [data?.cognitiveProfile?.failure_tag_counts]);

  if (authLoading || !catalog) {
    return <WorkspaceSkeleton label="Loading hiring readiness telemetry..." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="type-micro text-[var(--brand-text)]">EXECUTIVE TELEMETRY</div>
          <h1 className="type-h1 m-0 text-[var(--text-ink)]">
            {WORKSPACE_COPY["prof.odds.label"]}
          </h1>
          <p className="m-0 text-[13.5px] text-[var(--text-secondary)]">
            {activeTemplate.description} · Computed server-side from verified skill evidence.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs
            ariaLabel="Interview loop template"
            value={templateId}
            onChange={setTemplateId}
            tabs={SERVER_LOOP_PROFILES.map((t) => ({ id: t.id, label: t.name }))}
          />
          {entitlementTier === "elite" ? (
            <button
              type="button"
              disabled={!transcriptConfigured || transcriptBusy}
              title={
                transcriptConfigured
                  ? "Download your Verifiable Skill Transcript PDF"
                  : "Transcript PDF export is not configured on this instance"
              }
              onClick={() => void handleExportTranscript()}
              className="cadence-btn-secondary inline-flex h-9 items-center gap-1.5 px-3 text-[12.5px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Download size={13} />
              {transcriptBusy ? "Exporting..." : "Export Transcript PDF"}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleExportTranscript}
              className="cadence-btn-secondary inline-flex h-9 items-center gap-1.5 px-3 text-[12px] text-[var(--text-muted)] cursor-pointer"
            >
              <Lock size={12} />
              Elite · Transcript PDF
            </button>
          )}
        </div>
      </div>

      <UpgradeModal
        open={upgradeModal.open}
        onClose={() => setUpgradeModal((prev) => ({ ...prev, open: false }))}
        requiredTier={upgradeModal.requiredTier}
        featureTitle={upgradeModal.title}
        message={upgradeModal.message}
      />

      {/* 12-Col Executive Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Hero Readiness Card (5 cols) */}
        <section className="cadence-card flex flex-col justify-between gap-5 p-6 lg:col-span-5">
          {data?.evidenceStatus !== "calibrated" || !data?.simulation ? (
            <>
              <div className="flex items-center justify-between">
                <span className="type-micro text-[var(--text-muted)]">HIRING READINESS SIGNAL</span>
                <Badge variant="neutral">
                  {data?.measurement?.assessedSkillCount ?? data?.calibratedSkillCount ?? 0} of{" "}
                  {data?.measurement?.totalSkills ?? skillNodes.length} skills assessed
                </Badge>
              </div>
              <div className="space-y-3">
                <div className="text-[18px] font-semibold tracking-tight text-[var(--text-ink)]">
                  Odds unlock at {data?.measurement?.evidenceThreshold ?? data?.evidenceThreshold ?? 16} assessed skills
                </div>
                {(data?.measurement?.verifiedSkillCount ?? 0) > 0 && (
                  <div className="text-[12.5px] text-[var(--text-secondary)]">
                    {data?.measurement?.verifiedSkillCount} skills verified by server-graded solves
                  </div>
                )}
                {data?.measurement?.meanAssessedMasteryPct === null ||
                data?.measurement?.meanAssessedMasteryPct === undefined ? (
                  <div className="text-[13px] text-[var(--text-muted)]">
                    No skills assessed yet
                  </div>
                ) : (
                  <div className="text-[13px] text-[var(--text-secondary)]">
                    Assessed mastery:{" "}
                    <strong className="font-mono text-[var(--text-ink)]">
                      {data.measurement.meanAssessedMasteryPct}%
                    </strong>
                    {data?.priorRangePct ? (
                      <>
                        {" "}
                        · Initial prior range:{" "}
                        <strong className="font-mono text-[var(--text-ink)]">
                          {data.priorRangePct[0]}–{data.priorRangePct[1]}%
                        </strong>{" "}
                        (uncalibrated prior; complete more drills to unlock odds).
                      </>
                    ) : null}
                  </div>
                )}
                <Link
                  href="/today"
                  data-cta="primary"
                  className="cadence-btn-primary inline-flex h-9 items-center gap-1.5 px-3.5 text-[13px] no-underline"
                >
                  Continue calibrating
                  <ArrowRight size={14} />
                </Link>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <span className="type-micro text-[var(--text-muted)]">SIMULATED OFFER ODDS</span>
                <Badge variant="confirmed">±{serverCiMarginPct ?? 1}% CI</Badge>
              </div>

              <div className="flex items-center gap-6">
                <MasteryRing
                  valuePct={serverPassPct ?? 0}
                  size={140}
                  strokeWidth={8}
                  color="var(--brand-fill)"
                  label={`Simulated hiring loop pass odds: ${serverPassPct ?? 0}%`}
                >
                  <span className="type-kpi-xl text-[var(--text-ink)]">
                    {serverPassPct ?? 0}%
                  </span>
                  <span className="font-mono text-[10.5px] text-[var(--text-muted)]">Pass Odds</span>
                </MasteryRing>

                <div className="space-y-2.5">
                  <div className="text-[13px] text-[var(--text-secondary)] leading-[1.5]">
                    Loop profile:{" "}
                    <strong className="text-[var(--text-ink)]">
                      {serverSim?.profile_name ?? activeTemplate.name}
                    </strong>{" "}
                    ({serverSim?.rounds.length ?? 0} rounds).
                  </div>
                  <Link
                    href="/today"
                    data-cta="primary"
                    className="cadence-btn-primary inline-flex h-9 items-center gap-1.5 px-3.5 text-[13px] no-underline"
                  >
                    Drill #1 bottleneck
                    <ArrowRight size={14} />
                  </Link>
                  {topLevers.length > 0 && (
                    <div className="pt-1 space-y-1">
                      <div className="type-micro text-[var(--text-muted)]">HIGHEST-ROI NEXT SKILLS</div>
                      <div className="flex flex-wrap gap-1.5">
                        {topLevers.map((lever) => (
                          <Link
                            key={lever.subskill_id}
                            href={`/roadmap?skill=${encodeURIComponent(lever.subskill_id)}`}
                            className="rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)] hover:border-[var(--brand-fill)] hover:text-[var(--brand-text)] no-underline"
                          >
                            {skillNameMap.get(lever.subskill_id) ?? lever.subskill_id} (+
                            {(lever.delta_pass * 100).toFixed(1)}%)
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </section>

        {/* Monte Carlo Histogram & Domain Mastery (7 cols) */}
        <section className="cadence-card relative flex flex-col justify-between gap-5 p-6 lg:col-span-7 overflow-hidden">
          {isStarterGated && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[var(--bg-surface)]/80 backdrop-blur-[3px] p-6 text-center">
              <Badge variant="bottleneck">
                <Lock size={11} className="mr-1 inline" />
                Cadence Pro
              </Badge>
              <p className="m-0 max-w-sm text-[13px] text-[var(--text-secondary)]">
                Unlock the full 1,000-Loop Gaussian Copula Hiring Simulator and Highest-ROI Frontier
                Sensitivity in Pro.
              </p>
              <button
                type="button"
                onClick={() =>
                  setUpgradeModal({
                    open: true,
                    requiredTier: "pro",
                    title: "Unlock 1,000-Loop Copula Simulator",
                    message:
                      "Simulate correlated hiring loops with Cholesky Copula sampling and CRN bottleneck sensitivity on Cadence Pro or Elite.",
                  })
                }
                data-cta="primary"
                className="cadence-btn-primary inline-flex h-9 items-center gap-1.5 px-4 text-[12.5px] cursor-pointer"
              >
                Unlock 1,000-Loop Copula Simulator in Pro
                <ArrowRight size={13} />
              </button>
            </div>
          )}
          <div className="flex items-center justify-between">
            <span className="type-micro text-[var(--text-muted)]">
              ROUND PASS PROBABILITY (SERVER MODEL)
            </span>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              {serverSim
                ? `Overall ${serverPassPct}% (95% CI ${Math.round(serverSim.overall_ci95.lower * 100)}–${Math.round(serverSim.overall_ci95.upper * 100)}%)`
                : "Awaiting calibration"}
            </span>
          </div>

          {serverSim && serverSim.rounds.length > 0 ? (
            <div
              role="img"
              aria-label={`Server hiring loop pass probabilities for ${serverSim.profile_name}: ${serverPassPct}% overall.`}
              className="grid items-end gap-3 h-[120px] pt-2"
              style={{ gridTemplateColumns: `repeat(${serverSim.rounds.length}, minmax(0, 1fr))` }}
            >
              {serverSim.rounds.map((round) => {
                const pct = Math.round(round.pass_probability * 100);
                const heightPct = Math.max(8, pct);
                return (
                  <div
                    key={round.round_id}
                    className="flex h-full flex-col items-center justify-end gap-1.5"
                  >
                    <span className="font-mono text-[10.5px] tabular-nums text-[var(--text-muted)]">
                      {pct}%
                    </span>
                    <div
                      className="w-full max-w-[52px] rounded-t-[4px] transition-all duration-200"
                      style={{
                        height: `${heightPct}%`,
                        backgroundColor: pct >= 70 ? "var(--brand-fill)" : "var(--bg-hover)",
                      }}
                      title={`${round.name}: ${pct}% pass probability (95% CI ${Math.round(round.ci95.lower * 100)}–${Math.round(round.ci95.upper * 100)}%)`}
                    />
                    <span className="font-mono text-[10px] truncate max-w-full text-[var(--text-secondary)]">
                      {round.name}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex h-[120px] items-center justify-center rounded-[8px] border border-dashed border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-4 text-center text-[12.5px] text-[var(--text-muted)]">
              Round-by-round probabilities unlock once {data?.measurement?.evidenceThreshold ?? data?.evidenceThreshold ?? 16} skills are
              assessed with recorded attempts.
            </div>
          )}

          {/* Screen-Reader Accessible Telemetry Table */}
          <table className="sr-only">
            <caption>Domain Mastery Percentiles and Hiring Loop Distribution</caption>
            <thead>
              <tr>
                <th scope="col">Domain</th>
                <th scope="col">Mastered Nodes</th>
                <th scope="col">Average Mastery</th>
              </tr>
            </thead>
            <tbody>
              {domainBreakdown.map((d) => (
                <tr key={d.key}>
                  <td>{d.label}</td>
                  <td>
                    {d.mastered} of {d.total}
                  </td>
                  <td>{d.avgPct}%</td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* 3 Domain Bars */}
          <div className="grid grid-cols-1 gap-3 border-t border-[var(--border-hairline)] pt-4 sm:grid-cols-3">
            {domainBreakdown.map((d) => (
              <div key={d.key} className="space-y-1.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-medium text-[var(--text-ink)]">{d.key}</span>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {d.mastered}/{d.total} mastered
                  </span>
                </div>
                <CardProgressBar
                  valuePct={d.avgPct}
                  tone={d.avgPct >= 75 ? "confirmed" : "brand"}
                  label={`${d.label} average mastery`}
                />
              </div>
            ))}
          </div>
        </section>

        {/* 16-Week Consistency Heatmap + Grace Buffer (7 cols) */}
        <section className="cadence-card p-6 space-y-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="type-micro text-[var(--text-muted)]">16-WEEK CONSISTENCY</div>
              <h2 className="type-h3 m-0 mt-0.5 text-[var(--text-ink)]">
                Calm Cadence &amp; Grace Buffer
              </h2>
            </div>
            <Badge variant="neutral">Weekly cadence</Badge>
          </div>

          <div className="overflow-x-auto pb-1">
            <div className="grid grid-flow-col grid-rows-7 gap-[3px] w-max">
              {heatmapCells.map((cell) => (
                <div
                  key={cell.date}
                  title={`${cell.date}: ${cell.minutes}m practiced${cell.grace ? " (Grace Buffer protected)" : ""}`}
                  className="h-[11px] w-[11px] rounded-[2.5px]"
                  style={{
                    backgroundColor: `var(--heat-${cell.level})`,
                    border: cell.grace ? "1px dashed var(--brand-fill)" : undefined,
                  }}
                />
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between text-[11.5px] text-[var(--text-muted)]">
            <span>Missing a day never resets progress — decaying nodes gently queue first.</span>
            <span className="flex items-center gap-1 font-mono text-[10.5px]">
              Less
              {[0, 1, 2, 3, 4].map((lv) => (
                <span
                  key={lv}
                  className="inline-block h-2.5 w-2.5 rounded-[2px]"
                  style={{ backgroundColor: `var(--heat-${lv})` }}
                />
              ))}
              More
            </span>
          </div>
        </section>

        {/* Circadian Efficiency Curve (5 cols) */}
        <section className="cadence-card p-6 space-y-4 lg:col-span-5">
          <div className="type-micro text-[var(--text-muted)]">CIRCADIAN EFFICIENCY</div>
          {totalSessions < 5 ? (
            <EmptyState
              icon={<Clock size={18} />}
              title="Circadian Profile Locked"
              description="Complete 5 timed sessions to map your highest-accuracy cognitive hours."
              progress={{
                current: totalSessions,
                total: 5,
                label: "Sessions logged",
              }}
              className="py-5"
            />
          ) : (
            <div className="space-y-3">
              <h2 className="type-h3 m-0 text-[var(--text-ink)]">
                {WORKSPACE_COPY["prof.circadian.title"]}
              </h2>
              <div className="space-y-2">
                {circadianBins
                  .filter((b) => b.n > 0)
                  .slice(0, 5)
                  .map((bin) => {
                    const pct = Math.round((bin.clean_rate ?? 0) * 100);
                    return (
                      <div key={bin.label} className="space-y-1">
                        <div className="flex items-center justify-between font-mono text-[11.5px] tabular-nums">
                          <span className="text-[var(--text-secondary)]">{bin.label}</span>
                          <span className="font-semibold text-[var(--text-ink)]">
                            {pct}% ({bin.n})
                          </span>
                        </div>
                        <CardProgressBar
                          valuePct={pct}
                          tone={pct >= 75 ? "confirmed" : "brand"}
                          label={`${bin.label} pass rate`}
                        />
                      </div>
                    );
                  })}
              </div>
            </div>
          )}
        </section>

        {/* Recurring Failure Trap Matrix (12 cols) */}
        <section className="cadence-card p-6 space-y-4 lg:col-span-12">
          <div className="flex items-center justify-between">
            <div>
              <div className="type-micro text-[var(--text-muted)]">DIAGNOSTIC PATTERNS</div>
              <h2 className="type-h3 m-0 mt-0.5 text-[var(--text-ink)]">
                {WORKSPACE_COPY["prof.traps.title"]}
              </h2>
            </div>
          </div>

          {traps.length === 0 ? (
            <EmptyState
              icon={<ShieldCheck size={18} />}
              title="No recurring traps logged yet"
              description={WORKSPACE_COPY["empty.traps"]}
              className="max-w-none py-6"
            />
          ) : (
            <div className="divide-y divide-[var(--border-hairline)] rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
              {traps.map(([tag, count]) => (
                <div
                  key={tag}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="flex items-center gap-2.5">
                    <AlertTriangle size={15} className="text-[var(--status-provisional)]" />
                    <span className="text-[13.5px] font-medium text-[var(--text-ink)]">
                      {formatFailureTag(tag, true)}
                    </span>
                    <Badge variant="weak">{count}× misses</Badge>
                  </div>
                  <Link
                    href={`/practice?trap=${encodeURIComponent(tag)}`}
                    className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--brand-text)] no-underline hover:underline"
                  >
                    Drill this trap
                    <ArrowRight size={13} />
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
