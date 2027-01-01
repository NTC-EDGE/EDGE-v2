import { FieldCondition, FormField } from "../types";
import { parseFieldCondition } from "./fieldParsers";
import { isFieldApplicableForVariant, variantNamesMatch } from "./variantConditionUtils";

export type MasterFieldAvailabilityStatus = "removed" | "available";

export interface AvailableMasterFieldItem {
  field: FormField;
  sectionKey: string;
  sectionTitle: string;
  status: MasterFieldAvailabilityStatus;
  sourceHint: string;
}

export interface AvailableMasterSectionGroup {
  sectionKey: string;
  sectionTitle: string;
  sectionHeaderId: string | null;
  isSectionMissingOnVariant: boolean;
  items: AvailableMasterFieldItem[];
}

function normToken(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function normSectionTitle(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Returns true when a Master field is explicitly marked as Master-Pool-Only (`variants: ["__NONE__"]`),
 * meaning it lives in All Sections & Fields and is available for selection by connected services
 * without automatically appearing in any service's form.
 */
export function isMasterPoolOnlyField(field: FormField): boolean {
  const cond =
    field.condition ??
    (field.visibilityCondition ? parseFieldCondition(field.visibilityCondition) : undefined);
  if (!cond?.variants || cond.variants.length === 0) return false;
  return cond.variants.every((v) => v.trim().toUpperCase() === "__NONE__");
}

/**
 * Removes static variant-scoping arrays from a field's visibility condition when copying it
 * into a dedicated Service Variant form, while keeping all runtime fieldDependencies & behaviorRules intact.
 */
export function stripStaticVariantScopeFromField(field: FormField): FormField {
  const parsedCond =
    field.condition ??
    (field.visibilityCondition ? parseFieldCondition(field.visibilityCondition) : undefined);

  if (!parsedCond) {
    return {
      ...field,
      isPersisted: field.isPersisted ?? true,
      originalFieldKey: field.originalFieldKey ?? field.fieldKey,
    };
  }

  const runtimeOnly: FieldCondition = {};
  if (parsedCond.fieldDependencies && parsedCond.fieldDependencies.length > 0) {
    runtimeOnly.fieldDependencies = parsedCond.fieldDependencies;
  }
  if (parsedCond.combinator) {
    runtimeOnly.combinator = parsedCond.combinator;
  }
  if (parsedCond.behaviorRules && parsedCond.behaviorRules.length > 0) {
    runtimeOnly.behaviorRules = parsedCond.behaviorRules;
  }
  if (parsedCond.applicantTypes && parsedCond.applicantTypes.length > 0) {
    runtimeOnly.applicantTypes = parsedCond.applicantTypes;
  }
  if (parsedCond.elements && parsedCond.elements.length > 0) {
    runtimeOnly.elements = parsedCond.elements;
  }
  if (parsedCond.services && parsedCond.services.length > 0) {
    runtimeOnly.services = parsedCond.services;
  }
  if (parsedCond.serviceCodes && parsedCond.serviceCodes.length > 0) {
    runtimeOnly.serviceCodes = parsedCond.serviceCodes;
  }

  const hasRuntimeRules =
    Boolean(runtimeOnly.fieldDependencies?.length) ||
    Boolean(runtimeOnly.behaviorRules?.length) ||
    Boolean(runtimeOnly.applicantTypes?.length) ||
    Boolean(runtimeOnly.elements?.length) ||
    Boolean(runtimeOnly.services?.length) ||
    Boolean(runtimeOnly.serviceCodes?.length);

  return {
    ...field,
    isPersisted: field.isPersisted ?? true,
    originalFieldKey: field.originalFieldKey ?? field.fieldKey,
    condition: hasRuntimeRules ? runtimeOnly : undefined,
    visibilityCondition: hasRuntimeRules ? JSON.stringify(runtimeOnly) : undefined,
    variantOverrides: undefined,
    variantTitles: undefined,
  };
}

function getSourceHint(field: FormField, status: MasterFieldAvailabilityStatus): string {
  if (status === "removed") return "Removed from this service";
  if (isMasterPoolOnlyField(field)) return "Master Pool";
  const cond =
    field.condition ??
    (field.visibilityCondition ? parseFieldCondition(field.visibilityCondition) : undefined);
  const nonUuidVars = (cond?.variants ?? []).filter(
    (v) =>
      v.trim().toUpperCase() !== "__NONE__" &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.trim())
  );
  if (nonUuidVars.length === 1) return `From ${nonUuidVars[0]}`;
  if (nonUuidVars.length > 1) return `Used by ${nonUuidVars.length} services`;
  return "Master Field";
}

function classifyFieldAvailability(
  field: FormField,
  selectedVariant: string,
  selectedVariantId?: string | null
): MasterFieldAvailabilityStatus {
  const cond =
    field.condition ??
    (field.visibilityCondition ? parseFieldCondition(field.visibilityCondition) : undefined);

  if (cond?.excludedVariants?.some((v) => variantNamesMatch(v, selectedVariant, selectedVariantId))) {
    return "removed";
  }

  if (isFieldApplicableForVariant(field, selectedVariant, selectedVariantId)) {
    return "removed";
  }

  return "available";
}

/**
 * Computes all fields in `masterFields` ("All Sections & Fields") that are not currently
 * present in `activeVariantFields`, grouped by their enclosing Master section.
 */
export function getAvailableMasterFieldsForVariant(
  masterFields: readonly FormField[],
  activeVariantFields: readonly FormField[],
  selectedVariant: string,
  selectedVariantId?: string | null
): AvailableMasterSectionGroup[] {
  if (!selectedVariant || selectedVariant === "ALL") return [];

  const activeFieldIds = new Set<string>();
  const activeFieldKeys = new Set<string>();
  const activeSectionKeys = new Set<string>();
  const activeSectionTitles = new Set<string>();
  const activeKeylessSectionTitles = new Set<string>();

  for (const f of activeVariantFields) {
    if (f.type === "section-header") {
      const hasExplicitKey = typeof f.sectionKey === "string" && f.sectionKey.trim().length > 0;
      if (hasExplicitKey) activeSectionKeys.add(normToken(f.sectionKey));
      const t = normSectionTitle(f.sectionTitle || f.label);
      if (t) {
        activeSectionTitles.add(t);
        if (!hasExplicitKey) {
          activeKeylessSectionTitles.add(t);
        }
      }
    } else if (f.type !== "divider") {
      activeFieldIds.add(f.id);
      if (f.fieldKey) activeFieldKeys.add(normToken(f.fieldKey));
    }
  }

  const groups: AvailableMasterSectionGroup[] = [];
  let currentSecKey = "general";
  let currentHasExplicitSecKey = false;
  let currentSecTitle = "General Information";
  let currentSecHeaderId: string | null = null;
  let currentItems: AvailableMasterFieldItem[] = [];

  const flushGroup = () => {
    if (currentItems.length === 0) return;
    const normTitle = normSectionTitle(currentSecTitle);
    const hasSectionOnVariant =
      currentSecHeaderId === null
        ? true
        : currentHasExplicitSecKey
        ? activeSectionKeys.has(normToken(currentSecKey)) ||
          (normTitle.length > 0 && activeKeylessSectionTitles.has(normTitle))
        : normTitle.length > 0 && activeSectionTitles.has(normTitle);

    groups.push({
      sectionKey: currentSecKey,
      sectionTitle: currentSecTitle,
      sectionHeaderId: currentSecHeaderId,
      isSectionMissingOnVariant: !hasSectionOnVariant,
      items: currentItems,
    });
    currentItems = [];
  };

  for (const mf of masterFields) {
    if (mf.type === "section-header") {
      flushGroup();
      const explicitSecKey = typeof mf.sectionKey === "string" ? mf.sectionKey.trim() : "";
      currentHasExplicitSecKey = explicitSecKey.length > 0;
      currentSecKey = currentHasExplicitSecKey
        ? explicitSecKey
        : normSectionTitle(mf.sectionTitle || mf.label) || "section";
      currentSecTitle = mf.sectionTitle || mf.label || "Untitled Section";
      currentSecHeaderId = mf.id;
      continue;
    }

    if (mf.type === "divider") continue;

    const alreadyPresent =
      activeFieldIds.has(mf.id) ||
      (typeof mf.fieldKey === "string" &&
        mf.fieldKey.trim().length > 0 &&
        activeFieldKeys.has(normToken(mf.fieldKey)));

    if (alreadyPresent) continue;

    const status = classifyFieldAvailability(mf, selectedVariant, selectedVariantId);
    currentItems.push({
      field: mf,
      sectionKey: currentSecKey,
      sectionTitle: currentSecTitle,
      status,
      sourceHint: getSourceHint(mf, status),
    });
  }

  flushGroup();
  return groups;
}

function findMasterSectionForFieldIndex(
  masterFields: readonly FormField[],
  fieldIndex: number
): { header: FormField | null; sectionKey: string; sectionTitle: string; sectionFieldIdsBefore: string[] } {
  let header: FormField | null = null;
  let headerIdx = -1;
  for (let i = fieldIndex - 1; i >= 0; i--) {
    const candidate = masterFields[i];
    if (candidate?.type === "section-header") {
      header = candidate;
      headerIdx = i;
      break;
    }
  }

  const sectionFieldIdsBefore: string[] = [];
  for (let i = headerIdx + 1; i < fieldIndex; i++) {
    const candidate = masterFields[i];
    if (candidate && candidate.type !== "section-header" && candidate.type !== "divider") {
      sectionFieldIdsBefore.push(candidate.id);
    }
  }

  return {
    header,
    sectionKey: header?.sectionKey?.trim() ?? "",
    sectionTitle: header?.sectionTitle || header?.label || "General Information",
    sectionFieldIdsBefore,
  };
}

function findSectionRangeInVariant(
  variantFields: readonly FormField[],
  sectionKey: string,
  sectionTitle: string
): { headerIndex: number; endIndex: number } | null {
  const targetKey = normToken(sectionKey);
  const targetTitle = normSectionTitle(sectionTitle);

  const buildRange = (headerIndex: number) => {
    let end = headerIndex + 1;
    while (end < variantFields.length && variantFields[end]?.type !== "section-header") {
      end++;
    }
    return { headerIndex, endIndex: end };
  };

  // Pass 1: Prefer exact explicit sectionKey match
  if (targetKey.length > 0) {
    for (let i = 0; i < variantFields.length; i++) {
      const f = variantFields[i];
      if (f?.type !== "section-header") continue;
      if (normToken(f.sectionKey) === targetKey) {
        return buildRange(i);
      }
    }
  }

  // Pass 2: Title fallback ONLY when at least one side lacks an explicit sectionKey
  // (never merge two distinct sections that have different explicit sectionKeys)
  if (targetTitle.length > 0) {
    for (let i = 0; i < variantFields.length; i++) {
      const f = variantFields[i];
      if (f?.type !== "section-header") continue;
      const candKey = normToken(f.sectionKey);
      if (targetKey.length > 0 && candKey.length > 0) continue;
      if (normSectionTitle(f.sectionTitle || f.label) === targetTitle) {
        return buildRange(i);
      }
    }
  }

  return null;
}

/**
 * Inserts a field from Master ("All Sections & Fields") into a Service Variant's canvas,
 * preserving its canonical `id` (FieldId) and `fieldKey` so it remains linked to Master.
 */
export function insertMasterFieldIntoVariant(
  variantFields: readonly FormField[],
  masterFields: readonly FormField[],
  masterFieldId: string
): { fields: FormField[]; insertedFieldId: string } | null {
  const masterIdx = masterFields.findIndex(
    (f) => f.id === masterFieldId && f.type !== "section-header" && f.type !== "divider"
  );
  if (masterIdx < 0) return null;

  const masterField = masterFields[masterIdx];
  if (!masterField) return null;

  const alreadyExists = variantFields.some(
    (f) =>
      f.id === masterField.id ||
      (typeof masterField.fieldKey === "string" &&
        masterField.fieldKey.trim().length > 0 &&
        normToken(f.fieldKey) === normToken(masterField.fieldKey))
  );
  if (alreadyExists) return null;

  const clonedField = stripStaticVariantScopeFromField(masterField);
  const secInfo = findMasterSectionForFieldIndex(masterFields, masterIdx);
  const nextFields = [...variantFields];

  if (secInfo.header === null) {
    // Field belongs to the leading default section (before the first section-header)
    let firstHeaderIdx = nextFields.findIndex((f) => f.type === "section-header");
    if (firstHeaderIdx < 0) firstHeaderIdx = nextFields.length;
    nextFields.splice(firstHeaderIdx, 0, clonedField);
    return { fields: nextFields, insertedFieldId: clonedField.id };
  }

  const existingRange = findSectionRangeInVariant(nextFields, secInfo.sectionKey, secInfo.sectionTitle);
  if (existingRange !== null) {
    // Insert right after the last preceding Master sibling still present in this section, or at the end of the section
    let insertAt = existingRange.endIndex;
    for (let p = secInfo.sectionFieldIdsBefore.length - 1; p >= 0; p--) {
      const predId = secInfo.sectionFieldIdsBefore[p];
      const predIdx = nextFields.findIndex(
        (f, idx) => idx > existingRange.headerIndex && idx < existingRange.endIndex && f.id === predId
      );
      if (predIdx >= 0) {
        insertAt = predIdx + 1;
        break;
      }
    }
    nextFields.splice(insertAt, 0, clonedField);
    return { fields: nextFields, insertedFieldId: clonedField.id };
  }

  // Enclosing Master section is missing on this variant -> add the Master section header + field cleanly
  const clonedHeader = stripStaticVariantScopeFromField(secInfo.header);
  nextFields.push(clonedHeader, clonedField);
  return { fields: nextFields, insertedFieldId: clonedField.id };
}

/**
 * Adds a missing Master section and all of its available (not-yet-present) fields into a Service Variant's canvas.
 */
export function insertMasterSectionIntoVariant(
  variantFields: readonly FormField[],
  masterFields: readonly FormField[],
  sectionHeaderId: string
): { fields: FormField[]; insertedCount: number } | null {
  const headerIdx = masterFields.findIndex(
    (f) => f.id === sectionHeaderId && f.type === "section-header"
  );
  if (headerIdx < 0) return null;

  let endIdx = headerIdx + 1;
  while (endIdx < masterFields.length && masterFields[endIdx]?.type !== "section-header") {
    endIdx++;
  }

  const childFields = masterFields
    .slice(headerIdx + 1, endIdx)
    .filter((f) => f.type !== "divider");

  let working = [...variantFields];
  let insertedCount = 0;

  if (childFields.length === 0) {
    const header = masterFields[headerIdx];
    if (!header) return null;
    const exists = findSectionRangeInVariant(
      working,
      header.sectionKey || "",
      header.sectionTitle || header.label
    );
    if (exists !== null) return null;
    working.push(stripStaticVariantScopeFromField(header));
    return { fields: working, insertedCount: 1 };
  }

  for (const child of childFields) {
    const res = insertMasterFieldIntoVariant(working, masterFields, child.id);
    if (res !== null) {
      working = res.fields;
      insertedCount++;
    }
  }

  return insertedCount > 0 ? { fields: working, insertedCount } : null;
}
