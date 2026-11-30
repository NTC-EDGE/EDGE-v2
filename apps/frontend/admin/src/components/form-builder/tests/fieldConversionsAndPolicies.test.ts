// @ts-expect-error - bun test runtime module
import { describe, it, expect } from "bun:test";
import { FormField } from "../types";
import {
  analyzeSectionConversionImpact,
  convertFieldType,
  convertSectionToRepeater,
  unpackRepeaterToSectionFields,
} from "../utils/fieldConversions";
import { detectCircularDependency } from "../utils/conditionGraph";
import { convertSchemaToBackendSections } from "../utils/schemaToBackend";
import { convertBackendFormToSchema } from "../utils/schemaFromBackend";

describe("Admin Form Builder - Conversions, Cycle Detection & Section Metadata Round-Trip", () => {
  it("converts Scalar -> Scalar keeping the same FieldId and seeding options for choice types", () => {
    const fields: FormField[] = [
      { id: "11111111-1111-1111-1111-111111111111", type: "text", label: "Station Class", required: true },
    ];
    const res = convertFieldType(fields, fields[0].id, "select");
    expect(res.mintedFreshId).toBe(false);
    expect(res.newFieldId).toBe(fields[0].id);
    expect(res.fields[0].type).toBe("select");
    expect(res.fields[0].options?.length).toBeGreaterThanOrEqual(2);
  });

  it("converts Normal Field -> Repeater with fresh FieldId and remaps intra-form dependencies", () => {
    const parentId = "11111111-1111-1111-1111-111111111111";
    const childId = "22222222-2222-2222-2222-222222222222";
    const fields: FormField[] = [
      {
        id: parentId,
        type: "select",
        label: "Band",
        required: true,
        options: [{ id: "o1", label: "VHF", value: "VHF" }],
        accessPolicy: { mode: "client_readonly", clientDisabledNotice: "NTC assigned" },
      },
      {
        id: childId,
        type: "text",
        label: "Frequency Details",
        required: false,
        condition: {
          fieldDependencies: [{ fieldId: parentId, operator: "equals", value: "VHF" }],
        },
      },
    ];

    const res = convertFieldType(fields, parentId, "repeater");
    expect(res.mintedFreshId).toBe(true);
    expect(res.newFieldId).not.toBe(parentId);
    expect(res.fields[0].type).toBe("repeater");
    expect(res.fields[0].repeaterColumns).toHaveLength(1);
    expect(res.fields[0].repeaterColumns?.[0].type).toBe("select");
    expect(res.fields[0].repeaterColumns?.[0].options?.[0].label).toBe("VHF");
    expect(res.fields[0].repeaterColumns?.[0].accessPolicy?.mode).toBe("client_readonly");
    // Dependent field was remapped to the new repeater ID
    expect(res.fields[1].condition?.fieldDependencies?.[0].fieldId).toBe(res.newFieldId);
  });

  it("converts an entire Section -> Repeater preserving contractRequired sectionKey & detecting external dependencies", () => {
    const secId = "sec-equipment";
    const makeId = "33333333-3333-3333-3333-333333333333";
    const modelId = "44444444-4444-4444-4444-444444444444";
    const outsideId = "55555555-5555-5555-5555-555555555555";

    const fields: FormField[] = [
      {
        id: secId,
        type: "section-header",
        label: "Equipment Specs",
        sectionTitle: "Equipment Specs",
        sectionKey: "equipment_specs",
        contractRequired: true,
        required: false,
      },
      { id: makeId, type: "text", label: "Make / Brand", required: true },
      { id: modelId, type: "number", label: "Power Output (W)", required: false },
      {
        id: "sec-other",
        type: "section-header",
        label: "Other",
        sectionTitle: "Other",
        sectionKey: "other",
        required: false,
      },
      {
        id: outsideId,
        type: "text",
        label: "Follow-up",
        required: false,
        condition: { fieldDependencies: [{ fieldId: makeId, operator: "is_not_empty" }] },
      },
    ];

    const impact = analyzeSectionConversionImpact(fields, secId);
    expect(impact).not.toBeNull();
    expect(impact?.convertibleFields).toHaveLength(2);
    expect(impact?.externalDependencies).toHaveLength(1);
    expect(impact?.externalDependencies[0].dependentFieldLabel).toBe("Follow-up");

    const converted = convertSectionToRepeater(fields, secId);
    expect(converted).not.toBeNull();
    expect(converted?.columnsCreated).toBe(2);
    // Section header & contract key remain intact at index 0
    expect(converted?.fields[0].type).toBe("section-header");
    expect(converted?.fields[0].sectionKey).toBe("equipment_specs");
    expect(converted?.fields[0].contractRequired).toBe(true);
    // Repeater sits at index 1 with both columns preserved
    const rep = converted?.fields[1];
    expect(rep?.type).toBe("repeater");
    expect(rep?.repeaterColumns?.map((c) => c.type)).toEqual(["text", "number"]);

    // Unpack back restores 2 normal fields
    const unpacked = unpackRepeaterToSectionFields(converted!.fields, converted!.repeaterFieldId);
    expect(unpacked?.fieldsCreated).toBe(2);
    expect(unpacked?.fields[1].label).toBe("Make / Brand");
    expect(unpacked?.fields[2].type).toBe("number");
  });

  it("detects circular dependencies and round-trips section metadataJson & role policies cleanly", () => {
    const idA = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    const idB = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    const fields: FormField[] = [
      {
        id: idA,
        type: "text",
        label: "Field A",
        required: false,
        condition: { fieldDependencies: [{ fieldId: idB, operator: "equals", value: "Yes" }] },
      },
      { id: idB, type: "text", label: "Field B", required: false },
    ];

    const check = detectCircularDependency(fields, idB, {
      fieldDependencies: [{ fieldId: idA, operator: "equals", value: "Yes" }],
    });
    expect(check.hasCycle).toBe(true);
    expect(check.cyclePath.length).toBeGreaterThanOrEqual(2);

    // Round-trip section metadataJson + accessPolicy + OR combinator + behaviorRules
    const schemaFields: FormField[] = [
      {
        id: "sec-official",
        type: "section-header",
        label: "NTC Official Assignment",
        sectionTitle: "NTC Official Assignment",
        sectionKey: "ntc_official",
        required: false,
        accessPolicy: { mode: "evaluator_only", requiredForEvaluator: true },
      },
      {
        id: idA,
        type: "text",
        label: "Call Sign",
        required: true,
        accessPolicy: { mode: "client_readonly", clientDisabledNotice: "Assigned by NTC" },
        condition: {
          combinator: "OR",
          fieldDependencies: [{ fieldId: idB, operator: "is_not_empty" }],
          behaviorRules: [
            {
              id: "r1",
              action: "disable_on_client",
              variants: ["Renewal"],
              noticeText: "Locked on renewal",
            },
          ],
        },
      },
    ];

    const backendSections = convertSchemaToBackendSections(schemaFields);
    expect(backendSections[0].metadataJson).toContain("evaluator_only");

    const restored = convertBackendFormToSchema({
      formId: "form-1",
      sections: backendSections,
    });
    expect(restored.fields[0].accessPolicy?.mode).toBe("evaluator_only");
    expect(restored.fields[1].accessPolicy?.mode).toBe("client_readonly");
    expect(restored.fields[1].condition?.combinator).toBe("OR");
    expect(restored.fields[1].condition?.behaviorRules?.[0].action).toBe("disable_on_client");
  });
});
