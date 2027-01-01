// @ts-expect-error - bun test runtime module
import { describe, it, expect } from "bun:test";
import { FormField, FormSchema, ServiceVariantToolbarItem } from "../types";
import {
  analyzeSectionConversionImpact,
  convertFieldType,
  convertSectionToRepeater,
  createRepeatableSectionBlock,
  enableRepeatableFormSection,
  unpackRepeaterToSectionFields,
} from "../utils/fieldConversions";
import {
  extractSavedFieldIds,
  getBlockingVariantsForFieldDeletion,
  getBlockingVariantsForSectionDeletion,
} from "../utils/variantConditionUtils";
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
        fieldKey: "band",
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
          fieldDependencies: [{ fieldKey: "band", operator: "equals", value: "VHF" }],
        },
      },
    ];

    const res = convertFieldType(fields, parentId, "repeater");
    expect(res.mintedFreshId).toBe(true);
    expect(res.newFieldId).not.toBe(parentId);
    expect(res.fields).toHaveLength(1);
    expect(res.fields[0].type).toBe("repeater");
    expect(res.fields[0].repeaterColumns).toHaveLength(2);
    expect(res.fields[0].repeaterColumns?.[0].type).toBe("select");
    expect(res.fields[0].repeaterColumns?.[0].options?.[0].label).toBe("VHF");
    expect(res.fields[0].repeaterColumns?.[0].accessPolicy?.mode).toBe("client_readonly");
    // Conditional branch child field is pulled inside the repeater with its per-row condition intact
    expect(res.fields[0].repeaterColumns?.[1].label).toBe("Frequency Details");
    expect(res.fields[0].repeaterColumns?.[1].condition).toEqual({
      columnKey: res.fields[0].repeaterColumns?.[0].key,
      operator: "equals",
      value: "VHF",
    });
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
      { id: makeId, fieldKey: "make_brand", type: "text", label: "Make / Brand", required: true },
      { id: modelId, fieldKey: "power_output_w", type: "number", label: "Power Output (W)", required: false },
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
        condition: { fieldDependencies: [{ fieldKey: "make_brand", operator: "is_not_empty" }] },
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
        fieldKey: "field_a",
        type: "text",
        label: "Field A",
        required: false,
        condition: { fieldDependencies: [{ fieldKey: "field_b", operator: "equals", value: "Yes" }] },
      },
      { id: idB, fieldKey: "field_b", type: "text", label: "Field B", required: false },
    ];

    const check = detectCircularDependency(fields, idB, {
      fieldDependencies: [{ fieldKey: "field_a", operator: "equals", value: "Yes" }],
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
          fieldDependencies: [{ fieldKey: "field_b", operator: "is_not_empty" }],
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

  it("converts an empty section and the default-section into Repeatable Sections, and creates Repeatable Section blocks", () => {
    const emptySecFields: FormField[] = [
      {
        id: "sec-empty",
        type: "section-header",
        label: "Transmitters",
        sectionTitle: "Transmitters",
        required: false,
      },
    ];

    const emptyConverted = convertSectionToRepeater(emptySecFields, "sec-empty");
    expect(emptyConverted).not.toBeNull();
    expect(emptyConverted?.usedStarterColumn).toBe(true);
    expect(emptyConverted?.columnsCreated).toBe(1);
    expect(emptyConverted?.fields).toHaveLength(2);
    expect(emptyConverted?.fields[0].type).toBe("section-header");
    expect(emptyConverted?.fields[1].type).toBe("repeater");

    const defaultSecFields: FormField[] = [
      { id: "f1", type: "text", label: "Model", required: true },
      { id: "f2", type: "text", label: "Serial No.", required: false },
    ];
    const defaultImpact = analyzeSectionConversionImpact(defaultSecFields, "default-section");
    expect(defaultImpact?.isDefaultSection).toBe(true);
    expect(defaultImpact?.convertibleFields).toHaveLength(2);

    const defaultConverted = convertSectionToRepeater(defaultSecFields, "default-section");
    expect(defaultConverted).not.toBeNull();
    expect(defaultConverted?.usedStarterColumn).toBe(false);
    expect(defaultConverted?.fields[0].type).toBe("section-header");
    expect(defaultConverted?.fields[0].sectionTitle).toBe("General Information");
    expect(defaultConverted?.fields[1].type).toBe("repeater");
    expect(defaultConverted?.fields[1].repeaterColumns).toHaveLength(2);

    const block = createRepeatableSectionBlock({
      title: "Antenna Inventory",
      selectedVariant: "New Application",
    });
    expect(block.headerField.type).toBe("section-header");
    expect(block.headerField.sectionTitle).toBe("Antenna Inventory");
    expect(block.headerField.repeatConfig?.enabled).toBe(true);
    expect(block.headerField.repeatConfig?.minInstances).toBe(1);
    expect(block.headerField.repeatConfig?.maxInstances).toBe(20);
    expect(block.starterFields.length).toBeGreaterThanOrEqual(2);
    expect(block.headerField.condition?.variants).toEqual(["New Application"]);
    expect(block.starterFields[0].condition?.variants).toEqual(["New Application"]);

    // Verify repeatConfig round-trips cleanly through backend metadataJson!
    const backendSections = convertSchemaToBackendSections([block.headerField, ...block.starterFields]);
    expect(backendSections[0].metadataJson).toContain("repeatConfig");
    const reloaded = convertBackendFormToSchema({ formId: "f-rep-sec", sections: backendSections });
    expect(reloaded.fields[0].repeatConfig?.enabled).toBe(true);
    expect(reloaded.fields[0].repeatConfig?.maxInstances).toBe(20);
    expect(reloaded.fields[0].repeatConfig?.addButtonLabel).toBe("Add New Antenna Inventory");

    // Converting an existing named section to Repeatable Form Section keeps all child fields intact
    // and defaults the button text to "Add New <Section Name>"
    const existingSectionFields: FormField[] = [
      { id: "sec-stations", type: "section-header", label: "Station Details", sectionTitle: "Station Details", required: false },
      { id: "f-callsign", type: "text", label: "Call Sign", required: true },
      { id: "f-freq", type: "number", label: "Frequency", required: false },
    ];
    const enabled = enableRepeatableFormSection(existingSectionFields, "sec-stations");
    expect(enabled).not.toBeNull();
    expect(enabled?.fields).toHaveLength(3);
    expect(enabled?.fields[0].repeatConfig?.enabled).toBe(true);
    expect(enabled?.fields[0].repeatConfig?.addButtonLabel).toBe("Add New Station Details");
    expect(enabled?.fields[1].id).toBe("f-callsign");
    expect(enabled?.fields[2].id).toBe("f-freq");

    // Converting default-section prepends an explicit repeatable "General Information" header
    const enabledDefault = enableRepeatableFormSection(defaultSecFields, "default-section");
    expect(enabledDefault).not.toBeNull();
    expect(enabledDefault?.fields[0].type).toBe("section-header");
    expect(enabledDefault?.fields[0].repeatConfig?.addButtonLabel).toBe("Add New General Information");
    expect(enabledDefault?.fields).toHaveLength(3);
  });

  it("allows immediate deletion of newly added unsaved fields and sections while still warning on saved shared ones", () => {
    const variants: ServiceVariantToolbarItem[] = [
      { id: "v1", name: "New Application", source: "service" },
      { id: "v2", name: "Renewal", source: "service" },
    ];

    const savedSection: FormField = {
      id: "saved-sec-1",
      type: "section-header",
      label: "Applicant Info",
      sectionTitle: "Applicant Info",
      required: false,
    };
    const savedField: FormField = {
      id: "saved-field-1",
      type: "text",
      label: "Full Name",
      required: true,
    };
    const savedForm: FormSchema = {
      id: "form-1",
      name: "Test Form",
      description: "",
      fields: [savedSection, savedField],
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      isPublished: true,
    };

    const savedFieldIds = extractSavedFieldIds(JSON.stringify(savedForm));
    expect(savedFieldIds.has("saved-sec-1")).toBe(true);
    expect(savedFieldIds.has("saved-field-1")).toBe(true);

    // Brand-new unsaved field added inside existing saved section -> NOT blocked
    const unsavedField: FormField = {
      id: "unsaved-field-2",
      type: "text",
      label: "Newly Added Field",
      required: false,
    };
    expect(getBlockingVariantsForFieldDeletion(unsavedField, variants, savedFieldIds)).toHaveLength(0);

    // Brand-new unsaved section + unsaved children -> NOT blocked
    const unsavedSection: FormField = {
      id: "unsaved-sec-2",
      type: "section-header",
      label: "Newly Added Section",
      sectionTitle: "Newly Added Section",
      required: false,
    };
    expect(
      getBlockingVariantsForSectionDeletion(unsavedSection, [unsavedField], variants, savedFieldIds)
    ).toHaveLength(0);

    // Existing saved field & section used by variants -> still returns blocking variants
    expect(getBlockingVariantsForFieldDeletion(savedField, variants, savedFieldIds)).toHaveLength(2);
    expect(
      getBlockingVariantsForSectionDeletion(savedSection, [savedField], variants, savedFieldIds)
    ).toHaveLength(2);
  });

  it("reserves original and global keys on structural conversion and clears originalFieldKey on duplicates", () => {
    const persistedScalar: FormField = {
      id: "11111111-1111-1111-1111-111111111111",
      fieldKey: "station_equipment",
      originalFieldKey: "station_equipment",
      isPersisted: true,
      type: "text",
      label: "Station Equipment",
      required: true,
    };
    const secHeader: FormField = {
      id: "sec-1",
      type: "section-header",
      label: "Details",
      sectionTitle: "Details",
      sectionKey: "details",
      required: false,
    };

    const globalKeyMap = new Map<string, string>([
      ["station_equipment", "11111111-1111-1111-1111-111111111111"],
      ["details_station_equipment", "22222222-2222-2222-2222-222222222222"],
    ]);

    const converted = convertFieldType([secHeader, persistedScalar], persistedScalar.id, "repeater", {
      globalKeyToFieldId: globalKeyMap,
    });
    expect(converted.mintedFreshId).toBe(true);
    const convertedField = converted.fields.find((f) => f.id === converted.newFieldId);
    expect(convertedField).toBeDefined();
    // Must NOT reuse original persisted key or global key owned by another field
    expect(convertedField?.fieldKey).not.toBe("station_equipment");
    expect(convertedField?.fieldKey).not.toBe("details_station_equipment");
    expect(convertedField?.originalFieldKey).toBeUndefined();
    expect(convertedField?.isPersisted).toBe(false);
  });
});
