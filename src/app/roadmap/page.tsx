"use client";

import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../_components/api-client";
import { AppShell } from "../_components/AppShell";

interface PlanItemDto {
  item_id: string;
  subskills: string[];
  block: string;
  badge: "CORE" | "REMEDIAL" | "VERIFY-PROBE" | "FAST-TRACK" | "CARRIED-OVER" | "FSRS-DUE";
  expected_minutes: number;
  difficulty_elo: number;
  completed: boolean;
}

interface PlanDayDto {
  local_date: string;
  day_number: number;
  phase: "sprint" | "maintenance";
  planned_minutes: number;
  completed_minutes: number;
  throttle_percent: number;
  is_recovery_day: boolean;
  closed: boolean;
  slipped: boolean;
  items: PlanItemDto[];
}

export default function RoadmapPage() {
  const [plans, setPlans] = useState<PlanDayDto[]>([]);
  const [carryOver, setCarryOver] = useState<PlanItemDto[]>([]);
  const [titleMap, setTitleMap] = useState<Map<string, string>>(new Map());
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      const [planRes, catRes] = await Promise.all([
        apiFetch<{ plans: PlanDayDto[]; carryOver: PlanItemDto[] }>("/api/plan/today"),
        apiFetch<{ items: Array<{ id: string; title: string }> }>("/api/catalog"),
      ]);
      if (!active) return;
      if (planRes.ok && planRes.data) {
        setPlans(planRes.data.plans);
        setCarryOver(planRes.data.carryOver);
      }
      if (catRes.ok && catRes.data) {
        setTitleMap(new Map(catRes.data.items.map((i) => [i.id, i.title])));
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  const filteredPlans = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return plans;
    return plans
      .map((day) => ({
        ...day,
        items: day.items.filter((it) => {
          const title = (titleMap.get(it.item_id) ?? "").toLowerCase();
          return (
            it.item_id.toLowerCase().includes(q) ||
            title.includes(q) ||
            it.badge.toLowerCase().includes(q) ||
            it.subskills.some((s) => s.toLowerCase().includes(q))
          );
        }),
      }))
      .filter((day) => day.items.length > 0);
  }, [plans, search, titleMap]);

  return (
    <AppShell>
      {(me) => (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold m-0">Roadmap</h1>
              <p
                className="text-xs font-mono-tabular mt-0.5 mb-0"
                style={{ color: "var(--text-muted)" }}
              >
                Launch Sprint Days 1–{me.profile.sprint_days} ({me.profile.sprint_daily_minutes}
                m/day) → Maintenance ({me.profile.maintenance_daily_minutes}m/day)
              </p>
            </div>

            <div className="w-full sm:w-64">
              <label htmlFor="roadmap-search" className="sr-only">
                Filter roadmap items
              </label>
              <input
                id="roadmap-search"
                data-cadence-search="true"
                type="search"
                placeholder="Filter by skill, title, badge (/)"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full px-3 py-1.5 text-xs rounded border"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-ink)",
                }}
              />
            </div>
          </div>

          {carryOver.length > 0 && (
            <div className="cadence-card p-3 space-y-1.5">
              <h2 className="text-xs font-semibold uppercase tracking-wide m-0">
                Carried-Over Queue ({carryOver.length})
              </h2>
              <div className="flex flex-wrap gap-2 text-xs font-mono-tabular">
                {carryOver.map((c) => (
                  <span
                    key={c.item_id}
                    className="px-2 py-0.5 rounded border"
                    style={{ borderColor: "var(--border-subtle)" }}
                  >
                    CARRIED-OVER · {titleMap.get(c.item_id) ?? c.item_id}
                  </span>
                ))}
              </div>
            </div>
          )}

          {loading ? (
            <div className="cadence-card p-4 text-sm" style={{ color: "var(--text-muted)" }}>
              Loading roadmap...
            </div>
          ) : filteredPlans.length === 0 ? (
            <div className="cadence-card p-4 text-sm" style={{ color: "var(--text-muted)" }}>
              No roadmap days match the current filter.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredPlans.map((day) => (
                <section key={day.local_date} className="cadence-card p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold font-mono-tabular m-0">
                        Day {day.day_number} · {day.local_date}
                      </h2>
                      <span
                        className="text-xs px-2 py-0.5 rounded border font-mono-tabular uppercase"
                        style={{ borderColor: "var(--border-subtle)" }}
                      >
                        {day.phase}
                      </span>
                      {day.is_recovery_day && (
                        <span
                          className="text-xs px-2 py-0.5 rounded border font-mono-tabular"
                          style={{
                            borderColor: "var(--status-provisional)",
                            color: "var(--status-provisional)",
                          }}
                        >
                          RECOVERY DAY
                        </span>
                      )}
                      {day.throttle_percent > 0 && (
                        <span
                          className="text-xs font-mono-tabular"
                          style={{ color: "var(--status-provisional)" }}
                        >
                          THROTTLE -{day.throttle_percent}%
                        </span>
                      )}
                    </div>
                    <div
                      className="text-xs font-mono-tabular"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {day.completed_minutes}/{day.planned_minutes}m ·{" "}
                      {day.closed
                        ? day.slipped
                          ? "CLOSED (SLIPPED)"
                          : "CLOSED (ON TRACK)"
                        : "OPEN"}
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <caption className="sr-only">Scheduled items for {day.local_date}</caption>
                      <thead>
                        <tr
                          className="border-b"
                          style={{
                            borderColor: "var(--border-subtle)",
                            color: "var(--text-muted)",
                          }}
                        >
                          <th scope="col" className="py-1.5 pr-3">
                            Badge
                          </th>
                          <th scope="col" className="py-1.5 pr-3">
                            Item
                          </th>
                          <th scope="col" className="py-1.5 pr-3">
                            Sub-Skills
                          </th>
                          <th scope="col" className="py-1.5 pr-3">
                            Elo
                          </th>
                          <th scope="col" className="py-1.5 pr-3">
                            Par
                          </th>
                          <th scope="col" className="py-1.5">
                            Status
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {day.items.map((it) => (
                          <tr
                            key={it.item_id}
                            className="border-b"
                            style={{ borderColor: "var(--border-subtle)" }}
                          >
                            <td className="py-1.5 pr-3 font-mono-tabular">
                              <span
                                className="px-1.5 py-0.5 rounded border"
                                style={{ borderColor: "var(--border-subtle)" }}
                              >
                                {it.badge}
                              </span>
                            </td>
                            <td className="py-1.5 pr-3 font-medium">
                              {titleMap.get(it.item_id) ?? it.item_id}
                            </td>
                            <td
                              className="py-1.5 pr-3 font-mono-tabular"
                              style={{ color: "var(--text-muted)" }}
                            >
                              {it.subskills.join(", ")}
                            </td>
                            <td className="py-1.5 pr-3 font-mono-tabular">{it.difficulty_elo}</td>
                            <td className="py-1.5 pr-3 font-mono-tabular">
                              {it.expected_minutes}m
                            </td>
                            <td
                              className="py-1.5 font-mono-tabular"
                              style={{
                                color: it.completed
                                  ? "var(--status-confirmed)"
                                  : "var(--text-muted)",
                              }}
                            >
                              {it.completed ? "DONE" : "PENDING"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}
