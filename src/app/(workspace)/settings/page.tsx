"use client";

import { CreditCard, Download, Monitor, Moon, Save, Sun, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";
import {
  applyThemePreference,
  readThemePreference,
  type ThemePreference,
} from "@/lib/theme/themeControl";
import { apiFetch, setCsrfToken } from "../../_components/api-client";
import { WorkspaceSkeleton } from "../../_components/Skeleton";
import { useToast } from "../../_components/ToastProvider";
import { useWorkspace, type AuthMeResponse } from "../../_components/WorkspaceContext";

type SettingsTab = "appearance" | "editor" | "fsrs" | "data";

interface SettingsGetPayload {
  profile: AuthMeResponse["profile"];
  availableTracks: Array<{ id: string; name: string }>;
  availableLoopProfiles: Array<{ id: string; name: string }>;
}

export default function SettingsPage() {
  const router = useRouter();
  const { me, authLoading, updateMeProfile, clearWorkspace } = useWorkspace();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<SettingsTab>("appearance");
  const [themePref, setThemePref] = useState<ThemePreference>("system");

  const [targetLanguage, setTargetLanguage] = useState<"python" | "cpp" | "java" | "go">("python");
  const [trackId, setTrackId] = useState("");
  const [loopProfileId, setLoopProfileId] = useState("");
  const [sprintDays, setSprintDays] = useState(15);
  const [sprintDailyMinutes, setSprintDailyMinutes] = useState(90);
  const [maintenanceDailyMinutes, setMaintenanceDailyMinutes] = useState(45);
  const [timezone, setTimezone] = useState("UTC");
  const [leetcodeUsername, setLeetcodeUsername] = useState("");
  const [explanationDepth, setExplanationDepth] = useState<"step_by_step" | "concise">(
    "step_by_step",
  );
  const [companyArchetype, setCompanyArchetype] = useState("FAANG / Big Tech");

  const [availableTracks, setAvailableTracks] = useState<Array<{ id: string; name: string }>>([]);
  const [availableLoopProfiles, setAvailableLoopProfiles] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [busy, setBusy] = useState(false);

  // Destructive gate: must type exact RESET + password
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmResetText, setConfirmResetText] = useState("");
  const [deletePassword, setDeletePassword] = useState("");

  useEffect(() => {
    setThemePref(readThemePreference());
    try {
      const d = window.localStorage.getItem("cadence-explanation-depth");
      if (d === "concise" || d === "step_by_step") setExplanationDepth(d);
      const c = window.localStorage.getItem("cadence-company-archetype");
      if (c) setCompanyArchetype(c);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!me) return;
    setTargetLanguage(me.profile.target_language);
    setTrackId(me.profile.track_id);
    setLoopProfileId(me.profile.loop_profile_id);
    setSprintDays(me.profile.sprint_days);
    setSprintDailyMinutes(me.profile.sprint_daily_minutes);
    setMaintenanceDailyMinutes(me.profile.maintenance_daily_minutes);
    setTimezone(me.profile.timezone);
    setLeetcodeUsername(me.profile.leetcode_username ?? "");
  }, [me]);

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await apiFetch<SettingsGetPayload>("/api/settings");
      if (!active || !res.ok || !res.data) return;
      setAvailableTracks(res.data.availableTracks);
      setAvailableLoopProfiles(res.data.availableLoopProfiles);
    })();
    return () => {
      active = false;
    };
  }, []);

  function handleSelectTheme(pref: ThemePreference) {
    setThemePref(pref);
    const resolved = applyThemePreference(pref);
    pushToast({
      title:
        pref === "system"
          ? `Appearance synced to system (${resolved})`
          : `Switched to ${resolved === "dark" ? "Dark" : "Light"} Mode (⌘⇧L)`,
      durationMs: 1800,
    });
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const companyCodes: Record<string, number> = {
      "FAANG / Big Tech": 0,
      "High-Growth Startup": 1,
      "Quant / Low-Latency": 2,
      "Systems / Infra": 3,
    };
    const patch = {
      target_language: targetLanguage,
      track_id: trackId,
      loop_profile_id: loopProfileId,
      sprint_days: Number(sprintDays),
      sprint_daily_minutes: Number(sprintDailyMinutes),
      maintenance_daily_minutes: Number(maintenanceDailyMinutes),
      timezone: timezone.trim() || "UTC",
      leetcode_username: leetcodeUsername.trim() ? leetcodeUsername.trim() : null,
      explanation_depth: explanationDepth,
      target_company_code: companyCodes[companyArchetype] ?? 0,
    };
    const res = await apiFetch("/api/settings", { method: "PATCH", body: patch });
    setBusy(false);
    if (!res.ok) {
      pushToast({
        title: "Could not save settings",
        description: res.error ?? undefined,
        tone: "error",
      });
      return;
    }
    updateMeProfile(patch);
    pushToast({ title: "Workspace preferences saved", tone: "success" });
  }

  async function handleExportSnapshot() {
    const res = await apiFetch<unknown>("/api/account/export");
    if (!res.ok || !res.data) {
      pushToast({ title: "Export failed", description: res.error ?? undefined, tone: "error" });
      return;
    }
    const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cadence-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({ title: "Exported full JSON snapshot", tone: "success" });
  }

  async function handleDeleteAccount() {
    if (confirmResetText !== "RESET") return;
    setBusy(true);
    const res = await apiFetch("/api/account", {
      method: "DELETE",
      body: { password: deletePassword },
    });
    setBusy(false);
    if (!res.ok) {
      pushToast({
        title: "Account deletion failed",
        description: res.error ?? undefined,
        tone: "error",
      });
      return;
    }
    setCsrfToken(null);
    clearWorkspace();
    router.replace("/");
  }

  if (authLoading || !me) {
    return <WorkspaceSkeleton label="Loading Settings..." />;
  }

  const TABS: Array<{ id: SettingsTab; label: string }> = [
    { id: "appearance", label: "Appearance" },
    { id: "editor", label: "Editor & Keybindings" },
    { id: "fsrs", label: "FSRS & Target Loop" },
    { id: "data", label: "Data Sovereignty" },
  ];

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <div className="type-micro text-[var(--brand-text)]">WORKSPACE CONFIGURATION</div>
        <h1 className="type-h1 m-0 text-[var(--text-ink)]">Settings</h1>
        <p className="m-0 text-[13.5px] text-[var(--text-secondary)]">
          Preferences persist immediately; your skill graph and FSRS history stay exportable as JSON
          anytime.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-[196px_1fr]">
        {/* Left Nav / Mobile Horizontal Strip */}
        <nav aria-label="Settings sections" className="flex gap-1 overflow-x-auto md:flex-col">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`h-9 shrink-0 rounded-[6px] px-3 text-left text-[13px] font-medium border-0 cursor-pointer transition-colors ${
                tab === t.id
                  ? "bg-[var(--bg-hover)] text-[var(--text-ink)] font-semibold"
                  : "bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)]"
              }`}
            >
              {t.label}
            </button>
          ))}
          <Link
            href="/bridge"
            className="flex h-9 shrink-0 items-center gap-2 rounded-[6px] px-3 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)] no-underline"
          >
            AI Bridge
          </Link>
            <Link href="/settings/billing"
            className="flex h-9 shrink-0 items-center gap-2 rounded-[6px] px-3 text-[13px] font-medium text-[var(--brand-text)] hover:bg-[var(--brand-soft)] no-underline"
          >
            <CreditCard size={14} />
            Plan &amp; Billing
          </Link>
        </nav>

        {/* Right Form Column */}
        <div className="max-w-2xl space-y-6">
          {tab === "appearance" && (
            <section className="cadence-card p-6 space-y-4">
              <div>
                <h2 className="type-h3 m-0 text-[var(--text-ink)]">Theme &amp; Contrast</h2>
                <p className="mt-1 mb-0 text-[13px] text-[var(--text-secondary)]">
                  Both Light Mode and Dark Mode enforce WCAG 2.1 AA contrast across every token.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "light", label: "Light", icon: Sun },
                    { id: "dark", label: "Dark", icon: Moon },
                    { id: "system", label: "System", icon: Monitor },
                  ] as const
                ).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={themePref === id}
                    onClick={() => handleSelectTheme(id)}
                    className={`flex h-11 items-center justify-center gap-2 rounded-[6px] border text-[13px] font-medium cursor-pointer transition-colors ${
                      themePref === id
                        ? "border-[var(--brand-fill)] bg-[var(--brand-soft)] text-[var(--brand-text)]"
                        : "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-ink)] hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    <Icon size={15} />
                    {label}
                  </button>
                ))}
              </div>
            </section>
          )}

          {(tab === "editor" || tab === "fsrs") && (
            <form onSubmit={(e) => void handleSaveSettings(e)} className="cadence-card p-6 space-y-4">
              <h2 className="type-h3 m-0 text-[var(--text-ink)]">
                {tab === "editor" ? "Editor & Platform Sync" : "FSRS & Target Loop"}
              </h2>

              {tab === "editor" ? (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="set-lang"
                      className="block text-[13px] font-medium text-[var(--text-ink)]"
                    >
                      Default coding language
                    </label>
                    <select
                      id="set-lang"
                      value={targetLanguage}
                      onChange={(e) =>
                        setTargetLanguage(e.target.value as "python" | "cpp" | "java" | "go")
                      }
                      className="cadence-input"
                    >
                      <option value="python">Python 3</option>
                      <option value="cpp">C++</option>
                      <option value="java">Java</option>
                      <option value="go">Go</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <Input
                      label="LeetCode username"
                      optionalTag="Self-reported sync"
                      placeholder="your-handle"
                      value={leetcodeUsername}
                      onChange={(e) => setLeetcodeUsername(e.target.value)}
                    />
                    <p className="m-0 text-[11.5px] text-[var(--text-muted)]">
                      Synced solves are recorded as self-reported (T4) evidence and are excluded
                      from Verified Skill Transcripts.
                    </p>
                  </div>

                  <div className="space-y-1.5 border-t border-[var(--border-hairline)] pt-4">
                    <div className="text-[13px] font-medium text-[var(--text-ink)]">
                      Explanation Depth (Lessons &amp; AI Bridge)
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          { id: "step_by_step", label: "Step-by-step guided" },
                          { id: "concise", label: "Concise" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={explanationDepth === opt.id}
                          onClick={() => {
                            setExplanationDepth(opt.id);
                            try {
                              window.localStorage.setItem("cadence-explanation-depth", opt.id);
                            } catch {
                              // ignore
                            }
                          }}
                          className="cadence-pill"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="set-archetype"
                      className="block text-[13px] font-medium text-[var(--text-ink)]"
                    >
                      Target Company Archetype
                    </label>
                    <select
                      id="set-archetype"
                      value={companyArchetype}
                      onChange={(e) => {
                        setCompanyArchetype(e.target.value);
                        try {
                          window.localStorage.setItem("cadence-company-archetype", e.target.value);
                        } catch {
                          // ignore
                        }
                      }}
                      className="cadence-input"
                    >
                      <option value="FAANG / Big Tech">FAANG / Big Tech</option>
                      <option value="High-Growth Startup">High-Growth Startup</option>
                      <option value="Quant / Low-Latency">Quant / Low-Latency</option>
                      <option value="Systems / Infra">Systems / Infra</option>
                    </select>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {availableTracks.length > 0 && (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="set-track"
                        className="block text-[13px] font-medium text-[var(--text-ink)]"
                      >
                        Curriculum track
                      </label>
                      <select
                        id="set-track"
                        value={trackId}
                        onChange={(e) => setTrackId(e.target.value)}
                        className="cadence-input"
                      >
                        {availableTracks.map((tr) => (
                          <option key={tr.id} value={tr.id}>
                            {tr.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {availableLoopProfiles.length > 0 && (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="set-loop"
                        className="block text-[13px] font-medium text-[var(--text-ink)]"
                      >
                        Target interview loop
                      </label>
                      <select
                        id="set-loop"
                        value={loopProfileId}
                        onChange={(e) => setLoopProfileId(e.target.value)}
                        className="cadence-input"
                      >
                        {availableLoopProfiles.map((lp) => (
                          <option key={lp.id} value={lp.id}>
                            {lp.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Input
                      type="number"
                      min={7}
                      max={90}
                      label="Sprint days"
                      value={sprintDays}
                      onChange={(e) => setSprintDays(Number(e.target.value))}
                    />
                    <Input
                      type="number"
                      min={15}
                      max={240}
                      label="Sprint min/day"
                      value={sprintDailyMinutes}
                      onChange={(e) => setSprintDailyMinutes(Number(e.target.value))}
                    />
                    <Input
                      type="number"
                      min={15}
                      max={180}
                      label="Maintenance min"
                      value={maintenanceDailyMinutes}
                      onChange={(e) => setMaintenanceDailyMinutes(Number(e.target.value))}
                    />
                  </div>

                  <Input
                    label="Timezone"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                  />
                </div>
              )}

              <div className="flex justify-end border-t border-[var(--border-hairline)] pt-4">
                <Button type="submit" variant="primary" loading={busy}>
                  <Save size={14} />
                  Save changes
                </Button>
              </div>
            </form>
          )}

          {tab === "data" && (
            <div className="space-y-4">
              <section className="cadence-card p-6 space-y-3">
                <h2 className="type-h3 m-0 text-[var(--text-ink)]">Export Full JSON Snapshot</h2>
                <p className="m-0 text-[13px] text-[var(--text-secondary)]">
                  Download a deterministic timestamped backup of all 120 skill records, FSRS
                  intervals, and attempt history.
                </p>
                <div>
                  <Button variant="secondary" onClick={() => void handleExportSnapshot()}>
                    <Download size={14} />
                    Export Full JSON Snapshot
                  </Button>
                </div>
              </section>

              <section className="rounded-[8px] border border-[var(--status-weak)] bg-[var(--status-weak-soft)] p-6 space-y-3">
                <h2 className="type-h3 m-0 text-[var(--status-weak)]">Danger Zone</h2>
                <p className="m-0 text-[13px] text-[var(--text-secondary)]">
                  Delete account and all 120 skill records permanently. Export your JSON snapshot
                  first — there is no undo.
                </p>
                <div>
                  <Button variant="destructive" onClick={() => setDeleteOpen(true)}>
                    <Trash2 size={14} />
                    Delete account &amp; progress
                  </Button>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>

      {/* Type-RESET Destructive Confirmation Modal */}
      <Modal
        open={deleteOpen}
        onClose={() => {
          setDeleteOpen(false);
          setConfirmResetText("");
          setDeletePassword("");
        }}
        title="Delete account and 120 skill records?"
        description={WORKSPACE_COPY["confirm.deleteAccount"]}
        dismissOnBackdrop={false}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={confirmResetText !== "RESET" || !deletePassword}
              loading={busy}
              onClick={() => void handleDeleteAccount()}
            >
              Delete account
            </Button>
          </>
        }
      >
        <div className="space-y-3 pt-2">
          <Input
            label='Type "RESET" to confirm'
            placeholder="RESET"
            value={confirmResetText}
            onChange={(e) => setConfirmResetText(e.target.value)}
          />
          <Input
            type="password"
            label="Account password"
            value={deletePassword}
            onChange={(e) => setDeletePassword(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}
