import microLessonsPack from "../../../content/packs/micro-lessons.json";
// src/lib/content/microLessonsSeed.ts — Interactive Micro-Lessons & Guided Skeletons
import type { MicroLessonV3 } from "@/lib/schemas/content-v3";

export const SEED_MICRO_LESSONS: MicroLessonV3[] = [
  {
    id: "les-sliding-window-var",
    skill_id: "sliding_window",
    tier: 1,
    title: "Sliding window: the invariant",
    estimated_minutes: 4,
    hook_md:
      "Checking every contiguous subarray of length N takes O(N²) — over 10 billion operations when N = 10⁵. Expanding the right pointer and shrinking the left pointer only while the window violates its constraint drops this to O(N) because each index is visited at most twice.",
    mental_model:
      "Expand right by 1 to include a new element; shrink left in a while loop until the window invariant holds again.",
    worked_input: 's = "abca", longest substring without repeating characters',
    worked_steps: [
      {
        step_num: 1,
        state_snapshot: "left=0, right=0, seen={'a':0}, best=1",
        action_explanation: "Add 'a' at index 0. Window [0..0] is valid with length 1.",
      },
      {
        step_num: 2,
        state_snapshot: "left=0, right=1, seen={'a':0,'b':1}, best=2",
        action_explanation: "Add 'b' at index 1. No collision; best grows to 2.",
      },
      {
        step_num: 3,
        state_snapshot: "left=0, right=2, seen={'a':0,'b':1,'c':2}, best=3",
        action_explanation: "Add 'c' at index 2. Window 'abc' has length 3.",
      },
      {
        step_num: 4,
        state_snapshot: "left=1, right=3, seen={'a':3,'b':1,'c':2}, best=3",
        action_explanation:
          "Duplicate 'a' seen inside [0..3]. Jump left to seen['a'] + 1 = 1; update seen['a'] = 3.",
      },
    ],
    micro_checks: [
      {
        id: "chk-sw-1",
        kind: "spot_bug",
        prompt_md:
          "Why must left update with `left = max(left, seen[ch] + 1)` instead of `left = seen[ch] + 1`?",
        code_snippet: "if ch in seen:\n    left = max(left, seen[ch] + 1)",
        options: [
          "Prevents left from jumping backward to a stale character outside the current window",
          "Saves O(N) hash map space",
          "Handles negative numbers in the array",
          "Avoids an index-out-of-bounds error on empty strings",
        ],
        correct_index: 0,
        explanation:
          "A character seen earlier before the current left pointer is already outside the window; max() ensures left never moves backward.",
      },
    ],
    guided_skeleton_python: `def solve(s: str) -> int:
    seen = {}   # char -> most recent index
    left = 0    # left boundary of valid window
    best = 0
    for right, ch in enumerate(s):
        # STEP 1: If ch is already inside [left, right], advance left past its old index.
        # TODO: write 2 lines here

        # STEP 2: Record ch's latest index and update best window length (right - left + 1).
        # TODO: write 2 lines here
    return best
`,
  },
  {
    id: "les-topological-sort",
    skill_id: "topological",
    tier: 3,
    title: "Topological sort with Kahn's algorithm",
    estimated_minutes: 4,
    hook_md:
      "Build systems, package managers, and course schedules require ordering tasks so every prerequisite finishes first. Running repeated scans for ready nodes takes O(V²); tracking incoming edge counts in a queue peels ready vertices in O(V + E).",
    mental_model:
      "Peel nodes with in-degree 0 from the graph; if fewer than N nodes are peeled, a directed cycle traps the remainder.",
    worked_input: "n = 3, prerequisites = [[1, 0], [2, 1]] (0 -> 1 -> 2)",
    worked_steps: [
      {
        step_num: 1,
        state_snapshot: "indeg = [0, 1, 1], queue = [0], order = []",
        action_explanation: "Node 0 has 0 prerequisites, so seed it into the initial BFS queue.",
      },
      {
        step_num: 2,
        state_snapshot: "pop 0 -> indeg = [0, 0, 1], queue = [1], order = [0]",
        action_explanation: "Decrement neighbor 1's in-degree to 0 and push 1 onto the queue.",
      },
      {
        step_num: 3,
        state_snapshot: "pop 1 -> indeg = [0, 0, 0], queue = [2], order = [0, 1]",
        action_explanation: "Decrement neighbor 2's in-degree to 0 and push 2.",
      },
      {
        step_num: 4,
        state_snapshot: "pop 2 -> order = [0, 1, 2], len(order) == 3",
        action_explanation: "All 3 nodes peeled cleanly — no cycle exists, return [0, 1, 2].",
      },
    ],
    micro_checks: [
      {
        id: "chk-topo-1",
        kind: "spot_bug",
        prompt_md:
          "Given prerequisite pair `[course, prereq]` meaning `prereq` must happen before `course`, which directed edge is correct?",
        code_snippet: null,
        options: [
          "adj[course].append(prereq) and indeg[prereq] += 1",
          "adj[prereq].append(course) and indeg[course] += 1",
          "Undirected edge between course and prereq",
          "Sort pairs by course ascending",
        ],
        correct_index: 1,
        explanation:
          "Finishing prereq unlocks course, so the edge points prereq -> course and course waits on indeg[course].",
      },
    ],
    guided_skeleton_python: `from collections import deque

def solve(n: int, prerequisites: list[list[int]]) -> list[int]:
    adj = [[] for _ in range(n)]
    indeg = [0] * n
    # STEP 1: Build directed edges prereq -> course and populate indeg[course].
    # TODO: write 3 lines here

    q = deque(i for i in range(n) if indeg[i] == 0)
    order = []
    # STEP 2: Pop ready nodes, relax outgoing edges, and verify len(order) == n.
    # TODO: write 7 lines here
    return order
`,
  },
  {
    id: "les-sql-window-ranking",
    skill_id: "window",
    tier: 2,
    title: "RANK and DENSE_RANK in PostgreSQL",
    estimated_minutes: 3,
    hook_md:
      "GROUP BY collapses rows into one summary row per bucket. When an interview asks for the top 3 earners per department while keeping individual employee names, Window Functions compute ranks without collapsing rows.",
    mental_model:
      "PARTITION BY defines the bucket, ORDER BY defines rank order, and DENSE_RANK() keeps consecutive ranks across ties.",
    worked_input: "Engineering salaries: [185k, 185k, 172k, 160k]",
    worked_steps: [
      {
        step_num: 1,
        state_snapshot: "ROW_NUMBER() -> 1, 2, 3, 4",
        action_explanation: "Breaks ties arbitrarily; 172k gets rank 3 and 160k is dropped.",
      },
      {
        step_num: 2,
        state_snapshot: "RANK() -> 1, 1, 3, 4",
        action_explanation: "Skips rank 2 after the tie; 172k jumps to 3 and 160k gets 4.",
      },
      {
        step_num: 3,
        state_snapshot: "DENSE_RANK() -> 1, 1, 2, 3",
        action_explanation:
          "Preserves consecutive unique tiers so 185k, 172k, and 160k all qualify in Top 3.",
      },
    ],
    micro_checks: [
      {
        id: "chk-sql-win-1",
        kind: "spot_bug",
        prompt_md: "Why does `WHERE DENSE_RANK() OVER (...) <= 3` fail in PostgreSQL?",
        code_snippet: null,
        options: [
          "DENSE_RANK() only works inside HAVING",
          "PostgreSQL does not support <= on window functions",
          "WHERE executes before window functions are evaluated; wrap the query in a CTE first",
          "PARTITION BY must be omitted when filtering",
        ],
        correct_index: 2,
        explanation:
          "SQL evaluates FROM -> WHERE -> GROUP BY -> SELECT (windows). Filter on a window alias in an outer SELECT after a CTE.",
      },
    ],
  },
];

