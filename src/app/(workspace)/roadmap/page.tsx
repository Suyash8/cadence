"use client";

import { CheckCircle2, ChevronRight, Circle, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { WorkspaceSkeleton } from "../../_components/Skeleton";
import { formatBadgeLabel, formatBlockTitle } from "../../_components/ui-labels";
import { useWorkspace } from "../../_components/WorkspaceContext";

function ConsistencyStrip({
  plans,
}: {
  plans: ReadonlyArray<{ local_date: string; completed_minutes: number }>;
}) {
  const byDate = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of plans) {
      m.set(p.local_date, p.completed_minutes);
    }
    return m;
  }, [plans]);

  const cells = useMemo(() => {
    const anchor =
      plans.length > 0
        ? plans[plans.length - 1]!.local_date
        : new Date().toISOString().slice(0, 10);
    const out: Array<{ date: string; minutes: number }> = [];
    const cursor = new Date(`${anchor}T12:00:00Z`);
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date(cursor);
      d.setUTCDate(cursor.getUTCDate() - i);
      const key = d.toISOString().slice(0, 10);
      out.push({ date: key, minutes: byDate.get(key) ?? 0 });
    }
    return out;
  }, [byDate, plans]);

  const maxMin = Math.max(30, ...cells.map((c) => c.minutes));
  const activeDays = cells.filter((c) => c.minutes > 0).length;

  return (
    <div className="border-t border-b border-hairline py-4 flex flex-wrap items-center justify-between gap-4">
      <div className="space-y-0.5">
        <div className="text-xs font-medium text-ink">Last 14 days</div>
        <div className="text-[11px] text-muted font-mono-tabular">
          {activeDays} active {activeDays === 1 ? "day" : "days"}
        </div>
      </div>

      <svg
        width={14 * 18 - 4}
        height={28}
        viewBox={`0 0 ${14 * 18 - 4} 28`}
        role="img"
        aria-label={`14-day practice consistency: ${activeDays} active days`}
        className="shrink-0"
      >
        {cells.map((cell, idx) => {
          const x = idx * 18;
          const h = cell.minutes > 0 ? Math.max(6, Math.round((cell.minutes / maxMin) * 24)) : 4;
          const y = 26 - h;
          const fill = cell.minutes > 0 ? "var(--brand-fill)" : "var(--bg-subtle)";
          return (
            <rect key={cell.date} x={x} y={y} width={14} height={h} rx={3} fill={fill}>
              <title>
                {cell.date}: {cell.minutes}m practiced
              </title>
            </rect>
          );
        })}
      </svg>
    </div>
  );
}

