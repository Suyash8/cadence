// src/components/ui/LearningPath.tsx — design system v3 LearningPath primitive
//
// The road: one vertical snake of nodes, alternating between two columns with
// vertical tangents at every turn. The completed stretch carries a solid 5px
// bottom edge, the current node is a 38px disc inside a 104px halo, and
// everything not yet open is a muted disc. State comes from the caller; this
// component draws and never decides.
//
// Labels live in the gutters beside the snake, never between the two columns,
// so a long skill name cannot run into a disc. Glyphs are drawn as SVG shapes
// rather than icon components: an icon inside a <g> has to be re-centred by
// hand and drifts, which is exactly what it did.
import * as React from "react";
import { cn } from "@/lib/utils";

export type LearningPathState = "completed" | "current" | "locked";

export interface LearningPathNode {
  id: string;
  label: string;
  caption?: string;
  state: LearningPathState;
}

const VIEW_WIDTH = 1120;
const NODE_X = [500, 640] as const;
const LABEL_LEFT = 452;
const LABEL_RIGHT = 688;
const TOP = 76;
const STEP_Y = 116;
const NODE_R = 26;
const ACTIVE_R = 38;
const HALO_R = 52;
const LABEL_MAX = 46;

function nodeX(index: number): number {
  return NODE_X[index % NODE_X.length] ?? NODE_X[0];
}

function nodeY(index: number): number {
  return TOP + index * STEP_Y;
}

/** A turn with vertical tangents at both ends: the road leaves and arrives straight down. */
function segment(from: number, to: number): string {
  const x0 = nodeX(from);
  const y0 = nodeY(from);
  const x1 = nodeX(to);
  const y1 = nodeY(to);
  const bend = (y1 - y0) / 2;
  return `M ${x0} ${y0} C ${x0} ${y0 + bend} ${x1} ${y1 - bend} ${x1} ${y1}`;
}

function shortLabel(label: string): string {
  return label.length > LABEL_MAX ? `${label.slice(0, LABEL_MAX - 1).trimEnd()}…` : label;
}

export interface LearningPathProps {
  nodes: readonly LearningPathNode[];
  ariaLabel: string;
  className?: string;
  onSelect?: (id: string) => void;
}

export function LearningPath({ nodes, ariaLabel, className, onSelect }: LearningPathProps) {
  const height = TOP * 2 + Math.max(0, nodes.length - 1) * STEP_Y;
  const done = nodes.filter((node) => node.state === "completed").length;

  const fullRoad = nodes.map((_, index) => (index === 0 ? "" : segment(index - 1, index))).join(" ");
  const doneRoad = nodes
    .map((node, index) =>
      index === 0 || node.state !== "completed" || nodes[index - 1]?.state !== "completed"
        ? ""
        : segment(index - 1, index),
    )
    .join(" ");

  return (
    <svg
      role="img"
      aria-label={`${ariaLabel}: ${done} of ${nodes.length} complete`}
      viewBox={`0 0 ${VIEW_WIDTH} ${height}`}
      className={cn("cd-path", className)}
      preserveAspectRatio="xMidYMin meet"
    >
      <path d={fullRoad} className="cd-path__road-outline" />
      <path d={fullRoad} className="cd-path__road" />
      <g transform="translate(0 10)">
        <path d={doneRoad} className="cd-path__edge" />
      </g>
      <path d={doneRoad} className="cd-path__done" />

      {nodes.map((node, index) => {
        const x = nodeX(index);
        const y = nodeY(index);
        const onLeft = x < VIEW_WIDTH / 2;
        const labelX = onLeft ? LABEL_LEFT : LABEL_RIGHT;
        const anchor = onLeft ? "end" : "start";
        const interactive = node.state !== "locked" && Boolean(onSelect);
        const radius = node.state === "current" ? ACTIVE_R : NODE_R;

        return (
          <g
            key={node.id}
            className={cn(
              "cd-path__node",
              `cd-path__node--${node.state}`,
              interactive && "cd-path__node--interactive",
            )}
            onClick={interactive ? () => onSelect?.(node.id) : undefined}
            role={interactive ? "button" : undefined}
            tabIndex={interactive ? 0 : undefined}
            onKeyDown={
              interactive
                ? (event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelect?.(node.id);
                    }
                  }
                : undefined
            }
            aria-label={interactive ? `Open ${node.label}` : undefined}
          >
            {node.state === "current" && <circle cx={x} cy={y} r={HALO_R} className="cd-path__halo" />}
            <circle cx={x} cy={y} r={radius} className="cd-path__disc" />

            {node.state === "completed" && (
              <path
                d={`M ${x - 11} ${y + 1} L ${x - 3} ${y + 9} L ${x + 11} ${y - 8}`}
                className="cd-path__glyph-stroke"
              />
            )}
            {node.state === "current" && (
              <path d={`M ${x - 7} ${y - 11} L ${x + 12} ${y} L ${x - 7} ${y + 11} Z`} className="cd-path__glyph-fill" />
            )}
            {node.state === "locked" && (
              <g className="cd-path__glyph-fill">
                <path
                  d={`M ${x - 6} ${y - 1} v -4 a 6 6 0 0 1 12 0 v 4`}
                  fill="none"
                  strokeWidth={2.4}
                  strokeLinecap="round"
                  stroke="currentColor"
                />
                <rect x={x - 9} y={y - 1} width={18} height={12} rx={3} />
              </g>
            )}

            <text x={labelX} y={y - 2} textAnchor={anchor} className="cd-path__label">
              {shortLabel(node.label)}
            </text>
            {node.caption && (
              <text x={labelX} y={y + 17} textAnchor={anchor} className="cd-path__caption">
                {node.caption}
              </text>
            )}
            <title>{node.label}</title>
          </g>
        );
      })}
    </svg>
  );
}
