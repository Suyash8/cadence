// src/components/ui/LearningPath.tsx — design system v3 LearningPath primitive
//
// The road: the whole curriculum as one vertical path, grouped by stage.
//
// It used to be a fixed 1120px-wide SVG snake that the caller fed seven nodes,
// so on a phone the whole thing was scaled to about a third and the labels
// rendered at roughly four pixels. A path is a list, not a drawing: this is
// plain HTML, so a label wraps instead of being cut, a stage header can name
// what the stage is for, and the page grows with the content instead of
// leaving a void under a fixed-height plate.
//
// State comes from the caller; this component draws and never decides.
import * as React from "react";
import { cn } from "@/lib/utils";

export type LearningPathState = "completed" | "current" | "open" | "locked";

export interface LearningPathNode {
  id: string;
  label: string;
  caption?: string;
  state: LearningPathState;
  /** Right-hand column, usually the mastery percentage. */
  meta?: string;
}

export interface LearningPathGroup {
  id: string;
  title: string;
  nodes: readonly LearningPathNode[];
}

export interface LearningPathProps {
  groups: readonly LearningPathGroup[];
  ariaLabel: string;
  className?: string;
  onSelect?: (id: string) => void;
}

export function LearningPath({ groups, ariaLabel, className, onSelect }: LearningPathProps) {
  const total = groups.reduce((sum, group) => sum + group.nodes.length, 0);
  const done = groups.reduce(
    (sum, group) => sum + group.nodes.filter((node) => node.state === "completed").length,
    0,
  );

  return (
    <div
      className={cn("cd-path-list", className)}
      role="group"
      aria-label={`${ariaLabel}: ${done} of ${total} complete`}
    >
      {groups.map((group) => (
        <section key={group.id} className="cd-path-stage" aria-labelledby={`cd-stage-${group.id}`}>
          <h3 id={`cd-stage-${group.id}`} className="cd-path-stage__title">
            {group.title}
          </h3>
          <ol className="cd-path-stage__items">
            {group.nodes.map((node) => {
              const interactive = node.state !== "locked" && Boolean(onSelect);
              return (
                <li key={node.id} className={cn("cd-path-row", `cd-path-row--${node.state}`)}>
                  <span className="cd-path-row__dot" aria-hidden="true" />
                  {interactive ? (
                    <button
                      type="button"
                      className="cd-path-row__body cd-path-row__body--interactive"
                      onClick={() => onSelect?.(node.id)}
                    >
                      <span className="cd-path-row__label">{node.label}</span>
                      {node.caption && <span className="cd-path-row__caption">{node.caption}</span>}
                    </button>
                  ) : (
                    <div className="cd-path-row__body">
                      <span className="cd-path-row__label">{node.label}</span>
                      {node.caption && <span className="cd-path-row__caption">{node.caption}</span>}
                    </div>
                  )}
                  {node.meta && <span className="cd-path-row__meta">{node.meta}</span>}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
