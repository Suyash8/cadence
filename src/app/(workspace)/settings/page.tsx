"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { apiFetch, setCsrfToken } from "../../_components/api-client";
import { AppShell, type AuthMeResponse } from "../../_components/AppShell";
import { ConfirmDialog } from "../../_components/ConfirmDialog";

interface SettingsGetPayload {
  profile: AuthMeResponse["profile"];
  availableTracks: Array<{ id: string; name: string }>;
  availableLoopProfiles: Array<{ id: string; name: string }>;
}

export default function SettingsPage() {
  return <AppShell>{(me) => <SettingsForm me={me} />}</AppShell>;
}

function SettingsForm({ me }: { me: AuthMeResponse }) {
  const router = useRouter();
  const [targetLanguage, setTargetLanguage] = useState(me.profile.target_language);
  const [trackId, setTrackId] = useState(me.profile.track_id);
  const [loopProfileId, setLoopProfileId] = useState(me.profile.loop_profile_id);
  const [sprintDays, setSprintDays] = useState(me.profile.sprint_days);
  const [sprintDailyMinutes, setSprintDailyMinutes] = useState(me.profile.sprint_daily_minutes);
  const [maintenanceDailyMinutes, setMaintenanceDailyMinutes] = useState(
    me.profile.maintenance_daily_minutes,
  );
  const [timezone, setTimezone] = useState(me.profile.timezone);
  const [rolloverHour, setRolloverHour] = useState(me.profile.rollover_hour);
  const [leetcodeUsername, setLeetcodeUsername] = useState(me.profile.leetcode_username ?? "");

  const [availableTracks, setAvailableTracks] = useState<Array<{ id: string; name: string }>>([
    { id: me.profile.track_id, name: me.profile.track_id },
  ]);
  const [availableLoopProfiles, setAvailableLoopProfiles] = useState<
    Array<{ id: string; name: string }>
  >([{ id: me.profile.loop_profile_id, name: me.profile.loop_profile_id }]);

  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  useEffect(() => {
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
    setError(null);
    setMessage(null);

    const res = await apiFetch("/api/settings", {
      method: "PATCH",
      body: {
        target_language: targetLanguage,
        track_id: trackId,
        loop_profile_id: loopProfileId,
        sprint_days: Number(sprintDays),
        sprint_daily_minutes: Number(sprintDailyMinutes),
        maintenance_daily_minutes: Number(maintenanceDailyMinutes),
        timezone: timezone.trim(),
        rollover_hour: Number(rolloverHour),
        leetcode_username: leetcodeUsername.trim() ? leetcodeUsername.trim() : null,
      },
    });
    setBusy(false);

    if (!res.ok) {
      setError(res.error ?? "Failed to update settings.");
      return;
    }
    setMessage("Settings saved.");
  }

  function handleUseBrowserTimezone(): void {
    try {
      const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (resolved) setTimezone(resolved);
    } catch {
      // Fallback leaves field editable
    }
  }

  async function handleLogout(revokeAll: boolean): Promise<void> {
    setBusy(true);
    setError(null);
    const res = await apiFetch("/api/auth/logout", {
      method: "POST",
      body: { revokeAll },
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error ?? "Sign-out request failed.");
      return;
    }
    setCsrfToken(null);
    router.replace("/login");
  }

  async function handleConfirmDeleteAccount(): Promise<void> {
    setBusy(true);
    setError(null);
    const res = await apiFetch("/api/account", { method: "DELETE" });
    setBusy(false);
    if (res.ok) {
      setDeleteDialogOpen(false);
      setCsrfToken(null);
      router.replace("/login");
    } else {
      setDeleteDialogOpen(false);
      setError(res.error ?? "Failed to delete account.");
    }
  }

  return (
    <div className="space-y-5 max-w-2xl">
      <div>
        <h1 className="text-xl font-semibold m-0">Settings & Account</h1>
        <p className="text-xs mt-0.5 mb-0" style={{ color: "var(--text-muted)" }}>
          Configure target language, role track, loop profile, sprint budget, timezone rollover,
          sessions, and account data export.
        </p>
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
      {message && (
        <div
          role="status"
          aria-live="polite"
          className="cadence-card p-3 text-xs"
          style={{ color: "var(--status-confirmed)" }}
        >
          {message}
        </div>
      )}

      <form onSubmit={handleSave} className="cadence-card p-4 space-y-3 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="set-lang" className="block mb-1 font-medium">
              Target Language
            </label>
            <select
              id="set-lang"
              value={targetLanguage}
              onChange={(e) =>
                setTargetLanguage(e.target.value as "python" | "cpp" | "java" | "go")
              }
              className="w-full px-2.5 py-1.5 rounded border"
              style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
            >
              <option value="python">Python</option>
              <option value="cpp">C++</option>
              <option value="java">Java</option>
              <option value="go">Go</option>
            </select>
          </div>

          <div>
            <label htmlFor="set-lc" className="block mb-1 font-medium">
              LeetCode Username (optional)
            </label>
            <input
              id="set-lc"
              type="text"
              value={leetcodeUsername}
              onChange={(e) => setLeetcodeUsername(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded border"
              style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
            />
          </div>

          <div>
            <label htmlFor="set-track" className="block mb-1 font-medium">
              Role Track
            </label>
            <select
              id="set-track"
              value={trackId}
              onChange={(e) => setTrackId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded border"
              style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
            >
              {availableTracks.map((tr) => (
                <option key={tr.id} value={tr.id}>
                  {tr.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="set-loop" className="block mb-1 font-medium">
              Default Loop Simulation Profile
            </label>
            <select
              id="set-loop"
              value={loopProfileId}
              onChange={(e) => setLoopProfileId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded border"
              style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
            >
              {availableLoopProfiles.map((lp) => (
                <option key={lp.id} value={lp.id}>
                  {lp.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="set-sprint-days" className="block mb-1 font-medium">
              Launch Sprint Days (7–30)
            </label>
            <input
              id="set-sprint-days"
              type="number"
              min={7}
              max={30}
              value={sprintDays}
              onChange={(e) => setSprintDays(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 rounded border font-mono-tabular"
              style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
            />
          </div>

          <div>
            <label htmlFor="set-sprint-min" className="block mb-1 font-medium">
              Sprint Daily Minutes
            </label>
            <input
              id="set-sprint-min"
              type="number"
              min={30}
              max={480}
              value={sprintDailyMinutes}
              onChange={(e) => setSprintDailyMinutes(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 rounded border font-mono-tabular"
              style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
            />
          </div>

          <div>
            <label htmlFor="set-maint-min" className="block mb-1 font-medium">
              Maintenance Daily Minutes
            </label>
            <input
              id="set-maint-min"
              type="number"
              min={15}
              max={360}
              value={maintenanceDailyMinutes}
              onChange={(e) => setMaintenanceDailyMinutes(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 rounded border font-mono-tabular"
              style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
            />
          </div>

          <div>
            <label htmlFor="set-rollover" className="block mb-1 font-medium">
              Day Rollover Hour (0–23)
            </label>
            <input
              id="set-rollover"
              type="number"
              min={0}
              max={23}
              value={rolloverHour}
              onChange={(e) => setRolloverHour(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 rounded border font-mono-tabular"
              style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="set-tz" className="block mb-1 font-medium">
              IANA Timezone
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="set-tz"
                type="text"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="flex-1 min-w-48 px-2.5 py-1.5 rounded border font-mono-tabular"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-subtle)",
                }}
              />
              <button
                type="button"
                onClick={handleUseBrowserTimezone}
                className="px-3 py-1.5 rounded border cursor-pointer"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-ink)",
                }}
              >
                Use Browser Timezone
              </button>
            </div>
          </div>
        </div>

        <button
          type="submit"
          disabled={busy}
          className="px-4 py-1.5 text-xs font-semibold rounded cursor-pointer"
          style={{ backgroundColor: "var(--brand-fill)", color: "var(--brand-fill-ink)" }}
        >
          {busy ? "Saving..." : "Save Settings"}
        </button>
      </form>

      {/* Diagnostic & Sessions */}
      <div className="cadence-card p-4 space-y-3 text-xs">
        <h2 className="text-sm font-semibold m-0">Diagnostic & Sessions</h2>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-medium">Diagnostic Retest</div>
            <div style={{ color: "var(--text-muted)" }}>
              14-day retest cooldown applies after synthesis; retests draw unseen IRT items first.
            </div>
          </div>
          <Link
            href="/onboarding"
            className="px-3 py-1.5 rounded border no-underline font-medium"
            style={{ borderColor: "var(--border-subtle)", color: "var(--accent-text)" }}
          >
            Open Onboarding / Retest
          </Link>
        </div>

        <div
          className="pt-3 border-t flex flex-wrap items-center gap-2"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleLogout(false)}
            className="px-3 py-1.5 rounded border cursor-pointer font-medium"
            style={{ borderColor: "var(--border-subtle)", color: "var(--text-ink)" }}
          >
            Sign Out This Device
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleLogout(true)}
            className="px-3 py-1.5 rounded border cursor-pointer font-medium"
            style={{ borderColor: "var(--status-provisional)", color: "var(--status-provisional)" }}
          >
            Log Out Everywhere (Revoke All Sessions)
          </button>
        </div>
      </div>

      {/* Data Export & Account Deletion */}
      <div className="cadence-card p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <a
          href="/api/account/export"
          download="cadence-export.json"
          className="px-3 py-1.5 rounded border no-underline font-medium"
          style={{ borderColor: "var(--border-subtle)", color: "var(--text-ink)" }}
        >
          Export Full Account JSON
        </a>
        <button
          type="button"
          disabled={busy}
          onClick={() => setDeleteDialogOpen(true)}
          className="px-3 py-1.5 rounded border cursor-pointer font-medium"
          style={{ borderColor: "var(--status-weak)", color: "var(--status-weak)" }}
        >
          Delete Account
        </button>
      </div>

      <ConfirmDialog
        open={deleteDialogOpen}
        title="Delete your Cadence account?"
        description={`This permanently deletes all telemetry events, skill states, sessions, and user-imported content for ${me.email}. Export your JSON first if you want a backup.`}
        confirmLabel="Permanently Delete Account"
        cancelLabel="Keep Account"
        destructive
        busy={busy}
        onConfirm={() => void handleConfirmDeleteAccount()}
        onCancel={() => setDeleteDialogOpen(false)}
      />
    </div>
  );
}
