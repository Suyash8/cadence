_GROWTH = ["1", "logn", "n", "nlogn", "n2", "2n"]
s("found.dominant-growth-term")(lambda terms: max(terms, key=_GROWTH.index))
s("found.rotate-array-k")(lambda a, k: a[-k % len(a):] + a[:-k % len(a)] if a else [])

@s("found.run-length-encode")
def _(t):
    from itertools import groupby
    return "".join(f"{c}{len(list(g))}" for c, g in groupby(t))

s("found.first-unique-char")(lambda t: next((i for i, c in enumerate(t) if t.count(c) == 1), -1))
s("found.max-consecutive-ones")(lambda a: max(map(len, "".join(map(str, a)).split("0"))))

@s("found.nested-list-depth-sum")
def _(v, depth=1):
    return sum(_DEPTH(x, depth + 1) if isinstance(x, list) else x * depth for x in v)
_DEPTH = SOLUTIONS["dsa.found.nested-list-depth-sum"]

def _bit_positions(word, hashes, size):
    return [sum((ord(c) * (31 + 2 * j) ** i) for i, c in enumerate(word)) % size for j in range(hashes)]

@s("staff.bloom-filter-membership")
def _(m, k, inserted, queries):
    bits = {p for w in inserted for p in _bit_positions(w, k, m)}
    return [all(p in bits for p in _bit_positions(q, k, m)) for q in queries]

@s("staff.count-min-sketch")
def _(d, w, words, queries):
    rows = [Counter() for _i in range(d)]
    for word in words:
        for row, p in zip(rows, _bit_positions(word, d, w)):
            row[p] += 1
    return [min(row[p] for row, p in zip(rows, _bit_positions(q, d, w))) for q in queries]
