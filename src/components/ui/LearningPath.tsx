// src/components/ui/LearningPath.tsx — design system v3 LearningPath primitive
//
// The road: one vertical snake of nodes, alternating between two columns with
// vertical tangents at every turn. The completed stretch carries a solid 5px
// bottom edge, the current node is a 38px disc inside a 104px halo, and
// everything not yet open is a muted disc. State comes from the caller; this
// component draws and never decides.
import * as React from "react";
import { Check, Lock, Play } from "lucide-react";
import { cn } from "@/lib/utils";

export type LearningPathState = "completed" | "current" | "locked";

export interface LearningPathNode {
  id: string;
  label: string;
  caption?: string;
  state: LearningPathState;
}

const VIEW_WIDTH = 700;
const NODE_X = [275, 425] as const;
const TOP = 80;
const STEP_Y = 130;
const NODE_R = 26;
const ACTIVE_R = 38;
const HALO_R = 52;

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

export interface LearningPathProps {
  nodes: readonly LearningPathNode[];
  ariaLabel: string;
  className?: string;
  onSelect?: (id: string) => void;
}

export function LearningPath({ nodes, ariaLabel, className, onSelect }: LearningPathProps) {
  const height = TOP * 2 + Math.max(0, nodes.length - 1) * STEP_Y;
  const done = nodes.filter((n) => n.state === "completed").length;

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
      <path d={fullRoad} className="cd-path__road" />
      <g transform="translate(0 10)">
        <path d={doneRoad} className="cd-path__edge" />
      </g>
      <path d={doneRoad} className="cd-path__done" />

      {nodes.map((node, index) => {
        const x = nodeX(index);
        const y = nodeY(index);
        const labelX = x < VIEW_WIDTH / 2 ? x + 70 : x - 70;
        const anchor = x < VIEW_WIDTH / 2 ? "start" : "end";
        const interactive = node.state !== "locked" && Boolean(onSelect);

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
            <circle
              cx={x}
              cy={y}
              r={node.state === "current" ? ACTIVE_R : NODE_R}
              className="cd-path__disc"
            />
            <g className="cd-path__glyph" transform={`translate(${x} ${y})`}>
              {node.state === "completed" && <Check size={26} aria-hidden="true" />}
              {node.state === "current" && <Play size={30} aria-hidden="true" />}
              {node.state === "locked" && <Lock size={22} aria-hidden="true" />}
            </g>
            <text x={labelX} y={y - 4} textAnchor={anchor} className="cd-path__label">
              {node.label}
            </text>
            {node.caption && (
              <text x={labelX} y={y + 16} textAnchor={anchor} className="cd-path__caption">
                {node.caption}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
