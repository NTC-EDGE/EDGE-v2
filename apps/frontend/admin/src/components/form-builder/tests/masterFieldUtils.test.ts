// @ts-expect-error - bun test runtime module
import { describe, expect, test } from "bun:test";
import { FormField, FormSchema, ServiceVariantToolbarItem } from "../types";
import { disambiguateToolbarVariants } from "../canonicalFormServices";
import { convertBackendFormToSchema } from "../utils/schemaFromBackend";
import { convertSchemaToBackendSections } from "../utils/schemaToBackend";
import {
  getAvailableMasterFieldsForVariant,
  insertMasterFieldIntoVariant,
  insertMasterSectionIntoVariant,
  isMasterPoolOnlyField,
  stripStaticVariantScopeFromField,
} from "../utils/masterFieldUtils";
import {
  buildFormChangeSummary,
  detectVariantSaveImpact,
  findMatchingVariant,
  isFieldApplicableForVariant,
  variantNamesMatch,
} from "../utils/variantConditionUtils";

const MASTER_FIELDS: FormField[] = [
  {
    id: "sec-general",
    type: "section-header",
    label: "General Information",
    sectionTitle: "General Information",
    sectionKey: "general",
    required: false,
  },
  {
    id: "f-name",
    fieldKey: "applicant_name",
    type: "text",
    label: "Applicant Name",
    required: true,
  },
  {
    id: "f-tin",
    fieldKey: "tin_number",
    type: "text",
    label: "TIN Number",
    required: false,
    condition: { excludedVariants: ["Commercial ROC (New)"] },
    visibilityCondition: JSON.stringify({ excludedVariants: ["Commercial ROC (New)"] }),
  },
  {
    id: "f-master-new",
    fieldKey: "master_pool_note",
    type: "textarea",
    label: "Master Pool Note",
    required: false,
    condition: { variants: ["__NONE__"] },
    visibilityCondition: JSON.stringify({ variants: ["__NONE__"] }),
  },
  {
    id: "f-svc2-only",
    fieldKey: "renewal_logbook_no",
    type: "text",
    label: "Renewal Logbook No.",
    required: false,
    condition: {
      variants: ["Commercial ROC (Renewal)"],
      fieldDependencies: [{ fieldKey: "applicant_name", operator: "is_not_empty" }],
    },
    visibilityCondition: JSON.stringify({
      variants: ["Commercial ROC (Renewal)"],
      fieldDependencies: [{ fieldKey: "applicant_name", operator: "is_not_empty" }],
    }),
  },
  {
    id: "sec-equip",
    type: "section-header",
    label: "Equipment Details",
    sectionTitle: "Equipment Details",
    sectionKey: "equipment_details",
    required: false,
  },
  {
    id: "f-serial",
    fieldKey: "serial_number",
    type: "text",
    label: "Serial Number",
    required: true,
  },
];

