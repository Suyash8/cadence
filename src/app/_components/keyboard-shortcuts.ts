export interface ShortcutTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

export type GlobalShortcutAction =
  | { type: "navigate"; path: string }
  | { type: "focus_search" }
  | { type: "timer_toggle" }
  | { type: "timer_phase" };

const ROUTE_SHORTCUTS: Record<string, string> = {
  "1": "/today",
  "2": "/roadmap",
  "3": "/profile",
  "4": "/practice",
  "5": "/bridge",
  "6": "/settings",
};

const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/**
 * Ensures keyboard shortcuts (`1`-`6`, `/`, `Space`, `T`) never fire while typing in
 * inputs, textareas, contenteditable elements, or CodeMirror 6 editors (§6).
 */
export function shouldIgnoreShortcutTarget(target: ShortcutTargetLike | null): boolean {
  if (!target) return false;
  const tag = (target.tagName ?? "").toUpperCase();
  if (EDITABLE_TAGS.has(tag)) {
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  if (typeof target.closest === "function" && target.closest(".cm-editor") !== null) {
    return true;
  }
  return false;
}

export function mapGlobalShortcut(
  key: string,
  modifiers: { metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean } = {},
): GlobalShortcutAction | null {
  if (modifiers.metaKey || modifiers.ctrlKey || modifiers.altKey) {
    return null;
  }
  const route = ROUTE_SHORTCUTS[key];
  if (route) {
    return { type: "navigate", path: route };
  }
  if (key === "/") {
    return { type: "focus_search" };
  }
  if (key === " ") {
    return { type: "timer_toggle" };
  }
  if (key === "t" || key === "T") {
    return { type: "timer_phase" };
  }
  return null;
}
