"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "../_components/api-client";
import { AppShell } from "../_components/AppShell";

interface CatalogPayload {
  sqlDrills: Array<{ id: string; title: string; difficulty_elo: number; subskills: string[] }>;
  coreCsCards: Array<{ id: string; subskill_id: string; prompt: string; language: string }>;
  machineCodingSpecs: Array<{
    id: string;
    title: string;
    summary: string;
    excluded_from_mastery: true;
  }>;
}

export default function PracticeLabPage() {
  const [catalog, setCatalog] = useState<CatalogPayload | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await apiFetch<CatalogPayload>("/api/catalog");
      if (active && res.ok && res.data) {
        setCatalog(res.data);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  return (
    <AppShell>
      {() => (
        <div className="space-y-5">
          <div>
            <h1 className="text-xl font-semibold m-0">Practice Lab</h1>
            <p className="text-xs mt-0.5 mb-0" style={{ color: "var(--text-muted)" }}>
              SQL drills, Core CS decks, and Machine Coding reference checklists.
            </p>
          </div>

          {!catalog ? (
            <div className="cadence-card p-4 text-sm" style={{ color: "var(--text-muted)" }}>
              Loading practice catalog...
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <section className="cadence-card p-4 space-y-2">
                <h2 className="text-sm font-semibold m-0">
                  SQL Drills ({catalog.sqlDrills.length})
                </h2>
                <ul className="space-y-1.5 list-none m-0 p-0 text-xs">
                  {catalog.sqlDrills.slice(0, 12).map((d) => (
                    <li key={d.id} className="font-mono-tabular">
                      {d.title} (Elo {d.difficulty_elo})
                    </li>
                  ))}
                </ul>
              </section>

              <section className="cadence-card p-4 space-y-2">
                <h2 className="text-sm font-semibold m-0">
                  Core CS Cards ({catalog.coreCsCards.length})
                </h2>
                <ul className="space-y-1.5 list-none m-0 p-0 text-xs">
                  {catalog.coreCsCards.slice(0, 12).map((c) => (
                    <li key={c.id}>
                      <span className="font-mono-tabular" style={{ color: "var(--text-muted)" }}>
                        {c.subskill_id}:
                      </span>{" "}
                      {c.prompt.slice(0, 72)}...
                    </li>
                  ))}
                </ul>
              </section>

              <section className="cadence-card p-4 space-y-2">
                <h2 className="text-sm font-semibold m-0">
                  Machine Coding Specs ({catalog.machineCodingSpecs.length})
                </h2>
                <ul className="space-y-2 list-none m-0 p-0 text-xs">
                  {catalog.machineCodingSpecs.map((spec) => (
                    <li
                      key={spec.id}
                      className="p-2 rounded border"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      <div className="font-semibold">{spec.title}</div>
                      <div
                        className="font-mono-tabular text-xs"
                        style={{ color: "var(--text-muted)" }}
                      >
                        EXCLUDED FROM MASTERY
                      </div>
                      <p className="m-0 mt-1">{spec.summary}</p>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}
