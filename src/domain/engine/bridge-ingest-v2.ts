// src/domain/engine/bridge-ingest-v2.ts — AI Bridge 2.0 4-Stage Resilient Parser & Auto-Sanitizer
// Pure deterministic domain module (zero non-deterministic globals or Node imports).

export type ExtractJsonResult =
  | { ok: true; data: unknown; autoFixes: string[]; healedText: string }
  | { ok: false; error: string };

const DANGEROUS_HTML_RX =
  /<\s*\/?\s*(?:script|iframe|object|embed|style|link|meta|form|svg)\b[^>]*>|\bon[a-z]+\s*=/i;

/**
 * Replaces legacy hasHtmlTags() which false-positived on C++ generics (vector<int>) & comparisons.
 */
export function assertSafePlainMarkdown(text: string): boolean {
  return !DANGEROUS_HTML_RX.test(text);
}

/**
 * Removes commas that trail a JSON object/array, skipping anything inside a string literal.
 * A plain /,\s*([}\]])/ regex also rewrites string values ("nums = [1, 2, ] is invalid"),
 * which silently corrupts pasted content.
 */
function stripTrailingCommas(text: string): { text: string; removed: boolean } {
  let out = "";
  let inString = false;
  let escaped = false;
  let removed = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === ",") {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j]!)) j += 1;
      const next = text[j];
      if (next === "}" || next === "]") {
        removed = true;
        continue;
      }
    }
    out += ch;
  }

  return { text: out, removed };
}

/**
 * Stage 1: Extract outermost JSON object, strip markdown code fences,
 * normalize typographic smart quotes, and remove illegal trailing commas.
 */
export function extractAndHealJson(rawInput: string): ExtractJsonResult {
  const autoFixes: string[] = [];
  let text = rawInput.trim();

  // 1. Trim input
  if (!text) {
    return { ok: false, error: "Paste a JSON response from your LLM to validate." };
  }

  // 2. Unwrap an anchored whole-string markdown fence once (preserves inner code fences inside strings)
  const anchoredFenceMatch = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(text);
  if (anchoredFenceMatch && anchoredFenceMatch[1]) {
    text = anchoredFenceMatch[1].trim();
    autoFixes.push("Stripped markdown code fences around JSON.");
  }

  // 3. Scan for outermost { ... }
  let firstBrace = text.indexOf("{");
  let lastBrace = text.lastIndexOf("}");

  // 4. If no braces exist at all and there is a fenced block, unwrap the first fenced block and retry once
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    const fallbackFence = /```(?:json|JSON)?\s*\n?([\s\S]*?)\n?```/.exec(text);
    if (fallbackFence && fallbackFence[1]) {
      const inner = fallbackFence[1].trim();
      const innerFirst = inner.indexOf("{");
      const innerLast = inner.lastIndexOf("}");
      if (innerFirst !== -1 && innerLast > innerFirst) {
        text = inner;
        firstBrace = innerFirst;
        lastBrace = innerLast;
        autoFixes.push("Stripped markdown code fences around JSON.");
      }
    }
  }

  // 5. Return clear error if no JSON object was found
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return {
      ok: false,
      error:
        "No JSON object found in pasted text. Include the object exactly as the prompt asked for it.",
    };
  }
  if (firstBrace > 0 || lastBrace < text.length - 1) {
    text = text.slice(firstBrace, lastBrace + 1);
    autoFixes.push("Trimmed introductory/closing prose outside JSON braces.");
  }

  // 3. Replace typographic smart quotes
  if (/[“”‘’]/.test(text)) {
    text = text.replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
    autoFixes.push("Normalized typographic smart quotes to ASCII.");
  }

  // 4. Remove illegal trailing commas before } or ] (outside string literals only)
  const withoutTrailingCommas = stripTrailingCommas(text);
  if (withoutTrailingCommas.removed) {
    text = withoutTrailingCommas.text;
    autoFixes.push("Removed illegal trailing commas.");
  }

  try {
    return { ok: true, data: JSON.parse(text), autoFixes, healedText: text };
  } catch (err) {
    return {
      ok: false,
      error: `JSON syntax error after auto-heal: ${err instanceof Error ? err.message : "unknown"}`,
    };
  }
}

const HARMLESS_META_KEYS = new Set([
  "_comment",
  "comment",
  "explanation_note",
  "notes",
  "generator",
  "model",
]);

function normalizeSkillKey(id: string): string {
  return id.toLowerCase().replace(/[-\s.]+/g, "_");
}

/**
 * Stage 2: Safe Auto-Sanitizer
 * - Auto-fills missing prompt_id from active open request
 * - Strips harmless unknown meta-keys with a non-blocking warning
 * - Fuzzy-snaps minor skill_id casing/hyphen typos against validSkillIds
 */
export function sanitizeAndAutoRepairBundle(
  rawObj: unknown,
  options: {
    activePromptId?: string | null;
    validSkillIds: readonly string[];
  },
): {
  sanitized: Record<string, unknown>;
  autoFixes: string[];
  warnings: string[];
} {
  const autoFixes: string[] = [];
  const warnings: string[] = [];

  if (!rawObj || typeof rawObj !== "object" || Array.isArray(rawObj)) {
    return { sanitized: {}, autoFixes, warnings: ["Top-level payload must be a JSON object."] };
  }

  const clone = JSON.parse(JSON.stringify(rawObj)) as Record<string, unknown>;

  // 1. Auto-fill missing prompt_id
  if ((!clone.prompt_id || typeof clone.prompt_id !== "string") && options.activePromptId) {
    clone.prompt_id = options.activePromptId;
    autoFixes.push(`Auto-filled missing prompt_id ("${options.activePromptId}").`);
  }

  // 2. Strip harmless top-level meta-keys
  for (const key of Object.keys(clone)) {
    if (HARMLESS_META_KEYS.has(key)) {
      delete clone[key];
      warnings.push(`Stripped harmless extra meta-key "${key}".`);
    }
  }

  // 3. Fuzzy-snap skill_id / subskill_id casing & hyphen typos
  const normLookup = new Map<string, string>();
  for (const valid of options.validSkillIds) {
    normLookup.set(normalizeSkillKey(valid), valid);
  }

  function snapField(record: Record<string, unknown>, field: "skill_id" | "subskill_id") {
    const val = record[field];
    if (typeof val !== "string") return;
    if (options.validSkillIds.includes(val)) return;
    const matched = normLookup.get(normalizeSkillKey(val));
    if (matched && matched !== val) {
      record[field] = matched;
      autoFixes.push(`Snapped ${field} "${val}" → "${matched}".`);
    }
  }

  for (const arrayKey of ["micro_lessons", "dsa_problems", "sql_drills"] as const) {
    const arr = clone[arrayKey];
    if (Array.isArray(arr)) {
      for (const entry of arr) {
        if (entry && typeof entry === "object") {
          snapField(entry as Record<string, unknown>, "skill_id");
        }
      }
    }
  }

  for (const arrayKey of ["core_cs_cards", "plan_hints"] as const) {
    const arr = clone[arrayKey];
    if (Array.isArray(arr)) {
      for (const entry of arr) {
        if (entry && typeof entry === "object") {
          snapField(entry as Record<string, unknown>, "subskill_id");
        }
      }
    }
  }

  return { sanitized: clone, autoFixes, warnings };
}
