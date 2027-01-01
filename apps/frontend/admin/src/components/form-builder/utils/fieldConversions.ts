import {
  FieldCondition,
  FieldDependencyRule,
  FieldOption,
  FieldType,
  FormField,
  RepeaterColumn,
  RepeaterColumnCondition,
  RepeaterColumnType,
} from "../types";
import { generateId } from "./fieldDefaults";
import { buildUsedFieldKeySet, deriveUniqueFieldKey, findSectionKeyForField, normalizeFieldKey } from "./fieldKeyUtils";
import { remapFieldDependenciesWithIdMap } from "./fieldOperations";
import { parseFieldCondition } from "./fieldParsers";

export interface FieldTypeConversionResult {
  fields: FormField[];
  newFieldId: string;
  mintedFreshId: boolean;
  absorbedBranchCount?: number;
  absorbedSectionCount?: number;
}

export interface FieldRepeaterConversionAnalysis {
  hasBranches: boolean;
  branchFieldCount: number;
  branchSectionCount: number;
  optionSummaries: Array<{ optionValue: string; labels: string[] }>;
}

export interface SectionConversionAnalysis {
  sectionTitle: string;
  contractRequired: boolean;
  isDefaultSection: boolean;
  convertibleFields: FormField[];
  skippedFields: Array<{ field: FormField; reason: string }>;
  externalDependencies: Array<{ dependentFieldLabel: string; targetFieldLabel: string }>;
  existingRepeaterCount: number;
  existingRepeaterId: string | null;
}

export interface SectionToRepeaterResult {
  fields: FormField[];
  repeaterFieldId: string;
  columnsCreated: number;
  usedStarterColumn: boolean;
}

export interface UnpackRepeaterResult {
  fields: FormField[];
  firstFieldId: string | null;
  fieldsCreated: number;
}

const CHOICE_TYPES: ReadonlyArray<FieldType> = ["select", "radio", "checkbox"];

export function isStructuralConversion(fromType: FieldType, toType: FieldType): boolean {
  if (fromType === toType) return false;
  return fromType === "repeater" || toType === "repeater";
}

export function mapFieldTypeToRepeaterColumnType(type: FieldType): RepeaterColumnType {
  switch (type) {
    case "textarea":
      return "textarea";
    case "number":
      return "number";
    case "email":
      return "email";
    case "phone":
      return "phone";
    case "date":
      return "date";
    case "time":
      return "time";
    case "select":
      return "select";
    case "radio":
      return "radio";
    case "checkbox":
      return "checkbox";
    case "file":
      return "file";
    default:
      return "text";
  }
}

export function mapRepeaterColumnTypeToFieldType(colType: RepeaterColumnType): FieldType {
  switch (colType) {
    case "textarea":
      return "textarea";
    case "number":
      return "number";
    case "email":
      return "email";
    case "phone":
      return "phone";
    case "date":
      return "date";
    case "time":
      return "time";
    case "select":
      return "select";
    case "radio":
      return "radio";
    case "checkbox":
      return "checkbox";
    case "file":
      return "file";
    default:
      return "text";
  }
}

export function deriveUniqueColumnKey(label: string, usedKeys: Set<string>, fallbackIdx: number): string {
  const words = label
    .trim()
    .replace(/[^a-zA-Z0-9\s]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 0);

  let base =
    words.length > 0
      ? words
          .map((w, idx) =>
            idx === 0
              ? w.toLowerCase()
              : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
          )
          .join("")
      : `col${fallbackIdx}`;

  if (/^\d/.test(base)) {
    base = `col_${base}`;
  }

  let candidate = base;
  let suffix = 2;
  while (usedKeys.has(candidate.toLowerCase())) {
    candidate = `${base}_${suffix}`;
    suffix++;
  }
  usedKeys.add(candidate.toLowerCase());
  return candidate;
}

function buildDefaultOptions(): FieldOption[] {
  return [
    { id: generateId(), label: "Option 1", value: "Option 1" },
    { id: generateId(), label: "Option 2", value: "Option 2" },
  ];
}

function deriveAddButtonLabel(title: string): string {
  const cleaned = title.replace(/Details|Particulars|Information|Section/gi, "").trim();
  return cleaned.length > 0 ? `Add ${cleaned}` : "Add Row";
}

function cloneOptions(options?: FieldOption[]): FieldOption[] | undefined {
  if (!Array.isArray(options) || options.length === 0) return undefined;
  return options.map((opt) => ({
    id: generateId(),
    label: opt.label,
    value: opt.value,
  }));
}

function getEffectiveFieldCondition(field: FormField): FieldCondition | undefined {
  if (field.condition && typeof field.condition === "object") {
    return field.condition;
  }
  if (field.visibilityCondition) {
    return parseFieldCondition(field.visibilityCondition);
  }
  return undefined;
}

function depTargetsField(dep: FieldDependencyRule, targetField: FormField): boolean {
  const ref = (dep.fieldKey || dep.fieldId || "").trim().toLowerCase();
  if (ref.length === 0) return false;
  if (ref === targetField.id.trim().toLowerCase()) return true;
  if (typeof targetField.fieldKey === "string" && ref === targetField.fieldKey.trim().toLowerCase()) {
    return true;
  }
  if (dep.fieldId && dep.fieldId.trim().toLowerCase() === targetField.id.trim().toLowerCase()) {
    return true;
  }
  return false;
}