interface PackMicroLesson {
  id: string;
  subskill_id: string;
  tier: number;
  title: string;
  mental_model: string;
  visual_trace: string[];
  common_pitfall: string;
  check_probe: {
    question: string;
    options: string[];
    correct_index: number;
    explanation: string;
  };
}

function adaptPackLesson(p: PackMicroLesson): MicroLessonV3 {
  return {
    id: p.id,
    skill_id: p.subskill_id,
    tier: Math.min(3, Math.max(0, p.tier)) as 0 | 1 | 2 | 3,
    title: p.title,
    estimated_minutes: 3,
    hook_md: p.mental_model,
    mental_model: `Watch out for: ${p.common_pitfall}`,
    worked_input: p.visual_trace[0] ?? p.title,
    worked_steps: p.visual_trace.map((line, idx) => ({
      step_num: idx + 1,
      state_snapshot: `Step ${idx + 1}`,
      action_explanation: line,
    })),
    micro_checks: [
      {
        id: `chk-${p.id}`,
        kind: "fill_invariant",
        prompt_md: p.check_probe.question,
        code_snippet: null,
        options: [
          p.check_probe.options[0] ?? "",
          p.check_probe.options[1] ?? "",
          p.check_probe.options[2] ?? "",
          p.check_probe.options[3] ?? "",
        ] as [string, string, string, string],
        correct_index: p.check_probe.correct_index,
        explanation: p.check_probe.explanation,
      },
    ],
  };
}

const PACK_LESSONS: MicroLessonV3[] = (
  (microLessonsPack as { lessons: PackMicroLesson[] }).lessons ?? []
).map(adaptPackLesson);

export function getMicroLessonForSkill(
  skillId: string,
  _skillName: string,
  domain: "dsa" | "sql" | "core_cs",
): MicroLessonV3 {
  const lower = skillId.toLowerCase();

  // 1. Exact match in curated 36-lesson pack
  const exactPack = PACK_LESSONS.find((l) => l.skill_id.toLowerCase() === lower);
  if (exactPack) return exactPack;

  // 2. Match in flagship rich seeds
  const matchedSeed = SEED_MICRO_LESSONS.find(
    (l) => lower.includes(l.skill_id) || l.skill_id.includes(lower),
  );
  if (matchedSeed) return matchedSeed;

  // 3. Prefix family match in curated 36-lesson pack (e.g. ah.*, tp.*, sw.*, st.*, bs.*, ll.*)
  const prefix = lower.split(".")[0] ?? "";
  if (prefix) {
    const familyPack = PACK_LESSONS.find((l) => l.skill_id.toLowerCase().startsWith(`${prefix}.`));
    if (familyPack) return familyPack;
  }

  // 4. Domain-grounded fallback from real curated lessons (never a generic AI stub)
  if (domain === "sql") {
    return (
      PACK_LESSONS.find((l) => l.skill_id === "found.sql_joins_basics") ?? SEED_MICRO_LESSONS[2]!
    );
  }
  if (domain === "core_cs") {
    return PACK_LESSONS.find((l) => l.skill_id === "found.os_process_thread") ?? PACK_LESSONS[0]!;
  }
  return (
    PACK_LESSONS.find((l) => l.skill_id === "found.loops_invariants") ?? SEED_MICRO_LESSONS[0]!
  );
}
