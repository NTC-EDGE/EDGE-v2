import { createEmptyRow, parseInitialRows } from "./formRepeaterUtils";
import { FormRepeaterColumn } from "./formRepeaterTypes";

describe("FormRepeater column standard value (defaultValue)", () => {
  it("prefills new empty rows with configured defaultValue for each column", () => {
    const cols: FormRepeaterColumn[] = [
      { key: "stationClass", label: "Station Class", type: "select", defaultValue: "FX" },
      { key: "powerOutput", label: "Power Output", type: "text", defaultValue: "25 Watts" },
      { key: "remarks", label: "Remarks", type: "text" },
    ];

    const row = createEmptyRow(cols);
    expect(row.stationClass).toBe("FX");
    expect(row.powerOutput).toBe("25 Watts");
    expect(row.remarks).toBe("");

    const initialRows = parseInitialRows("", cols);
    expect(initialRows).toHaveLength(1);
    expect(initialRows[0]?.stationClass).toBe("FX");
    expect(initialRows[0]?.powerOutput).toBe("25 Watts");
  });
});
