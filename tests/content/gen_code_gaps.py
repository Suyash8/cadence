"""Builds content/packs/code-gaps.json: "which line completes this function?" questions.

Each question blanks one line of a reference solution. A wrong option is kept only if
putting it in the gap makes the function fail at least one of the problem's cases (or
crash, or loop), so no offered distractor is secretly a second correct answer.

    python3 tests/content/gen_code_gaps.py            # rewrite the pack
    python3 tests/content/gen_code_gaps.py --check    # fail if the pack is stale
"""
import ast
import builtins
import copy
import json
import math
import re
import signal
import sys
import textwrap
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "content/packs/code-gaps.json"
namespace = {}
exec((ROOT / "tests/content/solutions/_registry.py").read_text(), namespace)
IMPORTS = {k for k in namespace if not k.startswith("_") and k not in ("s", "SOLUTIONS", "tree",
           "queue_tree", "queue_array", "height", "diameter", "levels", "heap_array")}

SWAPS = [
    (r" < ", " <= "), (r" <= ", " < "), (r" > ", " >= "), (r" >= ", " > "),
    (r" == ", " != "), (r" != ", " == "), (r" \+ 1\b", ""), (r" - 1\b", ""),
    (r" \+ 1\b", " - 1"), (r" - 1\b", " + 1"), (r" \+= ", " = "), (r" -= ", " = "),
    (r"\bmin\(", "max("), (r"\bmax\(", "min("), (r" and ", " or "), (r" or ", " and "),
    (r"\.popleft\(\)", ".pop()"), (r"\.pop\(\)", ".pop(0)"), (r"\[-1\]", "[0]"),
    (r"\[0\]", "[-1]"), (r"bisect_left", "bisect_right"), (r"bisect_right", "bisect_left"),
    (r" \+ ", " - "), (r" - ", " + "), (r"= 0\b", "= 1"), (r"= 1\b", "= 0"),
    (r"\bnot ", ""), (r" % ", " // "), (r" // 2\b", " // 2 + 1"), (r" \* ", " + "),
    (r"\bi \+ 1\b", "i"), (r"\bleft\b", "right"), (r"\bright\b", "left"),
]


def mutants(line):
    seen = {line}
    for pattern, repl in SWAPS:
        for match in re.finditer(pattern, line):
            new = line[: match.start()] + match.expand(repl) + line[match.end():]
            if new not in seen:
                seen.add(new)
                yield new


class Timeout(BaseException):
    pass


def alarm(*_):
    raise Timeout()


signal.signal(signal.SIGALRM, alarm)


def same(a, b, comparator):
    if comparator == "float_1e5":
        if isinstance(a, list) and isinstance(b, list):
            return len(a) == len(b) and all(same(x, y, comparator) for x, y in zip(a, b))
        if isinstance(a, (int, float)) and isinstance(b, (int, float)):
            return math.isclose(a, b, rel_tol=1e-5, abs_tol=1e-5)
    return json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True)


def passes(source, name, problem):
    try:
        env = dict(namespace)
        signal.setitimer(signal.ITIMER_REAL, 0.25)
        exec(source, env)
        for case in problem["test_cases"]:
            value = env[name](*copy.deepcopy(case["args"]))
            if not same(json.loads(json.dumps(value)), case["expected"], problem["judge_spec"]["comparator"]):
                return False
        return True
    except (Exception, Timeout, RecursionError, MemoryError):
        return False
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)


def solutions():
    """problem id -> FunctionDef, for solutions written as a decorated def."""
    for path in sorted((ROOT / "tests/content/solutions").glob("batch_*.py")):
        text = path.read_text()
        for node in ast.parse(text).body:
            if isinstance(node, ast.FunctionDef):
                for deco in node.decorator_list:
                    if isinstance(deco, ast.Call) and getattr(deco.func, "id", "") == "s":
                        segment = ast.get_source_segment(text, node)
                        yield "dsa." + deco.args[0].value, node, segment


def self_contained(node):
    local = {node.name}
    for child in ast.walk(node):
        if isinstance(child, ast.Name) and isinstance(child.ctx, ast.Store):
            local.add(child.id)
        elif isinstance(child, ast.arg):
            local.add(child.arg)
        elif isinstance(child, ast.FunctionDef):
            local.add(child.name)
    used = {c.id for stmt in node.body for c in ast.walk(stmt) if isinstance(c, ast.Name)}
    return used <= local | IMPORTS | set(dir(builtins))


def build():
    pack = json.loads((ROOT / "content/packs/dsa-problems.json").read_text())
    problems = {p["id"]: p for p in pack["items"]}
    items = []
    for problem_id, node, segment in solutions():
        problem = problems.get(problem_id)
        if not problem or problem["judge_spec"]["comparator"].startswith("unordered"):
            continue
        if not self_contained(node):
            continue
        name = problem["judge_spec"]["entry_fn"]
        source = textwrap.dedent(segment).replace(f"def {node.name}(", f"def {name}(", 1)
        lines = source.rstrip().split("\n")
        if not 4 <= len(lines) <= 22 or any(len(l) > 76 for l in lines) or not passes(source, name, problem):
            continue
        # Visit lines in a fixed per-problem order so the gap is not always the first one.
        order = sorted(range(1, len(lines)), key=lambda i: zlib.crc32(f"{problem_id}:{i}".encode()))
        made = 0
        for index in order:
            line = lines[index]
            wrong = []
            for candidate in mutants(line):
                trial = "\n".join(lines[:index] + [candidate] + lines[index + 1:])
                try:
                    compile(trial, "gap", "exec")
                except SyntaxError:
                    continue
                if not passes(trial, name, problem):
                    wrong.append(candidate.strip())
                if len(wrong) == 3:
                    break
            if len(wrong) < 3:
                continue
            correct = zlib.crc32(f"{problem_id}.{index}".encode()) % 4
            options = wrong[:]
            options.insert(correct, line.strip())
            shown = lines[:]
            shown[index] = " " * (len(line) - len(line.lstrip())) + "____"
            items.append({
                "id": f"gap.{problem_id[4:]}.{index}",
                "problem_id": problem_id,
                "subskill_id": problem["subskills"][0],
                "title": problem["title"],
                "task": problem["statement_md"].split("\n\n")[0].strip(),
                "code": "\n".join(shown),
                "options": options,
                "correct_index": correct,
            })
            made += 1
            if made == 3:
                break
    items.sort(key=lambda item: item["id"])
    return json.dumps({"version": 1, "items": items}, indent=1, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    built = build()
    if "--check" in sys.argv:
        sys.exit(0 if OUT.exists() and OUT.read_text() == built else "code-gaps.json is stale")
    OUT.write_text(built)
    print(len(json.loads(built)["items"]), "questions")
