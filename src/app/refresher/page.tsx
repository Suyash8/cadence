"use client";

import {
  AlertTriangle,
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Download,
  ExternalLink,
  FlaskConical,
  Minus,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ThemeToggle } from "@/app/_components/ThemeToggle";
import { apiFetch, setCsrfToken } from "@/app/_components/api-client";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Progress } from "@/components/ui/Progress";
import {
  LEITNER_INTERVAL_DAYS,
  type DsaModuleProgress,
  type LabProgressState,
  type LeitnerBucket,
  type MisconceptionEntry,
  type RefresherCurriculum,
  type TopicBaseline,
  type TopicProgressState,
} from "@/domain/refresher/curriculum";

interface ExtractedMisconception {
  thought: string;
  reality: string;
  fix: string;
}

interface AiThreadItem {
  id: string;
  mode: string;
  targetId: string;
  promptSummary: string;
  response: Record<string, unknown>;
  createdAt: number;
}

interface RefresherPayload {
  today: string;
  userEmail: string;
  aiConfigured: boolean;
  csrfToken: string;
  curriculum: RefresherCurriculum;
  state: {
    topics: Record<string, TopicProgressState>;
    labs: Record<string, LabProgressState>;
    dsa: Record<string, DsaModuleProgress>;
    dailyLoopDay: string;
    dailyLoopSteps: number[];
    tomorrowFirstTask: string;
  };
  progress: {
    overallPercent: number;
    completedTopicsCount: number;
    totalTopicsCount: number;
    completedLabsCount: number;
    totalLabsCount: number;
    totalDsaSolved: number;
    totalDsaTarget: number;
    dueReviews: Array<{
      topicId: string;
      topicTitle: string;
      moduleId: string;
      moduleTitle: string;
      bucket: LeitnerBucket;
      intervalDays: number;
      nextReviewDay: string;
      keyChecks: string[];
    }>;
    perModule: Record<
      string,
      {
        completedTopics: number;
        totalTopics: number;
        completedLabs: number;
        totalLabs: number;
        dsaSolved: number;
        dsaTarget: number;
        completionRatio: number;
      }
    >;
  };
  misconceptions: MisconceptionEntry[];
  aiThreads: AiThreadItem[];
}

type MainTab = "curriculum" | "misconceptions" | "ai";
type AiMode =
  "audit_bullets" | "viva_question" | "lab_blueprint" | "review_lab_proof" | "dsa_cpp_coach";

function baselineBadge(b: TopicBaseline): { label: string; variant: BadgeVariant } {
  if (b === "solid") return { label: "Solid baseline", variant: "confirmed" };
  if (b === "partial") return { label: "Partial · verify edges", variant: "provisional" };
  return { label: "Full rebuild", variant: "bottleneck" };
}

function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function asExtractedMisconceptions(v: unknown): ExtractedMisconception[] {
  if (!Array.isArray(v)) return [];
  return v.filter(
    (x): x is ExtractedMisconception =>
      Boolean(x) &&
      typeof x === "object" &&
      typeof (x as ExtractedMisconception).thought === "string" &&
      typeof (x as ExtractedMisconception).reality === "string" &&
      typeof (x as ExtractedMisconception).fix === "string",
  );
}

const cardStyle: React.CSSProperties = {
  background: "var(--c-surface)",
  border: "2px solid var(--c-line)",
  borderRadius: "16px",
  padding: "18px 20px",
};

const sunkStyle: React.CSSProperties = {
  background: "var(--c-surface-sunk)",
  border: "1.5px solid var(--c-line)",
  borderRadius: "12px",
  padding: "14px 16px",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  background: "var(--c-ground)",
  color: "var(--c-ink)",
  border: "1.5px solid var(--c-line-strong)",
  borderRadius: "10px",
  padding: "9px 12px",
  fontSize: "14px",
  lineHeight: 1.45,
};