function getDirectDependencyOnParent(
  field: FormField,
  parentField: FormField
): FieldDependencyRule | null {
  const cond = getEffectiveFieldCondition(field);
  const deps = cond?.fieldDependencies;
  if (!deps || deps.length === 0) return null;
  const matched = deps.find((d) => depTargetsField(d, parentField));
  return matched ?? null;
}

interface CollectedBranchEntry {
  field: FormField;
  parentFieldId: string;
  dependency: FieldDependencyRule;
  branchSectionTitle?: string;
}

interface CollectedBranchSubtree {
  entries: CollectedBranchEntry[];
  absorbedFieldIds: Set<string>;
  absorbedSectionHeaderIds: Set<string>;
}

/**
 * Recursively collects all conditional branch fields AND conditional branch sections
 * (with their child fields) rooted at `rootFieldId`.
 * Direct children of a choice field are ordered to follow the choice field's options order
 * (Option 1's fields/sections first, then Option 2's, then any remaining dependents).
 */
function collectBranchSubtree(
  fields: FormField[],
  rootFieldId: string
): CollectedBranchSubtree {
  const entries: CollectedBranchEntry[] = [];
  const absorbedFieldIds = new Set<string>();
  const absorbedSectionHeaderIds = new Set<string>();
  const visitedParents = new Set<string>();

  const visitParent = (parentId: string) => {
    if (visitedParents.has(parentId)) return;
    visitedParents.add(parentId);

    const parentField = fields.find((f) => f.id === parentId);
    if (!parentField) return;
    const parentOptionOrder = (parentField.options ?? []).map((o) =>
      (o.value || o.label).trim().toLowerCase()
    );

    const directCandidates: Array<{
      entry: CollectedBranchEntry;
      orderRank: number;
      sourceIndex: number;
    }> = [];

    // 1. Discover branch section-headers whose condition depends on parentId
    const sectionChildIds = new Set<string>();
    for (let i = 0; i < fields.length; i++) {
      const f = fields[i];
      if (!f || f.id === rootFieldId || f.id === parentId || f.type !== "section-header") {
        continue;
      }
      if (absorbedSectionHeaderIds.has(f.id)) continue;

      const dep = getDirectDependencyOnParent(f, parentField);
      if (!dep) continue;

      absorbedSectionHeaderIds.add(f.id);
      const secTitle = (f.sectionTitle || f.label || "").trim() || undefined;
      let end = i + 1;
      while (end < fields.length && fields[end]?.type !== "section-header") {
        end++;
      }

      const rank =
        dep.operator === "equals" && dep.value
          ? parentOptionOrder.indexOf(dep.value.trim().toLowerCase())
          : -1;
      const effectiveRank = rank >= 0 ? rank : parentOptionOrder.length + 1;

      const sectionSiblingRefs = new Set<string>();
      for (let j = i + 1; j < end; j++) {
        const sibling = fields[j];
        if (sibling && sibling.id !== rootFieldId && sibling.type !== "divider") {
          sectionSiblingRefs.add(sibling.id.trim().toLowerCase());
          if (sibling.fieldKey) sectionSiblingRefs.add(sibling.fieldKey.trim().toLowerCase());
        }
      }

      for (let j = i + 1; j < end; j++) {
        const child = fields[j];
        if (!child || child.id === rootFieldId) continue;
        if (child.type === "divider") {
          sectionChildIds.add(child.id);
          absorbedFieldIds.add(child.id);
          continue;
        }
        // If this child inside the branch section has its own direct dependency on a sibling
        // inside the same branch section (e.g., a nested dropdown branch), let recursion on that
        // sibling absorb it with its exact nested parent condition!
        const childCond = getEffectiveFieldCondition(child);
        const childSelfKey = child.fieldKey?.trim().toLowerCase();
        const dependsOnSectionSibling = Boolean(
          childCond?.fieldDependencies?.some((d) => {
            const ref = (d.fieldKey || d.fieldId || "").trim().toLowerCase();
            return (
              ref.length > 0 &&
              ref !== child.id.trim().toLowerCase() &&
              ref !== childSelfKey &&
              sectionSiblingRefs.has(ref)
            );
          })
        );
        if (dependsOnSectionSibling) {
          continue;
        }
        sectionChildIds.add(child.id);
        if (absorbedFieldIds.has(child.id)) continue;
        absorbedFieldIds.add(child.id);
        directCandidates.push({
          entry: {
            field: child,
            parentFieldId: parentId,
            dependency: dep,
            branchSectionTitle: secTitle,
          },
          orderRank: effectiveRank,
          sourceIndex: j,
        });
      }
    }

    // 2. Discover standalone branch fields directly depending on parentId
    for (let i = 0; i < fields.length; i++) {
      const f = fields[i];
      if (
        !f ||
        f.id === rootFieldId ||
        f.id === parentId ||
        f.type === "section-header" ||
        f.type === "divider"
      ) {
        continue;
      }
      if (sectionChildIds.has(f.id) || absorbedFieldIds.has(f.id)) continue;

      const dep = getDirectDependencyOnParent(f, parentField);
      if (!dep) continue;

      absorbedFieldIds.add(f.id);
      const rank =
        dep.operator === "equals" && dep.value
          ? parentOptionOrder.indexOf(dep.value.trim().toLowerCase())
          : -1;
      const effectiveRank = rank >= 0 ? rank : parentOptionOrder.length + 1;

      directCandidates.push({
        entry: {
          field: f,
          parentFieldId: parentId,
          dependency: dep,
        },
        orderRank: effectiveRank,
        sourceIndex: i,
      });
    }

    directCandidates.sort((a, b) =>
      a.orderRank !== b.orderRank ? a.orderRank - b.orderRank : a.sourceIndex - b.sourceIndex
    );

    for (const candidate of directCandidates) {
      entries.push(candidate.entry);
      // Recurse so nested dropdowns / child branches are also pulled into the repeater
      visitParent(candidate.entry.field.id);
    }
  };

  visitParent(rootFieldId);
  return { entries, absorbedFieldIds, absorbedSectionHeaderIds };
}

