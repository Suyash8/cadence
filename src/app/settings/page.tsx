"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { apiFetch, setCsrfToken } from "../_components/api-client";
import { AppShell, type AuthMeResponse } from "../_components/AppShell";

export default function SettingsPage() {
  return <AppShell>{(me) => <SettingsForm me={me} />}</AppShell>;
}

function SettingsForm({ me }: { me: AuthMeResponse }) {
  const router = useRouter();
  const [targetLanguage, setTargetLanguage] = useState(me.profile.target_language);
  const [sprintDays, setSprintDays] = useState(me.profile.sprint_days);
  const [sprintDailyMinutes, setSprintDailyMinutes] = useState(me.profile.sprint_daily_minutes);
  const [maintenanceDailyMinutes, setMaintenanceDailyMinutes] = useState(
    me.profile.maintenance_daily_minutes,
  );
  const [timezone, setTimezone] = useState(me.profile.timezone);
  const [rolloverHour, setRolloverHour] = useState(me.profile.rollover_hour);
  const [leetcodeUsername, setLeetcodeUsername] = useState(me.profile.leetcode_username ?? "");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setTargetLanguage(me.profile.target_language);
    setSprintDays(me.profile.sprint_days);
    setSprintDailyMinutes(me.profile.sprint_daily_minutes);
    setMaintenanceDailyMinutes(me.profile.maintenance_daily_minutes);
    setTimezone(me.profile.timezone);
    setRolloverHour(me.profile.rollover_hour);
    setLeetcodeUsername(me.profile.leetcode_username ?? "");
  }, [me]);

  async function handleSave(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);

    const res = await apiFetch("/api/settings", {
      method: "PATCH",
      body: {
        target_language: targetLanguage,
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

  async function handleDeleteAccount(): Promise<void> {
    setBusy(true);
    const res = await apiFetch("/api/account", { method: "DELETE" });
    setBusy(false);
    if (res.ok) {
      setCsrfToken(null);
      router.replace("/login");
    }
  }

  return (
    <div className="space-y-5 max-w-2xl">
      <div>
        <h1 className="text-xl font-semibold m-0">Settings & Account</h1>
        <p className="text-xs mt-0.5 mb-0" style={{ color: "var(--text-muted)" }}>
          Configure language, launch sprint budget, timezone rollover, and data export.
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
              LeetCode Username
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
            <label htmlFor="set-tz" className="block mb-1 font-medium">
              IANA Timezone
            </label>
            <input
              id="set-tz"
              type="text"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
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
          onClick={handleDeleteAccount}
          className="px-3 py-1.5 rounded border cursor-pointer font-medium"
          style={{ borderColor: "var(--status-weak)", color: "var(--status-weak)" }}
        >
          Delete Account
        </button>
      </div>
    </div>
  );
}
