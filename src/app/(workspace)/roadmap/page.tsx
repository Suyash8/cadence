"use client";

import { AlertCircle, CheckCircle2, ChevronRight, Circle, Search, Wrench } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { WorkspaceSkeleton } from "../../_components/Skeleton";
import { formatBadgeLabel, formatBlockTitle } from "../../_components/ui-labels";
import { useWorkspace } from "../../_components/WorkspaceContext";

export default function RoadmapPage() {
  const { me, authLoading, planToday, planLoading, catalogItemMap, skillNameMap } = useWorkspace();
  const [search, setSearch] = useState("");
  const [showIds, setShowIds] = useState(false);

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
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight m-0">Your Roadmap</h1>
          <p className="text-sm m-0" style={{ color: "var(--text-muted)" }}>
            {me
              ? `${me.profile.sprint_days}-day launch sprint (${me.profile.sprint_daily_minutes}m/day), then adaptive maintenance (${me.profile.maintenance_daily_minutes}m/day).`
              : "Day-by-day plan adapted from your latest practice."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search
              size={14}
              strokeWidth={1.75}
              className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: "var(--text-muted)" }}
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
          <button
            type="button"
            onClick={() => setShowIds((v) => !v)}
            aria-pressed={showIds}
            className="cadence-pill text-xs py-1.5 px-2.5"
          >
            <Wrench size={12} strokeWidth={1.75} />
            IDs
          </button>
        </div>
      </div>

      {/* Carried-Over Queue */}
      {carryOver.length > 0 && (
        <section
          className="cadence-card p-4 space-y-2.5"
          style={{
            backgroundColor: "var(--provisional-soft)",
            borderColor: "var(--status-provisional)",
          }}
        >
          <div className="flex items-center gap-2 text-sm font-semibold">
            <AlertCircle
              size={16}
              strokeWidth={1.75}
              style={{ color: "var(--status-provisional)" }}
            />
            <span>Up next from previous sessions ({carryOver.length})</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {carryOver.map((c) => {
              const title = catalogItemMap.get(c.item_id)?.title ?? c.item_id;
              return (
                <Link
                  key={c.item_id}
                  href={`/today?item=${encodeURIComponent(c.item_id)}`}
                  className="text-xs font-medium px-2.5 py-1 rounded-full border no-underline"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-ink)",
                  }}
                >
                  {title}
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Timeline Cards */}
      {filteredPlans.length === 0 ? (
        <div className="cadence-card p-8 text-center space-y-3">
          <div className="text-sm font-semibold">No roadmap days match your filter</div>
          <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
            Try clearing your search or start practicing on Today to build history.
          </p>
          <Link
            href="/today"
            className="cadence-btn-primary px-4 py-2 text-xs no-underline inline-block"
          >
            Go to Today
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredPlans.map((day) => {
            const doneCount = day.items.filter((it) => it.completed).length;
            const totalCount = day.items.length;
            const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

            return (
              <section key={day.local_date} className="cadence-card p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2
                        id={`roadmap-day-${day.local_date}`}
                        className="text-base font-semibold m-0"
                      >
                        Day {day.day_number}
                      </h2>
                      <span
                        className="text-xs font-mono-tabular"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {day.local_date}
                      </span>
                      <span
                        className="text-xs font-medium px-2 py-0.5 rounded-full capitalize"
                        style={{
                          backgroundColor: "var(--bg-subtle)",
                          color: "var(--text-ink)",
                        }}
                      >
                        {day.phase}
                      </span>
                      {day.is_recovery_day && (
                        <span
                          className="text-xs font-medium px-2 py-0.5 rounded-full"
                          style={{
                            backgroundColor: "var(--confirmed-soft)",
                            color: "var(--status-confirmed)",
                          }}
                        >
                          Recovery Day
                        </span>
                      )}
                      {day.closed && (
                        <span
                          className="text-xs font-medium px-2 py-0.5 rounded-full"
                          style={{
                            backgroundColor: day.slipped
                              ? "var(--provisional-soft)"
                              : "var(--confirmed-soft)",
                            color: day.slipped
                              ? "var(--status-provisional)"
                              : "var(--status-confirmed)",
                          }}
                        >
                          {day.slipped ? "Wrapped (partial)" : "Completed"}
                        </span>
                      )}
                    </div>
                    <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
                      {doneCount} of {totalCount} items completed · {day.completed_minutes} of{" "}
                      {day.planned_minutes} min
                    </p>
                  </div>

                  <div className="w-36 space-y-1">
                    <div className="flex justify-end text-xs font-mono-tabular font-semibold">
                      {pct}%
                    </div>
                    <div className="cadence-progress-track">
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

                {/* Human-friendly Item List */}
                <div
                  className="divide-y rounded-lg border overflow-hidden"
                  style={{ borderColor: "var(--border-subtle)" }}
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
                        className="flex items-center gap-3 px-3.5 py-2.5 no-underline transition-colors hover:opacity-90"
                        style={{
                          backgroundColor: "var(--bg-surface)",
                          borderColor: "var(--border-subtle)",
                          color: "var(--text-ink)",
                        }}
                      >
                        {it.completed ? (
                          <CheckCircle2
                            size={16}
                            strokeWidth={2}
                            className="shrink-0"
                            style={{ color: "var(--status-confirmed)" }}
                          />
                        ) : (
                          <Circle
                            size={16}
                            strokeWidth={1.75}
                            className="shrink-0"
                            style={{ color: "var(--border-strong)" }}
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-sm font-medium truncate ${it.completed ? "line-through opacity-70" : ""}`}
                          >
                            {meta?.title ?? it.item_id}
                          </div>
                          <div className="text-xs truncate" style={{ color: "var(--text-muted)" }}>
                            {skillNames} · {formatBlockTitle(it.block)} ·{" "}
                            {formatBadgeLabel(it.badge)}
                            {showIds ? ` · ${it.item_id}` : ""}
                          </div>
                        </div>
                        <span
                          className="text-xs font-mono-tabular shrink-0"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {it.expected_minutes}m
                        </span>
                        <ChevronRight
                          size={14}
                          strokeWidth={1.75}
                          className="shrink-0"
                          style={{ color: "var(--text-muted)" }}
                        />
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
