"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "../_components/api-client";
import { AppShell } from "../_components/AppShell";

interface ProfilePayload {
  skills: Array<{
    id: string;
    elo: number;
    sigma: number;
    p_mastery: number;
    counted_solves: number;
    verification_state: "UNVERIFIED" | "PROVISIONAL" | "CONFIRMED" | "DECAYING";
    skill_retrievability: number;
  }>;
  simulation: {
    profile_name: string;
    overall_pass_probability: number;
    overall_ci95: { lower: number; upper: number };
  };
  decisions: Array<{
    timestamp: number;
    rule_name: string;
    action_taken: string;
    explanation: string;
  }>;
}

export default function ProfilePage() {
  const [data, setData] = useState<ProfilePayload | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await apiFetch<ProfilePayload>("/api/profile");
      if (active && res.ok && res.data) {
        setData(res.data);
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
            <h1 className="text-xl font-semibold m-0">Profile & Simulator</h1>
            {data && (
              <p
                className="text-xs font-mono-tabular mt-1 mb-0"
                style={{ color: "var(--text-muted)" }}
              >
                {data.simulation.profile_name} · Pass Probability{" "}
                {(data.simulation.overall_pass_probability * 100).toFixed(1)}% (95% CI{" "}
                {(data.simulation.overall_ci95.lower * 100).toFixed(1)}%–
                {(data.simulation.overall_ci95.upper * 100).toFixed(1)}%)
              </p>
            )}
          </div>

          {!data ? (
            <div className="cadence-card p-4 text-sm" style={{ color: "var(--text-muted)" }}>
              Loading skill matrix & Monte Carlo simulation...
            </div>
          ) : (
            <>
              <section className="cadence-card p-4 overflow-x-auto">
                <h2 className="text-sm font-semibold m-0 mb-3">
                  Skill Matrix ({data.skills.length} sub-skills)
                </h2>
                <table className="w-full text-left border-collapse text-xs">
                  <caption className="sr-only">Sub-skill mastery and verification status</caption>
                  <thead>
                    <tr
                      className="border-b"
                      style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}
                    >
                      <th scope="col" className="py-1.5 pr-3">
                        Sub-Skill
                      </th>
                      <th scope="col" className="py-1.5 pr-3">
                        State
                      </th>
                      <th scope="col" className="py-1.5 pr-3">
                        Elo ± σ
                      </th>
                      <th scope="col" className="py-1.5 pr-3">
                        P(mastery)
                      </th>
                      <th scope="col" className="py-1.5 pr-3">
                        Solves
                      </th>
                      <th scope="col" className="py-1.5">
                        R(skill)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.skills.map((sk) => (
                      <tr
                        key={sk.id}
                        className="border-b"
                        style={{ borderColor: "var(--border-subtle)" }}
                      >
                        <td className="py-1.5 pr-3 font-mono-tabular">{sk.id}</td>
                        <td
                          className="py-1.5 pr-3 font-mono-tabular font-medium"
                          style={{
                            color:
                              sk.verification_state === "CONFIRMED"
                                ? "var(--status-confirmed)"
                                : sk.verification_state === "DECAYING"
                                  ? "var(--status-weak)"
                                  : sk.verification_state === "PROVISIONAL"
                                    ? "var(--status-provisional)"
                                    : "var(--text-muted)",
                          }}
                        >
                          {sk.verification_state}
                        </td>
                        <td className="py-1.5 pr-3 font-mono-tabular">
                          {Math.round(sk.elo)} ± {Math.round(sk.sigma)}
                        </td>
                        <td className="py-1.5 pr-3 font-mono-tabular">
                          {(sk.p_mastery * 100).toFixed(1)}%
                        </td>
                        <td className="py-1.5 pr-3 font-mono-tabular">{sk.counted_solves}</td>
                        <td className="py-1.5 font-mono-tabular">
                          {(sk.skill_retrievability * 100).toFixed(0)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <section className="cadence-card p-4 space-y-2">
                <h2 className="text-sm font-semibold m-0">
                  Recent Engine Decisions ({data.decisions.length})
                </h2>
                <ul className="space-y-1.5 list-none m-0 p-0 text-xs font-mono-tabular">
                  {data.decisions.slice(0, 20).map((d, idx) => (
                    <li
                      key={`${d.timestamp}-${idx}`}
                      className="p-2 rounded border"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      <span className="font-semibold">{d.rule_name}</span>: {d.action_taken} —{" "}
                      <span style={{ color: "var(--text-muted)" }}>{d.explanation}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}
        </div>
      )}
    </AppShell>
  );
}
