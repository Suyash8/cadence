// src/components/studio/PatternPlaybookView.tsx — Pattern Playbook with SVG Invariant & Max 3 Traps
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import type { PatternPlaybook } from "@/app/_components/pattern-playbooks";

export function PatternPlaybookView({
  playbook,
  strictMode,
}: {
  playbook: PatternPlaybook;
  strictMode: boolean;
}) {
  if (strictMode) {
    return (
      <div className="rounded-[8px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 text-[13px] text-[var(--text-secondary)]">
        Pattern Playbook is locked in Strict Mode — diagnose the invariant cold, just like the real
        room.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Pattern Header & Big-O Target */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="type-micro text-[var(--brand-text)]">{playbook.patternName}</div>
          <Badge variant="neutral">{playbook.complexity}</Badge>
        </div>
        <p className="m-0 text-[14px] leading-[1.6] text-[var(--text-ink)] font-medium">
          {playbook.invariant}
        </p>
      </div>

      {/* Monochrome Declarative SVG Invariant Diagram */}
      <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
        <div className="mb-2 type-micro text-[var(--text-muted)]">INVARIANT STATE FLOW</div>
        <svg
          viewBox="0 0 360 72"
          className="w-full h-auto"
          role="img"
          aria-label={`${playbook.patternName} invariant diagram`}
        >
          {[
            { x: 12, label: "Input State", highlight: false },
            { x: 132, label: "Maintain Invariant", highlight: true },
            { x: 252, label: "Verified Output", highlight: false },
          ].map((box, idx) => (
            <g key={box.label}>
              <rect
                x={box.x}
                y={16}
                width={96}
                height={38}
                rx={6}
                fill={box.highlight ? "var(--brand-soft)" : "var(--bg-elevated)"}
                stroke={box.highlight ? "var(--brand-fill)" : "var(--border-strong)"}
                strokeWidth={box.highlight ? 1.5 : 1}
              />
              <text
                x={box.x + 48}
                y={39}
                textAnchor="middle"
                fontSize={10}
                fontWeight={600}
                fill="var(--text-ink)"
              >
                {box.label}
              </text>
              {idx < 2 && (
                <path
                  d={`M ${box.x + 96} 35 L ${box.x + 120} 35`}
                  stroke="var(--dag-edge-idle)"
                  strokeWidth={1.5}
                />
              )}
            </g>
          ))}
        </svg>
      </div>

      {/* When to Spot */}
      <div className="space-y-2">
        <div className="type-micro text-[var(--text-muted)]">WHEN TO SPOT IT</div>
        <div className="flex items-start gap-2 rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2.5 text-[13px] leading-[1.5] text-[var(--text-secondary)]">
          <CheckCircle2
            size={14}
            className="mt-0.5 shrink-0 text-[var(--status-confirmed)]"
            aria-hidden="true"
          />
          <span>{playbook.whenToUse}</span>
        </div>
      </div>

      {/* Max 3 Common Traps (Miller's Law) */}
      <div className="space-y-2">
        <div className="type-micro text-[var(--text-muted)]">COMMON INTERVIEW TRAPS (MAX 3)</div>
        <div className="divide-y divide-[var(--border-hairline)] rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
          {playbook.traps.slice(0, 3).map((trap) => (
            <div key={trap} className="flex items-start gap-2.5 px-3 py-2.5 text-[13px]">
              <AlertTriangle
                size={14}
                className="mt-0.5 shrink-0 text-[var(--status-provisional)]"
                aria-hidden="true"
              />
              <span className="text-[var(--text-secondary)] leading-[1.45]">{trap}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Skeleton Reference */}
      <div className="space-y-1.5">
        <div className="type-micro text-[var(--text-muted)]">MINIMAL INVARIANT SKELETON</div>
        <pre className="m-0 overflow-x-auto rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 font-mono text-[12px] leading-[1.55] text-[var(--text-ink)]">
          <code>{playbook.template}</code>
        </pre>
      </div>
    </div>
  );
}
