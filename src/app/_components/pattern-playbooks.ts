export interface PatternPlaybook {
  patternName: string;
  whenToUse: string;
  invariant: string;
  complexity: string;
  template: string;
  traps: ReadonlyArray<string>;
}

const PREFIX_PLAYBOOKS: Record<string, PatternPlaybook> = {
  ah: {
    patternName: "Arrays, Hashing & Prefix Sums",
    whenToUse:
      "Fast O(1) complement lookups, frequency counting, grouping by canonical keys, or range-sum queries.",
    invariant:
      "Map stores every value/prefix seen strictly before index i so lookups never double-count.",
    complexity: "O(n) time · O(n) space",
    template: `seen = {}
for i, x in enumerate(nums):
    need = target - x
    if need in seen:
        return [seen[need], i]
    seen[x] = i`,
    traps: [
      "Forgetting to seed prefix map with {0: 1} before iterating",
      "Mutating a map while iterating over its keys",
      "Using unhashable mutable keys (lists) instead of tuples/strings",
    ],
  },
  tp: {
    patternName: "Two Pointers",
    whenToUse:
      "Sorted arrays, palindrome checks, in-place partitioning, or finding pairs/triplets with a monotonic target.",
    invariant: "Every discarded side of l or r is provably incapable of producing a better answer.",
    complexity: "O(n) time · O(1) extra space",
    template: `l, r = 0, len(nums) - 1
while l < r:
    cur = nums[l] + nums[r]
    if cur == target:
        return [l, r]
    if cur < target:
        l += 1
    else:
        r -= 1`,
    traps: [
      "Skipping duplicate-suppression loops in 3Sum / 4Sum",
      "Using l <= r when two distinct indices are required",
      "Forgetting to sort the array first when input order is arbitrary",
    ],
  },
  sw: {
    patternName: "Sliding Window",
    whenToUse:
      "Contiguous subarrays or substrings optimizing length, sum, or character-frequency constraints.",
    invariant:
      "Window [l..r] is restored to validity immediately after expanding r by advancing l.",
    complexity: "O(n) time · O(k) space",
    template: `l = 0
for r, ch in enumerate(s):
    add(ch)
    while not valid():
        remove(s[l])
        l += 1
    best = max(best, r - l + 1)`,
    traps: [
      "Updating the answer before shrinking an invalid window (or after shrinking when seeking shortest cover)",
      "Using sliding window on arrays with negative numbers where sum is non-monotonic",
      "Off-by-one in window length: always r - l + 1",
    ],
  },
  st: {
    patternName: "Stack & Monotonic Stack",
    whenToUse:
      "Nested delimiters, expression parsing, or next-greater / next-smaller element spans.",
    invariant:
      "Stack maintains strictly increasing (or decreasing) candidates whose boundary has not yet been resolved.",
    complexity: "O(n) amortized time · O(n) space",
    template: `stack = []  # store indices
for i, val in enumerate(nums):
    while stack and nums[stack[-1]] < val:
        idx = stack.pop()
        ans[idx] = i - idx
    stack.append(i)`,
    traps: [
      "Storing values instead of indices when width or distance is needed",
      "Using < vs <= inconsistently on duplicate values",
      "Forgetting sentinel flush at the end for histogram / rectangle problems",
    ],
  },
  bs: {
    patternName: "Binary Search & Search on Answer",
    whenToUse:
      "Sorted arrays, rotated arrays, or any monotonic feasibility predicate f(x) transitioning False → True.",
    invariant:
      "The true answer always stays inside the closed interval [lo, hi] after every halving step.",
    complexity: "O(log n) or O(n log M) time · O(1) space",
    template: `lo, hi = min_ans, max_ans
while lo < hi:
    mid = lo + (hi - lo) // 2
    if feasible(mid):
        hi = mid
    else:
        lo = mid + 1
return lo`,
    traps: [
      "Infinite loop when lo = mid without biasing mid upward: mid = (lo + hi + 1) // 2",
      "Tightening hi too narrowly (missing max boundary or single-element case)",
      "Failing to verify monotonicity before applying search-on-answer",
    ],
  },
  ll: {
    patternName: "Linked Lists & Pointer Rewiring",
    whenToUse:
      "In-place reversal, cycle detection (Floyd), merging sorted lists, or LRU cache O(1) splice.",
    invariant:
      "A dummy sentinel node guarantees head mutations follow the exact same pointer logic as interior nodes.",
    complexity: "O(n) time · O(1) space",
    template: `prev, cur = None, head
while cur:
    nxt = cur.next
    cur.next = prev
    prev, cur = cur, nxt
return prev`,
    traps: [
      "Dropping reference to cur.next before reassigning pointers",
      "Dereferencing fast.next.next without checking fast and fast.next",
      "Leaving a trailing cycle when partitioning or reordering lists",
    ],
  },
  tr: {
    patternName: "Trees, DFS & BFS",
    whenToUse:
      "Hierarchical aggregation, path sums, LCA, BST invariants, or level-order traversal.",
    invariant:
      "Define clearly what each recursive call returns to its parent vs. what global state it updates.",
    complexity: "O(n) time · O(h) stack space",
    template: `def dfs(node):
    if not node:
        return 0
    left = dfs(node.left)
    right = dfs(node.right)
    return 1 + max(left, right)`,
    traps: [
      "Conflating height (edges) with node count on base case None",
      "Checking only immediate children instead of (low, high) bounds for BST validation",
      "Forgetting to snapshot len(queue) per level in BFS",
    ],
  },
  hp: {
    patternName: "Heaps & Priority Queues",
    whenToUse:
      "Top-K elements, k-way merge, streaming median (two heaps), or greedy scheduling by earliest deadline.",
    invariant:
      "Min-heap of size K holds the K largest elements seen so far; root is the K-th largest.",
    complexity: "O(n log k) time · O(k) space",
    template: `import heapq
heap = []
for x in nums:
    heapq.heappush(heap, x)
    if len(heap) > k:
        heapq.heappop(heap)
return heap[0]`,
    traps: [
      "Forgetting Python heapq is a min-heap (negate values for max-heap)",
      "Comparing non-comparable objects on tie-breaks in tuples (add a unique counter)",
      "Not rebalancing two heaps when |left| - |right| > 1",
    ],
  },
  bt: {
    patternName: "Backtracking & Constraint Search",
    whenToUse:
      "Generating subsets, permutations, combinations, or grid word/path search with pruning.",
    invariant: "Every state mutation before recursing is undone symmetrically on return.",
    complexity: "O(branch^depth) time · O(depth) stack",
    template: `def backtrack(start, path):
    if done(path):
        res.append(path[:])
        return
    for i in range(start, len(nums)):
        if i > start and nums[i] == nums[i - 1]:
            continue
        path.append(nums[i])
        backtrack(i + 1, path)
        path.pop()`,
    traps: [
      "Appending path directly instead of a shallow copy path[:]",
      "Missing sort + adjacent-duplicate skip on inputs with repeated elements",
      "Forgetting to unmark visited grid cells after exploring",
    ],
  },
  gr: {
    patternName: "Graphs, Shortest Paths & Topological Sort",
    whenToUse:
      "Connected components, dependency ordering (DAG), unweighted shortest path (BFS), or weighted shortest path (Dijkstra).",
    invariant:
      "Mark nodes visited on enqueue (BFS) or skip stale distances popped from priority queue (Dijkstra).",
    complexity: "O(V + E) BFS/DFS · O((V + E) log V) Dijkstra",
    template: `from collections import deque
q = deque([u for u in range(n) if indeg[u] == 0])
order = []
while q:
    u = q.popleft()
    order.append(u)
    for v in adj[u]:
        indeg[v] -= 1
        if indeg[v] == 0:
            q.append(v)`,
    traps: [
      "Marking visited on pop instead of enqueue in BFS (causes duplicate queue explosion)",
      "Using Dijkstra when negative edge weights exist",
      "Confusing 3-color cycle detection (visiting vs visited) in directed graphs with undirected parent checks",
    ],
  },
  dp: {
    patternName: "Dynamic Programming",
    whenToUse:
      "Optimal substructure + overlapping subproblems: counting ways, min/max cost, subsequences, knapsack, or intervals.",
    invariant:
      "State dp[i] uniquely captures all past decisions required to compute transitions without ambiguity.",
    complexity: "O(states × transitions) time",
    template: `dp = [0] * (n + 1)
dp[0] = base_case
for i in range(1, n + 1):
    for choice in transitions(i):
        dp[i] = best(dp[i], dp[i - choice] + cost)`,
    traps: [
      "Iterating capacity forward instead of backward in 0/1 space-optimized knapsack",
      "Missing sentinel base cases for empty string / zero capacity",
      "Defining a state that omits a constraint needed by future transitions",
    ],
  },
  gd: {
    patternName: "Greedy & Interval Scheduling",
    whenToUse:
      "Activity selection, jump reachability, or merging/partitioning intervals via a provable exchange argument.",
    invariant:
      "Sorting by end time (or start time) ensures local optimal choice never blocks a globally optimal solution.",
    complexity: "O(n log n) time · O(1) or O(n) space",
    template: `intervals.sort(key=lambda x: x[1])
count, end = 0, float("-inf")
for s, e in intervals:
    if s >= end:
        count += 1
        end = e`,
    traps: [
      "Sorting by start time when end-time sorting is required (e.g. non-overlapping intervals)",
      "Off-by-one on touching boundaries (s >= end vs s > end)",
      "Assuming greedy works without checking a counterexample (e.g. arbitrary coin denominations)",
    ],
  },
  bm: {
    patternName: "Bit Manipulation & Math",
    whenToUse:
      "Parity/XOR cancellation, subset bitmasks, power-of-two checks, or O(1) space state flags.",
    invariant: "XOR is associative, commutative, and self-canceling: a ^ a = 0 and a ^ 0 = a.",
    complexity: "O(n) time · O(1) space",
    template: `ans = 0
for x in nums:
    ans ^= x
return ans`,
    traps: [
      "Operator precedence bugs: bitwise & and | bind looser than == in Python/C++/Java",
      "Signed 32-bit overflow or infinite loop on negative shifts in Python arbitrary-precision ints",
      "Forgetting x & (x - 1) clears the lowest set bit (and requires x > 0 for power-of-two)",
    ],
  },
};

const DEFAULT_PLAYBOOK: PatternPlaybook = {
  patternName: "Structured Problem Solving",
  whenToUse:
    "Break the problem into constraints, brute-force baseline, bottleneck identification, and optimal invariant.",
  invariant:
    "State the exact data structure invariant and complexity target before writing the first line of code.",
  complexity: "Verify time & space against input bounds (n <= 10^5 ⇒ O(n log n) or better)",
  template: `# 1. Clarify edge cases (empty, single element, duplicates, negatives)
# 2. State brute-force complexity & bottleneck
# 3. Choose invariant & dry-run on 2 small examples`,
  traps: [
    "Coding before verifying edge cases and complexity constraints",
    "Silently mutating input arrays when callers expect immutability",
    "Skipping a manual dry-run on boundary inputs before submitting",
  ],
};

export function getPatternPlaybook(subskillId: string): PatternPlaybook {
  const prefix = subskillId.split(".")[0] ?? "";
  return PREFIX_PLAYBOOKS[prefix] ?? DEFAULT_PLAYBOOK;
}
