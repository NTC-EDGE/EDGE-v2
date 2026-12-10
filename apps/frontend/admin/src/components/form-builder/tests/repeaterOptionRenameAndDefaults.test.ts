// @ts-expect-error - bun test runtime module
import { describe, it, expect } from "bun:test";
import { FormField, RepeaterColumn } from "../types";
import { applyRepeaterOptionRename } from "../utils/repeaterColumnHelpers";
import { parseRepeaterColumns } from "../utils/fieldParsers";
import { convertSchemaToBackendSections } from "../utils/schemaToBackend";
import { convertBackendFormToSchema } from "../utils/schemaFromBackend";

describe("Repeater option renaming & column standard value (defaultValue)", () => {
  it("atomically updates option label AND cascades to child branch condition & defaultValue without losing keystrokes", () => {
    const initial: RepeaterColumn[] = [
      {
        id: "col-parent",
        key: "mode",
        label: "Mode",
        type: "select",
        options: [{ id: "opt-1", label: "Option 1", value: "Option 1" }],
      },
      {
        id: "col-branch-dropdown",
        key: "subMode",
        label: "Sub Mode",
        type: "select",
        defaultValue: "Option 1",
        options: [{ id: "sub-opt-1", label: "Option 1", value: "Option 1" }],
        condition: { columnKey: "mode", operator: "equals", value: "Option 1" },
      },
      {
        id: "col-grandchild",
        key: "power",
        label: "Power",
        type: "text",
        condition: { columnKey: "subMode", operator: "equals", value: "Option 1" },
      },
    ];

    // Simulate typing into branch dropdown's newly added option ("Option 1" -> "VHF")
    const afterFirstEdit = applyRepeaterOptionRename(
      initial,
      "col-branch-dropdown",
      "subMode",
      "sub-opt-1",
      "Option 1",
      "VHF"
    );

    const branchDropdown = afterFirstEdit.find((c) => c.id === "col-branch-dropdown");
    const grandchild = afterFirstEdit.find((c) => c.id === "col-grandchild");

    expect(branchDropdown?.options?.[0]?.label).toBe("VHF");
    expect(branchDropdown?.options?.[0]?.value).toBe("VHF");
    expect(branchDropdown?.defaultValue).toBe("VHF");
    expect(grandchild?.condition?.value).toBe("VHF");
  });

  it("allows clearing an option label to empty string while typing without reverting", () => {
    const initial: RepeaterColumn[] = [
      {
        id: "col-1",
        key: "band",
        label: "Band",
        type: "select",
        options: [{ id: "opt-1", label: "Option 1", value: "Option 1" }],
      },
    ];

    const cleared = applyRepeaterOptionRename(initial, "col-1", "band", "opt-1", "Option 1", "");
    expect(cleared[0]?.options?.[0]?.label).toBe("");

    const typed = applyRepeaterOptionRename(cleared, "col-1", "band", "opt-1", "", "U");
    expect(typed[0]?.options?.[0]?.label).toBe("U");
  });

  it("round-trips repeater column standard value (defaultValue) through backend serialization & parsing", () => {
    const repeaterField: FormField = {
      id: "11111111-1111-1111-1111-111111111111",
      type: "repeater",
      label: "Particulars of Equipment",
      required: true,
      repeaterColumns: [
        {
          id: "c1",
          key: "stationClass",
          label: "Station Class",
          type: "select",
          defaultValue: "FX",
          options: [
            { id: "o1", label: "FX", value: "FX" },
            { id: "o2", label: "FB", value: "FB" },
          ],
        },
        {
          id: "c2",
          key: "powerOutput",
          label: "Power Output",
          type: "text",
          placeholder: "e.g. 25 Watts",
          defaultValue: "25 Watts",
        },
      ],
    };

    const backendSections = convertSchemaToBackendSections([
      { id: "sec-1", type: "section-header", label: "Equipment", sectionTitle: "Equipment", required: false },
      repeaterField,
    ]);

    const reloaded = convertBackendFormToSchema({
      id: "form-1",
      name: "Test Form",
      sections: backendSections,
    });

    const reloadedRepeater = reloaded.fields.find((f) => f.type === "repeater");
    expect(reloadedRepeater?.repeaterColumns?.[0]?.defaultValue).toBe("FX");
    expect(reloadedRepeater?.repeaterColumns?.[1]?.defaultValue).toBe("25 Watts");

    // Also verify standardValue alias in parseRepeaterColumns
    const aliased = parseRepeaterColumns([
      { id: "c3", key: "emission", label: "Emission", type: "text", standardValue: "16K0F3E" },
    ]);
    expect(aliased?.[0]?.defaultValue).toBe("16K0F3E");
  });

  it("round-trips top-level FormField standard value (defaultValue) alongside evaluator-only / client-readonly accessPolicy", () => {
    const evalTextField: FormField = {
      id: "22222222-2222-2222-2222-222222222222",
      type: "text",
      label: "Assigned Emission",
      placeholder: "e.g. 16K0F3E",
      defaultValue: "16K0F3E",
      required: false,
      accessPolicy: { mode: "client_readonly", clientDisabledNotice: "NTC Evaluator only" },
    };

    const evalHiddenSelect: FormField = {
      id: "33333333-3333-3333-3333-333333333333",
      type: "select",
      label: "Station Classification",
      defaultValue: "Class A",
      required: false,
      options: [
        { id: "o1", label: "Class A", value: "Class A" },
        { id: "o2", label: "Class B", value: "Class B" },
      ],
      accessPolicy: { mode: "evaluator_only" },
    };

    const backendSections = convertSchemaToBackendSections([
      { id: "sec-1", type: "section-header", label: "Technical", sectionTitle: "Technical", required: false },
      evalTextField,
      evalHiddenSelect,
    ]);

    const reloaded = convertBackendFormToSchema({
      id: "form-2",
      name: "Evaluator Default Form",
      sections: backendSections,
    });

    const reloadedText = reloaded.fields.find((f) => f.label === "Assigned Emission");
    const reloadedSelect = reloaded.fields.find((f) => f.label === "Station Classification");

    expect(reloadedText?.defaultValue).toBe("16K0F3E");
    expect(reloadedText?.accessPolicy?.mode).toBe("client_readonly");
    expect(reloadedSelect?.defaultValue).toBe("Class A");
    expect(reloadedSelect?.accessPolicy?.mode).toBe("evaluator_only");
  });
});
