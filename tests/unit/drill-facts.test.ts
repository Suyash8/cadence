import { describe, expect, it } from "vitest";
import {
  assembleStatement,
  buildFactsBlock,
  checkDrillSelfConsistency,
  deriveDrillFacts,
  describeValue,
  stripInputDefinitions,
} from "@/domain/engine/drill-facts";

const namedCases = [
  {
    id: "tc_1",
    input_json: '{"Len":[3,1,2],"limit":5}',
    expected_json: "2",
    is_sample: true,
  },
  {
    id: "tc_2",
    input_json: '{"Len":[1],"limit":1}',
    expected_json: "1",
    is_sample: true,
  },
];

describe("facts are read from the cases, never from the prose", () => {
  it("labels each named input by the kind of value the case actually passes", () => {
    const facts = deriveDrillFacts(namedCases);
    const len = facts.inputs.find((i) => i.name === "Len");
    const limit = facts.inputs.find((i) => i.name === "limit");
    expect(len?.kind).toBe("array of integers");
    expect(limit?.kind).toBe("integer");
  });

  it("builds the first worked example from the first runnable case", () => {
    const facts = deriveDrillFacts(namedCases);
    expect(facts.example).toEqual({
      input: '{"Len":[3,1,2],"limit":5}',
      expected: "2",
    });
  });

  it("invents no names for a positional case", () => {
    const facts = deriveDrillFacts([
      { id: "a", input_json: "[[1,2],3]", expected_json: "4", is_sample: true },
    ]);
    expect(facts.inputs).toEqual([]);
    expect(facts.example?.input).toBe("[[1,2],3]");
  });

  it("counts only cases that parse into arguments and an expected value", () => {
    const facts = deriveDrillFacts([
      { id: "a", input_json: "not json", expected_json: "1", is_sample: true },
      { id: "b", input_json: "[]", expected_json: "0", is_sample: true },
    ]);
    expect(facts.runnableCases.map((c) => c.id)).toEqual(["b"]);
  });

  it("describes value kinds", () => {
    expect(describeValue(1)).toBe("integer");
    expect(describeValue(1.5)).toBe("number");
    expect(describeValue("x")).toBe("string");
    expect(describeValue(true)).toBe("boolean");
    expect(describeValue([1, 2])).toBe("array of integers");
    expect(describeValue(["a"])).toBe("array of strings");
    expect(describeValue(null)).toBe("null");
  });
});

describe("the parts that must be true are generated, not quoted", () => {
  it("drops a sentence that defines an input as something the cases contradict", () => {
    const statement = "Len is the capacity of the truck. Return how many loads fit.";
    const { statement: stripped, removed } = stripInputDefinitions(statement, ["Len", "limit"]);
    expect(removed).toHaveLength(1);
    expect(stripped).not.toContain("capacity");
    expect(stripped).toContain("Return how many loads fit.");
  });

  it("keeps sentences that merely mention an input", () => {
    const statement = "Given an array Len and an integer limit, count the loads that fit.";
    const { statement: stripped, removed } = stripInputDefinitions(statement, ["Len", "limit"]);
    expect(removed).toHaveLength(0);
    expect(stripped).toContain("count the loads that fit");
  });

  it("leaves fenced code and paragraph breaks alone", () => {
    const statement = "Solve it.\n\n```python\ndef f(Len):\n    pass\n```\n";
    const { statement: stripped } = stripInputDefinitions(statement, ["Len"]);
    expect(stripped).toContain("```python");
    expect(stripped).toContain("def f(Len):");
    expect(stripped).toContain("\n\n");
  });

  it("renders the Inputs block and the input constraint from the cases", () => {
    const facts = deriveDrillFacts(namedCases);
    const block = buildFactsBlock(facts);
    expect(block.markdown).toContain("### Inputs");
    expect(block.markdown).toContain("`Len` (array of integers)");
    expect(block.markdown).toContain("### Example 1");
    expect(block.constraint).toBe("Inputs: `Len` (array of integers), `limit` (integer).");
  });

  it("assembles a statement where the false definition cannot survive", () => {
    const facts = deriveDrillFacts(namedCases);
    const final = assembleStatement("Len is the capacity of the truck. Pack the boxes.", facts);
    expect(final).not.toContain("capacity");
    expect(final).toContain("`Len` (array of integers)");
    expect(final).toContain("Pack the boxes.");
  });
});

describe("the structural gate", () => {
  it("rejects a drill with fewer than two runnable cases", () => {
    const cases = [namedCases[0]!];
    const facts = deriveDrillFacts(cases);
    const issues = checkDrillSelfConsistency({
      statement: "Given Len and limit, pack the boxes.",
      testCases: cases,
      facts,
    });
    expect(issues.join(" ")).toContain("at least 2");
  });

  it("rejects a statement that never names an input its cases use", () => {
    const facts = deriveDrillFacts(namedCases);
    const issues = checkDrillSelfConsistency({
      statement: "Pack as many boxes as possible.",
      testCases: namedCases,
      facts,
    });
    expect(issues.join(" ")).toContain('"Len"');
  });

  it("passes a drill that names its inputs and has two runnable cases", () => {
    const facts = deriveDrillFacts(namedCases);
    const issues = checkDrillSelfConsistency({
      statement: "Given Len and limit, return the number of loads.",
      testCases: namedCases,
      facts,
    });
    expect(issues).toEqual([]);
  });

  it("rejects a case that expects its own input back", () => {
    const cases = [
      { id: "a", input_json: '{"Len":[1]}', expected_json: '{"Len":[1]}', is_sample: true },
      { id: "b", input_json: '{"Len":[2]}', expected_json: "1", is_sample: true },
    ];
    const facts = deriveDrillFacts(cases);
    const issues = checkDrillSelfConsistency({
      statement: "Given Len, return the number of loads.",
      testCases: cases,
      facts,
    });
    expect(issues.join(" ")).toContain("no observable result");
  });
});
