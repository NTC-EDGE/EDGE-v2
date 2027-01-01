// @ts-expect-error - bun test runtime module
import { describe, it, expect } from "bun:test";
import { FormField } from "../types";
import {
  addFieldForOption,
  addFieldInsideBranchSection,
  addSectionForOption,
  cascadeRenameOptionDependencies,
  findParentChoiceBranch,
  getOptionBranchItems,
  getOptionBranchSummary,
  handleOptionDeletionCascade,
  linkExistingItemToOption,
  unlinkItemFromOption,
} from "../utils/optionBranchUtils";
import { createDefaultField } from "../utils/fieldDefaults";
import { convertSchemaToBackendSections } from "../utils/schemaToBackend";
import { convertBackendFormToSchema } from "../utils/schemaFromBackend";

describe("Admin Form Builder - Dropdown Option Conditional Branching", () => {
  const dropdownId = "11111111-1111-1111-1111-111111111111";
  const siblingAfterId = "22222222-2222-2222-2222-222222222222";

  const baseFields: FormField[] = [
    {
      id: "sec-main",
      type: "section-header",
      label: "Main Section",
      sectionTitle: "Main Section",
      sectionKey: "main",
      required: false,
    },
    {
      id: dropdownId,
      type: "select",
      label: "Application Category",
      required: true,
      options: [
        { id: "opt-1", label: "Option 1", value: "Option 1" },
        { id: "opt-2", label: "Option 2", value: "Option 2" },
      ],
    },
    {
      id: siblingAfterId,
      type: "text",
      label: "Always Visible Sibling",
      required: false,
    },
  ];

  it("adds conditional fields under Option 1 and Option 2 right after the dropdown inside the same section", () => {
    const r1 = addFieldForOption(baseFields, dropdownId, "Option 1", "text");
    const r2 = addFieldForOption(r1.fields, dropdownId, "Option 1", "number");
    const r3 = addFieldForOption(r2.fields, dropdownId, "Option 2", "date");

    const opt1Branch = getOptionBranchItems(r3.fields, dropdownId, "Option 1");
    const opt2Branch = getOptionBranchItems(r3.fields, dropdownId, "Option 2");

    expect(opt1Branch.fields).toHaveLength(2);
    expect(opt2Branch.fields).toHaveLength(1);
    expect(opt2Branch.fields[0].type).toBe("date");

    // Sibling field stays at the end of Main Section
    expect(r3.fields[r3.fields.length - 1].id).toBe(siblingAfterId);

    // Quick breadcrumb detects parent choice field
    const parentInfo = findParentChoiceBranch(r3.fields, opt1Branch.fields[0]);
    expect(parentInfo?.parentField.id).toBe(dropdownId);
    expect(parentInfo?.optionValue).toBe("Option 1");
  });

  it("adds conditional section AFTER the dropdown's enclosing section so sibling fields are never split", () => {
    const res = addSectionForOption(baseFields, dropdownId, "Option 1", "Option 1 Specs", {
      starterFieldType: "repeater",
    });

    // Main Section still has Dropdown + Always Visible Sibling before the new branch section!
    const siblingIdx = res.fields.findIndex((f) => f.id === siblingAfterId);
    const branchSecIdx = res.fields.findIndex((f) => f.id === res.sectionHeaderId);
    expect(siblingIdx).toBe(2);
    expect(branchSecIdx).toBe(3);

    const branch = getOptionBranchItems(res.fields, dropdownId, "Option 1");
    expect(branch.sections).toHaveLength(1);
    expect(branch.sections[0].header.sectionTitle).toBe("Option 1 Specs");
    expect(branch.sections[0].childFields).toHaveLength(1);
    expect(branch.sections[0].childFields[0].type).toBe("repeater");

    // Adding another field inside that branch section appends cleanly inside it
    const addedInside = addFieldInsideBranchSection(res.fields, res.sectionHeaderId, "date");
    expect(addedInside).not.toBeNull();
    const updatedBranch = getOptionBranchItems(addedInside!.fields, dropdownId, "Option 1");
    expect(updatedBranch.sections[0].childFields).toHaveLength(2);

    const summary = getOptionBranchSummary(addedInside!.fields, addedInside!.fields[1]);
    expect(summary).toEqual([
      { optionLabel: "Option 1", optionValue: "Option 1", fieldCount: 0, sectionCount: 1 },
    ]);
  });

  it("cascades option rename across linked fields & sections and safely handles unlink vs delete_branches", () => {
    let fields = addFieldForOption(baseFields, dropdownId, "Option 1", "text").fields;
    fields = addSectionForOption(fields, dropdownId, "Option 1", "Option 1 Section", {
      starterFieldType: "text",
    }).fields;

    // Rename "Option 1" -> "Amateur Radio"
    fields = fields.map((f) =>
      f.id === dropdownId
        ? {
            ...f,
            options: (f.options ?? []).map((o) =>
              o.id === "opt-1" ? { ...o, label: "Amateur Radio", value: "Amateur Radio" } : o
            ),
          }
        : f
    );
    fields = cascadeRenameOptionDependencies(fields, dropdownId, "Option 1", "Amateur Radio");

    expect(getOptionBranchItems(fields, dropdownId, "Option 1").fields).toHaveLength(0);
    const renamedBranch = getOptionBranchItems(fields, dropdownId, "Amateur Radio");
    expect(renamedBranch.fields).toHaveLength(1);
    expect(renamedBranch.sections).toHaveLength(1);

    // Unlink mode keeps the field & section but removes the option and dependency
    const unlinked = handleOptionDeletionCascade(
      fields,
      dropdownId,
      "opt-1",
      "Amateur Radio",
      "unlink"
    );
    expect(unlinked.find((f) => f.id === dropdownId)?.options).toHaveLength(1);
    expect(unlinked.some((f) => f.id === renamedBranch.fields[0].id && !f.condition)).toBe(true);
    expect(unlinked.some((f) => f.id === renamedBranch.sections[0].header.id && !f.condition)).toBe(true);

    // Delete-branches mode removes the option AND all its branch fields & branch section + children
    const deletedAll = handleOptionDeletionCascade(
      fields,
      dropdownId,
      "opt-1",
      "Amateur Radio",
      "delete_branches"
    );
    expect(deletedAll.find((f) => f.id === dropdownId)?.options).toHaveLength(1);
    expect(deletedAll.some((f) => f.id === renamedBranch.fields[0].id)).toBe(false);
    expect(deletedAll.some((f) => f.id === renamedBranch.sections[0].header.id)).toBe(false);
    expect(deletedAll.some((f) => f.id === siblingAfterId)).toBe(true);
  });

  it("links and unlinks existing fields while blocking circular dependencies", () => {
    const linked = linkExistingItemToOption(baseFields, dropdownId, "Option 2", siblingAfterId);
    expect(linked.error).toBeUndefined();
    expect(getOptionBranchItems(linked.fields, dropdownId, "Option 2").fields).toHaveLength(1);

    // Attempting to make dropdown depend on siblingAfterId should be blocked as a cycle
    const cyclic = linkExistingItemToOption(linked.fields, siblingAfterId, "X", dropdownId);
    expect(cyclic.error).toContain("Circular dependency");

    const unlinked = unlinkItemFromOption(linked.fields, dropdownId, "Option 2", siblingAfterId);
    expect(getOptionBranchItems(unlinked, dropdownId, "Option 2").fields).toHaveLength(0);
  });

  it("round-trips option branches through save/load without breaking option_1 values or duplicating section children", () => {
    // 1. Brand-new choice fields default to matching label & value ("Option 1", "Option 2")
    const freshRadio = createDefaultField("radio");
    expect(freshRadio.options?.[0].value).toBe("Option 1");
    expect(freshRadio.options?.[1].value).toBe("Option 2");

    // 2. Legacy choice field with "option_1" / "option_2" auto-remaps dependent sections & fields on Save!
    const legacyCheckboxId = "cccccccc-cccc-cccc-cccc-cccccccccccc";
    const legacyFields: FormField[] = [
      { id: "sec-1", type: "section-header", label: "Main", sectionTitle: "Main", required: false },
      {
        id: legacyCheckboxId,
        type: "checkbox",
        label: "Select Modes",
        required: false,
        options: [
          { id: "c1", label: "Option 1", value: "option_1" },
          { id: "c2", label: "Option 2", value: "option_2" },
        ],
      },
    ];

    const withSec1 = addSectionForOption(legacyFields, legacyCheckboxId, "option_1", "Option 1 Exclusive", {
      starterFieldType: "text",
    });
    const withField2 = addFieldForOption(withSec1.fields, legacyCheckboxId, "option_2", "date");

    // Child field inside conditional section should resolve back to the parent choice field breadcrumb
    const starterChild = withField2.fields.find((f) => f.id === withSec1.starterFieldId);
    expect(starterChild).toBeDefined();
    if (starterChild) {
      const parentBreadcrumb = findParentChoiceBranch(withField2.fields, starterChild);
      expect(parentBreadcrumb?.parentField.id).toBe(legacyCheckboxId);
      expect(parentBreadcrumb?.optionValue).toBe("option_1");
    }

    // Save to backend DTOs & reload
    const backendSections = convertSchemaToBackendSections(withField2.fields);
    const reloaded = convertBackendFormToSchema({ formId: "f-roundtrip", sections: backendSections });

    const reloadedCheckbox = reloaded.fields.find((f) => f.id === legacyCheckboxId);
    expect(reloadedCheckbox?.options?.[0].value).toBe("Option 1");
    expect(reloadedCheckbox?.options?.[1].value).toBe("Option 2");

    // Branches were auto-remapped to "Option 1" / "Option 2" and section children are NOT double-listed!
    const opt1Branch = getOptionBranchItems(reloaded.fields, legacyCheckboxId, "Option 1");
    expect(opt1Branch.sections).toHaveLength(1);
    expect(opt1Branch.sections[0].childFields).toHaveLength(1);
    expect(opt1Branch.fields).toHaveLength(0);
    // Child field inside Option 1 section did NOT inherit leaked fieldDependencies
    expect(opt1Branch.sections[0].childFields[0].condition).toBeUndefined();

    const opt2Branch = getOptionBranchItems(reloaded.fields, legacyCheckboxId, "Option 2");
    expect(opt2Branch.fields).toHaveLength(1);
    expect(opt2Branch.sections).toHaveLength(0);
  });

  it("links a common section and repeater to multiple options of the same parent dropdown using OR combinator and survives save/reload", () => {
    const commonSecId = "sec-common-equip";
    const repeaterId = "33333333-3333-3333-3333-333333333333";
    const fieldsWithRepeater: FormField[] = [
      ...baseFields,
      {
        id: commonSecId,
        type: "section-header",
        label: "Common Equipment Section",
        sectionTitle: "Common Equipment Section",
        sectionKey: "common-equipment",
        required: false,
      },
      {
        id: repeaterId,
        type: "repeater",
        label: "Equipment Inventory / Specifications",
        required: false,
        repeaterColumns: [{ id: "c1", key: "make", label: "Make / Model", type: "text" }],
      },
    ];

    // Link BOTH Option 1 and Option 2 to the common section AND to the repeater
    const s1 = linkExistingItemToOption(fieldsWithRepeater, dropdownId, "Option 1", commonSecId);
    const s2 = linkExistingItemToOption(s1.fields, dropdownId, "Option 2", commonSecId);
    const s3 = linkExistingItemToOption(s2.fields, dropdownId, "Option 1", repeaterId);
    const s4 = linkExistingItemToOption(s3.fields, dropdownId, "Option 2", repeaterId);

    const linkedSec = s4.fields.find((f) => f.id === commonSecId);
    const linkedRep = s4.fields.find((f) => f.id === repeaterId);
    expect(linkedSec?.condition?.combinator).toBe("OR");
    expect(linkedSec?.condition?.fieldDependencies).toHaveLength(2);
    expect(linkedRep?.condition?.combinator).toBe("OR");
    expect(linkedRep?.condition?.fieldDependencies).toHaveLength(2);

    // Round-trip through backend serialization & deserialization
    const backendSections = convertSchemaToBackendSections(s4.fields);
    const reloaded = convertBackendFormToSchema({ formId: "f-multi-opt", sections: backendSections });

    const reloadedSec = reloaded.fields.find((f) => f.type === "section-header" && f.sectionKey === "common_equipment");
    const reloadedRep = reloaded.fields.find((f) => f.id === repeaterId);
    expect(reloadedSec?.condition?.combinator).toBe("OR");
    expect(reloadedSec?.condition?.fieldDependencies).toHaveLength(2);
    expect(reloadedRep?.condition?.combinator).toBe("OR");
    expect(reloadedRep?.condition?.fieldDependencies).toHaveLength(2);

    expect(getOptionBranchItems(reloaded.fields, dropdownId, "Option 1").sections).toHaveLength(1);
    expect(getOptionBranchItems(reloaded.fields, dropdownId, "Option 2").sections).toHaveLength(1);
  });

  it("remaps fieldDependencies to deterministic fieldKey when a parent dropdown has a non-UUID id reminted during save", () => {
    const legacyParentId = "legacy-parent-dropdown";
    const repeaterId = "44444444-4444-4444-4444-444444444444";
    const fields: FormField[] = [
      { id: "sec-main", type: "section-header", label: "Main", sectionTitle: "Main", required: false },
      {
        id: legacyParentId,
        fieldKey: "parent_mode",
        type: "select",
        label: "Parent Mode",
        required: true,
        options: [{ id: "o1", label: "Alpha", value: "Alpha" }],
      },
      {
        id: repeaterId,
        fieldKey: "alpha_equipment",
        type: "repeater",
        label: "Alpha Equipment",
        required: false,
        condition: {
          fieldDependencies: [{ fieldKey: legacyParentId, fieldId: legacyParentId, operator: "equals", value: "Alpha" }],
        },
        visibilityCondition: JSON.stringify({
          fieldDependencies: [{ fieldId: legacyParentId, operator: "equals", value: "Alpha" }],
        }),
      },
    ];

    const backendSections = convertSchemaToBackendSections(fields);
    const reloaded = convertBackendFormToSchema({ formId: "f-remap", sections: backendSections });
    const persistedParent = reloaded.fields.find((f) => f.label === "Parent Mode");
    const persistedRepeater = reloaded.fields.find((f) => f.id === repeaterId);

    expect(persistedParent).toBeDefined();
    expect(persistedParent?.id).not.toBe(legacyParentId);
    expect(persistedParent?.fieldKey).toBe("parent_mode");
    expect(persistedRepeater?.condition?.fieldDependencies?.[0]?.fieldKey).toBe("parent_mode");
    expect(persistedRepeater?.condition?.fieldDependencies?.[0]?.fieldId).toBeUndefined();
  });

  it("strips Master-Pool-only __NONE__ when linking existing fields/sections to a choice option and heals branch children on save while keeping standalone pool fields untouched", () => {
    const stationClassId = "55555555-5555-5555-5555-555555555555";
    const poolFieldId = "66666666-6666-6666-6666-666666666666";
    const poolSecId = "sec-pool-branch";
    const poolSecChildId = "77777777-7777-7777-7777-777777777777";
    const standalonePoolId = "88888888-8888-8888-8888-888888888888";

    const fields: FormField[] = [
      { id: "sec-main", type: "section-header", label: "Main", sectionTitle: "Main", sectionKey: "main", required: false },
      {
        id: stationClassId,
        fieldKey: "station_class",
        type: "select",
        label: "Station Class",
        required: true,
        options: [
          { id: "o1", label: "Fixed", value: "Fixed" },
          { id: "o2", label: "Base", value: "Base" },
        ],
      },
      {
        id: poolFieldId,
        fieldKey: "fixed_detail",
        type: "text",
        label: "Fixed Detail",
        required: false,
        condition: { variants: ["__NONE__"] },
        visibilityCondition: JSON.stringify({ variants: ["__NONE__"] }),
      },
      {
        id: standalonePoolId,
        fieldKey: "standalone_pool_field",
        type: "text",
        label: "Standalone Pool Field",
        required: false,
        condition: { variants: ["__NONE__"] },
        visibilityCondition: JSON.stringify({ variants: ["__NONE__"] }),
      },
      {
        id: poolSecId,
        type: "section-header",
        label: "Base Station Section",
        sectionTitle: "Base Station Section",
        sectionKey: "base_station_section",
        required: false,
        condition: { variants: ["__NONE__"] },
        visibilityCondition: JSON.stringify({ variants: ["__NONE__"] }),
      },
      {
        id: poolSecChildId,
        fieldKey: "base_antenna",
        type: "text",
        label: "Base Antenna",
        required: false,
        condition: { variants: ["__NONE__"] },
        visibilityCondition: JSON.stringify({ variants: ["__NONE__"] }),
      },
    ];

    // Link Master Pool field to Fixed, and Master Pool section to Base
    const afterLinkField = linkExistingItemToOption(fields, stationClassId, "Fixed", poolFieldId);
    const afterLinkSec = linkExistingItemToOption(afterLinkField.fields, stationClassId, "Base", poolSecId);

    const linkedField = afterLinkSec.fields.find((f) => f.id === poolFieldId);
    const linkedSec = afterLinkSec.fields.find((f) => f.id === poolSecId);
    const releasedChild = afterLinkSec.fields.find((f) => f.id === poolSecChildId);
    const untouchedPool = afterLinkSec.fields.find((f) => f.id === standalonePoolId);

    expect(linkedField?.condition?.variants).toBeUndefined();
    expect(linkedField?.condition?.fieldDependencies?.[0]?.value).toBe("Fixed");
    expect(linkedSec?.condition?.variants).toBeUndefined();
    expect(linkedSec?.condition?.fieldDependencies?.[0]?.value).toBe("Base");
    expect(releasedChild?.condition).toBeUndefined();
    expect(untouchedPool?.condition?.variants).toEqual(["__NONE__"]);

    // Also verify convertSchemaToBackendSections heals legacy already-corrupted __NONE__ branch fields/sections
    const legacyCorrupted: FormField[] = [
      ...fields.slice(0, 2),
      {
        ...fields[2],
        condition: {
          variants: ["__NONE__"],
          fieldDependencies: [{ fieldKey: "station_class", operator: "equals", value: "Fixed" }],
        },
        visibilityCondition: JSON.stringify({
          variants: ["__NONE__"],
          fieldDependencies: [{ fieldKey: "station_class", operator: "equals", value: "Fixed" }],
        }),
      },
      fields[3],
      {
        ...fields[4],
        condition: {
          variants: ["__NONE__"],
          fieldDependencies: [{ fieldKey: "station_class", operator: "equals", value: "Base" }],
        },
        visibilityCondition: JSON.stringify({
          variants: ["__NONE__"],
          fieldDependencies: [{ fieldKey: "station_class", operator: "equals", value: "Base" }],
        }),
      },
      fields[5],
    ];

    const backendSections = convertSchemaToBackendSections(legacyCorrupted);
    const mainSec = backendSections.find((s) => s.key === "main");
    const baseSec = backendSections.find((s) => s.key === "base_station_section");

    const serializedFixed = mainSec?.fields.find((f) => f.fieldId === poolFieldId);
    const serializedStandalone = mainSec?.fields.find((f) => f.fieldId === standalonePoolId);
    const serializedBaseChild = baseSec?.fields.find((f) => f.fieldId === poolSecChildId);

    expect(serializedFixed?.visibilityCondition).toContain("station_class");
    expect(serializedFixed?.visibilityCondition).not.toContain("__NONE__");
    expect(baseSec?.visibilityCondition).toContain("station_class");
    expect(baseSec?.visibilityCondition).not.toContain("__NONE__");
    expect(serializedBaseChild?.visibilityCondition).toBeUndefined();
    expect(serializedStandalone?.visibilityCondition).toContain("__NONE__");
  });
});
