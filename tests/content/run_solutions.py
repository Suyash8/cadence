"""Runs every reference solution on its problem's cases and prints the outputs as JSON."""
import copy
import json
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
namespace = {}
exec((here / "solutions" / "_registry.py").read_text(), namespace)
for batch in sorted((here / "solutions").glob("batch_*.py")):
    exec(compile(batch.read_text(), str(batch), "exec"), namespace)

pack = json.loads(Path(sys.argv[1]).read_text())
out = {}
for problem in pack["items"]:
    fn = namespace["SOLUTIONS"].get(problem["id"])
    if not fn:
        continue
    results = []
    for case in problem["test_cases"]:
        try:
            value = fn(*copy.deepcopy(case["args"]))
            json.dumps(value)
            results.append({"ok": True, "value": value})
        except Exception as err:  # reported per case by the caller
            results.append({"ok": False, "error": f"{type(err).__name__}: {err}"})
    out[problem["id"]] = results
print(json.dumps(out))
