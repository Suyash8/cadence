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
      <div className="border-t border-line pt-4 text-left text-caption text-ink-soft">
        The playbook is off in strict mode. Work out the invariant yourself, as you would in the
        room.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Pattern Header & Big-O Target */}
      <div className="space-y-2">
        <div className="type-micro text-action-text">{playbook.patternName}</div>
        <div className="space-y-1.5">
          <div className="type-micro text-ink-muted">Complexity target</div>
          <div className="flex">
            <Badge variant="neutral" className="cd-badge--wrap">
              {playbook.complexity}
            </Badge>
          </div>
        </div>
        <p className="m-0 text-body leading-normal text-ink font-medium">
          {playbook.invariant}
        </p>
      </div>

      {/* Monochrome Declarative SVG Invariant Diagram */}
      <div className="field p-3.5">
        <div className="mb-2 type-micro text-ink-muted">How the invariant holds</div>
        <svg
          viewBox="0 0 360 72"
          className="w-full h-auto"
          role="img"
          aria-label={`${playbook.patternName} invariant diagram`}
        >
          {[
            { x: 12, label: "Input", highlight: false },
            { x: 132, label: "Invariant holds", highlight: true },
            { x: 252, label: "Output", highlight: false },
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
        <div className="type-micro text-ink-muted">When to use it</div>
        <div className="flex items-start gap-2 rounded-sm border border-line bg-sunk px-3 py-2.5 text-caption leading-normal text-ink-soft">
          <CheckCircle2
            size={14}
            className="mt-0.5 shrink-0 text-action-text"
            aria-hidden="true"
          />
          <span>{playbook.whenToUse}</span>
        </div>
      </div>

      {/* Max 3 Common Traps (Miller's Law) */}
      <div className="space-y-2">
        <div className="type-micro">Common mistakes</div>
        <div className="divide-y divide-line border-t border-line">
          {playbook.traps.slice(0, 3).map((trap) => (
            <div key={trap} className="flex items-start gap-2.5 px-3 py-2.5 text-caption">
              <AlertTriangle
                size={14}
                className="mt-0.5 shrink-0 text-reward-text"
                aria-hidden="true"
              />
              <span className="text-ink-soft leading-normal">{trap}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Skeleton Reference */}
      <div className="space-y-1.5">
        <div className="type-micro">Smallest correct shape</div>
        <pre className="field m-0 overflow-x-auto p-3 font-mono text-caption leading-normal text-ink">
          <code>{playbook.template}</code>
        </pre>
      </div>
    </div>
  );
}
