// src/domain/engine/drill-facts.ts
// The parts of a generated drill that must be true are built from its own test cases, not from the
// model's prose. A model can write "Len is the capacity" while its own cases pass a string as Len;
// the cases are the only ground truth a generated drill carries, so the input names, their kinds,
// the worked example and the input constraint all come from them.
//
// This module is pure: no I/O, no model calls, no judge. The route owns the regeneration and the
// quota refund; everything here can be tested on its own.

export interface GeneratedCaseInput {
  id: string;
  input_json: string;
  expected_json: string;
  is_sample?: boolean;
}

export interface ParsedCase {
  id: string;
  args: unknown[];
  /** Named inputs, when the case states them as a JSON object rather than a positional array. */
  named: Record<string, unknown> | null;
  expected: unknown;
}

export interface DrillInputFact {
  name: string;
  kind: string;
  sample: string;
}

export interface DrillFacts {
  inputs: DrillInputFact[];
  /** A worked example rendered from the first runnable case, or null when none parse. */
  example: { input: string; expected: string } | null;
  runnableCases: ParsedCase[];
}

const MAX_SAMPLE_CHARS = 80;

/** "integer", "array of strings", and so on: a label taken from the value, never from prose. */
export function describeValue(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  if (typeof value === "string") return "string";
  if (typeof value === "boolean") return "boolean";
  if (Array.isArray(value)) {
    if (value.length === 0) return "array";
    const kinds = new Set(value.map((v) => describeValue(v)));
    if (kinds.size === 1) {
      const [only] = [...kinds];
      return `array of ${only}s`;
    }
    return "array";
  }
  if (typeof value === "object") return "object";
  return "value";
}

function clip(text: string, max = MAX_SAMPLE_CHARS): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export function parseCase(testCase: GeneratedCaseInput): ParsedCase | null {
  let input: unknown;
  let expected: unknown;
  try {
    input = JSON.parse(testCase.input_json);
    expected = JSON.parse(testCase.expected_json);
  } catch {
    return null;
  }
  if (input === null || input === undefined) return null;
  const named =
    !Array.isArray(input) && typeof input === "object" ? (input as Record<string, unknown>) : null;
  const args = named ? [named] : Array.isArray(input) ? input : [input];
  return { id: testCase.id, args, named, expected };
}

/**
 * Everything a drill states about itself that can be read off its own cases. Names come from the
 * cases when they are named (a JSON object); a positional case has no names to trust, so none are
 * invented.
 */
export function deriveDrillFacts(testCases: readonly GeneratedCaseInput[]): DrillFacts {
  const runnableCases = testCases.map(parseCase).filter((c): c is ParsedCase => c !== null);

  const first = runnableCases.find((c) => c.named) ?? runnableCases[0];
  const inputs: DrillInputFact[] = first?.named
    ? Object.entries(first.named).map(([name, value]) => ({
        name,
        kind: describeValue(value),
        sample: clip(JSON.stringify(value) ?? String(value)),
      }))
    : [];

  const example = runnableCases[0]
    ? {
        input: clip(
          runnableCases[0].named
            ? JSON.stringify(runnableCases[0].named)
            : JSON.stringify(runnableCases[0].args),
        ),
        expected: clip(JSON.stringify(runnableCases[0].expected)),
      }
    : null;

  return { inputs, example, runnableCases };
}

const DEFINITION_VERB =
  /\b(is|are|denotes|denote|means|represent|represents|stands for|refers to|holds|contains)\b/i;

function normaliseSentence(sentence: string): string {
  return sentence
    .replace(/^[\s>*_-]+/, "")
    .replace(/^`+|`+$/g, "")
    .trim();
}

/**
 * Drops the sentences that define what an input is. Those are exactly the sentences that can carry
 * a mislabel ("Len is the capacity of the truck"), and the deterministic Inputs section states the
 * same thing from the case values, so nothing true is lost.
 *
 * Works line by line so paragraphs and fenced code blocks survive untouched; only prose lines are
 * re-split into sentences.
 */
export function stripInputDefinitions(
  statement: string,
  inputNames: readonly string[],
): { statement: string; removed: string[] } {
  if (inputNames.length === 0) return { statement, removed: [] };
  const removed: string[] = [];
  let inFence = false;

  const lines = statement.split("\n").map((line) => {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      return line;
    }
    if (inFence || line.trim().length === 0) return line;

    const sentences = line.split(/(?<=[.!?])\s+/);
    const kept: string[] = [];
    for (const raw of sentences) {
      const sentence = normaliseSentence(raw);
      const defines = inputNames.some((name) => {
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const rx = new RegExp(
          `^(?:the\\s+)?["\`']?${escaped}["\`']?\\s*(?:,\\s*)?[^.]{0,40}?${DEFINITION_VERB.source}`,
          "i",
        );
        return rx.test(sentence);
      });
      if (defines) removed.push(raw.trim());
      else kept.push(raw);
    }
    return kept.join(" ");
  });

  return { statement: lines.join("\n").trim(), removed };
}

/** The Inputs / Example blocks, rendered from the case values only. */
export function buildFactsBlock(facts: DrillFacts): {
  markdown: string;
  constraint: string | null;
} {
  const lines: string[] = [];
  if (facts.inputs.length > 0) {
    lines.push("### Inputs", "");
    for (const input of facts.inputs) {
      lines.push(`- \`${input.name}\` (${input.kind}), for example \`${input.sample}\``);
    }
    lines.push("");
  }
  if (facts.example) {
    lines.push(
      "### Example 1",
      "",
      `Input: \`${facts.example.input}\``,
      "",
      `Output: \`${facts.example.expected}\``,
    );
  }
  const markdown = lines.join("\n").trim();
  const constraint =
    facts.inputs.length > 0
      ? `Inputs: ${facts.inputs.map((i) => `\`${i.name}\` (${i.kind})`).join(", ")}.`
      : null;
  return { markdown, constraint };
}

/** The learner-facing statement: the model's prose minus its input definitions, plus the facts. */
export function assembleStatement(statement: string, facts: DrillFacts): string {
  const { statement: stripped } = stripInputDefinitions(
    statement,
    facts.inputs.map((i) => i.name),
  );
  const block = buildFactsBlock(facts).markdown;
  const body = stripped.trim();
  if (!block) return body;
  return body ? `${body}\n\n${block}` : block;
}

/**
 * The structural gate. Every input name the cases use has to appear in the statement the model
 * wrote (the deterministic block is added after this check, so a passing check means the prose
 * itself describes the drill it is graded on), and at least two cases have to run.
 */
export function checkDrillSelfConsistency(params: {
  statement: string;
  testCases: readonly GeneratedCaseInput[];
  facts: DrillFacts;
}): string[] {
  const issues: string[] = [];
  const { statement, testCases, facts } = params;

  if (facts.runnableCases.length < 2) {
    issues.push(
      `Only ${facts.runnableCases.length} of ${testCases.length} test cases parse into arguments and an expected value; at least 2 are required.`,
    );
  }

  const lowered = statement.toLowerCase();
  for (const input of facts.inputs) {
    const rx = new RegExp(`\\b${input.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    if (!rx.test(lowered)) {
      issues.push(
        `The statement never names the input "${input.name}" that its own test cases use.`,
      );
    }
  }

  const expected = facts.example;
  if (expected && expected.input === expected.expected && facts.runnableCases.length > 0) {
    issues.push(
      "The first test case expects its own input back, so the drill has no observable result.",
    );
  }

  return issues;
}
