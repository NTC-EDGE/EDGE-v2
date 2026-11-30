import {
  extractRepeaterColumnsFromRules,
  parseRepeaterRowsSafe,
  serializeRepeaterRows,
} from "./evaluatorRepeaterUtils";

describe("EvaluatorRepeaterEditor utilities", () => {
  it("parses valid JSON repeater arrays, empty strings, and detects malformed legacy strings safely", () => {
    expect(parseRepeaterRowsSafe("")).toEqual({ rows: [], isMalformed: false });

    const valid = parseRepeaterRowsSafe(
      JSON.stringify([{ _id: "r1", make: "Motorola", frequency: "145.000 MHz" }])
    );
    expect(valid.isMalformed).toBe(false);
    expect(valid.rows).toHaveLength(1);
    expect(valid.rows[0]["make"]).toBe("Motorola");

    const malformed = parseRepeaterRowsSafe("Legacy plain text value");
    expect(malformed.isMalformed).toBe(true);
    expect(malformed.rows).toHaveLength(0);
  });

  it("extracts expanded column definitions and column-level accessMode from validationRules", () => {
    const rules = JSON.stringify({
      repeaterColumns: [
        { key: "make", label: "Make / Brand", type: "text", required: true },
        {
          key: "assignedFreq",
          label: "Assigned Frequency",
          type: "text",
          accessPolicy: { mode: "client_readonly" },
        },
        {
          key: "band",
          label: "Band",
          type: "select",
          options: [
            { label: "VHF", value: "VHF" },
            { label: "UHF", value: "UHF" },
          ],
        },
      ],
    });

    const cols = extractRepeaterColumnsFromRules(rules);
    expect(cols).toHaveLength(3);
    expect(cols[1].accessMode).toBe("client_readonly");
    expect(cols[2].options).toEqual([
      { label: "VHF", value: "VHF" },
      { label: "UHF", value: "UHF" },
    ]);

    const serialized = serializeRepeaterRows([{ _id: "r1", make: "Icom", extraUntouched: 42 }]);
    const reparsed = parseRepeaterRowsSafe(serialized);
    expect(reparsed.rows[0]["extraUntouched"]).toBe(42);
  });
});