export default function RoadmapPage() {
  const { me, authLoading, planToday, planLoading, catalogItemMap, skillNameMap, developerMode } =
    useWorkspace();
  const [search, setSearch] = useState("");

  const plans = useMemo(() => planToday?.plans ?? [], [planToday?.plans]);
  const carryOver = useMemo(() => planToday?.carryOver ?? [], [planToday?.carryOver]);

  const filteredPlans = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return plans;
    return plans
      .map((day) => ({
        ...day,
        items: day.items.filter((it) => {
          const title = (catalogItemMap.get(it.item_id)?.title ?? "").toLowerCase();
          const skillNames = it.subskills
            .map((s) => (skillNameMap.get(s) ?? s).toLowerCase())
            .join(" ");
          return (
            title.includes(q) ||
            skillNames.includes(q) ||
            formatBadgeLabel(it.badge).toLowerCase().includes(q) ||
            it.item_id.toLowerCase().includes(q)
          );
        }),
      }))
      .filter((day) => day.items.length > 0);
  }, [plans, search, catalogItemMap, skillNameMap]);

  if (authLoading || (!planToday && planLoading)) {
    return <WorkspaceSkeleton />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-0.5">
          <h1 className="text-xl font-semibold tracking-tight m-0 text-ink">Roadmap</h1>
          <p className="text-xs text-muted m-0">
            {me
              ? `${me.profile.sprint_days}-day launch sprint (${me.profile.sprint_daily_minutes}m/day), then ${me.profile.maintenance_daily_minutes}m/day maintenance.`
              : "Day-by-day plan adapted from your latest practice."}
          </p>
        </div>

        <div className="relative w-full sm:w-60">
          <Search
            size={13}
            strokeWidth={1.75}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-muted"
          />
          <label htmlFor="roadmap-search" className="sr-only">
            Filter roadmap items
          </label>
          <input
            id="roadmap-search"
            data-cadence-search="true"
            type="search"
            placeholder="Filter skills or problems (/)"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="cadence-input pl-8 py-1.5 text-xs"
          />
        </div>
      </div>

      {/* 14-day Consistency Strip */}
      <ConsistencyStrip plans={plans} />

      {/* Carried-Over Inline Notice */}
      {carryOver.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink">
            <span
              className="cadence-dot"
              style={{ backgroundColor: "var(--status-provisional)" }}
            />
            Carried over ({carryOver.length}):
          </span>
          {carryOver.map((c) => (
            <Link
              key={c.item_id}
              href={`/today?item=${encodeURIComponent(c.item_id)}`}
              className="text-muted hover:text-ink underline underline-offset-2"
            >
              {catalogItemMap.get(c.item_id)?.title ?? c.item_id}
            </Link>
          ))}
        </div>
      )}

      {/* Timeline List */}
      {filteredPlans.length === 0 ? (
        <div className="py-12 text-center space-y-3 border border-hairline rounded-lg">
          <div className="text-sm font-medium text-ink">No days match your filter</div>
          <Link
            href="/today"
            className="cadence-btn-primary px-4 py-1.5 text-xs no-underline inline-block"
          >
            Go to Today
          </Link>
        </div>
      ) : (
        <div className="space-y-8">
          {filteredPlans.map((day) => {
            const doneCount = day.items.filter((it) => it.completed).length;
            const totalCount = day.items.length;
            const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

            return (
              <section key={day.local_date} className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2
                      id={`roadmap-day-${day.local_date}`}
                      className="text-sm font-semibold m-0 text-ink"
                    >
                      Day {day.day_number}
                    </h2>
                    <span className="text-xs font-mono-tabular text-muted">{day.local_date}</span>
                    {day.is_recovery_day && (
                      <span className="inline-flex items-center gap-1.5 text-xs text-muted">
                        <span
                          className="cadence-dot"
                          style={{ backgroundColor: "var(--status-confirmed)" }}
                        />
                        Recovery
                      </span>
                    )}
                    {day.closed && (
                      <span className="inline-flex items-center gap-1.5 text-xs text-muted">
                        <span
                          className="cadence-dot"
                          style={{
                            backgroundColor: day.slipped
                              ? "var(--status-provisional)"
                              : "var(--status-confirmed)",
                          }}
                        />
                        {day.slipped ? "Partial" : "Completed"}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3 text-xs font-mono-tabular text-muted">
                    <span>
                      {doneCount}/{totalCount} · {day.completed_minutes}/{day.planned_minutes}m
                    </span>
                    <div className="w-20 cadence-progress-track">
                      <div
                        className="cadence-progress-fill"
                        style={{
                          width: `${pct}%`,
                          backgroundColor:
                            pct >= 100 ? "var(--status-confirmed)" : "var(--brand-fill)",
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div
                  className="divide-y divide-hairline border-t border-b border-hairline"
                  role="region"
                  aria-labelledby={`roadmap-day-${day.local_date}`}
                  tabIndex={0}
                >
                  {day.items.map((it) => {
                    const meta = catalogItemMap.get(it.item_id);
                    const skillNames = it.subskills.map((s) => skillNameMap.get(s) ?? s).join(", ");
                    return (
                      <Link
                        key={it.item_id}
                        href={`/today?item=${encodeURIComponent(it.item_id)}`}
                        className="flex items-center gap-3 px-2 py-2.5 no-underline hover:bg-surface transition-colors text-ink"
                      >
                        {it.completed ? (
                          <CheckCircle2
                            size={15}
                            strokeWidth={2}
                            className="shrink-0"
                            style={{ color: "var(--status-confirmed)" }}
                          />
                        ) : (
                          <Circle size={15} strokeWidth={1.6} className="shrink-0 text-muted" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-sm truncate ${it.completed ? "line-through text-muted" : "font-medium text-ink"}`}
                          >
                            {meta?.title ?? it.item_id}
                          </div>
                          <div className="text-[11px] text-muted truncate">
                            {skillNames} · {formatBlockTitle(it.block)}
                            {developerMode ? ` · ${it.item_id}` : ""}
                          </div>
                        </div>
                        <span className="text-xs font-mono-tabular text-muted shrink-0">
                          {it.expected_minutes}m
                        </span>
                        <ChevronRight size={13} className="shrink-0 text-muted" />
                      </Link>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
