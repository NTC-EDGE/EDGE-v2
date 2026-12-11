import {
  extractFieldDefaultValueFromRules,
  extractRepeaterColumnsFromRules,
  hydrateRepeaterRowDefaults,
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

  it("extracts repeater column defaultValue / standardValue from validationRules", () => {
    const rules = JSON.stringify({
      repeaterColumns: [
        { key: "powerOutput", label: "Power Output", type: "text", defaultValue: "25 Watts" },
        { key: "emission", label: "Emission", type: "text", standardValue: "16K0F3E" },
      ],
    });

    const cols = extractRepeaterColumnsFromRules(rules);
    expect(cols).toHaveLength(2);
    expect(cols[0]?.defaultValue).toBe("25 Watts");
    expect(cols[1]?.defaultValue).toBe("16K0F3E");
  });

  it("extracts scalar defaultValue and hydrates missing evaluator-only repeater column defaults without overwriting client values", () => {
    const scalarRules = JSON.stringify({
      defaultValue: "16K0F3E",
      accessPolicy: { mode: "client_readonly" },
    });
    expect(extractFieldDefaultValueFromRules(scalarRules)).toBe("16K0F3E");

    const repeaterRules = JSON.stringify({
      repeaterColumns: [
        { key: "make", label: "Make", type: "text" },
        {
          key: "emission",
          label: "Emission",
          type: "text",
          defaultValue: "16K0F3E",
          accessPolicy: { mode: "evaluator_only" },
        },
        {
          key: "power",
          label: "Power",
          type: "text",
          defaultValue: "25W",
        },
      ],
    });

    const submitted = JSON.stringify([
      { _id: "r1", make: "Motorola", power: "50W" },
    ]);

    const hydratedJson = hydrateRepeaterRowDefaults(submitted, repeaterRules);
    const parsed = parseRepeaterRowsSafe(hydratedJson);
    expect(parsed.rows[0]?.["make"]).toBe("Motorola");
    expect(parsed.rows[0]?.["emission"]).toBe("16K0F3E");
    expect(parsed.rows[0]?.["power"]).toBe("50W");
  });
});
