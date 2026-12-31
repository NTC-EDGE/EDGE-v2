// @ts-expect-error - bun test runtime module
import { describe, it, expect } from "bun:test";
import { FormField } from "../types";
import {
  addFieldForOption,
  addFieldInsideBranchSection,
  addSectionForOption,
} from "../utils/optionBranchUtils";
import {
  analyzeFieldRepeaterConversion,
  convertFieldType,
  convertSectionToRepeater,
  isRepeaterColumnVisible,
  pruneHiddenRepeaterRowValues,
  unpackRepeaterToSectionFields,
} from "../utils/fieldConversions";
import { convertSchemaToBackendSections } from "../utils/schemaToBackend";
import { convertBackendFormToSchema } from "../utils/schemaFromBackend";

describe("Dropdown with Conditional Option Branches -> Repeater Conversion", () => {
  const buildBranchedDropdownForm = (): { fields: FormField[]; dropdownId: string } => {
    const dropdownId = "11111111-1111-1111-1111-111111111111";
    const base: FormField[] = [
      { id: "sec-main", type: "section-header", label: "Equipment", sectionTitle: "Equipment", required: false },
      {
        id: dropdownId,
        type: "select",
        label: "Equipment Category",
        required: true,
        options: [
          { id: "o1", label: "Radio", value: "Radio" },
          { id: "o2", label: "Antenna", value: "Antenna" },
        ],
      },
      { id: "22222222-2222-2222-2222-222222222222", type: "text", label: "General Remarks", required: false },
    ];

    // Add direct branch fields for Option 1 ("Radio")
    const s1 = addFieldForOption(base, dropdownId, "Radio", "text");
    const withRadioLabel = s1.fields.map((f) =>
      f.id === s1.newFieldId ? { ...f, label: "Frequency Range", required: true } : f
    );

    // Add a conditional branch section with 2 child fields for Option 1 ("Radio")
    const s2 = addSectionForOption(withRadioLabel, dropdownId, "Radio", "Radio Technical Specs", {
      starterFieldType: "number",
    });
    const withPowerLabel = s2.fields.map((f) =>
      f.id === s2.starterFieldId ? { ...f, label: "Output Power (W)", required: true } : f
    );
    const s3 = addFieldInsideBranchSection(withPowerLabel, s2.sectionHeaderId, "select");
    const withSubDropdown = (s3?.fields ?? withPowerLabel).map((f) =>
      f.id === s3?.newFieldId
        ? {
            ...f,
            label: "Modulation Type",
            options: [
              { id: "m1", label: "FM", value: "FM" },
              { id: "m2", label: "Digital", value: "Digital" },
            ],
          }
        : f
    );

    // Add a 2nd-level nested branch field under "Modulation Type" = "Digital"
    const s4 = addFieldForOption(withSubDropdown, s3?.newFieldId ?? "", "Digital", "text");
    const withNestedField = s4.fields.map((f) =>
      f.id === s4.newFieldId ? { ...f, label: "Digital Standard" } : f
    );

    // Add direct branch field for Option 2 ("Antenna")
    const s5 = addFieldForOption(withNestedField, dropdownId, "Antenna", "number");
    const finalFields = s5.fields.map((f) =>
      f.id === s5.newFieldId ? { ...f, label: "Antenna Gain (dBi)", required: true } : f
    );

    return { fields: finalFields, dropdownId };
  };

  it("analyzes branch fields and branch sections prior to converting a dropdown to a repeater", () => {
    const { fields, dropdownId } = buildBranchedDropdownForm();
    const analysis = analyzeFieldRepeaterConversion(fields, dropdownId);

    expect(analysis.hasBranches).toBe(true);
    expect(analysis.branchFieldCount).toBe(5);
    expect(analysis.branchSectionCount).toBe(1);
    expect(analysis.optionSummaries.map((s) => s.optionValue)).toEqual(["Radio", "Digital", "Antenna"]);
  });

  it("pulls all child branch fields, branch sections, and nested branches into the Repeater with per-row conditions", () => {
    const { fields, dropdownId } = buildBranchedDropdownForm();

    const result = convertFieldType(fields, dropdownId, "repeater");

    expect(result.mintedFreshId).toBe(true);
    expect(result.absorbedBranchCount).toBe(5);
    expect(result.absorbedSectionCount).toBe(1);

    // Remaining top-level fields: section-header, the new Repeater, and untouched "General Remarks"
    expect(result.fields).toHaveLength(3);
    expect(result.fields[0].type).toBe("section-header");
    expect(result.fields[1].id).toBe(result.newFieldId);
    expect(result.fields[1].type).toBe("repeater");
    expect(result.fields[2].label).toBe("General Remarks");

    const cols = result.fields[1].repeaterColumns ?? [];
    expect(cols).toHaveLength(6);
    expect(cols.map((c) => c.label)).toEqual([
      "Equipment Category",
      "Frequency Range",
      "Output Power (W)",
      "Modulation Type",
      "Digital Standard",
      "Antenna Gain (dBi)",
    ]);

    const rootCol = cols[0];
    expect(rootCol.type).toBe("select");
    expect(rootCol.condition).toBeUndefined();

    const freqCol = cols[1];
    expect(freqCol.condition).toEqual({
      columnKey: rootCol.key,
      operator: "equals",
      value: "Radio",
    });

    const powerCol = cols[2];
    expect(powerCol.condition).toEqual({
      columnKey: rootCol.key,
      operator: "equals",
      value: "Radio",
    });
    expect(powerCol.branchSectionTitle).toBe("Radio Technical Specs");

    const modCol = cols[3];
    expect(modCol.type).toBe("select");
    expect(modCol.condition).toEqual({
      columnKey: rootCol.key,
      operator: "equals",
      value: "Radio",
    });

    const nestedDigitalCol = cols[4];
    expect(nestedDigitalCol.condition).toEqual({
      columnKey: modCol.key,
      operator: "equals",
      value: "Digital",
    });

    const antennaCol = cols[5];
    expect(antennaCol.condition).toEqual({
      columnKey: rootCol.key,
      operator: "equals",
      value: "Antenna",
    });
  });

  it("evaluates per-row conditional visibility independently and prunes hidden values on option switch", () => {
    const { fields, dropdownId } = buildBranchedDropdownForm();
    const result = convertFieldType(fields, dropdownId, "repeater");
    const cols = result.fields[1].repeaterColumns ?? [];

    const rootKey = cols[0].key;
    const freqKey = cols[1].key;
    const modKey = cols[3].key;
    const digitalKey = cols[4].key;
    const antennaKey = cols[5].key;

    // Row 1: selects Radio -> Digital
    const row1 = {
      [rootKey]: "Radio",
      [freqKey]: "144-148 MHz",
      [modKey]: "Digital",
      [digitalKey]: "DMR",
    };
    expect(cols.filter((c) => isRepeaterColumnVisible(c, cols, row1)).map((c) => c.label)).toEqual([
      "Equipment Category",
      "Frequency Range",
      "Output Power (W)",
      "Modulation Type",
      "Digital Standard",
    ]);

    // Row 2: selects Antenna -> only root + Antenna Gain visible
    const row2 = { [rootKey]: "Antenna", [antennaKey]: "6" };
    expect(cols.filter((c) => isRepeaterColumnVisible(c, cols, row2)).map((c) => c.label)).toEqual([
      "Equipment Category",
      "Antenna Gain (dBi)",
    ]);

    // Switching Row 1 from Radio -> Antenna clears stale Frequency, Modulation, and nested Digital Standard!
    const switchedRow1 = pruneHiddenRepeaterRowValues(cols, { ...row1, [rootKey]: "Antenna" });
    expect(switchedRow1[freqKey]).toBe("");
    expect(switchedRow1[modKey]).toBe("");
    expect(switchedRow1[digitalKey]).toBe("");
    expect(switchedRow1[rootKey]).toBe("Antenna");
  });

  it("round-trips RepeaterColumn conditions through backend DTO serialization and unpacks back to branched fields", () => {
    const { fields, dropdownId } = buildBranchedDropdownForm();
    const converted = convertFieldType(fields, dropdownId, "repeater");

    // 1. Backend Save -> Reload round-trip
    const backendSections = convertSchemaToBackendSections(converted.fields);
    const reloaded = convertBackendFormToSchema({ formId: "form-1", sections: backendSections });
    const reloadedRepeater = reloaded.fields.find((f) => f.type === "repeater");
    expect(reloadedRepeater).toBeDefined();
    const reloadedCols = reloadedRepeater?.repeaterColumns ?? [];
    expect(reloadedCols).toHaveLength(6);
    expect(reloadedCols[1].condition?.value).toBe("Radio");
    expect(reloadedCols[2].branchSectionTitle).toBe("Radio Technical Specs");
    expect(reloadedCols[4].condition?.value).toBe("Digital");
    expect(reloadedCols[5].condition?.value).toBe("Antenna");

    // 2. Unpack Repeater -> restores normal dropdown + conditional branch fields with valid fieldDependencies!
    const unpacked = unpackRepeaterToSectionFields(reloaded.fields, reloadedRepeater?.id ?? "");
    expect(unpacked).not.toBeNull();
    const unpackedDropdown = unpacked?.fields.find((f) => f.label === "Equipment Category");
    const unpackedFreq = unpacked?.fields.find((f) => f.label === "Frequency Range");
    const unpackedMod = unpacked?.fields.find((f) => f.label === "Modulation Type");
    const unpackedDigital = unpacked?.fields.find((f) => f.label === "Digital Standard");

    expect(unpackedFreq?.condition?.fieldDependencies?.[0]).toEqual({
      fieldKey: unpackedDropdown?.fieldKey,
      operator: "equals",
      value: "Radio",
    });
    expect(unpackedDigital?.condition?.fieldDependencies?.[0]).toEqual({
      fieldKey: unpackedMod?.fieldKey,
      operator: "equals",
      value: "Digital",
    });
  });

  it("preserves intra-section branch conditions and absorbs external branch sections when converting a section to a repeater", () => {
    const { fields } = buildBranchedDropdownForm();
    const convertedSec = convertSectionToRepeater(fields, "sec-main");
    expect(convertedSec).not.toBeNull();

    // External branch section "Radio Technical Specs" was absorbed cleanly (only sec-main remains)
    const sectionHeaders = (convertedSec?.fields ?? []).filter((f) => f.type === "section-header");
    expect(sectionHeaders).toHaveLength(1);

    const repeater = convertedSec?.fields.find((f) => f.id === convertedSec.repeaterFieldId);
    const cols = repeater?.repeaterColumns ?? [];
    const rootCol = cols.find((c) => c.label === "Equipment Category");
    const freqCol = cols.find((c) => c.label === "Frequency Range");
    const powerCol = cols.find((c) => c.label === "Output Power (W)");

    expect(rootCol).toBeDefined();
    expect(freqCol?.condition).toEqual({
      columnKey: rootCol?.key,
      operator: "equals",
      value: "Radio",
    });
    expect(powerCol?.condition).toEqual({
      columnKey: rootCol?.key,
      operator: "equals",
      value: "Radio",
    });
  });
});
