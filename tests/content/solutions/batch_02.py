s("found.stable-sort-pairs")(lambda p: sorted(p, key=lambda x: x[0]))
s("found.array-linked-list-reverse")(lambda v: v[::-1])

@s("found.fifo-queue-simulation")
def _(ops):
    q, out = deque(), []
    for op in ops:
        if op[0] == "push":
            q.append(op[1])
        else:
            out.append(q.popleft() if q else -1)
    return out

s("found.lower-bound-search")(bisect_left)

s("found.heap-array-level-order")(lambda v: [sum(r) for r in levels(tree(v))])

s("found.undirected-degree-list")(lambda n, e: [len({a + b - i for a, b in e if i in (a, b) and a != b}) for i in range(n)])
s("staff.inverted-index-conjunctive")(lambda docs, q: [i for i, d in enumerate(docs) if set(q) <= set(d.split())])
@s("staff.fenwick-range-sum")
def _(nums, ops):
    a, out = list(nums), []
    for op, x, y in ops:
        if op == "add":
            a[x] += y
        else:
            out.append(sum(a[x:y + 1]))
    return out

s("staff.kmp-all-occurrences")(lambda t, p: [i for i in range(len(t) - len(p) + 1) if p and t[i:i + len(p)] == p])

@s("staff.binary-lifting-lca")
def _(parent, queries):
    def path(x):
        out = []
        while x >= 0:
            out.append(x)
            x = parent[x]
        return out
    res = []
    for a, b in queries:
        up = set(path(a))
        res.append(next(x for x in path(b) if x in up))
    return res

@s("staff.dinic-max-flow")
def _(n, edges, src, sink):
    if src == sink:
        return 0
    cap = defaultdict(lambda: defaultdict(int))
    for u, v, c in edges:
        cap[u][v] += c
        cap[v][u] += 0
    total = 0
    while True:
        prev, q = {src: None}, deque([src])
        while q and sink not in prev:
            u = q.popleft()
            for v, c in cap[u].items():
                if c > 0 and v not in prev:
                    prev[v] = u
                    q.append(v)
        if sink not in prev:
            return total
        path, v = [], sink
        while prev[v] is not None:
            path.append((prev[v], v))
            v = prev[v]
        f = min(cap[u][v] for u, v in path)
        for u, v in path:
            cap[u][v] -= f
            cap[v][u] += f
        total += f

s("staff.bitmask-assignment-min-cost")(lambda c: min(sum(c[i][j] for i, j in enumerate(p)) for p in permutations(range(len(c)))))
s("tr.level-averages")(lambda v: [sum(r) / len(r) for r in levels(tree(v))])

@s("gr.course-order")
def _(n, pre):
    indeg, adj = [0] * n, defaultdict(list)
    for a, b in pre:
        adj[b].append(a)
        indeg[a] += 1
    heap = [i for i in range(n) if not indeg[i]]
    out = []
    while heap:
        u = heappop(heap)
        out.append(u)
        for v in adj[u]:
            indeg[v] -= 1
            if not indeg[v]:
                heappush(heap, v)
    return out if len(out) == n else []