/**
 * Evaluates whether a repeater column should be visible for a given row,
 * supporting single-level and nested multi-level per-row conditional branching.
 */
export function isRepeaterColumnVisible(
  col: RepeaterColumn,
  allColumns: ReadonlyArray<RepeaterColumn>,
  rowValues: Record<string, string>,
  visitedKeys: Set<string> = new Set()
): boolean {
  const cond = col.condition;
  if (!cond || !cond.columnKey) return true;
  if (visitedKeys.has(col.key)) return true;

  const nextVisited = new Set(visitedKeys);
  nextVisited.add(col.key);

  const parentCol = allColumns.find((c) => c.key === cond.columnKey);
  if (parentCol && !isRepeaterColumnVisible(parentCol, allColumns, rowValues, nextVisited)) {
    return false;
  }

  const rawParentVal = (rowValues[cond.columnKey] ?? "").trim();
  const normParent = rawParentVal.toLowerCase();
  const normTarget = (cond.value ?? "").trim().toLowerCase();

  if (cond.operator === "is_not_empty") return rawParentVal.length > 0;
  if (cond.operator === "is_empty") return rawParentVal.length === 0;
  if (cond.operator === "equals") {
    if (!normTarget) return true;
    const parts = normParent.split(",").map((p) => p.trim()).filter(Boolean);
    return normParent === normTarget || parts.includes(normTarget);
  }
  if (cond.operator === "not_equals") {
    if (!normTarget) return true;
    const parts = normParent.split(",").map((p) => p.trim()).filter(Boolean);
    return normParent !== normTarget && !parts.includes(normTarget);
  }
  if (cond.operator === "contains") {
    if (!normTarget) return true;
    return normParent.includes(normTarget);
  }
  return true;
}

/**
 * Clears values of any columns in `rowValues` that are no longer visible
 * (e.g., when the user switches a dropdown option inside a repeater row).
 */
