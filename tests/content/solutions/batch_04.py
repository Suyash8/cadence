def _grid_neighbours(g, i, j):
    for a, b in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
        if 0 <= a < len(g) and 0 <= b < len(g[a]):
            yield a, b

@s("gr.closed-regions")
def _(g):
    seen, n = set(), 0
    for i, row in enumerate(g):
        for j, x in enumerate(row):
            if x == 1 and (i, j) not in seen:
                seen.add((i, j))
                stack, closed = [(i, j)], True
                while stack:
                    a, b = stack.pop()
                    if a in (0, len(g) - 1) or b in (0, len(g[a]) - 1):
                        closed = False
                    for p in _grid_neighbours(g, a, b):
                        if g[p[0]][p[1]] == 1 and p not in seen:
                            seen.add(p)
                            stack.append(p)
                n += closed
    return n

s("sw.replacement-budget")(lambda t, k: max((j - i for i in range(len(t)) for j in range(i + 1, len(t) + 1) if j - i - max(Counter(t[i:j]).values()) <= k), default=0))

@s("bt.generate-parentheses")
def _(n):
    out = []
    def go(t, o, c):
        if len(t) == 2 * n:
            out.append(t)
            return
        if o < n:
            go(t + "(", o + 1, c)
        if c < o:
            go(t + ")", o, c + 1)
    go("", 0, 0)
    return out

@s("gr.floyd-warshall")
def _(n, edges):
    d = [[0 if i == j else inf for j in range(n)] for i in range(n)]
    for u, v, w in edges:
        d[u][v] = min(d[u][v], w)
    for k in range(n):
        for i in range(n):
            for j in range(n):
                d[i][j] = min(d[i][j], d[i][k] + d[k][j])
    return [[-1 if x == inf else x for x in r] for r in d]

@s("gr.dag-path-count")
def _(n, edges):
    @cache
    def ways(v):
        return 1 if v == 0 else sum(ways(u) for u, w in edges if w == v)
    return [ways(v) for v in range(n)]

