import { describe, expect, it } from "vitest";
import { loadAllContentPacks } from "../../src/infrastructure/content/loader";

/**
 * The DSA pack carries two level-order conventions for trees: queue-based (children
 * are consumed from a queue in order, a null skips one slot) and heap-indexed
 * (children of i are at 2i+1 and 2i+2). They disagree whenever a null has children
 * below it in the array, which is exactly when a null orphans a subtree under heap
 * indexing.
 *
 * An item whose expected values were generated under the other convention looks
 * correct and is wrong, so this test asserts the minimum: if any of an item's cases
 * can tell the two conventions apart, the item's statement must say which one it
 * uses. Items whose cases cannot distinguish them are silent on the question and
 * may stay as they are.
 */

type TNode = { v: number | null; l: TNode | null; r: TNode | null } | null;

function newNode(v: number): TNode {
  return { v, l: null, r: null };
}

function buildQueue(level: unknown[]): TNode {
  const values = level as (number | null)[];
  if (values.length === 0 || values[0] === null) return null;
  const root = newNode(values[0] as number);
  const queue: TNode[] = [root];
  let i = 1;
  while (queue.length > 0 && i < values.length) {
    const cur = queue.shift() as NonNullable<TNode>;
    for (const side of ["l", "r"] as const) {
      if (i >= values.length) break;
      const raw = values[i] ?? null;
      i += 1;
      if (raw === null) continue;
      const child = newNode(raw);
      cur[side] = child;
      queue.push(child);
    }
  }
  return root;
}

function buildHeap(level: unknown[]): TNode {
  const values = level as (number | null)[];
  if (values.length === 0 || values[0] === null) return null;
  const nodes = values.map((v) => (v === null ? null : newNode(v)));
  for (let i = 0; i < nodes.length; i += 1) {
    const cur = nodes[i] ?? null;
    if (cur === null) continue;
    const l = 2 * i + 1;
    const r = 2 * i + 2;
    if (l < nodes.length) cur.l = nodes[l] ?? null;
    if (r < nodes.length) cur.r = nodes[r] ?? null;
  }
  return nodes[0] ?? null;
}

function shape(node: TNode): string {
  if (node === null) return "#";
  return `${String(node.v)}(${shape(node.l)},${shape(node.r)})`;
}

function firstArrayArg(args: unknown): unknown[] | null {
  if (!Array.isArray(args) || args.length === 0) return null;
  const first = args[0];
  return Array.isArray(first) ? first : null;
}

describe("tree level-order convention", () => {
  const packs = loadAllContentPacks();
  const treeItems = packs.dsaProblems.filter((problem) => {
    const args = problem.test_cases?.[0]?.args;
    const level = firstArrayArg(args);
    return level !== null && /level[- ]order|\btree\b/i.test(problem.statement_md ?? "");
  });

  it("finds the tree items it is meant to police", () => {
    expect(treeItems.length).toBeGreaterThanOrEqual(15);
  });

  it("makes every convention-sensitive tree item state its convention", () => {
    const unstated: string[] = [];
    for (const problem of treeItems) {
      let distinguishes = false;
      for (const testCase of problem.test_cases ?? []) {
        const level = firstArrayArg(testCase.args);
        if (level === null) continue;
        if (shape(buildQueue(level)) !== shape(buildHeap(level))) {
          distinguishes = true;
          break;
        }
      }
      if (!distinguishes) continue;
      const statement = problem.statement_md ?? "";
      const statesConvention = /queue|heap[- ]style|2\s*\*\s*i\s*\+\s*1/i.test(statement);
      if (!statesConvention) unstated.push(problem.id);
    }
    expect(unstated).toEqual([]);
  });
});
