"""Reference solutions for content/packs/dsa-problems.json. Kept under tests/ so they never ship."""
from bisect import bisect_left, bisect_right, insort
from collections import Counter, OrderedDict, defaultdict, deque
from functools import cache, reduce
from heapq import heapify, heappop, heappush, heapreplace
from itertools import accumulate, combinations, permutations, product
from math import ceil, comb, factorial, gcd, inf, isqrt

SOLUTIONS = {}


def s(problem_id):
    def add(fn):
        assert problem_id not in SOLUTIONS, problem_id
        SOLUTIONS["dsa." + problem_id] = fn
        return fn

    return add


def tree(values):
    """Heap-style level order (children of i at 2i+1 and 2i+2) to nested [value, left, right]."""

    def node(i):
        if i >= len(values) or values[i] is None:
            return None
        return [values[i], node(2 * i + 1), node(2 * i + 2)]

    return node(0)


def queue_tree(values):
    """Queue-style serialisation: a null node has no child slots."""
    if not values or values[0] is None:
        return None
    root = [values[0], None, None]
    queue, i = deque([root]), 1
    while queue and i < len(values):
        parent = queue.popleft()
        for side in (1, 2):
            if i < len(values) and values[i] is not None:
                parent[side] = [values[i], None, None]
                queue.append(parent[side])
            i += 1
    return root


def queue_array(root):
    """The reverse of queue_tree(), with trailing nulls removed."""
    out, queue = [], deque([root])
    while queue:
        n = queue.popleft()
        out.append(n[0] if n else None)
        if n:
            queue.extend(n[1:])
    while out and out[-1] is None:
        out.pop()
    return out


def height(n):
    return 0 if not n else 1 + max(height(n[1]), height(n[2]))


def diameter(n):
    if not n:
        return 0
    return max(height(n[1]) + height(n[2]), diameter(n[1]), diameter(n[2]))


def levels(root):
    out, row = [], [root] if root else []
    while row:
        out.append([n[0] for n in row])
        row = [c for n in row for c in n[1:] if c]
    return out


def heap_array(root):
    """The reverse of tree(), with trailing empty slots removed."""
    out, queue = {}, [(root, 0)]
    for n, i in queue:
        if n:
            out[i] = n[0]
            queue += [(n[1], 2 * i + 1), (n[2], 2 * i + 2)]
    return [out.get(i) for i in range(max(out, default=-1) + 1)]