describe("Form Builder - Master Fields Repository & Service-Specific Picker", () => {
  test("Master-pool-only fields (variants: ['__NONE__']) never auto-appear in connected services", () => {
    const masterPoolField = MASTER_FIELDS.find((f) => f.id === "f-master-new");
    expect(masterPoolField).toBeDefined();
    if (!masterPoolField) return;

    expect(isMasterPoolOnlyField(masterPoolField)).toBe(true);
    expect(isFieldApplicableForVariant(masterPoolField, "Commercial ROC (New)")).toBe(false);
    expect(isFieldApplicableForVariant(masterPoolField, "Commercial ROC (Renewal)")).toBe(false);
    expect(isFieldApplicableForVariant(masterPoolField, "ALL")).toBe(true);
  });

  test("Lists removed fields and newly created master/other-service fields grouped by section", () => {
    // Service 1 (New) currently only has General Information + Applicant Name (removed TIN and Equipment Details)
    const service1Fields: FormField[] = MASTER_FIELDS.slice(0, 2);

    const groups = getAvailableMasterFieldsForVariant(
      MASTER_FIELDS,
      service1Fields,
      "Commercial ROC (New)"
    );

    expect(groups.length).toBe(2);
    const generalGroup = groups.find((g) => g.sectionKey === "general");
    const equipGroup = groups.find((g) => g.sectionKey === "equipment_details");

    expect(generalGroup).toBeDefined();
    expect(generalGroup?.isSectionMissingOnVariant).toBe(false);
    expect(generalGroup?.items.map((i) => i.field.id)).toEqual([
      "f-tin",
      "f-master-new",
      "f-svc2-only",
    ]);
    expect(generalGroup?.items.find((i) => i.field.id === "f-tin")?.status).toBe("removed");
    expect(generalGroup?.items.find((i) => i.field.id === "f-master-new")?.status).toBe("available");
    expect(generalGroup?.items.find((i) => i.field.id === "f-svc2-only")?.status).toBe("available");

    expect(equipGroup).toBeDefined();
    expect(equipGroup?.isSectionMissingOnVariant).toBe(true);
    expect(equipGroup?.items.map((i) => i.field.id)).toEqual(["f-serial"]);
    expect(equipGroup?.items[0]?.status).toBe("removed");
  });

  test("Adding a field from Master preserves canonical FieldId and fieldKey, strips static variant scope, and keeps runtime fieldDependencies", () => {
    const service1Fields: FormField[] = MASTER_FIELDS.slice(0, 2);

    // Add field created in Service 2 into Service 1
    const res = insertMasterFieldIntoVariant(service1Fields, MASTER_FIELDS, "f-svc2-only");
    expect(res).not.toBeNull();
    if (res === null) return;

    const inserted = res.fields.find((f) => f.id === "f-svc2-only");
    expect(inserted).toBeDefined();
    expect(inserted?.fieldKey).toBe("renewal_logbook_no");
    // Static `variants` stripped, runtime `fieldDependencies` preserved!
    expect(inserted?.condition?.variants).toBeUndefined();
    expect(inserted?.condition?.fieldDependencies).toEqual([
      { fieldKey: "applicant_name", operator: "is_not_empty" },
    ]);
  });

  test("Restoring a field from a missing section automatically adds its Master section header first", () => {
    const service1Fields: FormField[] = MASTER_FIELDS.slice(0, 2);

    const res = insertMasterFieldIntoVariant(service1Fields, MASTER_FIELDS, "f-serial");
    expect(res).not.toBeNull();
    if (res === null) return;

    expect(res.fields.some((f) => f.type === "section-header" && f.sectionKey === "equipment_details")).toBe(true);
    expect(res.fields.some((f) => f.id === "f-serial" && f.fieldKey === "serial_number")).toBe(true);
  });

  test("Restoring an entire missing Master section inserts header and all its available fields", () => {
    const service1Fields: FormField[] = MASTER_FIELDS.slice(0, 2);

    const res = insertMasterSectionIntoVariant(service1Fields, MASTER_FIELDS, "sec-equip");
    expect(res).not.toBeNull();
    if (res === null) return;

    expect(res.insertedCount).toBe(1);
    expect(res.fields.some((f) => f.type === "section-header" && f.sectionKey === "equipment_details")).toBe(true);
    expect(res.fields.some((f) => f.id === "f-serial")).toBe(true);
  });

  test("Two-pass serialization preserves existing persisted fieldKey even when a new field with the same key/label is inserted above it", () => {
    const existingId = "11111111-1111-4111-8111-111111111111";
    const fields: FormField[] = [
      {
        id: "sec-1",
        type: "section-header",
        label: "General",
        sectionTitle: "General",
        sectionKey: "general",
        required: false,
      },
      {
        id: "new-unsaved-field",
        fieldKey: "call_sign",
        isPersisted: false,
        type: "text",
        label: "Call Sign",
        required: false,
      },
      {
        id: existingId,
        fieldKey: "call_sign",
        originalFieldKey: "call_sign",
        isPersisted: true,
        type: "text",
        label: "Edited Call Sign Label",
        required: true,
      },
    ];

    const sections = convertSchemaToBackendSections(fields);
    const serializedFields = sections[0]?.fields ?? [];
    const existingSerialized = serializedFields.find((f) => f.fieldId === existingId);
    const newSerialized = serializedFields.find((f) => f.fieldId !== existingId);

    expect(existingSerialized?.fieldKey).toBe("call_sign");
    expect(newSerialized?.fieldKey).toBeDefined();
    expect(newSerialized?.fieldKey).not.toBe("call_sign");
  });

  test("convertBackendFormToSchema preserves backend fieldKey and marks field as existing (isPersisted: true)", () => {
    const schema = convertBackendFormToSchema({
      formId: "22222222-2222-4222-8222-222222222222",
      serviceId: "33333333-3333-4333-8333-333333333333",
      name: "Test Form",
      version: "1.0",
      sections: [
        {
          key: "station_info",
          title: "Station Info",
          fields: [
            {
              fieldId: "44444444-4444-4444-8444-444444444444",
              fieldKey: "official_call_sign",
              label: "Station Call Sign",
              type: "text",
              isRequired: true,
              orderIndex: 0,
            },
          ],
        },
      ],
    });

    const loaded = schema.fields.find((f) => f.id === "44444444-4444-4444-8444-444444444444");
    expect(loaded?.fieldKey).toBe("official_call_sign");
    expect(loaded?.originalFieldKey).toBe("official_call_sign");
    expect(loaded?.isPersisted).toBe(true);
  });

  test("detectVariantSaveImpact flags edits to shared fields used by other variants and skips variants that removed the field", () => {
    const secGeneral = MASTER_FIELDS[0];
    const nameField = MASTER_FIELDS[1];
    expect(secGeneral).toBeDefined();
    expect(nameField).toBeDefined();
    if (!secGeneral || !nameField) return;

    const variants: ServiceVariantToolbarItem[] = [
      { id: "v1", name: "Radio Permit (New)", source: "service" },
      { id: "v2", name: "Radio Permit (Renewal)", source: "service" },
      { id: "v3", name: "Radio Permit (Modification)", source: "service" },
    ];

    const permitFieldMaster: FormField = {
      id: "f-permit",
      fieldKey: "permit_number",
      type: "text",
      label: "Permit Number",
      required: true,
      // Variant 2 removed Permit Number
      condition: { excludedVariants: ["Radio Permit (Renewal)"] },
      visibilityCondition: JSON.stringify({ excludedVariants: ["Radio Permit (Renewal)"] }),
    };

    const masterForm: FormSchema = {
      id: "master-1",
      name: "Radio Permit Form",
      description: "",
      fields: [secGeneral, nameField, permitFieldMaster],
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      isPublished: true,
    };

    const v1Original: FormSchema = {
      ...masterForm,
      id: "var-form-1",
      serviceVariantId: "v1",
      fields: [
        secGeneral,
        nameField,
        { id: "f-permit", fieldKey: "permit_number", type: "text", label: "Permit Number", required: true },
      ],
    };

    const v1Edited: FormSchema = {
      ...v1Original,
      fields: [
        secGeneral,
        nameField,
        { id: "f-permit", fieldKey: "permit_number", type: "text", label: "Official Permit Number", required: true },
      ],
    };

    const impact = detectVariantSaveImpact(
      v1Original,
      v1Edited,
      masterForm,
      "Radio Permit (New)",
      variants,
      ["Radio Permit (Modification)"]
    );

    expect(impact.hasSharedUpdates).toBe(true);
    expect(impact.modifiedItems).toEqual(['Renamed "Permit Number" → "Official Permit Number"']);
    // Only Variant 3 uses Permit Number; Variant 2 removed it so Variant 2 is NOT in affectedVariantNames!
    expect(impact.affectedVariantNames).toEqual(["Radio Permit (Modification)"]);
    expect(impact.affectedCustomizedVariantNames).toEqual(["Radio Permit (Modification)"]);
  });

  test("detectVariantSaveImpact returns hasSharedUpdates=false for removals or variant-only additions", () => {
    const secGeneral = MASTER_FIELDS[0];
    const nameField = MASTER_FIELDS[1];
    expect(secGeneral).toBeDefined();
    expect(nameField).toBeDefined();
    if (!secGeneral || !nameField) return;

    const variants: ServiceVariantToolbarItem[] = [
      { id: "v1", name: "Radio Permit (New)", source: "service" },
      { id: "v2", name: "Radio Permit (Renewal)", source: "service" },
    ];

    const masterForm: FormSchema = {
      id: "master-1",
      name: "Radio Permit Form",
      description: "",
      fields: [secGeneral, nameField],
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      isPublished: true,
    };

    const v2Original: FormSchema = {
      ...masterForm,
      id: "var-form-2",
      serviceVariantId: "v2",
      fields: [secGeneral, nameField],
    };

    // Variant 2 removes Applicant Name and adds a brand-new local field
    const v2Changed: FormSchema = {
      ...v2Original,
      fields: [
        secGeneral,
        { id: "new-local", fieldKey: "renewal_remarks", type: "text", label: "Renewal Remarks", required: false },
      ],
    };

    const impact = detectVariantSaveImpact(
      v2Original,
      v2Changed,
      masterForm,
      "Radio Permit (Renewal)",
      variants,
      []
    );
    expect(impact.hasSharedUpdates).toBe(false);

    const summary = buildFormChangeSummary(v2Original, v2Changed, masterForm);
    expect(summary).toContain('Added new field "Renewal Remarks"');
    expect(summary).toContain('Removed field "Applicant Name"');
  });

  test("NTC 1-21 & multi-service disambiguation resolves identically named variants to their exact ServiceVariant IDs", () => {
    const rawNtc121: ServiceVariantToolbarItem[] = [
      { id: "60000000-0000-0000-0000-000000000021", name: "Certified True Copy", serviceName: "COPY OF CERTIFICATES", serviceCode: "NTC_1_21", source: "service" },
      { id: "60000000-0000-0000-0000-000000000066", name: "Certified True Copy", serviceName: "COPY OF PERMITS", serviceCode: "NTC_COPY_PERMITS", source: "service" },
      { id: "60000000-0000-0000-0000-000000000076", name: "Certified True Copy", serviceName: "COPY OF LICENSES", serviceCode: "NTC_COPY_LICENSES", source: "service" },
    ];

    const disambiguated = disambiguateToolbarVariants(rawNtc121);
    expect(disambiguated.map((v) => v.name)).toEqual([
      "Certified True Copy — CERTIFICATES",
      "Certified True Copy — PERMITS",
      "Certified True Copy — LICENSES",
    ]);

    // Even when looking up against RAW un-disambiguated list or disambiguated list,
    // "Certified True Copy — LICENSES" MUST resolve to Licenses (NEVER Certificates)!
    const fromDisambiguated = findMatchingVariant(disambiguated, "Certified True Copy — LICENSES");
    expect(fromDisambiguated?.id).toBe("60000000-0000-0000-0000-000000000076");

    const fromRaw = findMatchingVariant(rawNtc121, "Certified True Copy — LICENSES");
    expect(fromRaw?.id).toBe("60000000-0000-0000-0000-000000000076");

    expect(variantNamesMatch("Certified True Copy — CERTIFICATES", "Certified True Copy — LICENSES")).toBe(false);

    // GUID-scoped excludedVariants only excludes Licenses, NOT Certificates or Permits!
    const sharedField: FormField = {
      id: "f-circumstances",
      fieldKey: "circumstances",
      type: "textarea",
      label: "Circumstances",
      required: true,
      condition: { excludedVariants: ["60000000-0000-0000-0000-000000000076"] },
      visibilityCondition: JSON.stringify({ excludedVariants: ["60000000-0000-0000-0000-000000000076"] }),
    };

    expect(
      isFieldApplicableForVariant(
        sharedField,
        "Certified True Copy — LICENSES",
        "60000000-0000-0000-0000-000000000076"
      )
    ).toBe(false);
    expect(
      isFieldApplicableForVariant(
        sharedField,
        "Certified True Copy — CERTIFICATES",
        "60000000-0000-0000-0000-000000000021"
      )
    ).toBe(true);
    expect(
      isFieldApplicableForVariant(
        sharedField,
        "Certified True Copy — PERMITS",
        "60000000-0000-0000-0000-000000000066"
      )
    ).toBe(true);
  });

  test("NTC 1-18, NTC 1-09, NTC 1-11, and NTC 1-22 overlapping/substring variant names never cross-match", () => {
    const ntc118Variants = disambiguateToolbarVariants([
      { id: "11111111-0000-0000-0000-000000000001", name: "Dealer Permit (New)", serviceName: "PERMITS FOR RADIO COMMUNICATIONS EQUIPMENT", serviceCode: "NTC_EQUIP_PERMITS", source: "service" },
      { id: "11111111-0000-0000-0000-000000000002", name: "Dealer Permit (New)", serviceName: "PERMITS FOR MOBILE PHONE", serviceCode: "NTC_MP_PERMITS", source: "service" },
      { id: "11111111-0000-0000-0000-000000000003", name: "MOBILE PHONES (New)", serviceName: "CPE SUPPLIER ACCREDITATION", serviceCode: "NTC_1_18", source: "service" },
      { id: "11111111-0000-0000-0000-000000000004", name: "NON-MOBILE PHONES (New)", serviceName: "CPE SUPPLIER ACCREDITATION", serviceCode: "NTC_1_18", source: "service" },
    ]);

    expect(findMatchingVariant(ntc118Variants, "Dealer Permit (New) — MOBILE PHONE")?.id)
      .toBe("11111111-0000-0000-0000-000000000002");
    expect(findMatchingVariant(ntc118Variants, "NON-MOBILE PHONES (New)")?.id)
      .toBe("11111111-0000-0000-0000-000000000004");
    expect(variantNamesMatch("MOBILE PHONES (New)", "NON-MOBILE PHONES (New)")).toBe(false);
    expect(variantNamesMatch("Radio Station License (Renewal)", "Radio Station License - Microwave (Renewal)")).toBe(false);
    expect(variantNamesMatch("TVRO Registration Certificate (Commercial)", "TVRO Registration Certificate (Non-Commercial)")).toBe(false);
  });

  test("preserves elements, services, and serviceCodes when restoring Master fields and does not match sections by title when explicit keys differ", () => {
    const restrictedField: FormField = {
      id: "f-restricted-1",
      fieldKey: "element_a_callsign",
      type: "text",
      label: "Element A Call Sign",
      required: true,
      condition: {
        variants: ["__NONE__"],
        excludedVariants: ["v-other"],
        elements: ["Class A"],
        services: ["Amateur Radio"],
        serviceCodes: ["NTC_1_03"],
      },
      visibilityCondition: JSON.stringify({
        variants: ["__NONE__"],
        excludedVariants: ["v-other"],
        elements: ["Class A"],
        services: ["Amateur Radio"],
        serviceCodes: ["NTC_1_03"],
      }),
    };

    const stripped = stripStaticVariantScopeFromField(restrictedField);
    expect(stripped.condition?.variants).toBeUndefined();
    expect(stripped.condition?.excludedVariants).toBeUndefined();
    expect(stripped.condition?.elements).toEqual(["Class A"]);
    expect(stripped.condition?.services).toEqual(["Amateur Radio"]);
    expect(stripped.condition?.serviceCodes).toEqual(["NTC_1_03"]);

    // Two distinct branch sections sharing the title "Equipment Details" but with different explicit sectionKeys
    const secBranchA: FormField = {
      id: "sec-a",
      type: "section-header",
      label: "Equipment Details",
      sectionTitle: "Equipment Details",
      sectionKey: "fixed_equipment_details",
      required: false,
    };
    const secBranchB: FormField = {
      id: "sec-b",
      type: "section-header",
      label: "Equipment Details",
      sectionTitle: "Equipment Details",
      sectionKey: "mobile_equipment_details",
      required: false,
    };
    const fieldInA: FormField = { id: "f-a", fieldKey: "fixed_power", type: "text", label: "Power", required: false };
    const fieldInB: FormField = { id: "f-b", fieldKey: "mobile_units", type: "number", label: "Units", required: false };

    const masterFields: FormField[] = [secBranchA, fieldInA, secBranchB, fieldInB];
    const variantFields: FormField[] = [secBranchA, fieldInA];

    // Variant has fixed_equipment_details ("Equipment Details"), NOT mobile_equipment_details
    const available = getAvailableMasterFieldsForVariant(masterFields, variantFields, "New", "var-1");
    expect(available).toHaveLength(1);
    expect(available[0].sectionKey).toBe("mobile_equipment_details");
    expect(available[0].isSectionMissingOnVariant).toBe(true);

    // Restoring fieldInB MUST create secBranchB instead of merging into secBranchA
    const inserted = insertMasterFieldIntoVariant(variantFields, masterFields, "f-b");
    expect(inserted).not.toBeNull();
    const secHeaders = (inserted?.fields ?? []).filter((f) => f.type === "section-header");
    expect(secHeaders.map((h) => h.sectionKey)).toEqual(["fixed_equipment_details", "mobile_equipment_details"]);
  });
});
