export interface ShortcutTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

export type GlobalShortcutAction =
  | { type: "navigate"; path: string }
  | { type: "focus_search" }
  | { type: "timer_toggle" }
  | { type: "timer_phase" }
  | { type: "open_command_palette" }
  | { type: "open_shortcuts" };

const ROUTE_SHORTCUTS: Record<string, string> = {
  "1": "/today",
  "2": "/roadmap",
  "3": "/profile",
  "4": "/practice",
  "5": "/bridge",
  "6": "/settings",
};

const IGNORED_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A", "SUMMARY"]);
const IGNORED_ANCESTOR_SELECTORS = [
  ".cm-editor",
  "dialog[open]",
  "[role='button']",
  "[role='tab']",
  "[role='link']",
  "[role='menuitem']",
  "[role='checkbox']",
  "[role='radio']",
] as const;

/**
 * Ensures keyboard shortcuts (`1`-`6`, `/`, `Space`, `T`, `?`) never fire while typing in
 * inputs, textareas, contenteditable elements, CodeMirror 6 editors, native interactive
 * controls, or open modal dialogs.
 */
export function shouldIgnoreShortcutTarget(target: ShortcutTargetLike | null): boolean {
  if (!target) return false;
  const tag = (target.tagName ?? "").toUpperCase();
  if (IGNORED_TAGS.has(tag)) {
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  if (
    typeof target.closest === "function" &&
    IGNORED_ANCESTOR_SELECTORS.some((selector) => target.closest!(selector) !== null)
  ) {
    return true;
  }
  return false;
}

export function mapGlobalShortcut(
  key: string,
  modifiers: { metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean } = {},
): GlobalShortcutAction | null {
  if (
    (modifiers.metaKey || modifiers.ctrlKey) &&
    !modifiers.altKey &&
    (key === "k" || key === "K")
  ) {
    return { type: "open_command_palette" };
  }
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
  if (key === "?") {
    return { type: "open_shortcuts" };
  }
  if (key === " ") {
    return { type: "timer_toggle" };
  }
  if (key === "t" || key === "T") {
    return { type: "timer_phase" };
  }
  return null;
}
