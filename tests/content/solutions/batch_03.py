

def _cooldown(p):
    hold, sold, rest = -inf, -inf, 0
    for x in p:
        hold, sold, rest = max(hold, rest - x), hold + x, max(rest, sold)
    return max(rest, sold, 0)

s("dp.stock-cooldown")(_cooldown)

s("dp.profit-with-cooldown")(_cooldown)

def _range_ops(a, ops):
    out = []
    for op in ops:
        if op[0] == "add":
            for i in range(op[1], op[2] + 1):
                a[i] += op[3]
        else:
            out.append(sum(a[op[1]:op[2] + 1]))
    return out

s("staff.segment-range-add")(lambda n, ops: _range_ops([0] * n, ops))
s("staff.sum-over-subsets")(lambda n, f: [sum(f[s_] for s_ in range(len(f)) if s_ & m == s_) for m in range(len(f))])

def _occurrences(t, p):
    return [i for i in range(len(t) - len(p) + 1) if t[i:i + len(p)] == p]

s("staff.kmp-occurrences")(_occurrences)
s("staff.inverted-index-and")(lambda docs, qs: [[i for i, d in enumerate(docs) if set(q) <= set(d.split())] for q in qs])
s("found.nested-loop-ops")(lambda n: n * (n - 1) // 2)

@s("found.spiral-order")
def _(m):
    out = []
    while m:
        out += m[0]
        m = [list(r) for r in zip(*m[1:])][::-1]
    return out

s("found.char-frequency")(lambda t: [list(p) for p in sorted(Counter(t).items(), key=lambda p: (-p[1], p[0]))])
s("found.longest-consecutive")(SOLUTIONS["dsa.longest-consecutive-sequence"])
s("found.missing-number")(lambda a: len(a) * (len(a) + 1) // 2 - sum(a))
s("found.hanoi-moves")(lambda n: 2**n - 1)
s("found.sort-words-by-length")(lambda w: sorted(w, key=lambda x: (len(x), x)))
s("found.remove-nth-from-end")(lambda v, n: v[:len(v) - n] + v[len(v) - n + 1:])
s("found.postfix-eval")(SOLUTIONS["dsa.evaluate-reverse-polish-notation"])
s("found.first-bad-version")(lambda n, bad: bad)
s("found.same-tree")(lambda a, b: queue_tree(a) == queue_tree(b))
s("found.component-count")(SOLUTIONS["dsa.gr.connected-components-dsu"])
s("ah.range-sum-queries")(lambda a, q: [sum(a[i:j + 1]) for i, j in q])
s("bs.peak-element")(lambda a: a.index(max(a)) if a else -1)
s("ll.swap-pairs")(lambda v: [x for i in range(0, len(v), 2) for x in v[i:i + 2][::-1]])
s("ah.rotate-matrix-90")(lambda m: [list(r) for r in zip(*m[::-1])])
s("sw.nearby-duplicate")(lambda a, k: any(a[i] in a[i + 1:i + k + 1] for i in range(len(a))))
s("tr.right-side-view")(lambda v: [r[-1] for r in levels(tree(v))])

@s("ah.group-by-digit-sum")
def _(a):
    g = defaultdict(list)
    for x in a:
        g[sum(map(int, str(abs(x))))].append(x)
    return [[k, g[k]] for k in sorted(g)]

@s("st.asteroid-collision")
def _(a):
    st = []
    for x in a:
        while st and x < 0 < st[-1]:
            if st[-1] < -x:
                st.pop()
                continue
            if st[-1] == -x:
                st.pop()
            break
        else:
            st.append(x)
    return st

@s("tp.two-sum-sorted")
def _(a, t):
    i, j = 0, len(a) - 1
    while i < j:
        if a[i] + a[j] == t:
            return [i, j]
        i, j = (i + 1, j) if a[i] + a[j] < t else (i, j - 1)
    return []

s("tp.dedupe-sorted-in-place")(lambda a: len(set(a)))

@s("hp.capital-selection")
def _(k, w, profits, capital):
    todo = sorted(zip(capital, profits))
    heap, i = [], 0
    for _i in range(k):
        while i < len(todo) and todo[i][0] <= w:
            heappush(heap, -todo[i][1])
            i += 1
        if not heap:
            break
        w -= heappop(heap)
    return w

@s("ll.reorder-interleave")
def _(v):
    out, i, j = [], 0, len(v) - 1
    while i <= j:
        out.append(v[i])
        if i != j:
            out.append(v[j])
        i, j = i + 1, j - 1
    return out

@s("st.expression-precedence")
def _(e):
    st, num, op = [], 0, "+"
    for c in e.replace(" ", "") + "+":
        if c.isdigit():
            num = num * 10 + int(c)
            continue
        if op == "+":
            st.append(num)
        elif op == "-":
            st.append(-num)
        elif op == "*":
            st.append(st.pop() * num)
        else:
            st.append(int(st.pop() / num))
        num, op = 0, c
    return sum(st)

def _edges_mst(n, edges):
    par = list(range(n))
    def find(x):
        while par[x] != x:
            x = par[x]
        return x
    chosen = []
    for u, v, w in sorted(edges, key=lambda e: (e[2], min(e[:2]), max(e[:2]))):
        a, b = find(u), find(v)
        if a != b:
            par[a] = b
            chosen.append((u, v, w))
    return chosen

@s("gr.kruskal-total-weight")
def _(n, edges):
    c = _edges_mst(n, edges)
    return sum(w for *_e, w in c) if len(c) == max(n - 1, 0) else -1

@s("gr.mst-edge-list")
def _(n, edges):
    c = _edges_mst(n, edges)
    return [sorted((u, v)) for u, v, _w in c] if len(c) == max(n - 1, 0) else []

@s("gr.connect-points-manhattan")
def _(points):
    n = len(points)
    edges = [(i, j, abs(points[i][0] - points[j][0]) + abs(points[i][1] - points[j][1])) for i, j in combinations(range(n), 2)]
    return sum(w for *_e, w in _edges_mst(n, edges))

s("bs.rotated-search-duplicates")(lambda a, t: t in a)

def _from_post(post, ino):
    if not post:
        return None
    k = ino.index(post[-1])
    return [post[-1], _from_post(post[:k], ino[:k]), _from_post(post[k:-1], ino[k + 1:])]

s("tr.build-from-postorder")(lambda post, ino: queue_array(_from_post(post, ino)))
s("st.largest-rectangle")(lambda h: max((min(h[i:j]) * (j - i) for i in range(len(h)) for j in range(i + 1, len(h) + 1)), default=0))
s("hp.k-closest-points")(lambda p, k: sorted(p, key=lambda q: (q[0] ** 2 + q[1] ** 2, q))[:k])
s("tb.trie-wildcard")(lambda words, p: sorted(w for w in set(words) if len(w) == len(p) and all(b in (".", a) for a, b in zip(w, p))))

@s("staff.tfidf-ranking")
def _(docs, query):
    from math import log
    split, terms = [d.split() for d in docs], set(query)
    df = {q: sum(q in w for w in split) for q in terms}
    idf = {q: log((len(docs) + 1) / (df[q] + 1)) + 1 for q in terms}
    score = [(round(sum(w.count(q) * idf[q] for q in terms), 6), i) for i, w in enumerate(split)]
    return [i for sc, i in sorted(score, key=lambda p: (-p[0], p[1])) if sc > 0]

@s("gr.accounts-merge")
def _(accounts):
    groups = []
    for name, *mails in accounts:
        cur = set(mails)
        for g in [g for g in groups if g[1] & cur]:
            cur |= g[1]
            groups.remove(g)
        groups.append((name, cur))  # the last listed name wins
    return sorted([name, *sorted(m)] for name, m in groups)

@s("bs.split-array-minimax")
def _(a, m):
    def parts(cap):
        n, load = 1, 0
        for x in a:
            if load + x > cap:
                n, load = n + 1, 0
            load += x
        return n
    lo, hi = max(a), sum(a)
    while lo < hi:
        mid = (lo + hi) // 2
        lo, hi = (lo, mid) if parts(mid) <= m else (mid + 1, hi)
    return lo

s("tp.list-palindrome")(lambda v: v == v[::-1])

@s("tr.max-path-sum")
def _(v):
    best = -inf
    def gain(n):
        nonlocal best
        if not n:
            return 0
        a, b = max(gain(n[1]), 0), max(gain(n[2]), 0)
        best = max(best, n[0] + a + b)
        return n[0] + max(a, b)
    gain(tree(v))
    return 0 if best == -inf else best

s("tb.single-number-two")(lambda a: sorted(x for x, c in Counter(a).items() if c == 1))

@s("tr.bst-delete")
def _(v, key):
    def delete(n, k):
        if not n:
            return None
        if k < n[0]:
            n[1] = delete(n[1], k)
        elif k > n[0]:
            n[2] = delete(n[2], k)
        else:
            if not n[1] or not n[2]:
                return n[1] or n[2]
            m = n[2]
            while m[1]:
                m = m[1]
            n[0] = m[0]
            n[2] = delete(n[2], m[0])
        return n
    return heap_array(delete(tree(v), key))

@s("gi.max-nonoverlap")
def _(v):
    end, n = -inf, 0
    for a, b in sorted(v, key=lambda x: x[1]):
        if a >= end:
            n, end = n + 1, b
    return n

@s("gr.shortest-cycle")
def _(n, edges):
    best = inf
    for k, (a, b) in enumerate(edges):
        adj = defaultdict(list)
        for j, (u, v) in enumerate(edges):
            if j != k:
                adj[u].append(v)
                adj[v].append(u)
        dist, q = {a: 0}, deque([a])
        while q:
            u = q.popleft()
            for v in adj[u]:
                if v not in dist:
                    dist[v] = dist[u] + 1
                    q.append(v)
        if b in dist:
            best = min(best, dist[b] + 1)
    return -1 if best == inf else best

s("sw.min-window-k-distinct")(lambda t, k: 0 if k == 0 else next((w for w in range(1, len(t) + 1) if any(len(set(t[i:i + w])) >= k for i in range(len(t) - w + 1))), -1))

@s("bt.partition-k-subsets")
def _(nums, k):
    total = sum(nums)
    if k <= 0 or total % k:
        return False
    target = total // k
    if target == 0:
        return True

    @cache
    def go(used, load):
        if used == (1 << len(nums)) - 1:
            return True
        return any(go(used | 1 << i, (load + x) % target) for i, x in enumerate(nums) if not used >> i & 1 and load + x <= target)

    return go(0, 0)

@s("dp.unbounded-knapsack")
def _(cap, w, v):
    d = [0] * (cap + 1)
    for c in range(1, cap + 1):
        d[c] = max([d[c - 1]] + [d[c - a] + b for a, b in zip(w, v) if 0 < a <= c])
    return d[cap]

@s("gi.min-jumps")
def _(a):
    d = [0] + [inf] * (len(a) - 1)
    for i, x in enumerate(a):
        for j in range(i + 1, min(len(a), i + x + 1)):
            d[j] = min(d[j], d[i] + 1)
    return -1 if not a or d[-1] == inf else d[-1]

@s("hp.smallest-range-k-lists")
def _(lists):
    items = sorted((x, i) for i, l in enumerate(lists) for x in l)
    have, lo, best = Counter(), 0, None
    for x, i in items:
        have[i] += 1
        while len(have) == len(lists):
            y, j = items[lo]
            if best is None or x - y < best[1] - best[0]:
                best = [y, x]
            have[j] -= 1
            if not have[j]:
                del have[j]
            lo += 1
    return best

@s("staff.min-cost-flow")
def _(n, edges, src, sink, need):
    graph = defaultdict(list)
    for u, v, c, w in edges:
        graph[u].append([v, c, w, len(graph[v])])
        graph[v].append([u, 0, -w, len(graph[u]) - 1])
    flow = cost = 0
    while flow < need:
        dist, prev = {src: 0}, {}
        for _i in range(n):
            for u in list(dist):
                for k, (v, c, w, _r) in enumerate(graph[u]):
                    if c and dist[u] + w < dist.get(v, inf):
                        dist[v], prev[v] = dist[u] + w, (u, k)
        if sink not in dist or sink == src:
            break
        path, v = [], sink
        while v != src:
            path.append(prev[v])
            v = prev[v][0]
        f = min([need - flow] + [graph[u][k][1] for u, k in path])
        for u, k in path:
            e = graph[u][k]
            e[1] -= f
            graph[e[0]][e[3]][1] += f
        flow += f
        cost += f * dist[sink]
    return cost if flow == need else -1

@s("staff.z-array")
def _(t):
    def lcp(i):
        n = 0
        while i + n < len(t) and t[n] == t[i + n]:
            n += 1
        return n
    return [lcp(i) for i in range(len(t))]

@s("staff.lca-sparse-table")
def _(n, edges, queries):
    adj = defaultdict(list)
    for a, b in edges:
        adj[a].append(b)
        adj[b].append(a)
    par, stack = {0: -1}, [0]
    while stack:
        u = stack.pop()
        for v in adj[u]:
            if v not in par:
                par[v] = u
                stack.append(v)
    return SOLUTIONS["dsa.staff.binary-lifting-lca"]([par.get(i, -1) for i in range(n)], queries)

s("staff.merge-sort-tree-count")(lambda a, q: [sum(x <= v for x in a[l:r + 1]) for l, r, v in q])

@s("staff.hamiltonian-path-subset")
def _(d):
    n = len(d)

    @cache
    def go(mask, u):
        if mask == (1 << n) - 1:
            return 0
        return min((d[u][v] + go(mask | 1 << v, v) for v in range(n) if not mask >> v & 1 and d[u][v] >= 0), default=inf)

    best = go(1, 0)
    return -1 if best == inf else best

s("bs.rotated-min-duplicates")(lambda a: next((i for i in range(1, len(a)) if a[i - 1] > a[i]), 0) if a else -1)