s("hp.window-median")(lambda a, k: [sorted(a[i:i + k])[(k - 1) // 2] for i in range(len(a) - k + 1)] if 0 < k <= len(a) else [])
s("staff.bloom-false-positive-rate")(lambda n, m, k: (1 - 2.718281828459045 ** (-k * n / m)) ** k if m else 1.0)

@s("st.decode-nested-string")
def _(t):
    stack, cur, num = [], "", 0
    for c in t:
        if c.isdigit():
            num = num * 10 + int(c)
        elif c == "[":
            stack.append((cur, num))
            cur, num = "", 0
        elif c == "]":
            prev, k = stack.pop()
            cur = prev + cur * k
        else:
            cur += c
    return cur

s("bs.kth-in-multiplication-table")(lambda m, n, k: sorted(i * j for i in range(1, m + 1) for j in range(1, n + 1))[k - 1])
s("tp.merge-in-place-backward")(lambda a, m, b, n: sorted(a[:m] + b[:n]))
s("tr.bst-range-sum")(lambda v, lo, hi: sum(x for r in levels(tree(v)) for x in r if lo <= x <= hi))
s("bt.subsets-with-duplicates")(lambda a: sorted(map(list, {c for r in range(len(a) + 1) for c in combinations(sorted(a), r)})))
s("sw.window-sum-budget")(lambda a, k: max((j - i for i in range(len(a)) for j in range(i + 1, len(a) + 1) if sum(a[i:j]) <= k), default=0))
s("gr.island-perimeter")(lambda g: sum(4 - sum(g[a][b] for a, b in _grid_neighbours(g, i, j)) for i, r in enumerate(g) for j, x in enumerate(r) if x))

@s("staff.bloom-optimal-size")
def _(n, p):
    from math import log
    if n <= 0 or not 0 < p < 1:
        return [0, 0]
    m = ceil(-n * log(p) / log(2) ** 2)
    return [m, max(1, round(m / n * log(2)))]

s("hp.top-k-frequent-words")(lambda w, k: [x for x, _c in sorted(Counter(w).items(), key=lambda p: (-p[1], p[0]))[:k]])
s("st.calculator-precedence")(SOLUTIONS["dsa.st.expression-precedence"])
s("st.sum-subarray-mins")(lambda a: sum(min(a[i:j]) for i in range(len(a)) for j in range(i + 1, len(a) + 1)) % (10**9 + 7))
s("tb.max-xor-pair")(lambda a: max((x ^ y for x, y in combinations(a, 2)), default=0))

@s("tb.trie-common-prefix")
def _(words):
    if not words:
        return ""
    a, b = min(words), max(words)
    n = 0
    while n < min(len(a), len(b)) and a[n] == b[n]:
        n += 1
    return a[:n]

s("tp.remove-nth-from-end")(SOLUTIONS["dsa.found.remove-nth-from-end"])

@s("tr.serialize-preorder")
def _(v):
    def go(n):
        return "#" if not n else f"{n[0]},{go(n[1])},{go(n[2])}"
    return go(queue_tree(v))

@s("tr.longest-consecutive-path")
def _(v):
    best = 0
    def go(n, prev, run):
        nonlocal best
        if not n:
            return
        run = run + 1 if prev is not None and n[0] == prev + 1 else 1
        best = max(best, run)
        go(n[1], n[0], run)
        go(n[2], n[0], run)
    go(queue_tree(v), None, 0)
    return best

@s("gi.interval-list-intersection")
def _(a, b):
    out = [[max(x, p), min(y, q)] for x, y in a for p, q in b if max(x, p) <= min(y, q)]
    return sorted(out)

@s("gr.directed-cycle-colors")
def _(n, edges):
    return not SOLUTIONS["dsa.course-schedule"](n, [[v, u] for u, v in edges])

@s("gr.mst-without-vertex")
def _(n, edges, skip):
    kept = [e for e in edges if skip not in e[:2]]
    chosen = _edges_mst(n, kept)
    left = n - (0 <= skip < n)
    return sum(w for *_e, w in chosen) if len(chosen) == max(left - 1, 0) else -1

@s("gr.dsu-component-tracking")
def _(n, ops):
    par = list(range(n))
    def find(x):
        while par[x] != x:
            x = par[x]
        return x
    out, count = [], n
    for a, b in ops:
        ra, rb = find(a), find(b)
        if ra != rb:
            par[ra] = rb
            count -= 1
        out.append(count)
    return out

s("bt.combination-sum-dedup")(lambda a, t: sorted(map(list, {c for r in range(1, len(a) + 1) for c in combinations(sorted(a), r) if sum(c) == t})))

@s("bt.grid-obstacle-budget")
def _(g, k):
    start = (0, 0, k)
    seen, q = {start}, deque([(start, 0)])
    while q:
        (i, j, left), d = q.popleft()
        if i == len(g) - 1 and j == len(g[0]) - 1:
            return d
        for a, b in _grid_neighbours(g, i, j):
            state = (a, b, left - g[a][b])
            if state[2] >= 0 and state not in seen:
                seen.add(state)
                q.append((state, d + 1))
    return -1

@s("dp.triangle-path")
def _(t):
    if not t:
        return 0
    row = list(t[-1])
    for line in t[-2::-1]:
        row = [x + min(row[i], row[i + 1]) for i, x in enumerate(line)]
    return row[0]

@s("dp.target-sum-ways")
def _(a, t):
    d = Counter({0: 1})
    for x in a:
        nxt = Counter()
        for v, c in d.items():
            nxt[v + x] += c
            nxt[v - x] += c
        d = nxt
    return d[t]

s("dp.circular-robber")(lambda a: (a[0] if a else 0) if len(a) < 2 else max(SOLUTIONS["dsa.house-robber"](a[1:]), SOLUTIONS["dsa.house-robber"](a[:-1])))
s("dp.longest-palindromic-subsequence")(lambda t: SOLUTIONS["dsa.longest-common-subsequence"](t, t[::-1]))
s("ll.reverse-k-group")(SOLUTIONS["dsa.reverse-nodes-in-k-group"])
s("sw.shortest-subarray-prefix-deque")(lambda a, t: min((j - i for i in range(len(a)) for j in range(i + 1, len(a) + 1) if sum(a[i:j]) >= t), default=-1))
s("gi.task-scheduler")(lambda t, n: SOLUTIONS["dsa.task-scheduler"](t, n) if t else 0)
s("hp.k-pairs-smallest-sums")(lambda a, b, k: sorted(([x, y] for x in a for y in b), key=lambda p: (sum(p), p))[:max(k, 0)])
s("staff.subset-xor-sum")(lambda a: sum(reduce(lambda x, y: x ^ y, c, 0) for r in range(len(a) + 1) for c in combinations(a, r)))

@s("staff.tree-distance-queries")
def _(n, edges, queries):
    adj = defaultdict(list)
    for a, b in edges:
        adj[a].append(b)
        adj[b].append(a)
    def dist(a, b):
        d, q = {a: 0}, deque([a])
        while q:
            u = q.popleft()
            for v in adj[u]:
                if v not in d:
                    d[v] = d[u] + 1
                    q.append(v)
        return d.get(b, -1)
    return [dist(a, b) for a, b in queries]

@s("staff.bipartite-vertex-cover")
def _(left, right, edges):
    match = {}
    def augment(u, seen):
        for a, v in edges:
            if a == u and v not in seen:
                seen.add(v)
                if v not in match or augment(match[v], seen):
                    match[v] = u
                    return True
        return False
    return sum(augment(u, set()) for u in range(left))

@s("staff.phrase-search-positions")
def _(docs, phrase):
    p = phrase.split()
    return [i for i, d in enumerate(docs) if p and any(d.split()[j:j + len(p)] == p for j in range(len(d.split())))]

s("staff.fenwick-inversions")(lambda a: sum(x > y for x, y in combinations(a, 2)))
s("staff.shortest-period-prefix")(lambda t: next((p for p in range(1, len(t) + 1) if len(t) % p == 0 and t[:p] * (len(t) // p) == t), 0))
s("bt.combination-sum-three")(lambda k, n: [list(c) for c in combinations(range(1, 10), k) if sum(c) == n])

@s("bt.rotting-oranges")
def _(g):
    rot = {(i, j) for i, r in enumerate(g) for j, x in enumerate(r) if x == 2}
    fresh = {(i, j) for i, r in enumerate(g) for j, x in enumerate(r) if x == 1}
    t = 0
    while fresh:
        spread = {p for c in rot for p in _grid_neighbours(g, *c) if p in fresh}
        if not spread:
            return -1
        fresh -= spread
        rot |= spread
        t += 1
    return t

@s("dp.count-subsets-target")
def _(a, t):
    d = Counter({0: 1})
    for x in a:
        d += Counter({v + x: c for v, c in d.items()})
    return d[t]

@s("dp.maximal-square")
def _(m):
    best, row = 0, [0] * (len(m[0]) + 1 if m else 1)
    for line in m:
        prev = 0
        for j, x in enumerate(line, 1):
            prev, row[j] = row[j], 1 + min(prev, row[j], row[j - 1]) if x in (1, "1") else 0
            best = max(best, row[j])
    return best * best

s("tb.count-bits-dp")(lambda n: [bin(i).count("1") for i in range(n + 1)])
s("gi.meeting-rooms")(lambda v: max((sum(a <= t < b for a, b in v) for t, _e in v), default=0))
s("sw.shortest-window-sum")(lambda t, a: min((j - i for i in range(len(a)) for j in range(i + 1, len(a) + 1) if sum(a[i:j]) >= t), default=0))
s("tr.bst-kth-smallest")(lambda v, k: (lambda xs: xs[k - 1] if 0 < k <= len(xs) else -1)(sorted(x for r in levels(tree(v)) for x in r)))

@s("staff.path-sum-queries")
def _(parent, values, queries):
    def path(x):
        out = []
        while x >= 0:
            out.append(x)
            x = parent[x]
        return out
    res = []
    for a, b in queries:
        pa, pb = path(a), path(b)
        lca = next((x for x in pb if x in pa), None)
        res.append(-1 if lca is None else sum(values[x] for x in pa[:pa.index(lca)] + pb[:pb.index(lca)] + [lca]))
    return res

@s("staff.min-cut-side")
def _(n, edges, src, sink):
    cap = defaultdict(lambda: defaultdict(int))
    for u, v, c in edges:
        cap[u][v] += c
        cap[v][u] += 0
    while True:
        prev, q = {src: None}, deque([src])
        while q:
            u = q.popleft()
            for v, c in cap[u].items():
                if c > 0 and v not in prev:
                    prev[v] = u
                    q.append(v)
        if sink not in prev or sink == src:
            return sorted(prev)
        path, v = [], sink
        while prev[v] is not None:
            path.append((prev[v], v))
            v = prev[v]
        f = min(cap[u][v] for u, v in path)
        for u, v in path:
            cap[u][v] -= f
            cap[v][u] += f

s("sw.longest-at-most-k-distinct")(lambda t, k: max((j - i for i in range(len(t)) for j in range(i + 1, len(t) + 1) if len(set(t[i:j])) <= k), default=0))

@s("gr.shortest-path-binary-matrix")
def _(g):
    n = len(g)
    if not n or g[0][0]:
        return -1
    seen, q = {(0, 0)}, deque([((0, 0), 1)])
    while q:
        (i, j), d = q.popleft()
        if (i, j) == (n - 1, len(g[0]) - 1):
            return d
        for a in (i - 1, i, i + 1):
            for b in (j - 1, j, j + 1):
                if 0 <= a < n and 0 <= b < len(g[0]) and not g[a][b] and (a, b) not in seen:
                    seen.add((a, b))
                    q.append(((a, b), d + 1))
    return -1

@s("gr.dag-longest-path")
def _(n, edges):
    if not SOLUTIONS["dsa.course-schedule"](n, [[v, u] for u, v, _w in edges]):
        return -1

    @cache
    def best(v):
        return max((w + best(b) for a, b, w in edges if a == v), default=0)
    return max((best(v) for v in range(n)), default=0)

@s("gr.bellman-ford-negative")
def _(n, edges, src):
    d = [inf] * n
    d[src] = 0
    for _i in range(n - 1):
        for u, v, w in edges:
            d[v] = min(d[v], d[u] + w)
    if any(d[u] + w < d[v] for u, v, w in edges):
        return []
    return [-1 if x == inf else x for x in d]

@s("group-anagrams")
def _(words):
    g = defaultdict(list)
    for w in words:
        g["".join(sorted(w))].append(w)
    return list(g.values())

s("move-zeroes")(lambda a: sorted(a, key=lambda x: x == 0))

@s("combination-sum")
def _(c, t):
    if t == 0:
        return [[]]
    return [[x, *rest] for i, x in enumerate(c) if x <= t for rest in SOLUTIONS["dsa.combination-sum"](c[i:], t - x)]
