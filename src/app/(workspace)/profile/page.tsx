"use client";

import { AlertTriangle, ArrowRight, Clock, Download, Lock, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { UpgradeModal } from "@/components/billing/UpgradeModal";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { CardProgressBar, MasteryRing } from "@/components/ui/Progress";
import { SegmentedTabs } from "@/components/ui/Tabs";
import {
  BKT_CONSTANTS,
  LOOP_PROFILES,
} from "@/domain/engine";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";
import type { MeasurementSummary } from "@/lib/ux/measurement";
import { apiFetch } from "../../_components/api-client";
import { WorkspaceSkeleton } from "../../_components/Skeleton";
import { useToast } from "../../_components/ToastProvider";
import { formatFailureTag } from "../../_components/ui-labels";
import { useWorkspace } from "../../_components/WorkspaceContext";
import { Button } from "@/components/ui/Button";

const SERVER_LOOP_PROFILES = LOOP_PROFILES;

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
  const { authLoading, catalog, me, planToday, profileCache, setProfileCache } = useWorkspace();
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
        title: "Transcript PDF",
        message: "Transcript PDFs are part of Elite.",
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
    () => data?.sensitivity ?? [],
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
    return <WorkspaceSkeleton label="Loading" />;
  }

  const assessedCount = data?.measurement?.assessedSkillCount ?? data?.calibratedSkillCount ?? null;
  const streak = planToday?.summary?.streakDays;
  const track = catalog.tracks.find((entry) => entry.id === me?.profile.track_id)?.name;
  const language = me ? { python: "Python", cpp: "C++", java: "Java", go: "Go" }[me.profile.target_language] : null;
  const activeDays = heatmapCells.filter((cell) => cell.minutes > 0).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="type-h1 m-0 text-ink">Profile</h1>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs
            ariaLabel="Loop template"
            value={templateId}
            onChange={setTemplateId}
            tabs={SERVER_LOOP_PROFILES.map((t) => ({ id: t.id, label: t.name }))}
          />
          {entitlementTier === "elite" ? (
            <Button
              variant="secondary"
              size="md"
              disabled={!transcriptConfigured || transcriptBusy}
              title={
                transcriptConfigured
                  ? "Download your transcript as a PDF"
                  : "Transcript export is not set up on this deployment"
              }
              onClick={() => void handleExportTranscript()}
            >
              <Download size={14} />
              {transcriptBusy ? "Exporting..." : "Export transcript"}
            </Button>
          ) : (
            <Button variant="quiet" size="md" onClick={handleExportTranscript}>
              <Lock size={14} />
              Transcript PDF (Elite)
            </Button>
          )}
        </div>
      </div>

      <Card as="section" aria-label="Profile summary" className="cd-profile-summary">
        <div className="flex min-w-0 items-center gap-4">
          {me && <Avatar size="lg" id={me.userId} name={me.email} className="shrink-0" />}
          <div className="min-w-0">
            <h2 className="m-0 break-words text-h3 text-ink">{me?.email ?? "Your practice"}</h2>
            <p className="m-0 mt-1 text-caption text-ink-soft">
              {[track, language].filter(Boolean).join(" · ") || "Practice profile"}
            </p>
          </div>
        </div>
        <dl className="cd-profile-summary__metrics">
          <div>
            <dt>Pass odds</dt>
            <dd className="text-action-text">{serverPassPct === null ? "Not assessed" : `${serverPassPct}%`}</dd>
          </div>
          {typeof streak === "number" && (
            <div>
              <dt>Day streak</dt>
              <dd>{streak}</dd>
            </div>
          )}
          {assessedCount !== null && (
            <div>
              <dt>Skills assessed</dt>
              <dd>{assessedCount}</dd>
            </div>
          )}
        </dl>
      </Card>

      <UpgradeModal
        open={upgradeModal.open}
        onClose={() => setUpgradeModal((prev) => ({ ...prev, open: false }))}
        requiredTier={upgradeModal.requiredTier}
        featureTitle={upgradeModal.title}
        message={upgradeModal.message}
      />

      {/* Two-Column Report Grid (Left 2/3 Numbers, Right 1/3 Simulator & Traps) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Hero Readiness Plate (5 cols) */}
        <Card as="section" className="cd-profile-panel lg:col-span-5">
          <div>
            <h2 className="m-0 text-h3 text-ink">{WORKSPACE_COPY["prof.odds.label"]}</h2>
            <p className="m-0 mt-1 text-caption text-ink-soft">
              {activeTemplate.description} Computed on our server from your solve history.
            </p>
          </div>
          {data?.evidenceStatus !== "calibrated" || !data?.simulation ? (
            <>
              <div className="flex items-center justify-between">
                <span className="type-micro text-ink-muted">Readiness</span>
                <Badge variant="neutral">
                  {data?.measurement?.assessedSkillCount ?? data?.calibratedSkillCount ?? 0} of{" "}
                  {data?.measurement?.totalSkills ?? skillNodes.length} skills assessed
                </Badge>
              </div>
              <div className="space-y-3">
                <div className="text-h3 font-semibold tracking-tight text-ink">
                  Odds appear at {data?.measurement?.evidenceThreshold ?? data?.evidenceThreshold ?? 16} assessed skills
                </div>
                {(data?.measurement?.verifiedSkillCount ?? 0) > 0 && (
                  <div className="text-caption text-ink-soft">
                    {data?.measurement?.verifiedSkillCount} skills verified by server-graded solves
                  </div>
                )}
                {data?.measurement?.meanAssessedMasteryPct === null ||
                data?.measurement?.meanAssessedMasteryPct === undefined ? (
                  <div className="text-caption text-ink-muted">
                    No skills assessed yet
                  </div>
                ) : (
                  <div className="text-caption text-ink-soft">
                    Assessed mastery:{" "}
                    <strong className="font-mono text-ink">
                      {data.measurement.meanAssessedMasteryPct}%
                    </strong>
                    {data?.priorRangePct ? (
                      <>
                        {" "}
                        · Estimated range:{" "}
                        <strong className="font-mono text-ink">
                          {data.priorRangePct[0]} to {data.priorRangePct[1]}%
                        </strong>
                        . More drills narrow it.
                      </>
                    ) : null}
                  </div>
                )}
                <Button asChild variant="primary" size="md">
                  <Link href="/today">
                    Continue the check
                    <ArrowRight size={16} />
                  </Link>
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <span className="type-micro text-ink-muted">Pass odds</span>
                <Badge variant="confirmed">±{serverCiMarginPct ?? 1}% CI</Badge>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <MasteryRing
                  valuePct={serverPassPct ?? 0}
                  size={140}
                  strokeWidth={8}
                  color="var(--brand-fill)"
                  label={`Pass odds: ${serverPassPct ?? 0}%`}
                >
                  <span className="type-kpi-xl text-ink">
                    {serverPassPct ?? 0}%
                  </span>
                  <span className="font-mono text-micro text-ink-muted">Pass odds</span>
                </MasteryRing>

                <div className="space-y-2.5">
                  <div className="text-caption text-ink-soft leading-normal">
                    <strong className="text-ink">
                      {serverSim?.profile_name ?? activeTemplate.name}
                    </strong>
                    , {serverSim?.rounds.length ?? 0} rounds.
                  </div>
                  <Button asChild variant="primary" size="md">
                    <Link href="/today">
                      Practice the biggest gap
                      <ArrowRight size={16} />
                    </Link>
                  </Button>
                  {topLevers.length > 0 && (
                    <div className="pt-1 space-y-1">
                      <div className="type-micro text-ink-muted">What moves your odds most</div>
                      <div className="flex flex-wrap gap-1.5">
                        {topLevers.map((lever) => (
                          <Link
                            key={lever.subskill_id}
                            href={`/roadmap?skill=${encodeURIComponent(lever.subskill_id)}`}
                            className="rounded-sm border border-line bg-sunk px-2 py-0.5 font-mono text-micro text-ink-soft hover:border-action hover:text-action-text no-underline"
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
        </Card>

        {/* Monte Carlo Histogram & Domain Mastery Plate (7 cols) */}
        <Card as="section" className="cd-profile-panel relative overflow-hidden lg:col-span-7">
          {isStarterGated && (
            <div className="absolute inset-0 z-10 flex flex-col items-start justify-center gap-2 bg-ground/92 p-6 text-left">
              <div className="flex items-center gap-1.5 font-mono-tabular text-micro uppercase  text-ink-muted">
                <Lock size={11} aria-hidden="true" />
                <span>Pro · copula_1000_loop</span>
              </div>
              <p className="m-0 max-w-sm text-caption text-ink-soft">
                Round-by-round pass odds are a Pro feature.
              </p>
              <Button
                variant="primary"
                size="sm"
                onClick={() =>
                  setUpgradeModal({
                    open: true,
                    requiredTier: "pro",
                    title: "Pass odds by round",
                    message:
                      "Pro and Elite simulate a full loop round by round, using your skill estimates and how they correlate.",
                  })
                }
              >
                See Pro
                <ArrowRight size={14} />
              </Button>
            </div>
          )}
          <div className="flex items-center justify-between">
            <span className="type-micro text-ink-muted">
              Pass odds by round
            </span>
            <span className="font-mono text-micro text-ink-muted">
              {serverSim
                ? `Overall ${serverPassPct}% (95% CI ${Math.round(serverSim.overall_ci95.lower * 100)}–${Math.round(serverSim.overall_ci95.upper * 100)}%)`
                : "Waiting for the check"}
            </span>
          </div>

          {serverSim && serverSim.rounds.length > 0 ? (
            <div
              role="img"
              aria-label={`Pass odds for ${serverSim.profile_name}: ${serverPassPct}% overall.`}
              className="grid items-end gap-3 h-30 pt-2"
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
                    <span className="font-mono text-micro tabular-nums text-ink-muted">
                      {pct}%
                    </span>
                    <div
                      className="w-full max-w-13 rounded-t-sm transition-all duration-200"
                      style={{
                        height: `${heightPct}%`,
                        backgroundColor: pct >= 70 ? "var(--brand-fill)" : "var(--bg-hover)",
                      }}
                      title={`${round.name}: ${pct}% pass probability (95% CI ${Math.round(round.ci95.lower * 100)}–${Math.round(round.ci95.upper * 100)}%)`}
                    />
                    <span className="font-mono text-micro truncate max-w-full text-ink-soft">
                      {round.name}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex h-30 items-center justify-center rounded-sm border border-dashed border-line bg-sunk/40 px-4 text-center text-caption text-ink-muted">
              Round-by-round odds appear once {data?.measurement?.evidenceThreshold ?? data?.evidenceThreshold ?? 16} skills have recorded attempts.
            </div>
          )}

          {/* Screen-Reader Accessible Telemetry Table */}
          <table className="sr-only">
            <caption>Mastery by domain</caption>
            <thead>
              <tr>
                <th scope="col">Domain</th>
                <th scope="col">Mastered</th>
                <th scope="col">Average</th>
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
          <div className="grid grid-cols-1 gap-3 border-t border-line pt-4 sm:grid-cols-3">
            {domainBreakdown.map((d) => (
              <div key={d.key} className="space-y-1.5">
                <div className="flex items-center justify-between text-caption">
                  <span className="font-medium text-ink">{d.key}</span>
                  <span className="font-mono text-micro tabular-nums text-ink-muted">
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
        </Card>

        {/* 16-Week Consistency Heatmap (7 cols) */}
        <Card as="section" className="cd-profile-panel lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="type-micro">Last 16 weeks</div>
              <h2 className="type-h3 m-0 mt-0.5 text-ink">
                Consistency
              </h2>
            </div>
            <Badge variant="neutral">{activeDays} active {activeDays === 1 ? "day" : "days"}</Badge>
          </div>

          <div className="overflow-x-auto pb-1">
            <div className="cd-profile-heatmap">
              {heatmapCells.map((cell) => (
                <div
                  key={cell.date}
                  title={`${cell.date}: ${cell.minutes} min`}
                  className="cd-profile-heatmap__day"
                  style={{
                    backgroundColor: `var(--heat-${cell.level})`,
                  }}
                />
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-micro text-ink-muted">
            <span>A missed day does not reset anything. Overdue skills go back into the queue first.</span>
            <span className="flex items-center gap-1 font-mono-tabular text-micro">
              Less
              {[0, 1, 2, 3, 4].map((lv) => (
                <span
                  key={lv}
                  className="inline-block h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: `var(--heat-${lv})` }}
                />
              ))}
              More
            </span>
          </div>
        </Card>

        {/* Circadian Efficiency Curve (5 cols) */}
        <Card as="section" className="cd-profile-panel lg:col-span-5">
          <div className="type-micro">Best hours</div>
          {totalSessions < 5 ? (
            <EmptyState
              icon={<Clock size={16} />}
              title="Not enough sessions yet"
              description="Five timed sessions map the hours you solve best in."
              progress={{
                current: totalSessions,
                total: 5,
                label: "Timed sessions",
              }}
              className="border-t-0 pt-0"
            />
          ) : (
            <div className="space-y-3">
              <h2 className="type-h3 m-0 text-ink">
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
                        <div className="flex items-center justify-between font-mono text-micro tabular-nums">
                          <span className="text-ink-soft">{bin.label}</span>
                          <span className="font-semibold text-ink">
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
        </Card>

        {/* Recurring Failure Trap Matrix (12 cols) */}
        <Card as="section" className="cd-profile-panel lg:col-span-12">
          <div className="flex items-center justify-between">
            <div>
              <div className="type-micro">Recurring mistakes</div>
              <h2 className="type-h3 m-0 mt-0.5 text-ink">
                {WORKSPACE_COPY["prof.traps.title"]}
              </h2>
            </div>
          </div>

          {traps.length === 0 ? (
            <EmptyState
              icon={<ShieldCheck size={16} />}
              title="No recurring mistakes yet"
              description={WORKSPACE_COPY["empty.traps"]}
              className="max-w-none border-t-0 pt-0"
            />
          ) : (
            <div className="divide-y divide-line border-t border-line">
              {traps.map(([tag, count]) => (
                <div
                  key={tag}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="flex items-center gap-2.5">
                    <AlertTriangle size={15} className="text-reward-text" />
                    <span className="text-body font-medium text-ink">
                      {formatFailureTag(tag, true)}
                    </span>
                    <Badge variant="weak">{count}× misses</Badge>
                  </div>
                  <Link
                    href={`/practice?trap=${encodeURIComponent(tag)}`}
                    className="inline-flex items-center gap-1 text-caption font-medium text-action-text no-underline hover:underline"
                  >
                    Practice this
                    <ArrowRight size={13} />
                  </Link>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
