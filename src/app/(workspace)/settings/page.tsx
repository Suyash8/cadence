"use client";

import { Download, Globe, LogOut, Save, ShieldAlert, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { apiFetch, setCsrfToken } from "../../_components/api-client";
import { ConfirmDialog } from "../../_components/ConfirmDialog";
import { WorkspaceSkeleton } from "../../_components/Skeleton";
import { useToast } from "../../_components/ToastProvider";
import { formatTargetLanguage } from "../../_components/ui-labels";
import { useWorkspace, type AuthMeResponse } from "../../_components/WorkspaceContext";

interface SettingsGetPayload {
  profile: AuthMeResponse["profile"];
  availableTracks: Array<{ id: string; name: string }>;
  availableLoopProfiles: Array<{ id: string; name: string }>;
}

const LANGUAGES = ["python", "cpp", "java", "go"] as const;

export default function SettingsPage() {
  const router = useRouter();
  const { me, authLoading, updateMeProfile, clearWorkspace, developerMode, setDeveloperMode } =
    useWorkspace();
  const { pushToast } = useToast();

  const [targetLanguage, setTargetLanguage] = useState<"python" | "cpp" | "java" | "go">("python");
  const [trackId, setTrackId] = useState("");
  const [loopProfileId, setLoopProfileId] = useState("");
  const [sprintDays, setSprintDays] = useState(15);
  const [sprintDailyMinutes, setSprintDailyMinutes] = useState(90);
  const [maintenanceDailyMinutes, setMaintenanceDailyMinutes] = useState(45);
  const [timezone, setTimezone] = useState("UTC");
  const [rolloverHour, setRolloverHour] = useState(4);
  const [leetcodeUsername, setLeetcodeUsername] = useState("");

  const [availableTracks, setAvailableTracks] = useState<Array<{ id: string; name: string }>>([]);
  const [availableLoopProfiles, setAvailableLoopProfiles] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [busy, setBusy] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");

  useEffect(() => {
    if (!me) return;
    setTargetLanguage(me.profile.target_language);
    setTrackId(me.profile.track_id);
    setLoopProfileId(me.profile.loop_profile_id);
    setSprintDays(me.profile.sprint_days);
    setSprintDailyMinutes(me.profile.sprint_daily_minutes);
    setMaintenanceDailyMinutes(me.profile.maintenance_daily_minutes);
    setTimezone(me.profile.timezone);
    setRolloverHour(me.profile.rollover_hour);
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

  async function handleSave(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setBusy(true);
    const patch = {
      target_language: targetLanguage,
      track_id: trackId,
      loop_profile_id: loopProfileId,
      sprint_days: Number(sprintDays),
      sprint_daily_minutes: Number(sprintDailyMinutes),
      maintenance_daily_minutes: Number(maintenanceDailyMinutes),
      timezone: timezone.trim(),
      rollover_hour: Number(rolloverHour),
      leetcode_username: leetcodeUsername.trim() ? leetcodeUsername.trim() : null,
    };
    const res = await apiFetch("/api/settings", { method: "PATCH", body: patch });
    setBusy(false);

    if (!res.ok) {
      pushToast({
        title: "Could not save settings",
        description: res.error ?? "Check your values and try again.",
        tone: "error",
      });
      return;
    }
    updateMeProfile(patch);
    pushToast({ title: "Preferences saved", tone: "success" });
  }

  function handleUseBrowserTimezone(): void {
    try {
      const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (resolved) setTimezone(resolved);
    } catch {
      // Leave editable
    }
  }

  async function handleLogout(revokeAll: boolean): Promise<void> {
    setBusy(true);
    const res = await apiFetch("/api/auth/logout", {
      method: "POST",
      body: { revokeAll },
    });
    setBusy(false);
    if (!res.ok) {
      pushToast({ title: res.error ?? "Sign-out failed", tone: "error" });
      return;
    }
    setCsrfToken(null);
    clearWorkspace();
    router.replace("/login");
  }

  async function handleConfirmDelete(): Promise<void> {
    if (!deletePassword) {
      pushToast({ title: "Enter your password to confirm deletion", tone: "error" });
      return;
    }
    setBusy(true);
    const res = await apiFetch("/api/account", {
      method: "DELETE",
      body: { password: deletePassword },
    });
    setBusy(false);
    if (!res.ok) {
      pushToast({ title: res.error ?? "Could not delete account", tone: "error" });
      return;
    }
    setDeleteDialogOpen(false);
    setDeletePassword("");
    setCsrfToken(null);
    clearWorkspace();
    router.replace("/login");
  }

  if (authLoading || !me) {
    return <WorkspaceSkeleton />;
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight m-0">Settings</h1>
        <p className="text-sm m-0" style={{ color: "var(--text-muted)" }}>
          Tune your coding language, daily schedule, timezone, and connected accounts.
        </p>
      </div>

      <form onSubmit={(e) => void handleSave(e)} className="cadence-card p-6 space-y-5">
        <div className="space-y-2">
          <span
            className="text-xs font-semibold uppercase tracking-wider"
            style={{ color: "var(--text-muted)" }}
          >
            Primary Interview Language
          </span>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Target language">
            {LANGUAGES.map((lang) => (
              <button
                key={lang}
                type="button"
                aria-pressed={targetLanguage === lang}
                onClick={() => setTargetLanguage(lang)}
                className="cadence-pill flex-1 min-w-24 py-2"
              >
                {formatTargetLanguage(lang)}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="set-track" className="block text-xs font-medium">
              Role Track
            </label>
            <select
              id="set-track"
              value={trackId}
              onChange={(e) => setTrackId(e.target.value)}
              className="cadence-input"
            >
              {(availableTracks.length > 0
                ? availableTracks
                : [{ id: trackId, name: trackId }]
              ).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="set-loop" className="block text-xs font-medium">
              Target Interview Loop
            </label>
            <select
              id="set-loop"
              value={loopProfileId}
              onChange={(e) => setLoopProfileId(e.target.value)}
              className="cadence-input"
            >
              {(availableLoopProfiles.length > 0
                ? availableLoopProfiles
                : [{ id: loopProfileId, name: loopProfileId }]
              ).map((lp) => (
                <option key={lp.id} value={lp.id}>
                  {lp.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="set-days" className="block text-xs font-medium">
              Sprint length (days)
            </label>
            <input
              id="set-days"
              type="number"
              min={7}
              max={30}
              value={sprintDays}
              onChange={(e) => setSprintDays(Number(e.target.value))}
              className="cadence-input font-mono-tabular"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="set-sprint-min" className="block text-xs font-medium">
              Sprint daily (min)
            </label>
            <input
              id="set-sprint-min"
              type="number"
              min={30}
              max={480}
              value={sprintDailyMinutes}
              onChange={(e) => setSprintDailyMinutes(Number(e.target.value))}
              className="cadence-input font-mono-tabular"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="set-maint-min" className="block text-xs font-medium">
              Maintenance (min)
            </label>
            <input
              id="set-maint-min"
              type="number"
              min={15}
              max={360}
              value={maintenanceDailyMinutes}
              onChange={(e) => setMaintenanceDailyMinutes(Number(e.target.value))}
              className="cadence-input font-mono-tabular"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1.5 sm:col-span-2">
            <label htmlFor="set-tz" className="block text-xs font-medium">
              Timezone
            </label>
            <div className="flex gap-2">
              <input
                id="set-tz"
                type="text"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="cadence-input"
              />
              <button
                type="button"
                onClick={handleUseBrowserTimezone}
                className="cadence-btn-secondary px-3 py-2 text-xs inline-flex items-center gap-1 shrink-0"
              >
                <Globe size={13} />
                Detect
              </button>
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="set-roll" className="block text-xs font-medium">
              Day starts at (hr)
            </label>
            <input
              id="set-roll"
              type="number"
              min={0}
              max={23}
              value={rolloverHour}
              onChange={(e) => setRolloverHour(Number(e.target.value))}
              className="cadence-input font-mono-tabular"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="set-lc" className="block text-xs font-medium">
            LeetCode Username (optional — enables automatic solve detection)
          </label>
          <input
            id="set-lc"
            type="text"
            value={leetcodeUsername}
            onChange={(e) => setLeetcodeUsername(e.target.value)}
            placeholder="e.g. your_handle"
            className="cadence-input"
          />
        </div>

        <div className="pt-1">
          <button
            type="submit"
            disabled={busy}
            className="cadence-btn-primary px-5 py-2 text-sm inline-flex items-center gap-1.5"
          >
            <Save size={15} strokeWidth={1.75} />
            {busy ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </form>

      {/* Developer Mode */}
      <section className="border-t border-hairline pt-6 flex items-center justify-between gap-4">
        <div className="space-y-0.5">
          <h2 className="text-sm font-semibold m-0">Developer Mode</h2>
          <p className="text-xs text-muted m-0">
            Show internal item IDs, uncertainty values, and the engine decision log across views.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={developerMode}
          onClick={() => {
            const next = !developerMode;
            setDeveloperMode(next);
            pushToast({
              title: next ? "Developer mode enabled" : "Developer mode hidden",
              tone: "info",
            });
          }}
          className="cadence-pill text-xs px-3 py-1.5 shrink-0"
        >
          {developerMode ? "On" : "Off"}
        </button>
      </section>

      {/* Account & Data */}
      <section className="cadence-card p-6 space-y-4">
        <h2 className="text-base font-semibold m-0">Account & Privacy</h2>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/account/export"
            download
            className="cadence-btn-secondary px-3.5 py-2 text-xs no-underline inline-flex items-center gap-1.5"
          >
            <Download size={14} strokeWidth={1.75} />
            Export My Data (JSON)
          </a>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleLogout(false)}
            className="cadence-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <LogOut size={14} strokeWidth={1.75} />
            Sign Out
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleLogout(true)}
            className="cadence-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <ShieldAlert size={14} strokeWidth={1.75} />
            Sign Out Everywhere
          </button>
        </div>

        <div
          className="pt-3 border-t flex flex-wrap items-center justify-between gap-3"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="text-xs" style={{ color: "var(--text-muted)" }}>
            Permanently delete your account, progress history, and custom content.
          </div>
          <button
            type="button"
            onClick={() => setDeleteDialogOpen(true)}
            className="cadence-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
            style={{ borderColor: "var(--status-weak)", color: "var(--status-weak)" }}
          >
            <Trash2 size={14} strokeWidth={1.75} />
            Delete Account
          </button>
        </div>
      </section>

      <ConfirmDialog
        open={deleteDialogOpen}
        title="Delete your Cadence account?"
        description="This permanently erases your skill model, practice history, sessions, and custom imported content. Enter your password to confirm."
        confirmLabel="Delete Account"
        destructive
        busy={busy}
        confirmDisabled={!deletePassword}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          setDeleteDialogOpen(false);
          setDeletePassword("");
        }}
      >
        <div className="space-y-1.5">
          <label htmlFor="delete-confirm-password" className="block text-xs font-medium">
            Confirm password
          </label>
          <input
            id="delete-confirm-password"
            type="password"
            autoComplete="current-password"
            value={deletePassword}
            onChange={(e) => setDeletePassword(e.target.value)}
            placeholder="Enter your password"
            className="cadence-input"
          />
        </div>
      </ConfirmDialog>
    </div>
  );
}