export function pruneHiddenRepeaterRowValues(
  allColumns: ReadonlyArray<RepeaterColumn>,
  rowValues: Record<string, string>
): Record<string, string> {
  let nextValues = { ...rowValues };
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (const col of allColumns) {
      if (!col.condition) continue;
      if (!isRepeaterColumnVisible(col, allColumns, nextValues)) {
        if ((nextValues[col.key] ?? "").length > 0) {
          nextValues = { ...nextValues, [col.key]: "" };
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return nextValues;
}

/**
 * Pre-flight summary of what will be absorbed when converting a field (especially a Dropdown/Choice
 * field with conditional option branches) into a Repeater Field.
 */
export function analyzeFieldRepeaterConversion(
  fields: FormField[],
  fieldId: string
): FieldRepeaterConversionAnalysis {
  const subtree = collectBranchSubtree(fields, fieldId);
  if (subtree.entries.length === 0) {
    return {
      hasBranches: false,
      branchFieldCount: 0,
      branchSectionCount: 0,
      optionSummaries: [],
    };
  }

  const byOption = new Map<string, string[]>();
  for (const entry of subtree.entries) {
    const labelKey =
      entry.dependency.operator === "equals" && entry.dependency.value
        ? entry.dependency.value
        : entry.dependency.operator;
    const list = byOption.get(labelKey) ?? [];
    list.push(entry.field.label || "Untitled Field");
    byOption.set(labelKey, list);
  }

  return {
    hasBranches: true,
    branchFieldCount: subtree.entries.length,
    branchSectionCount: subtree.absorbedSectionHeaderIds.size,
    optionSummaries: Array.from(byOption.entries()).map(([optionValue, labels]) => ({
      optionValue,
      labels,
    })),
  };
}

function buildRepeaterColumnsForBranchEntries(
  rootCol: RepeaterColumn,
  entries: CollectedBranchEntry[],
  usedKeys: Set<string>,
  keyBySourceFieldId: Map<string, string>
): RepeaterColumn[] {
  const columns: RepeaterColumn[] = [rootCol];

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    const child = entry.field;
    const parentColKey = keyBySourceFieldId.get(entry.parentFieldId);
    const colCondition: RepeaterColumnCondition | undefined = parentColKey
      ? {
          columnKey: parentColKey,
          operator: entry.dependency.operator,
          value: entry.dependency.value,
        }
      : undefined;

    if (child.type === "repeater" && Array.isArray(child.repeaterColumns) && child.repeaterColumns.length > 0) {
      // Absorb a nested branch repeater's columns under the parent branch condition
      const nestedKeyMap = new Map<string, string>();
      for (let cIdx = 0; cIdx < child.repeaterColumns.length; cIdx++) {
        const subCol = child.repeaterColumns[cIdx];
        if (!subCol) continue;
        const subKey = deriveUniqueColumnKey(subCol.label || subCol.key || `Field ${cIdx + 1}`, usedKeys, columns.length + 1);
        nestedKeyMap.set(subCol.key, subKey);
        const remappedSubCond: RepeaterColumnCondition | undefined = subCol.condition
          ? {
              ...subCol.condition,
              columnKey: nestedKeyMap.get(subCol.condition.columnKey) ?? subCol.condition.columnKey,
            }
          : colCondition;

        columns.push({
          id: generateId(),
          key: subKey,
          label: subCol.label || subCol.key,
          type: subCol.type,
          placeholder: subCol.placeholder,
          defaultValue: subCol.defaultValue,
          required: subCol.required,
          options: subCol.options ? cloneOptions(subCol.options) : undefined,
          accessPolicy: subCol.accessPolicy ? { ...subCol.accessPolicy } : undefined,
          sourceFieldId: subCol.sourceFieldId ?? child.id,
          sourceFieldKey: subCol.sourceFieldKey ?? child.fieldKey,
          condition: remappedSubCond,
          branchSectionTitle: entry.branchSectionTitle ?? subCol.branchSectionTitle,
        });
      }
      continue;
    }

    const colKey = deriveUniqueColumnKey(child.label || `Field ${columns.length + 1}`, usedKeys, columns.length + 1);
    keyBySourceFieldId.set(child.id, colKey);
    columns.push({
      id: generateId(),
      key: colKey,
      label: child.label || `Column ${columns.length + 1}`,
      type: mapFieldTypeToRepeaterColumnType(child.type),
      placeholder: child.placeholder,
      defaultValue: child.defaultValue,
      required: child.required,
      options: CHOICE_TYPES.includes(child.type) ? cloneOptions(child.options) : undefined,
      accessPolicy: child.accessPolicy ? { ...child.accessPolicy } : undefined,
      sourceFieldId: child.id,
      sourceFieldKey: child.fieldKey,
      condition: colCondition,
      branchSectionTitle: entry.branchSectionTitle,
    });
  }

  return columns;
}

/**
 * Converts an existing field's type cleanly:
 * - Scalar <-> Scalar keeps the existing FieldId so historical submissions & print mappings stay intact.
 * - Scalar <-> Repeater mints a fresh FieldId (preventing shared Field.FieldType corruption on old submissions)
 *   and automatically remaps all intra-form fieldDependencies to the new ID.
 * - Choice Field (Dropdown/Radio/Checkbox with conditional option branches) -> Repeater automatically pulls
 *   ALL conditional child branch fields and branch sections into the Repeater as conditionally-visible columns
 *   and removes the absorbed top-level branch fields/sections.
 */
export function convertFieldType(
  fields: FormField[],
  fieldId: string,
  targetType: FieldType,
  options?: { sourceColumnIndex?: number; globalKeyToFieldId?: ReadonlyMap<string, string> }
): FieldTypeConversionResult {
  const idx = fields.findIndex((f) => f.id === fieldId);
  if (idx < 0) {
    return { fields, newFieldId: fieldId, mintedFreshId: false };
  }

  const current = fields[idx];
  if (!current || current.type === targetType || current.type === "section-header" || targetType === "section-header") {
    return { fields, newFieldId: fieldId, mintedFreshId: false };
  }

  const mintedFreshId = isStructuralConversion(current.type, targetType);
  const nextId = mintedFreshId ? generateId() : current.id;

  let converted: FormField;
  let idsToRemove = new Set<string>();
  let absorbedBranchCount = 0;
  let absorbedSectionCount = 0;

  if (targetType === "repeater") {
    const usedKeys = new Set<string>();
    const colKey = deriveUniqueColumnKey(current.label || "Item", usedKeys, 1);
    const colType = mapFieldTypeToRepeaterColumnType(current.type);
    const initialCol: RepeaterColumn = {
      id: generateId(),
      key: colKey,
      label: current.label || "Value",
      type: colType,
      placeholder: current.placeholder,
      defaultValue: current.defaultValue,
      required: current.required,
      options: CHOICE_TYPES.includes(current.type) ? cloneOptions(current.options) : undefined,
      accessPolicy: current.accessPolicy ? { ...current.accessPolicy } : undefined,
      sourceFieldId: current.id,
      sourceFieldKey: current.fieldKey,
    };

    const subtree = collectBranchSubtree(fields, current.id);
    const keyBySourceFieldId = new Map<string, string>([[current.id, colKey]]);
    const allColumns = buildRepeaterColumnsForBranchEntries(
      initialCol,
      subtree.entries,
      usedKeys,
      keyBySourceFieldId
    );

    idsToRemove = new Set<string>([
      ...subtree.absorbedFieldIds,
      ...subtree.absorbedSectionHeaderIds,
    ]);
    absorbedBranchCount = subtree.entries.length;
    absorbedSectionCount = subtree.absorbedSectionHeaderIds.size;

    converted = {
      ...current,
      id: nextId,
      type: "repeater",
      cols: 2,
      options: undefined,
      repeaterColumns: allColumns,
      minRows: 1,
      maxRows: 20,
      addButtonLabel: deriveAddButtonLabel(current.label || "Row"),
    };
  } else if (current.type === "repeater") {
    const cols = current.repeaterColumns ?? [];
    const colIdx = Math.max(0, Math.min(options?.sourceColumnIndex ?? 0, Math.max(0, cols.length - 1)));
    const sourceCol = cols[colIdx];
    const needsOptions = CHOICE_TYPES.includes(targetType);
    const inheritedOptions = sourceCol?.options ? cloneOptions(sourceCol.options) : undefined;

    converted = {
      ...current,
      id: nextId,
      type: targetType,
      label: current.label || sourceCol?.label || "Converted Field",
      placeholder: sourceCol?.placeholder ?? current.placeholder,
      required: sourceCol?.required ?? current.required,
      options: needsOptions ? inheritedOptions ?? buildDefaultOptions() : undefined,
      repeaterColumns: undefined,
      minRows: undefined,
      maxRows: undefined,
      addButtonLabel: undefined,
    };
  } else {
    // Scalar -> Scalar (keeps same FieldId)
    const needsOptions = CHOICE_TYPES.includes(targetType);
    const nextOptions = needsOptions
      ? current.options && current.options.length > 0
        ? current.options
        : buildDefaultOptions()
      : undefined;

    converted = {
      ...current,
      id: nextId,
      type: targetType,
      options: nextOptions,
      minLength: targetType === "text" || targetType === "textarea" ? current.minLength : undefined,
      maxLength: targetType === "text" || targetType === "textarea" ? current.maxLength : undefined,
      min: targetType === "number" ? current.min : undefined,
      max: targetType === "number" ? current.max : undefined,
    };
  }

  let nextFields = fields
    .map((f, i) => (i === idx ? converted : f))
    .filter((f) => !idsToRemove.has(f.id));

  if (mintedFreshId) {
    const usedKeys = buildUsedFieldKeySet(nextFields, options?.globalKeyToFieldId, nextId);
    // Reserve the original field's persisted key(s) so the newly minted FieldId never collides
    // with the historical Field row in the database unique FieldKey index on save.
    if (typeof current.fieldKey === "string" && current.fieldKey.trim().length > 0) {
      usedKeys.add(current.fieldKey.trim().toLowerCase());
    }
    if (typeof current.originalFieldKey === "string" && current.originalFieldKey.trim().length > 0) {
      usedKeys.add(current.originalFieldKey.trim().toLowerCase());
    }
    const secKey = findSectionKeyForField(nextFields, nextId);
    const freshKey = deriveUniqueFieldKey(
      converted.fieldKey || converted.label,
      secKey,
      usedKeys
    );
    converted = {
      ...converted,
      fieldKey: freshKey,
      originalFieldKey: undefined,
      isPersisted: false,
      isFieldKeyManual: false,
    };
    nextFields = nextFields.map((f) => (f.id === nextId ? converted : f));

    const refMap = new Map<string, string>([[current.id, freshKey], [current.id.toLowerCase(), freshKey]]);
    if (current.fieldKey) {
      refMap.set(current.fieldKey, freshKey);
      refMap.set(current.fieldKey.toLowerCase(), freshKey);
    }
    nextFields = nextFields.map((f) => remapFieldDependenciesWithIdMap(f, refMap));
  }

  return {
    fields: nextFields,
    newFieldId: nextId,
    mintedFreshId,
    absorbedBranchCount,
    absorbedSectionCount,
  };
}

function getSectionBounds(
  fields: FormField[],
  sectionHeaderId: string
): { start: number; end: number; isDefaultSection: boolean } | null {
  if (sectionHeaderId === "default-section") {
    let end = 0;
    while (end < fields.length && fields[end]?.type !== "section-header") {
      end++;
    }
    if (end === 0) return null;
    return { start: -1, end, isDefaultSection: true };
  }
  const start = fields.findIndex((f) => f.id === sectionHeaderId && f.type === "section-header");
  if (start < 0) return null;
  let end = start + 1;
  while (end < fields.length && fields[end]?.type !== "section-header") {
    end++;
  }
  return { start, end, isDefaultSection: false };
}

/**
 * Inspects a section before converting it to a Repeater so the Admin UI can display
 * an exact preview of columns, skipped non-scalar fields, and external dependency warnings.
 * Supports both explicit `section-header` sections (including empty sections) and `"default-section"`.
 */
export function analyzeSectionConversionImpact(
  fields: FormField[],
  sectionHeaderId: string
): SectionConversionAnalysis | null {
  const bounds = getSectionBounds(fields, sectionHeaderId);
  if (!bounds) return null;

  const header = bounds.isDefaultSection ? null : fields[bounds.start] ?? null;
  if (!bounds.isDefaultSection && !header) return null;

  const children = bounds.isDefaultSection
    ? fields.slice(0, bounds.end)
    : fields.slice(bounds.start + 1, bounds.end);
  const convertibleFields: FormField[] = [];
  const skippedFields: Array<{ field: FormField; reason: string }> = [];
  let existingRepeaterCount = 0;
  let existingRepeaterId: string | null = null;

  for (const child of children) {
    if (child.type === "divider") {
      skippedFields.push({ field: child, reason: "Visual divider" });
    } else if (child.type === "repeater") {
      existingRepeaterCount++;
      if (!existingRepeaterId) existingRepeaterId = child.id;
      skippedFields.push({ field: child, reason: "Already a repeater (nested repeaters are not flattened)" });
    } else {
      convertibleFields.push(child);
    }
  }

  const absorbedRefs = new Set<string>();
  const absorbedLabelsByRef = new Map<string, string>();
  for (const f of convertibleFields) {
    absorbedRefs.add(f.id.trim().toLowerCase());
    absorbedLabelsByRef.set(f.id.trim().toLowerCase(), f.label);
    if (f.fieldKey) {
      absorbedRefs.add(f.fieldKey.trim().toLowerCase());
      absorbedLabelsByRef.set(f.fieldKey.trim().toLowerCase(), f.label);
    }
  }
  const externalDependencies: Array<{ dependentFieldLabel: string; targetFieldLabel: string }> = [];
  const sliceStart = bounds.isDefaultSection ? 0 : bounds.start;

  for (let i = 0; i < fields.length; i++) {
    if (i >= sliceStart && i < bounds.end) continue;
    const other = fields[i];
    if (!other) continue;
    const cond: FieldCondition | undefined =
      other.condition ??
      (other.visibilityCondition ? parseFieldCondition(other.visibilityCondition) : undefined);

    const allDeps = [
      ...(cond?.fieldDependencies ?? []),
      ...(cond?.behaviorRules ?? []).flatMap((r) => r.fieldDependencies ?? []),
    ];

    for (const dep of allDeps) {
      const ref = (dep.fieldKey || dep.fieldId || "").trim().toLowerCase();
      if (ref.length > 0 && absorbedRefs.has(ref)) {
        externalDependencies.push({
          dependentFieldLabel: other.label || other.id,
          targetFieldLabel: absorbedLabelsByRef.get(ref) || dep.fieldKey,
        });
      }
    }
  }

  return {
    sectionTitle: header ? header.sectionTitle || header.label || "Section" : "General Information",
    contractRequired: Boolean(header?.contractRequired),
    isDefaultSection: bounds.isDefaultSection,
    convertibleFields,
    skippedFields,
    externalDependencies,
    existingRepeaterCount,
    existingRepeaterId,
  };
}

/**
 * Converts a section into a Repeatable Section containing a Repeater Table:
 * - If the section has convertible normal fields, each field becomes a column in the Repeater Table.
 * - If the section is empty (0 convertible fields), inserts a starter Repeater Table with a default
 *   editable column so even brand-new empty sections can immediately become Repeatable Sections.
 * - Supports `"default-section"` by creating an explicit `"General Information"` section header.
 * - Preserves the parent `section-header` (`sectionKey`, `contractRequired`, `condition`,
 *   `accessPolicy`, `variantTitles`) and any existing nested repeaters intact.
 */
export function convertSectionToRepeater(
  fields: FormField[],
  sectionHeaderId: string,
  options?: { repeaterLabel?: string; addButtonLabel?: string; globalKeyToFieldId?: ReadonlyMap<string, string> }
): SectionToRepeaterResult | null {
  const bounds = getSectionBounds(fields, sectionHeaderId);
  if (!bounds) return null;

  const header = bounds.isDefaultSection ? null : fields[bounds.start] ?? null;
  if (!bounds.isDefaultSection && !header) return null;

  const children = bounds.isDefaultSection
    ? fields.slice(0, bounds.end)
    : fields.slice(bounds.start + 1, bounds.end);
  const convertible = children.filter((c) => c.type !== "divider" && c.type !== "repeater");
  const preservedNestedRepeaters = children.filter((c) => c.type === "repeater");

  const usedKeys = new Set<string>();
  const usedStarterColumn = convertible.length === 0;
  const keyBySourceFieldId = new Map<string, string>();
  const extraAbsorbedIds = new Set<string>();

  let columns: RepeaterColumn[];
  if (convertible.length > 0) {
    // First pass: map all direct section children and assign column keys
    const keyBySourceRef = new Map<string, string>();
    columns = convertible.map((child, idx) => {
      const colKey = deriveUniqueColumnKey(child.label || `Field ${idx + 1}`, usedKeys, idx + 1);
      keyBySourceFieldId.set(child.id, colKey);
      keyBySourceRef.set(child.id.trim().toLowerCase(), colKey);
      if (child.fieldKey) {
        keyBySourceRef.set(child.fieldKey.trim().toLowerCase(), colKey);
      }
      return {
        id: generateId(),
        key: colKey,
        label: child.label || `Column ${idx + 1}`,
        type: mapFieldTypeToRepeaterColumnType(child.type),
        placeholder: child.placeholder,
        required: child.required,
        options: CHOICE_TYPES.includes(child.type) ? cloneOptions(child.options) : undefined,
        accessPolicy: child.accessPolicy ? { ...child.accessPolicy } : undefined,
        sourceFieldId: child.id,
        sourceFieldKey: child.fieldKey,
      };
    });

    // Second pass: preserve intra-section conditional dependencies as RepeaterColumnCondition
    columns = columns.map((col, idx) => {
      const child = convertible[idx];
      if (!child) return col;
      const cond = getEffectiveFieldCondition(child);
      const childSelfId = child.id.trim().toLowerCase();
      const childSelfKey = child.fieldKey?.trim().toLowerCase();
      const intraDep = cond?.fieldDependencies?.find((d) => {
        const ref = (d.fieldKey || d.fieldId || "").trim().toLowerCase();
        return ref.length > 0 && ref !== childSelfId && ref !== childSelfKey && keyBySourceRef.has(ref);
      });
      if (!intraDep) return col;
      const parentColKey = keyBySourceRef.get((intraDep.fieldKey || intraDep.fieldId || "").trim().toLowerCase());
      if (!parentColKey) return col;
      return {
        ...col,
        condition: {
          columnKey: parentColKey,
          operator: intraDep.operator,
          value: intraDep.value,
        },
      };
    });

    // Third pass: absorb any external conditional branch fields/sections triggered by absorbed choice fields
    const directIds = new Set(convertible.map((c) => c.id));
    for (const child of convertible) {
      if (!CHOICE_TYPES.includes(child.type)) continue;
      const rootKey = keyBySourceFieldId.get(child.id);
      if (!rootKey) continue;
      const subtree = collectBranchSubtree(fields, child.id);
      const externalEntries = subtree.entries.filter(
        (e) => !directIds.has(e.field.id) && !extraAbsorbedIds.has(e.field.id)
      );
      if (externalEntries.length === 0) continue;

      const rootCol = columns.find((c) => c.key === rootKey);
      if (!rootCol) continue;
      const extraCols = buildRepeaterColumnsForBranchEntries(
        rootCol,
        externalEntries,
        usedKeys,
        keyBySourceFieldId
      ).slice(1);
      columns.push(...extraCols);

      for (const e of externalEntries) {
        extraAbsorbedIds.add(e.field.id);
      }
      for (const secId of subtree.absorbedSectionHeaderIds) {
        extraAbsorbedIds.add(secId);
      }
    }
  } else {
    columns = [
      {
        id: generateId(),
        key: "item",
        label: "Item / Description",
        type: "text",
        placeholder: "Enter details...",
        required: false,
      },
    ];
  }

  const sectionTitle = header
    ? header.sectionTitle || header.label || "Repeatable Section"
    : "General Information";
  const repeaterFieldId = generateId();
  const anyRequired = convertible.some((c) => c.required);

  const repeaterUsedKeys = buildUsedFieldKeySet(fields, options?.globalKeyToFieldId);
  const repeaterLabel = options?.repeaterLabel?.trim() || sectionTitle;
  const repeaterFieldKey = deriveUniqueFieldKey(
    repeaterLabel,
    header?.sectionKey || sectionTitle,
    repeaterUsedKeys
  );

  const repeaterField: FormField = {
    id: repeaterFieldId,
    fieldKey: repeaterFieldKey,
    type: "repeater",
    label: repeaterLabel,
    required: anyRequired,
    cols: 2,
    repeaterColumns: columns,
    minRows: 1,
    maxRows: 20,
    addButtonLabel: options?.addButtonLabel?.trim() || deriveAddButtonLabel(sectionTitle),
    accessPolicy: header?.accessPolicy ? { ...header.accessPolicy } : undefined,
  };

  if (bounds.isDefaultSection) {
    const newHeader: FormField = {
      id: generateId(),
      type: "section-header",
      label: sectionTitle,
      sectionTitle,
      required: false,
      cols: 2,
    };
    const nextFields: FormField[] = [
      newHeader,
      repeaterField,
      ...preservedNestedRepeaters,
      ...fields.slice(bounds.end).filter((f) => !extraAbsorbedIds.has(f.id)),
    ];
    return {
      fields: nextFields,
      repeaterFieldId,
      columnsCreated: columns.length,
      usedStarterColumn,
    };
  }

  const nextFields: FormField[] = [
    ...fields.slice(0, bounds.start + 1).filter((f) => !extraAbsorbedIds.has(f.id)),
    repeaterField,
    ...preservedNestedRepeaters,
    ...fields.slice(bounds.end).filter((f) => !extraAbsorbedIds.has(f.id)),
  ];

  return {
    fields: nextFields,
    repeaterFieldId,
    columnsCreated: columns.length,
    usedStarterColumn,
  };
}

export function enableRepeatableFormSection(
  fields: FormField[],
  sectionHeaderId: string,
  config?: {
    addButtonLabel?: string;
    minInstances?: number;
    maxInstances?: number;
  }
): { fields: FormField[]; headerId: string } | null {
  const minInstances = Math.max(1, Math.floor(config?.minInstances ?? 1));
  const maxInstances = Math.max(minInstances, Math.floor(config?.maxInstances ?? 20));

  if (sectionHeaderId === "default-section") {
    const title = "General Information";
    const addButtonLabel = config?.addButtonLabel?.trim() || `Add New ${title}`;
    const newHeader: FormField = {
      id: generateId(),
      type: "section-header",
      label: title,
      sectionTitle: title,
      required: false,
      cols: 2,
      repeatConfig: {
        enabled: true,
        minInstances,
        maxInstances,
        addButtonLabel,
      },
    };
    return { fields: [newHeader, ...fields], headerId: newHeader.id };
  }

  const headerIdx = fields.findIndex((f) => f.id === sectionHeaderId && f.type === "section-header");
  if (headerIdx < 0) return null;
  const header = fields[headerIdx];
  if (!header) return null;

  const title = header.sectionTitle || header.label || "Section";
  const addButtonLabel = config?.addButtonLabel?.trim() || `Add New ${title}`;

  const updatedHeader: FormField = {
    ...header,
    repeatConfig: {
      enabled: true,
      minInstances,
      maxInstances,
      addButtonLabel,
    },
  };

  return {
    fields: fields.map((f, idx) => (idx === headerIdx ? updatedHeader : f)),
    headerId: updatedHeader.id,
  };
}

/**
 * Creates a true Repeatable Form Section: a `section-header` with `repeatConfig.enabled = true`
 * followed by normal editable starter form fields so admins can add ANY field types (text,
 * dropdown, radio, checkbox, date, file, etc.) and clients can fill out multiple full section
 * cards with distinct values!
 */
export function createRepeatableSectionBlock(options?: {
  title?: string;
  selectedVariant?: string;
}): { headerField: FormField; starterFields: FormField[] } {
  const title = options?.title?.trim() || "Repeatable Section";
  const variantScope =
    options?.selectedVariant && options.selectedVariant !== "ALL"
      ? {
          condition: { variants: [options.selectedVariant] },
          visibilityCondition: JSON.stringify({ variants: [options.selectedVariant] }),
        }
      : {};

  const headerField: FormField = {
    id: generateId(),
    type: "section-header",
    label: title,
    sectionTitle: title,
    required: false,
    cols: 2,
    repeatConfig: {
      enabled: true,
      minInstances: 1,
      maxInstances: 20,
      addButtonLabel: `Add New ${title}`,
    },
    ...variantScope,
  };

  const fieldPrefix =
    title.replace(/Repeatable|Section|Details|Information/gi, "").trim() || "Entry";

  const starterFields: FormField[] = [
    {
      id: generateId(),
      fieldKey: normalizeFieldKey(`${fieldPrefix} Name`),
      type: "text",
      label: `${fieldPrefix} Name`,
      placeholder: `Enter ${fieldPrefix.toLowerCase()} name...`,
      required: true,
      cols: 1,
      ...variantScope,
    },
    {
      id: generateId(),
      fieldKey: normalizeFieldKey(`${fieldPrefix} Details Specification`),
      type: "text",
      label: "Details / Specification",
      placeholder: "Enter details...",
      required: false,
      cols: 1,
      ...variantScope,
    },
  ];

  return { headerField, starterFields };
}

/**
 * Reverse operation: unpacks a Repeater field's columns back into individual normal fields
 * inside its parent section, preserving labels, types, placeholders, options, required, and accessPolicy.
 */
export function unpackRepeaterToSectionFields(
  fields: FormField[],
  repeaterFieldId: string,
  globalKeyToFieldId?: ReadonlyMap<string, string>
): UnpackRepeaterResult | null {
  const idx = fields.findIndex((f) => f.id === repeaterFieldId && f.type === "repeater");
  if (idx < 0) return null;

  const repeater = fields[idx];
  if (!repeater) return null;

  const cols = repeater.repeaterColumns ?? [];
  if (cols.length === 0) return null;

  // Reserve all form keys + global DB keys + original repeater key so newly minted fields never collide on save
  const usedFieldKeys = buildUsedFieldKeySet(fields, globalKeyToFieldId);
  if (typeof repeater.originalFieldKey === "string" && repeater.originalFieldKey.trim().length > 0) {
    usedFieldKeys.add(repeater.originalFieldKey.trim().toLowerCase());
  }
  const secKey = findSectionKeyForField(fields, repeaterFieldId);
  const keyToNewFieldKey = new Map<string, string>();
  const newIds: string[] = [];
  const newFieldKeys: string[] = [];

  for (const col of cols) {
    const newId = generateId();
    const newFieldKey = deriveUniqueFieldKey(col.sourceFieldKey || col.label || col.key, secKey, usedFieldKeys);
    newIds.push(newId);
    newFieldKeys.push(newFieldKey);
    keyToNewFieldKey.set(col.key, newFieldKey);
  }

  const expandedFields: FormField[] = cols.map((col, colIdx) => {
    const fieldType = mapRepeaterColumnTypeToFieldType(col.type);
    const needsOptions = CHOICE_TYPES.includes(fieldType);
    const baseCond: FieldCondition | undefined = repeater.condition
      ? { ...repeater.condition }
      : repeater.visibilityCondition
      ? parseFieldCondition(repeater.visibilityCondition)
      : undefined;

    let nextCondition: FieldCondition | undefined = baseCond;
    if (col.condition && col.condition.columnKey) {
      const parentNewKey = keyToNewFieldKey.get(col.condition.columnKey);
      if (parentNewKey) {
        const existingDeps = baseCond?.fieldDependencies ?? [];
        nextCondition = {
          ...(baseCond ?? {}),
          fieldDependencies: [
            ...existingDeps,
            {
              fieldKey: parentNewKey,
              operator: col.condition.operator,
              value: col.condition.value,
            },
          ],
        };
      }
    }

    return {
      id: newIds[colIdx] ?? generateId(),
      fieldKey: newFieldKeys[colIdx] ?? normalizeFieldKey(col.label || col.key),
      type: fieldType,
      label: col.label || col.key,
      placeholder: col.placeholder,
      defaultValue: col.defaultValue,
      required: Boolean(col.required),
      cols: fieldType === "textarea" ? 2 : 1,
      options: needsOptions ? cloneOptions(col.options) ?? buildDefaultOptions() : undefined,
      accessPolicy: col.accessPolicy
        ? { ...col.accessPolicy }
        : repeater.accessPolicy
        ? { ...repeater.accessPolicy }
        : undefined,
      condition: nextCondition,
      visibilityCondition: nextCondition ? JSON.stringify(nextCondition) : repeater.visibilityCondition,
    };
  });

  const nextFields = [
    ...fields.slice(0, idx),
    ...expandedFields,
    ...fields.slice(idx + 1),
  ];

  return {
    fields: nextFields,
    firstFieldId: expandedFields[0]?.id ?? null,
    fieldsCreated: expandedFields.length,
  };
}
