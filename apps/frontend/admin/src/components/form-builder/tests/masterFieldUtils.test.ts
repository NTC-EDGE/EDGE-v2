// @ts-expect-error - bun test runtime module
import { describe, expect, test } from "bun:test";
import { FormField } from "../types";
import {
  getAvailableMasterFieldsForVariant,
  insertMasterFieldIntoVariant,
  insertMasterSectionIntoVariant,
  isMasterPoolOnlyField,
} from "../utils/masterFieldUtils";
import { isFieldApplicableForVariant } from "../utils/variantConditionUtils";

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
});
