@s("two-sum")
def _(nums, target):
    seen = {}
    for i, x in enumerate(nums):
        if target - x in seen:
            return [seen[target - x], i]
        seen[x] = i

s("contains-duplicate")(lambda nums: len(set(nums)) < len(nums))
s("valid-anagram")(lambda a, b: Counter(a) == Counter(b))
s("top-k-frequent-elements")(lambda nums, k: [x for x, _ in Counter(nums).most_common(k)])

@s("longest-consecutive-sequence")
def _(nums):
    have, best = set(nums), 0
    for x in have:
        if x - 1 not in have:
            y = x
            while y in have:
                y += 1
            best = max(best, y - x)
    return best

s("sort-colors")(lambda nums: sorted(nums))

@s("product-of-array-except-self")
def _(nums):
    out, p = [1] * len(nums), 1
    for i, x in enumerate(nums):
        out[i], p = p, p * x
    p = 1
    for i in range(len(nums) - 1, -1, -1):
        out[i] *= p
        p *= nums[i]
    return out

@s("subarray-sum-equals-k")
def _(nums, k):
    seen, total, n = Counter([0]), 0, 0
    for x in nums:
        total += x
        n += seen[total - k]
        seen[total] += 1
    return n

s("koko-eating-bananas")(lambda p, h: bisect_left(range(1, max(p) + 1), True, key=lambda v: sum(-(-x // v) for x in p) <= h) + 1)
s("binary-search")(lambda a, t: a.index(t) if t in a else -1)
s("search-insert-position")(bisect_left)
s("search-in-rotated-sorted-array")(lambda a, t: a.index(t) if t in a else -1)
s("subsets")(lambda a: [list(c) for r in range(len(a) + 1) for c in combinations(a, r)])
s("unique-paths")(lambda m, n: comb(m + n - 2, m - 1))

@s("minimum-path-sum")
def _(g):
    row = [inf] * len(g[0])
    row[0] = 0
    for line in g:
        for j, x in enumerate(line):
            row[j] = x + min(row[j], row[j - 1] if j else inf)
    return row[-1]

@s("partition-equal-subset-sum")
def _(a):
    total, sums = sum(a), {0}
    for x in a:
        sums |= {y + x for y in sums}
    return total % 2 == 0 and total // 2 in sums

@s("climbing-stairs")
def _(n):
    a, b = 1, 1
    for _i in range(n):
        a, b = b, a + b
    return a

@s("house-robber")
def _(a):
    p, q = 0, 0
    for x in a:
        p, q = q, max(q, p + x)
    return q

@s("coin-change")
def _(coins, amount):
    d = [0] + [inf] * amount
    for v in range(1, amount + 1):
        d[v] = min((d[v - c] + 1 for c in coins if c <= v), default=inf)
    return -1 if d[amount] == inf else d[amount]

@s("decode-ways")
def _(t):
    @cache
    def go(i):
        if i == len(t):
            return 1
        if t[i] == "0":
            return 0
        return go(i + 1) + (go(i + 2) if i + 1 < len(t) and int(t[i:i + 2]) <= 26 else 0)
    return go(0)

@s("longest-common-subsequence")
def _(a, b):
    row = [0] * (len(b) + 1)
    for x in a:
        prev = 0
        for j, y in enumerate(b, 1):
            prev, row[j] = row[j], prev + 1 if x == y else max(row[j], row[j - 1])
    return row[-1]

@s("edit-distance")
def _(a, b):
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        prev, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (x != y))
    return row[-1]

@s("jump-game")
def _(a):
    reach = 0
    for i, x in enumerate(a):
        if i > reach:
            return False
        reach = max(reach, i + x)
    return True

@s("merge-intervals")
def _(v):
    out = []
    for a, b in sorted(v):
        if out and a <= out[-1][1]:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return out

@s("is-graph-bipartite")
def _(g):
    color = {}
    for start in range(len(g)):
        if start in color:
            continue
        color[start], stack = 0, [start]
        while stack:
            u = stack.pop()
            for v in g[u]:
                if v not in color:
                    color[v] = 1 - color[u]
                    stack.append(v)
                elif color[v] == color[u]:
                    return False
    return True

@s("network-delay-time")
def _(times, n, k):
    adj = defaultdict(list)
    for u, v, w in times:
        adj[u].append((v, w))
    best, heap = {}, [(0, k)]
    while heap:
        d, u = heappop(heap)
        if u not in best:
            best[u] = d
            for v, w in adj[u]:
                heappush(heap, (d + w, v))
    return max(best.values()) if len(best) == n else -1

@s("course-schedule")
def _(n, pre):
    indeg, adj = [0] * n, defaultdict(list)
    for a, b in pre:
        adj[b].append(a)
        indeg[a] += 1
    q = [i for i in range(n) if not indeg[i]]
    for u in q:
        for v in adj[u]:
            indeg[v] -= 1
            if not indeg[v]:
                q.append(v)
    return len(q) == n

@s("number-of-islands")
def _(g):
    land = {(i, j) for i, r in enumerate(g) for j, c in enumerate(r) if c == "1"}
    n = 0
    while land:
        n += 1
        stack = [land.pop()]
        while stack:
            i, j = stack.pop()
            for p in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
                if p in land:
                    land.remove(p)
                    stack.append(p)
    return n

@s("redundant-connection")
def _(edges):
    par = {}
    def find(x):
        while par.setdefault(x, x) != x:
            x = par[x]
        return x
    for a, b in edges:
        ra, rb = find(a), find(b)
        if ra == rb:
            return [a, b]
        par[ra] = rb

@s("task-scheduler")
def _(tasks, n):
    c = Counter(tasks)
    top = max(c.values())
    return max(len(tasks), (top - 1) * (n + 1) + sum(v == top for v in c.values()))

s("kth-largest-element-in-an-array")(lambda a, k: sorted(a)[-k])

@s("sliding-window-median")
def _(a, k):
    def med(w):
        w = sorted(w)
        return (w[(k - 1) // 2] + w[k // 2]) / 2
    return [med(a[i:i + k]) for i in range(len(a) - k + 1)]

s("merge-two-sorted-lists")(lambda a, b: sorted(a + b))

@s("reverse-nodes-in-k-group")
def _(a, k):
    return [x for i in range(0, len(a), k) for x in (a[i:i + k][::-1] if i + k <= len(a) else a[i:])]

@s("evaluate-reverse-polish-notation")
def _(tokens):
    st = []
    ops = {"+": lambda a, b: a + b, "-": lambda a, b: a - b, "*": lambda a, b: a * b, "/": lambda a, b: int(a / b)}
    for t in tokens:
        if t in ops:
            b, a = st.pop(), st.pop()
            st.append(ops[t](a, b))
        else:
            st.append(int(t))
    return st[-1]

@s("valid-parentheses")
def _(t):
    st, pair = [], {")": "(", "]": "[", "}": "{"}
    for c in t:
        if c in pair:
            if not st or st.pop() != pair[c]:
                return False
        else:
            st.append(c)
    return not st

s("daily-temperatures")(lambda t: [next((j - i for j in range(i + 1, len(t)) if t[j] > x), 0) for i, x in enumerate(t)])
s("maximum-average-subarray-i")(lambda a, k: max(sum(a[i:i + k]) for i in range(len(a) - k + 1)) / k)

@s("longest-substring-without-repeating-characters")
def _(t):
    last, start, best = {}, 0, 0
    for i, c in enumerate(t):
        start = max(start, last.get(c, -1) + 1)
        last[c] = i
        best = max(best, i - start + 1)
    return best

@s("minimum-window-substring")
def _(t, need):
    want, best = Counter(need), ""
    for i in range(len(t)):
        have = Counter()
        for j in range(i, len(t)):
            have[t[j]] += 1
            if not want - have:
                if not best or j - i + 1 < len(best):
                    best = t[i:j + 1]
                break
    return best

s("single-number")(lambda a: reduce(lambda x, y: x ^ y, a))

@s("replace-words")
def _(roots, sentence):
    roots = set(roots)
    return " ".join(next((w[:i] for i in range(1, len(w) + 1) if w[:i] in roots), w) for w in sentence.split())

@s("valid-palindrome")
def _(t):
    c = [x.lower() for x in t if x.isalnum()]
    return c == c[::-1]

s("container-with-most-water")(lambda h: max(((j - i) * min(h[i], h[j]) for i, j in combinations(range(len(h)), 2)), default=0))
s("find-the-duplicate-number")(lambda a: Counter(a).most_common(1)[0][0])
s("squares-of-a-sorted-array")(lambda a: sorted(x * x for x in a))

@s("validate-binary-search-tree")
def _(vals):
    def ok(n, lo, hi):
        return not n or (lo < n[0] < hi and ok(n[1], lo, n[0]) and ok(n[2], n[0], hi))
    return ok(tree(vals), -inf, inf)

@s("construct-binary-tree-from-preorder-and-inorder-traversal")
def _(pre, ino):
    if not pre:
        return []
    i = ino.index(pre[0])
    return _POST(pre[1:i + 1], ino[:i]) + _POST(pre[i + 1:], ino[i + 1:]) + [pre[0]]
_POST = SOLUTIONS["dsa.construct-binary-tree-from-preorder-and-inorder-traversal"]

@s("diameter-of-binary-tree")
def _(vals):
    best = 0
    def depth(n):
        nonlocal best
        if not n:
            return 0
        a, b = depth(n[1]), depth(n[2])
        best = max(best, a + b)
        return 1 + max(a, b)
    depth(tree(vals))
    return best

@s("binary-tree-level-order-traversal")
def _(vals):
    out, level = [], [tree(vals)]
    level = [n for n in level if n]
    while level:
        out.append([n[0] for n in level])
        level = [c for n in level for c in n[1:] if c]
    return out

@s("best-time-to-buy-and-sell-stock")
def _(p):
    low, best = inf, 0
    for x in p:
        low = min(low, x)
        best = max(best, x - low)
    return best

@s("maximum-subarray")
def _(a):
    cur = best = a[0]
    for x in a[1:]:
        cur = max(x, cur + x)
        best = max(best, cur)
    return best

@s("word-break")
def _(t, words):
    ok = [True]
    for i in range(1, len(t) + 1):
        ok.append(any(ok[j] and t[j:i] in words for j in range(i)))
    return ok[-1]

s("trapping-rain-water")(lambda h: sum(max(0, min(max(h[:i + 1]), max(h[i:])) - x) for i, x in enumerate(h)))
