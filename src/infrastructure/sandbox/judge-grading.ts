/**
 * Grades a Python submission on the server. The sandbox only ever receives the arguments: it
 * returns what the learner's function produced, and the expected values never enter it, so
 * learner code cannot read them or print its own verdict.
 */
export type Comparator = "exact" | "unordered_list" | "unordered_nested" | "float_1e5";

export interface GradingCase {
  readonly name?: string | undefined;
  readonly expected?: unknown;
  readonly visibility?: string | undefined;
}

export interface CaseOutput {
  ok: boolean;
  value?: unknown;
  error?: string;
}

/** Order-independent for object keys, so two equal dictionaries always serialise the same way. */
function canon(v: unknown): string {
  if (typeof v === "boolean") return v ? "1" : "0"; // Python: True == 1
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canon(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

export function valuesMatch(actual: unknown, expected: unknown, comparator: string): boolean {
  if (comparator === "unordered_list" && Array.isArray(actual) && Array.isArray(expected)) {
    return canon(actual.map(canon).sort()) === canon(expected.map(canon).sort());
  }
  if (comparator === "unordered_nested" && Array.isArray(actual) && Array.isArray(expected)) {
    const norm = (list: unknown[]) =>
      list.map((x) => (Array.isArray(x) ? canon(x.map(canon).sort()) : canon(x))).sort();
    return canon(norm(actual)) === canon(norm(expected));
  }
  if (comparator === "float_1e5") {
    const close = (a: unknown, e: unknown) =>
      typeof a === "number" && typeof e === "number" && Math.abs(a - e) <= 1e-5;
    if (Array.isArray(actual) && Array.isArray(expected) && actual.length === expected.length) {
      return actual.every((a, i) => close(a, expected[i]));
    }
    if (typeof actual === "number" && typeof expected === "number") return close(actual, expected);
  }
  return canon(actual) === canon(expected);
}

export function gradeCases(
  outputs: readonly CaseOutput[],
  cases: readonly GradingCase[],
  comparator: string,
): { verdict: "PASS" | "WA" | "RE"; passedCases: number; failureSummary: string | null } {
  let passed = 0;
  let verdict: "PASS" | "WA" | "RE" = "PASS";
  let failureSummary: string | null = null;
  cases.forEach((tc, idx) => {
    const out = outputs[idx];
    const label =
      tc.visibility === "hidden"
        ? `hidden test case ${idx + 1}`
        : `public test case '${tc.name ?? idx + 1}'`;
    if (out?.ok && valuesMatch(out.value, tc.expected, comparator)) {
      passed += 1;
      return;
    }
    if (verdict !== "PASS") return;
    if (!out || !out.ok) {
      verdict = "RE";
      failureSummary = `Runtime Error on ${label}: ${out?.error ?? "no result"}`.slice(0, 240);
    } else {
      verdict = "WA";
      failureSummary = `Wrong Answer on ${label}.`;
    }
  });
  return { verdict, passedCases: passed, failureSummary };
}