s("hp.stream-medians")(lambda a: [(lambda w: (w[i // 2] + w[(i + 1) // 2]) / 2)(sorted(a[:i + 1])) for i in range(len(a))])

@s("gr.connected-components-dsu")
def _(n, edges):
    par = list(range(n))
    def find(x):
        while par[x] != x:
            x = par[x]
        return x
    for a, b in edges:
        par[find(a)] = find(b)
    return len({find(i) for i in range(n)})

@s("gr.signal-delay")
def _(n, edges, k):
    return SOLUTIONS["dsa.network-delay-time"](edges, n, k)

s("bt.permutations")(lambda a: [list(p) for p in permutations(sorted(a))])
s("sw.max-sum-fixed-window")(lambda a, k: max((sum(a[i:i + k]) for i in range(len(a) - k + 1)), default=None) if k > 0 else None)
s("ll.reverse-list")(lambda v: v[::-1])
s("tb.prefix-count")(lambda w, p: [sum(x.startswith(q) for x in w) for q in p])
s("found.dominant-degree")(lambda c: max((i for i, x in enumerate(c) if x), default=-1))
s("found.palindrome-alnum")(SOLUTIONS["dsa.valid-palindrome"])

@s("found.first-recurring")
def _(a):
    seen = set()
    for x in a:
        if x in seen:
            return x
        seen.add(x)

s("found.sort-by-frequency")(lambda a: sorted(a, key=lambda x: (-a.count(x), x)))
s("found.remove-value-list")(lambda v, x: [y for y in v if y != x])

@s("found.longest-run")
def _(a):
    best = cur = 0
    for i, x in enumerate(a):
        cur = cur + 1 if i and x == a[i - 1] else 1
        best = max(best, cur)
    return best

@s("found.flatten-nested")
def _(v):
    return [y for x in v for y in (_FLAT(x) if isinstance(x, list) else [x])]
_FLAT = SOLUTIONS["dsa.found.flatten-nested"]

s("found.balanced-brackets")(SOLUTIONS["dsa.valid-parentheses"])
s("found.max-depth")(lambda v: height(queue_tree(v)))

@s("found.adjacency-list")
def _(n, edges):
    g = [set() for _i in range(n)]
    for a, b in edges:
        if a != b:
            g[a].add(b)
            g[b].add(a)
    return [sorted(x) for x in g]

s("found.count-distinct")(lambda a: len(set(a)))
s("found.reverse-words")(lambda t: " ".join(t.split()[::-1]))
s("found.kth-smallest-sort")(lambda a, k: sorted(a)[k - 1])
s("bs.first-last-position")(lambda a, t: [bisect_left(a, t), bisect_right(a, t) - 1] if t in a else [-1, -1])
s("sw.max-average")(SOLUTIONS["dsa.maximum-average-subarray-i"])
s("found.middle-node")(lambda v: v[len(v) // 2] if v else None)
s("found.fast-power")(lambda b, e: b**e)

@s("found.queue-two-stacks")
def _(ops):
    q, out = deque(), []
    for op in ops:
        if op[0] == "push":
            q.append(op[1])
        else:
            out.append((q.popleft() if op[0] == "pop" else q[0]) if q else -1)
    return out

s("found.transpose-matrix")(lambda m: [list(r) for r in zip(*m)])

@s("found.halving-steps")
def _(n):
    k = 0
    while n > 0:
        n //= 2
        k += 1
    return k

s("found.floor-sqrt")(isqrt)

@s("found.adjacency-matrix")
def _(n, edges):
    g = [[0] * n for _i in range(n)]
    for a, b in edges:
        g[a][b] = g[b][a] = 1
    return g

s("found.kadane")(SOLUTIONS["dsa.maximum-subarray"])

@s("found.invert-tree")
def _(v):
    def flip(n):
        return n and [n[0], flip(n[2]), flip(n[1])]
    return heap_array(flip(tree(v)))

s("ll.reverse-between")(lambda v, a, b: v[:a - 1] + v[a - 1:b][::-1] + v[b:])
s("tr.zigzag-order")(lambda v: [r[::-1] if i % 2 else r for i, r in enumerate(levels(tree(v)))])

@s("st.simplify-path")
def _(p):
    st = []
    for part in p.split("/"):
        if part == "..":
            st[-1:] = []
        elif part not in ("", "."):
            st.append(part)
    return "/" + "/".join(st)

@s("st.remove-adjacent")
def _(t):
    st = []
    for c in t:
        if st and st[-1] == c:
            st.pop()
        else:
            st.append(c)
    return "".join(st)

@s("bs.ship-capacity")
def _(w, days):
    def need(cap):
        d, load = 1, 0
        for x in w:
            if load + x > cap:
                d, load = d + 1, 0
            load += x
        return d
    lo, hi = max(w), sum(w)
    while lo < hi:
        mid = (lo + hi) // 2
        lo, hi = (lo, mid) if need(mid) <= days else (mid + 1, hi)
    return lo

s("bs.rotated-minimum")(min)

@s("st.basic-calculator")
def _(expr):
    res, num, sign, st = 0, 0, 1, []
    for c in expr:
        if c.isdigit():
            num = num * 10 + int(c)
            continue
        res, num = res + sign * num, 0
        if c in "+-":
            sign = 1 if c == "+" else -1
        elif c == "(":
            st.append((res, sign))
            res, sign = 0, 1
        elif c == ")":
            prev, sg = st.pop()
            res = prev + sg * res
    return res + sign * num

s("tp.sort-colors")(lambda a: sorted(a))
s("tp.sorted-intersection")(lambda a, b: sorted(set(a) & set(b)))

@s("tr.build-from-traversals")
def _(pre, ino):
    def build(p, i):
        if not p:
            return None
        k = i.index(p[0])
        return [p[0], build(p[1:k + 1], i[:k]), build(p[k + 1:], i[k + 1:])]
    return queue_array(build(pre, ino))

s("tr.diameter")(lambda v: diameter(queue_tree(v)))
s("ll.merge-two-sorted")(lambda a, b: sorted(a + b))
s("hp.merge-k-lists")(lambda ls: sorted(x for l in ls for x in l))

@s("bt.word-search")
def _(board, word):
    cells = {(i, j): c for i, r in enumerate(board) for j, c in enumerate(r)}
    def go(p, k, used):
        if k == len(word):
            return True
        if p in used or cells.get(p) != word[k]:
            return False
        i, j = p
        return any(go(q, k + 1, used | {p}) for q in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1))) or k + 1 == len(word)
    return not word or any(go(p, 0, frozenset()) for p in cells)
