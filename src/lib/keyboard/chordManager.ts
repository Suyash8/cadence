// src/lib/keyboard/chordManager.ts — Deterministic Two-Key Chord Dispatcher
// G then T/R/P/M/B/S within 800ms window; suppressed inside inputs and CodeMirror 6.

export const CHORD_WINDOW_MS = 800;

export const NAV_CHORD_MAP: Record<string, string> = {
  l: "/learn",
  t: "/today",
  r: "/roadmap",
  p: "/practice",
  m: "/profile",
  b: "/bridge",
  s: "/settings",
};

export interface EditableTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

export function isEditableTarget(el: EditableTargetLike | EventTarget | null): boolean {
  if (!el || typeof el !== "object") return false;
  const node = el as EditableTargetLike;
  const tag = (node.tagName ?? "").toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (node.isContentEditable) return true;
  if (typeof node.closest === "function" && node.closest(".cm-editor")) return true;
  return false;
}

export type ChordEventResult =
  { kind: "none" } | { kind: "armed" } | { kind: "disarmed" } | { kind: "navigate"; path: string };

export class ChordStateMachine {
  private armedAtMs: number | null = null;

  public isArmed(nowMs: number): boolean {
    if (this.armedAtMs === null) return false;
    if (nowMs - this.armedAtMs > CHORD_WINDOW_MS) {
      this.armedAtMs = null;
      return false;
    }
    return true;
  }

  public reset(): void {
    this.armedAtMs = null;
  }

  public handleKey(
    key: string,
    nowMs: number,
    options: { metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; editable?: boolean } = {},
  ): ChordEventResult {
    if (options.metaKey || options.ctrlKey || options.altKey || options.editable) {
      if (this.armedAtMs !== null) {
        this.armedAtMs = null;
        return { kind: "disarmed" };
      }
      return { kind: "none" };
    }

    const lower = key.toLowerCase();

    if (lower === "escape") {
      if (this.armedAtMs !== null) {
        this.armedAtMs = null;
        return { kind: "disarmed" };
      }
      return { kind: "none" };
    }

    if (this.isArmed(nowMs)) {
      this.armedAtMs = null;
      const target = NAV_CHORD_MAP[lower];
      if (target) {
        return { kind: "navigate", path: target };
      }
      return { kind: "disarmed" };
    }

    if (lower === "g") {
      this.armedAtMs = nowMs;
      return { kind: "armed" };
    }

    return { kind: "none" };
  }
}