export default function SystemsRefresherPage() {
  const router = useRouter();
  const [data, setData] = useState<RefresherPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [tab, setTab] = useState<MainTab>("curriculum");
  const [moduleFilter, setModuleFilter] = useState<string>("all");
  const [loopOpen, setLoopOpen] = useState(true);
  const [tomorrowDraft, setTomorrowDraft] = useState("");

  const [expandedTopics, setExpandedTopics] = useState<Record<string, boolean>>({
    "cpp-memory-layout": true,
  });
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [dsaNoteDrafts, setDsaNoteDrafts] = useState<Record<string, string>>({});

  // Lab inline Proof-of-Work gate state
  const [openLabProof, setOpenLabProof] = useState<string | null>(null);
  const [labCommitDraft, setLabCommitDraft] = useState("");
  const [labBenchmarkDraft, setLabBenchmarkDraft] = useState("");
  const [labProofError, setLabProofError] = useState<string | null>(null);

  // Misconception form state
  const [miscModuleId, setMiscModuleId] = useState("m1-cpp-internals");
  const [miscTopicId, setMiscTopicId] = useState("");
  const [miscThought, setMiscThought] = useState("");
  const [miscReality, setMiscReality] = useState("");
  const [miscFix, setMiscFix] = useState("");
  const [miscFilterMod, setMiscFilterMod] = useState("all");

  // AI Systems Mentor state
  const [aiMode, setAiMode] = useState<AiMode>("audit_bullets");
  const [aiTopicId, setAiTopicId] = useState("cpp-memory-layout");
  const [aiLabId, setAiLabId] = useState("lab-1-custom-containers");
  const [aiModuleId, setAiModuleId] = useState("m1-cpp-internals");
  const [aiDifficulty, setAiDifficulty] = useState<"warmup" | "standard" | "low_latency_grill">(
    "standard",
  );
  const [aiDsaSubmode, setAiDsaSubmode] = useState<"generate_rep" | "review_code">("generate_rep");
  const [aiInputText, setAiInputText] = useState("");
  const [vivaQuestionText, setVivaQuestionText] = useState("");
  const [vivaAnswerText, setVivaAnswerText] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [activeAiResult, setActiveAiResult] = useState<AiThreadItem | null>(null);

  const syncFromPayload = useCallback((payload: RefresherPayload) => {
    setData(payload);
    setCsrfToken(payload.csrfToken);
    setTomorrowDraft(payload.state.tomorrowFirstTask);
    setNoteDrafts((prev) => {
      const next = { ...prev };
      for (const [tid, st] of Object.entries(payload.state.topics)) {
        if (next[tid] === undefined) next[tid] = st.notes ?? "";
      }
      return next;
    });
    setDsaNoteDrafts((prev) => {
      const next = { ...prev };
      for (const [mid, st] of Object.entries(payload.state.dsa)) {
        if (next[mid] === undefined) next[mid] = st.recentLog ?? "";
      }
      return next;
    });
  }, []);

  const loadRefresher = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await apiFetch<RefresherPayload>("/api/refresher");
    setLoading(false);
    if (res.status === 401) {
      router.replace("/login?next=/refresher");
      return;
    }
    if (!res.ok || !res.data) {
      setError(res.error ?? "Failed to load refresher.");
      return;
    }
    syncFromPayload(res.data);
    if (res.data.aiThreads[0]) {
      setActiveAiResult((prev) => prev ?? res.data!.aiThreads[0] ?? null);
    }
  }, [router, syncFromPayload]);

  useEffect(() => {
    void loadRefresher();
  }, [loadRefresher]);

  async function mutate(body: Record<string, unknown>, toast?: string): Promise<boolean> {
    setError(null);
    const res = await apiFetch<RefresherPayload>("/api/refresher", {
      method: "POST",
      body,
    });
    if (res.status === 401) {
      router.replace("/login?next=/refresher");
      return false;
    }
    if (!res.ok || !res.data) {
      setError(res.error ?? "Action failed.");
      return false;
    }
    syncFromPayload(res.data);
    if (toast) {
      setNotice(toast);
      setTimeout(() => setNotice((n) => (n === toast ? null : n)), 3500);
    }
    return true;
  }

  const allTopicsFlat = useMemo(() => {
    if (!data) return [];
    const list: Array<{ id: string; title: string; moduleId: string; moduleTitle: string }> = [];
    for (const m of data.curriculum.modules) {
      for (const t of m.topics) {
        list.push({ id: t.id, title: t.title, moduleId: m.id, moduleTitle: m.title });
      }
    }
    return list;
  }, [data]);

  const allLabsFlat = useMemo(() => {
    if (!data) return [];
    const list: Array<{ id: string; title: string; moduleId: string; proofRequirement: string }> =
      [];
    for (const m of data.curriculum.modules) {
      for (const l of m.labs) {
        list.push({
          id: l.id,
          title: l.title,
          moduleId: m.id,
          proofRequirement: l.proofRequirement,
        });
      }
    }
    return list;
  }, [data]);

  async function runAiCall(overrideBody?: Record<string, unknown>) {
    setAiBusy(true);
    setAiError(null);
    let payloadBody: Record<string, unknown>;
    if (overrideBody) {
      payloadBody = overrideBody;
    } else if (aiMode === "audit_bullets") {
      payloadBody = {
        mode: "audit_bullets",
        topicId: aiTopicId,
        bullets: aiInputText,
      };
    } else if (aiMode === "viva_question") {
      payloadBody = {
        mode: "viva_question",
        topicId: aiTopicId,
        difficulty: aiDifficulty,
      };
    } else if (aiMode === "lab_blueprint") {
      payloadBody = {
        mode: "lab_blueprint",
        labId: aiLabId,
      };
    } else if (aiMode === "review_lab_proof") {
      payloadBody = {
        mode: "review_lab_proof",
        labId: aiLabId,
        codeOrOutput: aiInputText,
      };
    } else {
      payloadBody = {
        mode: "dsa_cpp_coach",
        moduleId: aiModuleId,
        submode: aiDsaSubmode,
        userInput: aiInputText,
      };
    }

    const res = await apiFetch<AiThreadItem>("/api/refresher/ai", {
      method: "POST",
      body: payloadBody,
      timeoutMs: 60_000,
    });
    setAiBusy(false);

    if (!res.ok || !res.data) {
      setAiError(res.error ?? "AI Mentor call failed.");
      return;
    }

    setActiveAiResult(res.data);
    if (res.data.mode === "viva_question" && typeof res.data.response.question === "string") {
      const code =
        typeof res.data.response.codeSnippet === "string" && res.data.response.codeSnippet.trim()
          ? `\n\n${res.data.response.codeSnippet}`
          : "";
      setVivaQuestionText(`${res.data.response.question}${code}`);
      setVivaAnswerText("");
    }
    setData((prev) =>
      prev
        ? {
            ...prev,
            aiThreads: [res.data!, ...prev.aiThreads.filter((x) => x.id !== res.data!.id)].slice(
              0,
              20,
            ),
          }
        : prev,
    );
  }

  function jumpToAiForTopic(topicId: string, mode: "audit_bullets" | "viva_question") {
    const notes = noteDrafts[topicId] ?? data?.state.topics[topicId]?.notes ?? "";
    setAiTopicId(topicId);
    setAiMode(mode);
    if (mode === "audit_bullets") {
      setAiInputText(notes);
    }
    setTab("ai");
    if (mode === "viva_question") {
      void runAiCall({ mode: "viva_question", topicId, difficulty: aiDifficulty });
    } else if (notes.trim().length >= 10) {
      void runAiCall({ mode: "audit_bullets", topicId, bullets: notes });
    }
  }

  function jumpToAiForLab(labId: string, mode: "lab_blueprint" | "review_lab_proof") {
    setAiLabId(labId);
    setAiMode(mode);
    setTab("ai");
    if (mode === "lab_blueprint") {
      void runAiCall({ mode: "lab_blueprint", labId });
    } else {
      const existing = data?.state.labs[labId]?.benchmarkNote ?? labBenchmarkDraft;
      setAiInputText(existing);
    }
  }

  function jumpToAiForDsa(moduleId: string, submode: "generate_rep" | "review_code") {
    setAiModuleId(moduleId);
    setAiMode("dsa_cpp_coach");
    setAiDsaSubmode(submode);
    setAiInputText(dsaNoteDrafts[moduleId] ?? "");
    setTab("ai");
    if (submode === "generate_rep") {
      void runAiCall({
        mode: "dsa_cpp_coach",
        moduleId,
        submode: "generate_rep",
        userInput: dsaNoteDrafts[moduleId] ?? "",
      });
    }
  }

  if (loading && !data) {
    return (
      <main
        style={{
          minHeight: "100vh",
          background: "var(--c-ground)",
          color: "var(--c-ink)",
          display: "grid",
          placeItems: "center",
          padding: "32px",
        }}
      >
        <div style={{ textAlign: "center" }}>
          <RefreshCw size={24} style={{ margin: "0 auto 12px", opacity: 0.8 }} />
          <p style={{ color: "var(--c-ink-muted)", fontSize: "15px" }}>
            Loading 10-Week Systems, C++20 & Linux Refresher…
          </p>
        </div>
      </main>
    );
  }

  if (!data) {
    return (
      <main
        style={{
          minHeight: "100vh",
          background: "var(--c-ground)",
          color: "var(--c-ink)",
          display: "grid",
          placeItems: "center",
          padding: "32px",
        }}
      >
        <div style={{ ...cardStyle, maxWidth: "460px", textAlign: "center" }}>
          <p style={{ marginBottom: "14px", color: "var(--c-danger)" }}>
            {error ?? "Could not open the refresher."}
          </p>
          <Button variant="primary" onClick={() => void loadRefresher()}>
            Retry
          </Button>
        </div>
      </main>
    );
  }

  const { curriculum, progress, state, misconceptions } = data;
  const completedLoopMinutes = curriculum.dailyLoop
    .filter((s) => state.dailyLoopSteps.includes(s.step))
    .reduce((acc, s) => acc + s.minutes, 0);

  const visibleModules =
    moduleFilter === "all"
      ? curriculum.modules
      : curriculum.modules.filter((m) => m.id === moduleFilter);

  const filteredMisconceptions =
    miscFilterMod === "all"
      ? misconceptions
      : misconceptions.filter((m) => m.moduleId === miscFilterMod);

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "var(--c-ground)",
        color: "var(--c-ink)",
        paddingBottom: "72px",
      }}
    >
      {/* Top Unlisted Workbench Header */}
      <header
        style={{
          borderBottom: "2px solid var(--c-line)",
          background: "var(--c-surface)",
          position: "sticky",
          top: 0,
          zIndex: 30,
        }}
      >
        <div
          style={{
            maxWidth: "1240px",
            margin: "0 auto",
            padding: "14px 20px",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <Badge variant="info">Direct-Link Workbench</Badge>
              <Badge variant="confirmed">Unmetered Systems AI</Badge>
              <span style={{ fontSize: "12px", color: "var(--c-ink-muted)" }}>
                {data.today} · {data.userEmail}
              </span>
            </div>
            <h1 style={{ fontSize: "21px", fontWeight: 800, marginTop: "4px" }}>
              {curriculum.title}
            </h1>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <Button asChild variant="secondary" size="sm">
              <a href="/api/refresher/anki" download="systems-10w-anki.csv">
                <Download size={15} />
                <span>Export to Anki CSV</span>
              </a>
            </Button>
            <Button
              variant={tab === "ai" ? "primary" : "secondary"}
              size="sm"
              onClick={() => setTab("ai")}
            >
              <Bot size={15} />
              <span>AI Mentor</span>
            </Button>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main style={{ maxWidth: "1240px", margin: "0 auto", padding: "22px 20px 0" }}>
        {error && (
          <div
            role="alert"
            style={{
              ...sunkStyle,
              borderColor: "var(--c-danger)",
              color: "var(--c-danger-text)",
              marginBottom: "16px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "12px",
            }}
          >
            <span>{error}</span>
            <Button variant="quiet" size="sm" onClick={() => setError(null)}>
              Dismiss
            </Button>
          </div>
        )}

        {notice && (
          <div
            role="status"
            style={{
              ...sunkStyle,
              borderColor: "var(--c-action)",
              color: "var(--c-action-text)",
              marginBottom: "16px",
            }}
          >
            {notice}
          </div>
        )}

        {/* 4 Summary Metrics */}
        <section
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
            gap: "14px",
            marginBottom: "18px",
          }}
        >
          <div style={cardStyle}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "13px",
                color: "var(--c-ink-muted)",
                marginBottom: "6px",
              }}
            >
              <span>Weighted 10-Week Progress</span>
              <strong style={{ color: "var(--c-ink)" }}>{progress.overallPercent}%</strong>
            </div>
            <Progress value={progress.overallPercent} />
            <div style={{ fontSize: "12px", color: "var(--c-ink-muted)", marginTop: "8px" }}>
              {progress.completedTopicsCount}/{progress.totalTopicsCount} topics ·{" "}
              {progress.completedLabsCount}/{progress.totalLabsCount} proof-gated labs
            </div>
          </div>

          <div style={cardStyle}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "13px",
                color: "var(--c-ink-muted)",
                marginBottom: "6px",
              }}
            >
              <span>Parallel C++ DSA Cold Reps</span>
              <strong style={{ color: "var(--c-ink)" }}>
                {progress.totalDsaSolved} / {progress.totalDsaTarget}
              </strong>
            </div>
            <Progress
              value={
                progress.totalDsaTarget > 0
                  ? Math.min(100, (progress.totalDsaSolved / progress.totalDsaTarget) * 100)
                  : 0
              }
            />
            <div style={{ fontSize: "12px", color: "var(--c-ink-muted)", marginTop: "8px" }}>
              Logged manually from local C++20 / LeetCode runs
            </div>
          </div>

          <div style={cardStyle}>
            <div style={{ fontSize: "13px", color: "var(--c-ink-muted)" }}>
              Leitner Spaced Review (1d → 3d → 7d → 14d)
            </div>
            <div style={{ fontSize: "24px", fontWeight: 800, marginTop: "4px" }}>
              {progress.dueReviews.length}{" "}
              <span style={{ fontSize: "14px", fontWeight: 600, color: "var(--c-ink-muted)" }}>
                due today
              </span>
            </div>
            <div style={{ fontSize: "12px", color: "var(--c-ink-muted)", marginTop: "4px" }}>
              Clear due recall before starting new sections
            </div>
          </div>

          <div style={cardStyle}>
            <div style={{ fontSize: "13px", color: "var(--c-ink-muted)" }}>
              Misconception Ledger
            </div>
            <div style={{ fontSize: "24px", fontWeight: 800, marginTop: "4px" }}>
              {misconceptions.length}{" "}
              <span style={{ fontSize: "14px", fontWeight: 600, color: "var(--c-ink-muted)" }}>
                logged fixes
              </span>
            </div>
            <div style={{ marginTop: "6px" }}>
              <Button variant="quiet" size="sm" onClick={() => setTab("misconceptions")}>
                Open What I thought → Reality → Fix
              </Button>
            </div>
          </div>
        </section>

        {/* Collapsible Daily 3.5h Loop Widget */}
        <section style={{ ...cardStyle, marginBottom: "18px" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "12px",
              flexWrap: "wrap",
            }}
          >
            <button
              type="button"
              onClick={() => setLoopOpen((v) => !v)}
              style={{
                background: "none",
                border: "none",
                color: "var(--c-ink)",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: 0,
                fontSize: "16px",
                fontWeight: 700,
              }}
            >
              {loopOpen ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
              <Clock size={17} />
              <span>
                Daily 3.5h Loop ({completedLoopMinutes} / {curriculum.dailyBudgetMinutes} min today)
              </span>
            </button>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Badge variant={state.dailyLoopSteps.length === 5 ? "confirmed" : "neutral"}>
                {state.dailyLoopSteps.length}/5 steps done
              </Badge>
            </div>
          </div>

          {loopOpen && (
            <div style={{ marginTop: "14px", display: "grid", gap: "12px" }}>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                  gap: "10px",
                }}
              >
                {curriculum.dailyLoop.map((step) => {
                  const done = state.dailyLoopSteps.includes(step.step);
                  return (
                    <button
                      key={step.step}
                      type="button"
                      onClick={() => void mutate({ action: "toggle_daily_step", step: step.step })}
                      style={{
                        ...sunkStyle,
                        textAlign: "left",
                        cursor: "pointer",
                        borderColor: done ? "var(--c-action)" : "var(--c-line)",
                        background: done ? "var(--c-action-soft)" : "var(--c-surface-sunk)",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          marginBottom: "4px",
                        }}
                      >
                        <strong style={{ fontSize: "13.5px" }}>
                          {step.step}. {step.name}
                        </strong>
                        <Badge variant={done ? "confirmed" : "neutral"}>{step.minutes}m</Badge>
                      </div>
                      <p style={{ fontSize: "12px", color: "var(--c-ink-soft)", margin: 0 }}>
                        {step.rule}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div
                style={{
                  ...sunkStyle,
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: "10px",
                }}
              >
                <label
                  htmlFor="tomorrow-first-task"
                  style={{ fontSize: "13px", fontWeight: 700, whiteSpace: "nowrap" }}
                >
                  Tomorrow&apos;s Exact First Task:
                </label>
                <input
                  id="tomorrow-first-task"
                  type="text"
                  value={tomorrowDraft}
                  onChange={(e) => setTomorrowDraft(e.target.value)}
                  placeholder="e.g. Write alignas(64) false-sharing benchmark in lab-6 and inspect with perf stat"
                  style={{ ...inputStyle, flex: "1 1 320px" }}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    void mutate(
                      { action: "set_tomorrow_task", task: tomorrowDraft },
                      "Saved tomorrow's exact first task.",
                    )
                  }
                >
                  Save Task
                </Button>
              </div>
            </div>
          )}
        </section>

        {/* Active Recall Due Queue */}
        {progress.dueReviews.length > 0 && (
          <section
            style={{
              ...cardStyle,
              borderColor: "var(--c-reward)",
              marginBottom: "18px",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "12px",
                flexWrap: "wrap",
                gap: "8px",
              }}
            >
              <div>
                <h2 style={{ fontSize: "16px", fontWeight: 800, margin: 0 }}>
                  Due Active Recall Queue ({progress.dueReviews.length})
                </h2>
                <p style={{ fontSize: "12.5px", color: "var(--c-ink-muted)", margin: "2px 0 0" }}>
                  Explain each check aloud or on paper before advancing its Leitner interval.
                </p>
              </div>
            </div>

            <div style={{ display: "grid", gap: "10px" }}>
              {progress.dueReviews.map((item) => (
                <div
                  key={item.topicId}
                  style={{
                    ...sunkStyle,
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "12px",
                  }}
                >
                  <div style={{ flex: "1 1 360px" }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                        flexWrap: "wrap",
                      }}
                    >
                      <strong>{item.topicTitle}</strong>
                      <Badge variant="provisional">
                        Bucket {item.bucket} ({item.intervalDays}d)
                      </Badge>
                      <span style={{ fontSize: "12px", color: "var(--c-ink-muted)" }}>
                        {item.moduleTitle}
                      </span>
                    </div>
                    <ul
                      style={{
                        margin: "6px 0 0",
                        paddingLeft: "18px",
                        fontSize: "12.5px",
                        color: "var(--c-ink-soft)",
                      }}
                    >
                      {item.keyChecks.map((kc) => (
                        <li key={kc}>{kc}</li>
                      ))}
                    </ul>
                  </div>

                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <Button
                      variant="quiet"
                      size="sm"
                      onClick={() => jumpToAiForTopic(item.topicId, "viva_question")}
                    >
                      <Bot size={14} />
                      <span>AI Viva Test</span>
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() =>
                        void mutate(
                          { action: "review_topic", topicId: item.topicId, remembered: true },
                          `Advanced ${item.topicTitle} to next Leitner interval.`,
                        )
                      }
                    >
                      <Check size={14} />
                      <span>
                        Recalled (
                        {LEITNER_INTERVAL_DAYS[Math.min(4, item.bucket + 1) as LeitnerBucket]}d)
                      </span>
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() =>
                        void mutate(
                          { action: "review_topic", topicId: item.topicId, remembered: false },
                          `Reset ${item.topicTitle} to 1-day review.`,
                        )
                      }
                    >
                      <span>Missed (1d)</span>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Primary Tab Bar */}
        <nav
          aria-label="Refresher sections"
          style={{
            display: "flex",
            gap: "8px",
            marginBottom: "18px",
            flexWrap: "wrap",
          }}
        >
          <Button
            variant={tab === "curriculum" ? "primary" : "secondary"}
            size="sm"
            onClick={() => setTab("curriculum")}
          >
            <BookOpen size={15} />
            <span>5 Modules (Weeks 1–10)</span>
          </Button>
          <Button
            variant={tab === "misconceptions" ? "primary" : "secondary"}
            size="sm"
            onClick={() => setTab("misconceptions")}
          >
            <AlertTriangle size={15} />
            <span>Misconception Log ({misconceptions.length})</span>
          </Button>
          <Button
            variant={tab === "ai" ? "primary" : "secondary"}
            size="sm"
            onClick={() => setTab("ai")}
          >
            <Sparkles size={15} />
            <span>Systems AI Mentor (No Plan Gate)</span>
          </Button>
        </nav>

        {/* TAB 1: CURRICULUM */}
        {tab === "curriculum" && (
          <div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "16px" }}>
              <Button
                variant={moduleFilter === "all" ? "secondary" : "quiet"}
                size="sm"
                onClick={() => setModuleFilter("all")}
              >
                All 10 Weeks
              </Button>
              {curriculum.modules.map((m) => (
                <Button
                  key={m.id}
                  variant={moduleFilter === m.id ? "secondary" : "quiet"}
                  size="sm"
                  onClick={() => setModuleFilter(m.id)}
                >
                  Weeks {m.weeks}: {m.title.split(",")[0]}
                </Button>
              ))}
            </div>

            <div style={{ display: "grid", gap: "20px" }}>
              {visibleModules.map((mod) => {
                const modStats = progress.perModule[mod.id];
                const modPct = Math.round((modStats?.completionRatio ?? 0) * 100);
                const dsaSolved = modStats?.dsaSolved ?? 0;
                const dsaTarget = mod.dsaTrack.targetProblems;

                return (
                  <section key={mod.id} style={cardStyle}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        gap: "12px",
                        flexWrap: "wrap",
                        marginBottom: "12px",
                      }}
                    >
                      <div>
                        <div
                          style={{
                            display: "flex",
                            gap: "8px",
                            alignItems: "center",
                            flexWrap: "wrap",
                          }}
                        >
                          <Badge variant="info">Weeks {mod.weeks}</Badge>
                          <Badge variant="neutral">Weight {mod.weight}%</Badge>
                          <span style={{ fontSize: "12.5px", color: "var(--c-ink-muted)" }}>
                            Primary: {mod.primaryResource}
                          </span>
                        </div>
                        <h2 style={{ fontSize: "19px", fontWeight: 800, margin: "6px 0 0" }}>
                          {mod.title}
                        </h2>
                      </div>

                      <div style={{ minWidth: "200px" }}>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            fontSize: "12px",
                            color: "var(--c-ink-muted)",
                            marginBottom: "4px",
                          }}
                        >
                          <span>
                            {modStats?.completedTopics ?? 0}/{mod.topics.length} topics ·{" "}
                            {modStats?.completedLabs ?? 0}/{mod.labs.length} labs
                          </span>
                          <strong>{modPct}%</strong>
                        </div>
                        <Progress value={modPct} />
                      </div>
                    </div>

                    {/* Parallel C++ DSA Track Counter */}
                    <div
                      style={{
                        ...sunkStyle,
                        marginBottom: "16px",
                        display: "flex",
                        flexWrap: "wrap",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "12px",
                      }}
                    >
                      <div style={{ flex: "1 1 320px" }}>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "8px",
                            flexWrap: "wrap",
                          }}
                        >
                          <Code2 size={16} />
                          <strong style={{ fontSize: "13.5px" }}>
                            Parallel C++20 DSA Track: {mod.dsaTrack.patterns.join(" · ")}
                          </strong>
                          <Badge variant={dsaSolved >= dsaTarget ? "confirmed" : "neutral"}>
                            {dsaSolved} / {dsaTarget} solved
                          </Badge>
                        </div>
                        <div
                          style={{
                            display: "flex",
                            gap: "8px",
                            marginTop: "8px",
                            flexWrap: "wrap",
                          }}
                        >
                          <input
                            type="text"
                            value={dsaNoteDrafts[mod.id] ?? ""}
                            onChange={(e) =>
                              setDsaNoteDrafts((p) => ({ ...p, [mod.id]: e.target.value }))
                            }
                            placeholder="Log C++ problem or paste code snippet for AI review…"
                            style={{ ...inputStyle, flex: "1 1 240px", padding: "6px 10px" }}
                          />
                          <Button
                            variant="quiet"
                            size="sm"
                            onClick={() =>
                              void mutate(
                                {
                                  action: "update_dsa",
                                  moduleId: mod.id,
                                  recentLog: dsaNoteDrafts[mod.id] ?? "",
                                },
                                "Saved DSA log note.",
                              )
                            }
                          >
                            Save Log
                          </Button>
                        </div>
                      </div>

                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          flexWrap: "wrap",
                        }}
                      >
                        <Button
                          variant="secondary"
                          size="sm"
                          aria-label={`Decrement DSA count for ${mod.title}`}
                          onClick={() =>
                            void mutate({ action: "update_dsa", moduleId: mod.id, delta: -1 })
                          }
                        >
                          <Minus size={14} />
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          aria-label={`Increment DSA count for ${mod.title}`}
                          onClick={() =>
                            void mutate({ action: "update_dsa", moduleId: mod.id, delta: 1 })
                          }
                        >
                          <Plus size={14} />
                          <span>+1 C++ Rep</span>
                        </Button>
                        <Button
                          variant="quiet"
                          size="sm"
                          onClick={() => jumpToAiForDsa(mod.id, "generate_rep")}
                        >
                          <Bot size={14} />
                          <span>AI Cold Rep</span>
                        </Button>
                      </div>
                    </div>

                    {/* Topics List */}
                    <h3
                      style={{
                        fontSize: "13px",
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                        color: "var(--c-ink-muted)",
                        margin: "0 0 10px",
                      }}
                    >
                      Deep Concept Topics ({mod.topics.length})
                    </h3>
                    <div style={{ display: "grid", gap: "10px", marginBottom: "18px" }}>
                      {mod.topics.map((topic) => {
                        const st = state.topics[topic.id];
                        const isExpanded = Boolean(expandedTopics[topic.id]);
                        const checked = st?.checkedKeys ?? [];
                        const bBadge = baselineBadge(topic.baseline);

                        return (
                          <div
                            key={topic.id}
                            style={{
                              ...sunkStyle,
                              borderColor: st?.completed ? "var(--c-action)" : "var(--c-line)",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                gap: "10px",
                                flexWrap: "wrap",
                              }}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedTopics((p) => ({ ...p, [topic.id]: !isExpanded }))
                                }
                                style={{
                                  background: "none",
                                  border: "none",
                                  color: "var(--c-ink)",
                                  cursor: "pointer",
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "8px",
                                  padding: 0,
                                  textAlign: "left",
                                  fontWeight: 700,
                                  fontSize: "15px",
                                }}
                              >
                                {isExpanded ? (
                                  <ChevronDown size={16} />
                                ) : (
                                  <ChevronRight size={16} />
                                )}
                                <span>{topic.title}</span>
                              </button>

                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "8px",
                                  flexWrap: "wrap",
                                }}
                              >
                                <Badge variant={bBadge.variant}>{bBadge.label}</Badge>
                                <Badge variant="neutral">
                                  {checked.length}/{topic.keyChecks.length} checks
                                </Badge>
                                {st?.completed && (
                                  <Badge variant="confirmed">
                                    Leitner {LEITNER_INTERVAL_DAYS[st.bucket]}d · Due{" "}
                                    {st.nextReviewDay}
                                  </Badge>
                                )}
                                <Button
                                  variant={st?.completed ? "secondary" : "primary"}
                                  size="sm"
                                  onClick={() =>
                                    void mutate(
                                      {
                                        action: "complete_topic",
                                        topicId: topic.id,
                                        completed: !st?.completed,
                                        notes: noteDrafts[topic.id],
                                      },
                                      !st?.completed
                                        ? `Completed "${topic.title}" and scheduled 1d Leitner review.`
                                        : `Reopened "${topic.title}".`,
                                    )
                                  }
                                >
                                  {st?.completed ? "Completed" : "Mark Complete"}
                                </Button>
                              </div>
                            </div>

                            {isExpanded && (
                              <div
                                style={{
                                  marginTop: "12px",
                                  paddingTop: "12px",
                                  borderTop: "1px solid var(--c-line)",
                                }}
                              >
                                <div style={{ display: "grid", gap: "6px", marginBottom: "12px" }}>
                                  {topic.keyChecks.map((kc, idx) => {
                                    const isChecked = checked.includes(idx);
                                    return (
                                      <label
                                        key={kc}
                                        style={{
                                          display: "flex",
                                          alignItems: "center",
                                          gap: "8px",
                                          cursor: "pointer",
                                          fontSize: "13.5px",
                                          color: isChecked
                                            ? "var(--c-action-text)"
                                            : "var(--c-ink-soft)",
                                        }}
                                      >
                                        <input
                                          type="checkbox"
                                          checked={isChecked}
                                          onChange={() =>
                                            void mutate({
                                              action: "toggle_key_check",
                                              topicId: topic.id,
                                              checkIndex: idx,
                                            })
                                          }
                                        />
                                        <span>{kc}</span>
                                      </label>
                                    );
                                  })}
                                </div>

                                <div style={{ display: "grid", gap: "8px" }}>
                                  <label
                                    htmlFor={`notes-${topic.id}`}
                                    style={{
                                      fontSize: "12.5px",
                                      color: "var(--c-ink-muted)",
                                      fontWeight: 600,
                                    }}
                                  >
                                    Memory Bullets (Step 3: write 5–10 bullets from memory, then let
                                    AI audit):
                                  </label>
                                  <textarea
                                    id={`notes-${topic.id}`}
                                    rows={4}
                                    value={noteDrafts[topic.id] ?? ""}
                                    onChange={(e) =>
                                      setNoteDrafts((p) => ({ ...p, [topic.id]: e.target.value }))
                                    }
                                    placeholder="- Bullet 1 from memory…&#10;- Bullet 2 on memory layout / syscalls / edge cases…"
                                    style={{ ...inputStyle, fontFamily: "inherit" }}
                                  />
                                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                                    <Button
                                      variant="secondary"
                                      size="sm"
                                      onClick={() =>
                                        void mutate(
                                          {
                                            action: "save_topic_notes",
                                            topicId: topic.id,
                                            notes: noteDrafts[topic.id] ?? "",
                                          },
                                          "Saved memory bullets.",
                                        )
                                      }
                                    >
                                      Save Bullets
                                    </Button>
                                    <Button
                                      variant="primary"
                                      size="sm"
                                      onClick={() => jumpToAiForTopic(topic.id, "audit_bullets")}
                                    >
                                      <Sparkles size={14} />
                                      <span>AI Audit My Bullets</span>
                                    </Button>
                                    <Button
                                      variant="secondary"
                                      size="sm"
                                      onClick={() => jumpToAiForTopic(topic.id, "viva_question")}
                                    >
                                      <Bot size={14} />
                                      <span>AI Oral Viva</span>
                                    </Button>
                                    <Button
                                      variant="quiet"
                                      size="sm"
                                      onClick={() => {
                                        setMiscModuleId(mod.id);
                                        setMiscTopicId(topic.id);
                                        setTab("misconceptions");
                                      }}
                                    >
                                      + Log Misconception
                                    </Button>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Hands-On Proof-Gated Labs */}
                    <h3
                      style={{
                        fontSize: "13px",
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                        color: "var(--c-ink-muted)",
                        margin: "0 0 10px",
                      }}
                    >
                      Hands-On Proof-of-Work Labs ({mod.labs.length})
                    </h3>
                    <div style={{ display: "grid", gap: "10px" }}>
                      {mod.labs.map((lab) => {
                        const lst = state.labs[lab.id];
                        const isProofFormOpen = openLabProof === lab.id;

                        return (
                          <div
                            key={lab.id}
                            style={{
                              ...sunkStyle,
                              borderColor: lst?.completed
                                ? "var(--c-action)"
                                : "var(--c-line-strong)",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "flex-start",
                                gap: "12px",
                                flexWrap: "wrap",
                              }}
                            >
                              <div style={{ flex: "1 1 360px" }}>
                                <div
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: "8px",
                                    flexWrap: "wrap",
                                  }}
                                >
                                  <FlaskConical size={16} />
                                  <strong style={{ fontSize: "15px" }}>{lab.title}</strong>
                                  {lst?.completed ? (
                                    <Badge variant="confirmed">
                                      <ShieldCheck size={12} /> Proof Verified
                                    </Badge>
                                  ) : (
                                    <Badge variant="provisional">Requires Proof</Badge>
                                  )}
                                </div>
                                <p
                                  style={{
                                    fontSize: "13px",
                                    color: "var(--c-ink-soft)",
                                    margin: "6px 0 0",
                                  }}
                                >
                                  <strong>Proof bar:</strong> {lab.proofRequirement}
                                </p>
                              </div>

                              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                                <Button
                                  variant="quiet"
                                  size="sm"
                                  onClick={() => jumpToAiForLab(lab.id, "lab_blueprint")}
                                >
                                  <Bot size={14} />
                                  <span>AI Blueprint & Flags</span>
                                </Button>
                                <Button
                                  variant="quiet"
                                  size="sm"
                                  onClick={() => jumpToAiForLab(lab.id, "review_lab_proof")}
                                >
                                  <Sparkles size={14} />
                                  <span>AI Critique Code/Output</span>
                                </Button>
                                {lst?.completed ? (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => {
                                      setOpenLabProof(lab.id);
                                      setLabCommitDraft(lst.commitUrl);
                                      setLabBenchmarkDraft(lst.benchmarkNote);
                                      setLabProofError(null);
                                    }}
                                  >
                                    Edit Proof
                                  </Button>
                                ) : (
                                  <Button
                                    variant="primary"
                                    size="sm"
                                    onClick={() => {
                                      setOpenLabProof(isProofFormOpen ? null : lab.id);
                                      setLabCommitDraft(lst?.commitUrl ?? "");
                                      setLabBenchmarkDraft(lst?.benchmarkNote ?? "");
                                      setLabProofError(null);
                                    }}
                                  >
                                    Submit Proof to Complete
                                  </Button>
                                )}
                              </div>
                            </div>

                            {lst?.completed && !isProofFormOpen && (
                              <div
                                style={{
                                  marginTop: "10px",
                                  paddingTop: "10px",
                                  borderTop: "1px solid var(--c-line)",
                                  fontSize: "13px",
                                  display: "grid",
                                  gap: "4px",
                                }}
                              >
                                {lst.commitUrl && (
                                  <div>
                                    <strong>Commit: </strong>
                                    {lst.commitUrl.startsWith("http") ? (
                                      <a
                                        href={lst.commitUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        style={{ color: "var(--c-info-text)" }}
                                      >
                                        {lst.commitUrl} <ExternalLink size={12} />
                                      </a>
                                    ) : (
                                      <code>{lst.commitUrl}</code>
                                    )}
                                  </div>
                                )}
                                {lst.benchmarkNote && (
                                  <div
                                    style={{ whiteSpace: "pre-wrap", color: "var(--c-ink-soft)" }}
                                  >
                                    <strong>Proof summary:</strong> {lst.benchmarkNote}
                                  </div>
                                )}
                              </div>
                            )}

                            {isProofFormOpen && (
                              <div
                                style={{
                                  marginTop: "12px",
                                  paddingTop: "12px",
                                  borderTop: "1px solid var(--c-line)",
                                  display: "grid",
                                  gap: "10px",
                                }}
                              >
                                {labProofError && (
                                  <div style={{ color: "var(--c-danger-text)", fontSize: "13px" }}>
                                    {labProofError}
                                  </div>
                                )}
                                <div>
                                  <label
                                    htmlFor={`commit-${lab.id}`}
                                    style={{
                                      fontSize: "12.5px",
                                      fontWeight: 600,
                                      display: "block",
                                      marginBottom: "4px",
                                    }}
                                  >
                                    Git Commit URL / Hash
                                  </label>
                                  <input
                                    id={`commit-${lab.id}`}
                                    type="text"
                                    value={labCommitDraft}
                                    onChange={(e) => setLabCommitDraft(e.target.value)}
                                    placeholder="https://github.com/.../commit/..."
                                    style={inputStyle}
                                  />
                                </div>
                                <div>
                                  <label
                                    htmlFor={`bench-${lab.id}`}
                                    style={{
                                      fontSize: "12.5px",
                                      fontWeight: 600,
                                      display: "block",
                                      marginBottom: "4px",
                                    }}
                                  >
                                    Benchmark / ASan / TSan / GDB / strace / tcpdump Summary
                                  </label>
                                  <textarea
                                    id={`bench-${lab.id}`}
                                    rows={3}
                                    value={labBenchmarkDraft}
                                    onChange={(e) => setLabBenchmarkDraft(e.target.value)}
                                    placeholder="Paste timings, syscall counts, or sanitizer verification notes…"
                                    style={inputStyle}
                                  />
                                </div>
                                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                                  <Button
                                    variant="primary"
                                    size="sm"
                                    onClick={async () => {
                                      if (!labCommitDraft.trim() && !labBenchmarkDraft.trim()) {
                                        setLabProofError(
                                          "Enter a Git commit URL or benchmark/sanitizer summary — labs cannot be checked off passively.",
                                        );
                                        return;
                                      }
                                      const ok = await mutate(
                                        {
                                          action: "submit_lab_proof",
                                          labId: lab.id,
                                          commitUrl: labCommitDraft,
                                          benchmarkNote: labBenchmarkDraft,
                                        },
                                        `Verified proof saved for "${lab.title}".`,
                                      );
                                      if (ok) setOpenLabProof(null);
                                    }}
                                  >
                                    Verify & Sign Off Lab
                                  </Button>
                                  {lst?.completed && (
                                    <Button
                                      variant="danger"
                                      size="sm"
                                      onClick={async () => {
                                        const ok = await mutate({
                                          action: "reopen_lab",
                                          labId: lab.id,
                                        });
                                        if (ok) setOpenLabProof(null);
                                      }}
                                    >
                                      Reopen Lab
                                    </Button>
                                  )}
                                  <Button
                                    variant="quiet"
                                    size="sm"
                                    onClick={() => setOpenLabProof(null)}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 2: MISCONCEPTION LOG */}
        {tab === "misconceptions" && (
          <div style={{ display: "grid", gap: "18px" }}>
            <section style={cardStyle}>
              <h2 style={{ fontSize: "18px", fontWeight: 800, margin: "0 0 6px" }}>
                Log a Systems / C++20 Misconception
              </h2>
              <p style={{ fontSize: "13px", color: "var(--c-ink-muted)", margin: "0 0 14px" }}>
                Every entry exports directly into your Anki CSV deck tagged by module.
              </p>

              <div style={{ display: "grid", gap: "10px" }}>
                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                  <div style={{ flex: "1 1 240px" }}>
                    <label
                      style={{
                        fontSize: "12px",
                        fontWeight: 600,
                        display: "block",
                        marginBottom: "4px",
                      }}
                    >
                      Module
                    </label>
                    <select
                      value={miscModuleId}
                      onChange={(e) => {
                        setMiscModuleId(e.target.value);
                        setMiscTopicId("");
                      }}
                      style={inputStyle}
                    >
                      {curriculum.modules.map((m) => (
                        <option key={m.id} value={m.id}>
                          Weeks {m.weeks}: {m.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div style={{ flex: "1 1 240px" }}>
                    <label
                      style={{
                        fontSize: "12px",
                        fontWeight: 600,
                        display: "block",
                        marginBottom: "4px",
                      }}
                    >
                      Topic (optional)
                    </label>
                    <select
                      value={miscTopicId}
                      onChange={(e) => setMiscTopicId(e.target.value)}
                      style={inputStyle}
                    >
                      <option value="">General module misconception</option>
                      {curriculum.modules
                        .find((m) => m.id === miscModuleId)
                        ?.topics.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    style={{
                      fontSize: "12px",
                      fontWeight: 600,
                      display: "block",
                      marginBottom: "4px",
                    }}
                  >
                    What I thought (the flawed assumption)
                  </label>
                  <input
                    type="text"
                    value={miscThought}
                    onChange={(e) => setMiscThought(e.target.value)}
                    placeholder="e.g. std::move moves bytes at runtime"
                    style={inputStyle}
                  />
                </div>

                <div>
                  <label
                    style={{
                      fontSize: "12px",
                      fontWeight: 600,
                      display: "block",
                      marginBottom: "4px",
                    }}
                  >
                    Reality (what actually happens in C++20 / hardware / kernel)
                  </label>
                  <textarea
                    rows={2}
                    value={miscReality}
                    onChange={(e) => setMiscReality(e.target.value)}
                    placeholder="e.g. std::move is solely a compile-time static_cast<T&&>; the move constructor or fallback copy constructor does the work."
                    style={inputStyle}
                  />
                </div>

                <div>
                  <label
                    style={{
                      fontSize: "12px",
                      fontWeight: 600,
                      display: "block",
                      marginBottom: "4px",
                    }}
                  >
                    Rule / Fix
                  </label>
                  <input
                    type="text"
                    value={miscFix}
                    onChange={(e) => setMiscFix(e.target.value)}
                    placeholder="e.g. Mark move constructors noexcept so std::vector reallocation moves instead of copying."
                    style={inputStyle}
                  />
                </div>

                <div>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={async () => {
                      const ok = await mutate(
                        {
                          action: "add_misconception",
                          moduleId: miscModuleId,
                          topicId: miscTopicId || null,
                          thought: miscThought,
                          reality: miscReality,
                          fix: miscFix,
                          source: "manual",
                        },
                        "Logged misconception.",
                      );
                      if (ok) {
                        setMiscThought("");
                        setMiscReality("");
                        setMiscFix("");
                      }
                    }}
                  >
                    Save to Misconception Ledger
                  </Button>
                </div>
              </div>
            </section>

            <section style={cardStyle}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "10px",
                  marginBottom: "14px",
                }}
              >
                <h2 style={{ fontSize: "17px", fontWeight: 800, margin: 0 }}>
                  Logged Misconceptions ({filteredMisconceptions.length})
                </h2>
                <select
                  value={miscFilterMod}
                  onChange={(e) => setMiscFilterMod(e.target.value)}
                  style={{ ...inputStyle, width: "auto" }}
                >
                  <option value="all">All modules</option>
                  {curriculum.modules.map((m) => (
                    <option key={m.id} value={m.id}>
                      Weeks {m.weeks}: {m.title}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: "grid", gap: "12px" }}>
                {filteredMisconceptions.map((m) => {
                  const topicName = allTopicsFlat.find((t) => t.id === m.topicId)?.title;
                  return (
                    <div key={m.id} style={sunkStyle}>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "8px",
                          marginBottom: "8px",
                          flexWrap: "wrap",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            gap: "8px",
                            alignItems: "center",
                            flexWrap: "wrap",
                          }}
                        >
                          <Badge variant="info">{m.moduleId}</Badge>
                          {topicName && <Badge variant="neutral">{topicName}</Badge>}
                          <Badge
                            variant={
                              m.source === "ai"
                                ? "provisional"
                                : m.source === "seed"
                                  ? "neutral"
                                  : "confirmed"
                            }
                          >
                            {m.source === "ai"
                              ? "AI Caught"
                              : m.source === "seed"
                                ? "Baseline Seed"
                                : "Manual"}
                          </Badge>
                        </div>
                        <Button
                          variant="quiet"
                          size="sm"
                          aria-label="Delete misconception"
                          onClick={() => void mutate({ action: "delete_misconception", id: m.id })}
                        >
                          <Trash2 size={14} />
                        </Button>
                      </div>
                      <div style={{ display: "grid", gap: "6px", fontSize: "13.5px" }}>
                        <div>
                          <strong style={{ color: "var(--c-danger-text)" }}>
                            What I thought:{" "}
                          </strong>
                          <span>{m.thought}</span>
                        </div>
                        <div>
                          <strong style={{ color: "var(--c-info-text)" }}>Reality: </strong>
                          <span>{m.reality}</span>
                        </div>
                        <div>
                          <strong style={{ color: "var(--c-action-text)" }}>Fix / Rule: </strong>
                          <span>{m.fix}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {/* TAB 3: SYSTEMS AI MENTOR (PLAN-FREE) */}
        {tab === "ai" && (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))",
              gap: "18px",
              alignItems: "start",
            }}
          >
            <section style={cardStyle}>
              <div
                style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px" }}
              >
                <Bot size={19} />
                <h2 style={{ fontSize: "18px", fontWeight: 800, margin: 0 }}>
                  Systems, C++20 & Linux AI Examiner
                </h2>
              </div>
              <p style={{ fontSize: "13px", color: "var(--c-ink-muted)", margin: "0 0 14px" }}>
                Runs directly against the configured AI provider with zero plan tier or monthly
                quota checks.
              </p>

              {!data.aiConfigured && (
                <div
                  style={{
                    ...sunkStyle,
                    borderColor: "var(--c-reward)",
                    marginBottom: "12px",
                    fontSize: "13px",
                  }}
                >
                  Set <code>AI_API_KEY</code> or <code>GEMINI_API_KEY</code> in{" "}
                  <code>.env.local</code> to enable live model responses.
                </div>
              )}

              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "14px" }}>
                {(
                  [
                    ["audit_bullets", "1. Audit Memory Bullets"],
                    ["viva_question", "2. Oral Viva Probe"],
                    ["lab_blueprint", "3. Lab Blueprint & Flags"],
                    ["review_lab_proof", "4. Critique Lab Code/Proof"],
                    ["dsa_cpp_coach", "5. C++20 DSA Coach"],
                  ] as const
                ).map(([mKey, label]) => (
                  <Button
                    key={mKey}
                    variant={aiMode === mKey ? "primary" : "secondary"}
                    size="sm"
                    onClick={() => setAiMode(mKey)}
                  >
                    {label}
                  </Button>
                ))}
              </div>

              <div style={{ display: "grid", gap: "12px" }}>
                {(aiMode === "audit_bullets" || aiMode === "viva_question") && (
                  <div>
                    <label
                      style={{
                        fontSize: "12px",
                        fontWeight: 600,
                        display: "block",
                        marginBottom: "4px",
                      }}
                    >
                      Target Topic
                    </label>
                    <select
                      value={aiTopicId}
                      onChange={(e) => setAiTopicId(e.target.value)}
                      style={inputStyle}
                    >
                      {allTopicsFlat.map((t) => (
                        <option key={t.id} value={t.id}>
                          [{t.moduleId}] {t.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {aiMode === "viva_question" && (
                  <div>
                    <label
                      style={{
                        fontSize: "12px",
                        fontWeight: 600,
                        display: "block",
                        marginBottom: "4px",
                      }}
                    >
                      Grill Intensity
                    </label>
                    <select
                      value={aiDifficulty}
                      onChange={(e) =>
                        setAiDifficulty(
                          e.target.value as "warmup" | "standard" | "low_latency_grill",
                        )
                      }
                      style={inputStyle}
                    >
                      <option value="warmup">Warmup (core mechanics)</option>
                      <option value="standard">
                        Standard Systems Loop (Rubrik / Canonical / NetApp)
                      </option>
                      <option value="low_latency_grill">
                        Low-Latency C++20 Grill (ABI / cache / memory order)
                      </option>
                    </select>
                  </div>
                )}

                {(aiMode === "lab_blueprint" || aiMode === "review_lab_proof") && (
                  <div>
                    <label
                      style={{
                        fontSize: "12px",
                        fontWeight: 600,
                        display: "block",
                        marginBottom: "4px",
                      }}
                    >
                      Target Hands-On Lab
                    </label>
                    <select
                      value={aiLabId}
                      onChange={(e) => setAiLabId(e.target.value)}
                      style={inputStyle}
                    >
                      {allLabsFlat.map((l) => (
                        <option key={l.id} value={l.id}>
                          [{l.moduleId}] {l.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {aiMode === "dsa_cpp_coach" && (
                  <>
                    <div>
                      <label
                        style={{
                          fontSize: "12px",
                          fontWeight: 600,
                          display: "block",
                          marginBottom: "4px",
                        }}
                      >
                        Module Pattern Track
                      </label>
                      <select
                        value={aiModuleId}
                        onChange={(e) => setAiModuleId(e.target.value)}
                        style={inputStyle}
                      >
                        {curriculum.modules.map((m) => (
                          <option key={m.id} value={m.id}>
                            Weeks {m.weeks}: {m.dsaTrack.patterns.join(", ")}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div style={{ display: "flex", gap: "8px" }}>
                      <Button
                        variant={aiDsaSubmode === "generate_rep" ? "secondary" : "quiet"}
                        size="sm"
                        onClick={() => setAiDsaSubmode("generate_rep")}
                      >
                        Generate 20m C++20 Drill
                      </Button>
                      <Button
                        variant={aiDsaSubmode === "review_code" ? "secondary" : "quiet"}
                        size="sm"
                        onClick={() => setAiDsaSubmode("review_code")}
                      >
                        Review My C++20 Solution
                      </Button>
                    </div>
                  </>
                )}

                {(aiMode === "audit_bullets" ||
                  aiMode === "review_lab_proof" ||
                  aiMode === "dsa_cpp_coach") && (
                  <div>
                    <label
                      style={{
                        fontSize: "12px",
                        fontWeight: 600,
                        display: "block",
                        marginBottom: "4px",
                      }}
                    >
                      {aiMode === "audit_bullets"
                        ? "Your 5–10 Memory Bullets"
                        : aiMode === "review_lab_proof"
                          ? "Paste C++20 Lab Code + ASan / TSan / GDB / strace / Benchmark Output"
                          : aiDsaSubmode === "review_code"
                            ? "Paste C++20 Solution for STL / Move / Complexity Critique"
                            : "Optional constraint or focus (leave blank for surprise OA medium)"}
                    </label>
                    <textarea
                      rows={7}
                      value={aiInputText}
                      onChange={(e) => setAiInputText(e.target.value)}
                      placeholder={
                        aiMode === "audit_bullets"
                          ? "Write what you recall without looking at notes…"
                          : "Paste C++20 code, compiler flags, or terminal output…"
                      }
                      style={{ ...inputStyle, fontFamily: "monospace" }}
                    />
                  </div>
                )}

                {aiError && (
                  <div style={{ color: "var(--c-danger-text)", fontSize: "13px" }}>{aiError}</div>
                )}

                <div>
                  <Button variant="primary" loading={aiBusy} onClick={() => void runAiCall()}>
                    <Sparkles size={15} />
                    <span>
                      {aiMode === "audit_bullets"
                        ? "Audit Memory Bullets"
                        : aiMode === "viva_question"
                          ? "Generate Viva Question"
                          : aiMode === "lab_blueprint"
                            ? "Generate Lab Blueprint & Flags"
                            : aiMode === "review_lab_proof"
                              ? "Critique Lab Code & Proof"
                              : aiDsaSubmode === "review_code"
                                ? "Review C++20 Code"
                                : "Generate C++20 Cold Rep"}
                    </span>
                  </Button>
                </div>

                {/* Live Oral Viva Answer Grader */}
                {vivaQuestionText && (
                  <div
                    style={{
                      ...sunkStyle,
                      marginTop: "8px",
                      display: "grid",
                      gap: "10px",
                      borderColor: "var(--c-info)",
                    }}
                  >
                    <div style={{ fontSize: "13px" }}>
                      <strong style={{ color: "var(--c-info-text)" }}>Active Viva Probe:</strong>
                      <pre
                        style={{
                          whiteSpace: "pre-wrap",
                          fontFamily: "inherit",
                          margin: "6px 0 0",
                          color: "var(--c-ink)",
                        }}
                      >
                        {vivaQuestionText}
                      </pre>
                    </div>
                    <textarea
                      rows={5}
                      value={vivaAnswerText}
                      onChange={(e) => setVivaAnswerText(e.target.value)}
                      placeholder="Type your concrete systems explanation or C++20 snippet…"
                      style={inputStyle}
                    />
                    <div>
                      <Button
                        variant="primary"
                        size="sm"
                        loading={aiBusy}
                        onClick={() =>
                          void runAiCall({
                            mode: "grade_viva",
                            topicId: aiTopicId,
                            question: vivaQuestionText,
                            answer: vivaAnswerText,
                          })
                        }
                      >
                        Grade My Viva Answer
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* AI Output & Extracted Misconception Capture */}
            <section style={cardStyle}>
              <h2 style={{ fontSize: "17px", fontWeight: 800, margin: "0 0 12px" }}>
                Mentor Output & History
              </h2>

              {activeAiResult ? (
                <div style={{ ...sunkStyle, display: "grid", gap: "12px", marginBottom: "16px" }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: "6px",
                    }}
                  >
                    <strong>{activeAiResult.promptSummary}</strong>
                    <Badge variant="info">{String(activeAiResult.response.model ?? "AI")}</Badge>
                  </div>

                  {typeof activeAiResult.response.verdict === "string" && (
                    <div>
                      <Badge variant="provisional">
                        Verdict: {activeAiResult.response.verdict}
                        {typeof activeAiResult.response.scorePct === "number"
                          ? ` · ${activeAiResult.response.scorePct}%`
                          : ""}
                      </Badge>
                    </div>
                  )}

                  {typeof activeAiResult.response.scoreOutOf5 === "number" && (
                    <div>
                      <Badge
                        variant={
                          activeAiResult.response.scoreOutOf5 >= 4 ? "confirmed" : "provisional"
                        }
                      >
                        Viva Score: {activeAiResult.response.scoreOutOf5}/5 (
                        {String(activeAiResult.response.hireSignal ?? "")})
                      </Badge>
                    </div>
                  )}

                  {typeof activeAiResult.response.meetsProofBar === "boolean" && (
                    <div>
                      <Badge
                        variant={activeAiResult.response.meetsProofBar ? "confirmed" : "bottleneck"}
                      >
                        {activeAiResult.response.meetsProofBar
                          ? "Meets Lab Proof Bar"
                          : "Proof / Code Needs Fixes"}
                      </Badge>
                    </div>
                  )}

                  {(
                    [
                      ["question", "Viva Question"],
                      ["codeSnippet", "Code Snippet"],
                      ["verdictSummary", "Critique Summary"],
                      ["problemStatement", "C++20 Drill Statement"],
                      ["cppSignature", "C++20 Signature"],
                      ["headerSkeleton", "Minimal C++20 Header Skeleton"],
                      ["compileCommand", "Compiler & Sanitizer Command"],
                      ["exemplarAnswer", "Staff Exemplar Answer"],
                      ["followUpProbe", "Follow-Up Probe"],
                      ["nextExperiment", "Next Verification Experiment"],
                      ["twentyMinStuckHint", "20-Minute Stuck Nudge"],
                    ] as const
                  ).map(([field, label]) => {
                    const val = activeAiResult.response[field];
                    if (typeof val !== "string" || !val.trim()) return null;
                    const isCode =
                      field === "codeSnippet" ||
                      field === "cppSignature" ||
                      field === "headerSkeleton" ||
                      field === "compileCommand";
                    return (
                      <div key={field} style={{ fontSize: "13.5px" }}>
                        <strong
                          style={{
                            color: "var(--c-ink-muted)",
                            display: "block",
                            marginBottom: "3px",
                          }}
                        >
                          {label}:
                        </strong>
                        <pre
                          style={{
                            whiteSpace: "pre-wrap",
                            margin: 0,
                            fontFamily: isCode ? "monospace" : "inherit",
                            background: isCode ? "var(--c-ground)" : "transparent",
                            padding: isCode ? "10px" : 0,
                            borderRadius: "8px",
                          }}
                        >
                          {val}
                        </pre>
                      </div>
                    );
                  })}

                  {(
                    [
                      ["coveredChecks", "Covered Key Checks"],
                      ["missingOrWeakChecks", "Missing or Fuzzy Checks"],
                      ["precisionCorrections", "Systems Precision Corrections"],
                      ["whatThisProbes", "What the Interviewer Probes"],
                      ["whatWasAccurate", "Accurate Points"],
                      ["whatBrokeOrWasMissed", "Missed Mechanics / Bugs"],
                      ["milestones", "80-Minute Lab Milestones"],
                      [
                        "verificationCommands",
                        "Verification Commands (GDB / strace / tcpdump / perf)",
                      ],
                      ["commonTraps", "Common Systems Traps"],
                      ["bugsAndUbRisks", "Bugs & UB Risks"],
                      ["systemsPolishSuggestions", "Systems Polish"],
                      ["cpp20Improvements", "Idiomatic C++20 Improvements"],
                      ["edgeCasesMissed", "Edge Cases"],
                      ["cpp20Watchouts", "C++20 Watchouts"],
                    ] as const
                  ).map(([listKey, title]) => {
                    const arr = asStringArray(activeAiResult.response[listKey]);
                    if (arr.length === 0) return null;
                    return (
                      <div key={listKey} style={{ fontSize: "13px" }}>
                        <strong style={{ color: "var(--c-ink-muted)" }}>{title}:</strong>
                        <ul
                          style={{
                            margin: "4px 0 0",
                            paddingLeft: "18px",
                            color: "var(--c-ink-soft)",
                          }}
                        >
                          {arr.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}

                  {/* Direct Misconception Capture from AI */}
                  {asExtractedMisconceptions(activeAiResult.response.extractedMisconceptions)
                    .length > 0 && (
                    <div
                      style={{
                        borderTop: "1px solid var(--c-line)",
                        paddingTop: "10px",
                        display: "grid",
                        gap: "8px",
                      }}
                    >
                      <strong style={{ fontSize: "13px", color: "var(--c-reward-text)" }}>
                        Detected Misconceptions — Save to Ledger & Anki Deck:
                      </strong>
                      {asExtractedMisconceptions(
                        activeAiResult.response.extractedMisconceptions,
                      ).map((em, idx) => (
                        <div
                          key={`${em.thought}-${idx}`}
                          style={{
                            background: "var(--c-ground)",
                            padding: "10px 12px",
                            borderRadius: "10px",
                            fontSize: "12.5px",
                            display: "grid",
                            gap: "4px",
                          }}
                        >
                          <div>
                            <strong>Thought:</strong> {em.thought}
                          </div>
                          <div>
                            <strong>Reality:</strong> {em.reality}
                          </div>
                          <div>
                            <strong>Fix:</strong> {em.fix}
                          </div>
                          <div style={{ marginTop: "4px" }}>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                const modId =
                                  typeof activeAiResult.response.moduleId === "string" &&
                                  activeAiResult.response.moduleId
                                    ? activeAiResult.response.moduleId
                                    : "m1-cpp-internals";
                                const maybeTopic = allTopicsFlat.some(
                                  (t) => t.id === activeAiResult.targetId,
                                )
                                  ? activeAiResult.targetId
                                  : null;
                                void mutate(
                                  {
                                    action: "add_misconception",
                                    moduleId: modId,
                                    topicId: maybeTopic,
                                    thought: em.thought,
                                    reality: em.reality,
                                    fix: em.fix,
                                    source: "ai",
                                  },
                                  "Saved AI-detected misconception to ledger.",
                                );
                              }}
                            >
                              Save to Misconception Log
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <p style={{ fontSize: "13.5px", color: "var(--c-ink-muted)" }}>
                  Run a bullet audit, oral viva, lab blueprint, or C++20 review to see feedback
                  here.
                </p>
              )}

              {data.aiThreads.length > 1 && (
                <div>
                  <h3 style={{ fontSize: "13px", color: "var(--c-ink-muted)", margin: "0 0 8px" }}>
                    Recent Mentor Sessions
                  </h3>
                  <div style={{ display: "grid", gap: "6px" }}>
                    {data.aiThreads.slice(0, 8).map((th) => (
                      <button
                        key={th.id}
                        type="button"
                        onClick={() => setActiveAiResult(th)}
                        style={{
                          ...sunkStyle,
                          padding: "8px 12px",
                          textAlign: "left",
                          cursor: "pointer",
                          fontSize: "12.5px",
                          borderColor:
                            activeAiResult?.id === th.id ? "var(--c-info)" : "var(--c-line)",
                        }}
                      >
                        <strong>{th.promptSummary}</strong>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
