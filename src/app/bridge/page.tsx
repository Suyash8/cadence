"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "../_components/api-client";
import { AppShell } from "../_components/AppShell";

interface BridgeOverviewPayload {
  requests: Array<{
    prompt_id: string;
    trigger: string;
    scope: string;
    status: string;
  }>;
  detectedGaps: Array<{ trigger: string; scope: string; reason: string }>;
  inventoryHealth: Array<{ subskill_id: string; unseen_count: number; status: string }>;
  flaggedItems: Array<{ itemId: string; reason: string; createdAt: number }>;
}

export default function BridgeHubPage() {
  const [data, setData] = useState<BridgeOverviewPayload | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await apiFetch<BridgeOverviewPayload>("/api/bridge");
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
            <h1 className="text-xl font-semibold m-0">Content & Prompt-Bridge Hub</h1>
            <p className="text-xs mt-0.5 mb-0" style={{ color: "var(--text-muted)" }}>
              Inventory health, Prompt-Bridge requests, and flagged item review queue.
            </p>
          </div>

          {!data ? (
            <div className="cadence-card p-4 text-sm" style={{ color: "var(--text-muted)" }}>
              Loading Prompt-Bridge status...
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <section className="cadence-card p-4 space-y-2">
                <h2 className="text-sm font-semibold m-0">
                  Bridge Requests ({data.requests.length})
                </h2>
                {data.requests.length === 0 ? (
                  <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
                    No bridge requests recorded yet.
                  </p>
                ) : (
                  <ul className="space-y-1.5 list-none m-0 p-0 text-xs font-mono-tabular">
                    {data.requests.map((r) => (
                      <li
                        key={r.prompt_id}
                        className="p-2 rounded border"
                        style={{ borderColor: "var(--border-subtle)" }}
                      >
                        {r.trigger} · {r.scope} · {r.status.toUpperCase()}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="cadence-card p-4 space-y-2">
                <h2 className="text-sm font-semibold m-0">
                  Flagged Items ({data.flaggedItems.length})
                </h2>
                {data.flaggedItems.length === 0 ? (
                  <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
                    No flagged items.
                  </p>
                ) : (
                  <ul className="space-y-1.5 list-none m-0 p-0 text-xs font-mono-tabular">
                    {data.flaggedItems.map((f) => (
                      <li key={f.itemId}>
                        {f.itemId}: {f.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}
