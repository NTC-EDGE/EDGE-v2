import { FieldCondition, FieldDependencyRule, FieldType, FormField } from "../types";
import { createDefaultField, generateId } from "./fieldDefaults";
import { buildUsedFieldKeySet, deriveUniqueFieldKey, findSectionKeyForField } from "./fieldKeyUtils";
import { parseFieldCondition } from "./fieldParsers";
import { detectCircularDependency } from "./conditionGraph";
import { deleteFieldWithSection } from "./variantConditionUtils";

export interface OptionBranchSectionItem {
  header: FormField;
  childFields: FormField[];
}

export interface OptionBranchItems {
  fields: FormField[];
  sections: OptionBranchSectionItem[];
}

function getEffectiveCondition(field: FormField): FieldCondition | undefined {
  if (field.condition && typeof field.condition === "object") {
    return field.condition;
  }
  if (field.visibilityCondition) {
    return parseFieldCondition(field.visibilityCondition);
  }
  return undefined;
}

function normOptionToken(val: string | undefined): string {
  return (val ?? "").trim().toLowerCase();
}

function getParentRefKey(fields: readonly FormField[], parentFieldId: string): string {
  const parent = fields.find((f) => f.id === parentFieldId);
  if (parent && typeof parent.fieldKey === "string" && parent.fieldKey.trim().length > 0) {
    return parent.fieldKey.trim();
  }
  return parentFieldId;
}

function depMatchesParent(
  dep: FieldDependencyRule,
  parentFieldId: string,
  parentFieldKey?: string
): boolean {
  const depRef = (dep.fieldKey || dep.fieldId || "").trim().toLowerCase();
  if (depRef.length === 0) return false;
  if (depRef === parentFieldId.trim().toLowerCase()) return true;
  if (parentFieldKey && depRef === parentFieldKey.trim().toLowerCase()) return true;
  if (dep.fieldId && dep.fieldId.trim().toLowerCase() === parentFieldId.trim().toLowerCase()) return true;
  return false;
}

function matchesParentOptionDependency(
  field: FormField,
  parentFieldId: string,
  optionValue: string,
  parentFieldKey?: string
): boolean {
  const cond = getEffectiveCondition(field);
  if (!cond?.fieldDependencies || cond.fieldDependencies.length === 0) return false;
  const targetVal = normOptionToken(optionValue);
  if (!targetVal) return false;

  return cond.fieldDependencies.some(
    (dep) =>
      depMatchesParent(dep, parentFieldId, parentFieldKey) &&
      dep.operator === "equals" &&
      normOptionToken(dep.value) === targetVal
  );
}

function getSectionBlockEnd(fields: FormField[], sectionHeaderIndex: number): number {
  let end = sectionHeaderIndex + 1;
  while (end < fields.length && fields[end]?.type !== "section-header") {
    end++;
  }
  return end;
}

function findEnclosingSectionEnd(fields: FormField[], fieldIndex: number): number {
  let end = fieldIndex + 1;
  while (end < fields.length && fields[end]?.type !== "section-header") {
    end++;
  }
  return end;
}

/**
 * Returns all conditional fields and conditional sections triggered when
 * `parentFieldId` equals `optionValue`.
 */
export function getOptionBranchItems(
  fields: FormField[],
  parentFieldId: string,
  optionValue: string
): OptionBranchItems {
  const matchedFields: FormField[] = [];
  const matchedSections: OptionBranchSectionItem[] = [];
  const sectionChildIds = new Set<string>();
  const parentFieldKey = fields.find((f) => f.id === parentFieldId)?.fieldKey;

  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (!f || f.id === parentFieldId) continue;

    if (f.type === "section-header") {
      if (matchesParentOptionDependency(f, parentFieldId, optionValue, parentFieldKey)) {
        const end = getSectionBlockEnd(fields, i);
        const children = fields.slice(i + 1, end);
        for (const c of children) {
          sectionChildIds.add(c.id);
        }
        matchedSections.push({
          header: f,
          childFields: children,
        });
      }
    }
  }

  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (!f || f.id === parentFieldId || f.type === "section-header" || f.type === "divider") {
      continue;
    }
    if (sectionChildIds.has(f.id)) continue;
    if (matchesParentOptionDependency(f, parentFieldId, optionValue, parentFieldKey)) {
      matchedFields.push(f);
    }
  }

  return { fields: matchedFields, sections: matchedSections };
}

/**
 * Returns a quick summary count of all branches configured across a choice field's options.
 */
export function getOptionBranchSummary(
  fields: FormField[],
  parentField: FormField
): Array<{ optionLabel: string; optionValue: string; fieldCount: number; sectionCount: number }> {
  const options = parentField.options ?? [];
  const summaries: Array<{
    optionLabel: string;
    optionValue: string;
    fieldCount: number;
    sectionCount: number;
  }> = [];

  for (const opt of options) {
    const optVal = opt.value || opt.label;
    if (!optVal.trim()) continue;
    const branch = getOptionBranchItems(fields, parentField.id, optVal);
    if (branch.fields.length > 0 || branch.sections.length > 0) {
      summaries.push({
        optionLabel: opt.label || optVal,
        optionValue: optVal,
        fieldCount: branch.fields.length,
        sectionCount: branch.sections.length,
      });
    }
  }
  return summaries;
}

/**
 * Adds a new field of `fieldType` conditioned on `(parentFieldId === optionValue)`
 * and inserts it immediately after existing branch fields for that option (or right after `parentFieldId`).
 */
export function addFieldForOption(
  fields: FormField[],
  parentFieldId: string,
  optionValue: string,
  fieldType: FieldType,
  selectedVariant?: string,
  globalKeyToFieldId?: ReadonlyMap<string, string>
): { fields: FormField[]; newFieldId: string } {
  const parentIdx = fields.findIndex((f) => f.id === parentFieldId);
  const parentRefKey = getParentRefKey(fields, parentFieldId);
  const parentFieldKey = fields[parentIdx]?.fieldKey;
  const newField = createDefaultField(fieldType);
  const usedKeys = buildUsedFieldKeySet(fields, globalKeyToFieldId);
  const sectionKey = findSectionKeyForField(fields, parentFieldId);
  const uniqueFieldKey =
    fieldType === "section-header"
      ? undefined
      : deriveUniqueFieldKey(newField.fieldKey || newField.label, sectionKey, usedKeys);
  const isVariantScoped = Boolean(selectedVariant && selectedVariant !== "ALL");

  const condition: FieldCondition = {
    ...(isVariantScoped && selectedVariant ? { variants: [selectedVariant] } : {}),
    fieldDependencies: [
      {
        fieldKey: parentRefKey,
        operator: "equals",
        value: optionValue,
      },
    ],
  };

  const stampedField: FormField = {
    ...newField,
    fieldKey: uniqueFieldKey,
    condition,
    visibilityCondition: JSON.stringify(condition),
  };

  const nextFields = [...fields];
  if (parentIdx < 0) {
    nextFields.push(stampedField);
    return { fields: nextFields, newFieldId: stampedField.id };
  }

  const enclosingEnd = findEnclosingSectionEnd(fields, parentIdx);
  let insertIdx = parentIdx + 1;

  // Group after existing branch fields for this option inside the same enclosing section
  for (let i = parentIdx + 1; i < enclosingEnd; i++) {
    const candidate = fields[i];
    if (candidate && matchesParentOptionDependency(candidate, parentFieldId, optionValue, parentFieldKey)) {
      insertIdx = i + 1;
    }
  }

  nextFields.splice(insertIdx, 0, stampedField);
  return { fields: nextFields, newFieldId: stampedField.id };
}

/**
 * Adds a new conditional Section (`section-header` + optional starter field) triggered by
 * `(parentFieldKey === optionValue)` placed cleanly AFTER the dropdown's enclosing section
 * so sibling fields in the dropdown's section are never split or stolen!
 */
export function addSectionForOption(
  fields: FormField[],
  parentFieldId: string,
  optionValue: string,
  sectionTitle: string,
  options?: {
    starterFieldType?: FieldType;
    selectedVariant?: string;
    globalKeyToFieldId?: ReadonlyMap<string, string>;
  }
): { fields: FormField[]; sectionHeaderId: string; starterFieldId?: string } {
  const parentIdx = fields.findIndex((f) => f.id === parentFieldId);
  const parentRefKey = getParentRefKey(fields, parentFieldId);
  const parentFieldKey = fields[parentIdx]?.fieldKey;
  const cleanTitle = sectionTitle.trim() || `${optionValue} Details`;
  const sectionKey =
    cleanTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || `branch_${generateId().slice(0, 6)}`;

  const isVariantScoped = Boolean(options?.selectedVariant && options.selectedVariant !== "ALL");
  const condition: FieldCondition = {
    ...(isVariantScoped && options?.selectedVariant ? { variants: [options.selectedVariant] } : {}),
    fieldDependencies: [
      {
        fieldKey: parentRefKey,
        operator: "equals",
        value: optionValue,
      },
    ],
  };

  const headerId = `sec-${generateId()}`;
  const sectionHeader: FormField = {
    id: headerId,
    type: "section-header",
    label: cleanTitle,
    sectionTitle: cleanTitle,
    sectionKey,
    required: false,
    cols: 2,
    condition,
    visibilityCondition: JSON.stringify(condition),
  };

  const blockToInsert: FormField[] = [sectionHeader];
  let starterFieldId: string | undefined;

  if (options?.starterFieldType && options.starterFieldType !== "section-header") {
    const starter = createDefaultField(options.starterFieldType);
    const usedKeys = buildUsedFieldKeySet(fields, options.globalKeyToFieldId);
    starter.fieldKey = deriveUniqueFieldKey(starter.fieldKey || starter.label, sectionKey, usedKeys);
    starterFieldId = starter.id;
    blockToInsert.push(starter);
  }

  const nextFields = [...fields];
  if (parentIdx < 0) {
    nextFields.push(...blockToInsert);
    return { fields: nextFields, sectionHeaderId: headerId, starterFieldId };
  }

  // Start immediately after the dropdown's enclosing section, then step past any existing
  // branch sections linked to the same dropdown so branches stay neatly grouped!
  let insertIdx = findEnclosingSectionEnd(fields, parentIdx);
  while (insertIdx < fields.length && fields[insertIdx]?.type === "section-header") {
    const secHeader = fields[insertIdx];
    const cond = secHeader ? getEffectiveCondition(secHeader) : undefined;
    const belongsToSameDropdown = Boolean(
      cond?.fieldDependencies?.some((d) => depMatchesParent(d, parentFieldId, parentFieldKey))
    );
    if (!belongsToSameDropdown) break;
    insertIdx = getSectionBlockEnd(fields, insertIdx);
  }

  nextFields.splice(insertIdx, 0, ...blockToInsert);
  return { fields: nextFields, sectionHeaderId: headerId, starterFieldId };
}

/**
 * Inserts a new normal field at the end of a specific branch section.
 */
export function addFieldInsideBranchSection(
  fields: FormField[],
  sectionHeaderId: string,
  fieldType: FieldType,
  globalKeyToFieldId?: ReadonlyMap<string, string>
): { fields: FormField[]; newFieldId: string } | null {
  const headerIdx = fields.findIndex((f) => f.id === sectionHeaderId && f.type === "section-header");
  if (headerIdx < 0) return null;

  const insertIdx = getSectionBlockEnd(fields, headerIdx);
  const newField = createDefaultField(fieldType);
  if (fieldType !== "section-header") {
    const usedKeys = buildUsedFieldKeySet(fields, globalKeyToFieldId);
    const secKey = fields[headerIdx]?.sectionKey || fields[headerIdx]?.sectionTitle || fields[headerIdx]?.label;
    newField.fieldKey = deriveUniqueFieldKey(newField.fieldKey || newField.label, secKey, usedKeys);
  }
  const nextFields = [...fields];
  nextFields.splice(insertIdx, 0, newField);
  return { fields: nextFields, newFieldId: newField.id };
}

function isMasterPoolOnlyVariants(variants: string[] | undefined): boolean {
  if (!Array.isArray(variants) || variants.length === 0) return false;
  return variants.every((v) => v.trim().toUpperCase() === "__NONE__");
}

function stripMasterPoolFromCondition(
  cond: FieldCondition | undefined,
  fallbackVariants?: string[]
): FieldCondition | undefined {
  if (!cond) return undefined;
  const rawVariants = cond.variants;
  if (!Array.isArray(rawVariants) || rawVariants.length === 0) return cond;

  const cleanedVariants = rawVariants.filter((v) => v.trim().toUpperCase() !== "__NONE__");
  if (cleanedVariants.length === rawVariants.length) return cond;

  const nextVariants =
    cleanedVariants.length > 0
      ? cleanedVariants
      : fallbackVariants && fallbackVariants.length > 0
      ? fallbackVariants
      : undefined;

  const nextCond: FieldCondition = {
    ...cond,
    variants: nextVariants,
  };
  if (!nextCond.variants || nextCond.variants.length === 0) {
    delete nextCond.variants;
  }

  const hasAny = Boolean(
    (nextCond.services && nextCond.services.length > 0) ||
      (nextCond.variants && nextCond.variants.length > 0) ||
      (nextCond.excludedVariants && nextCond.excludedVariants.length > 0) ||
      (nextCond.applicationTypes && nextCond.applicationTypes.length > 0) ||
      (nextCond.elements && nextCond.elements.length > 0) ||
      (nextCond.applicantTypes && nextCond.applicantTypes.length > 0) ||
      (nextCond.fieldDependencies && nextCond.fieldDependencies.length > 0) ||
      (nextCond.behaviorRules && nextCond.behaviorRules.length > 0)
  );
  return hasAny ? nextCond : undefined;
}

/**
 * Links an already-existing field or section header to `(parentFieldKey === optionValue)`.
 * Automatically removes Master-Pool-only `variants: ["__NONE__"]` markers from the linked
 * field/section (and its direct child fields when linking a section) so the branch renders
 * cleanly on Service Variants. Rejects circular dependencies safely.
 */
export function linkExistingItemToOption(
  fields: FormField[],
  parentFieldId: string,
  optionValue: string,
  targetId: string
): { fields: FormField[]; error?: string } {
  if (targetId === parentFieldId) {
    return { fields, error: "A field cannot depend on itself." };
  }
  const targetIdx = fields.findIndex((f) => f.id === targetId);
  const target = targetIdx >= 0 ? fields[targetIdx] : undefined;
  if (!target) return { fields };

  const parentField = fields.find((f) => f.id === parentFieldId);
  const parentRefKey = getParentRefKey(fields, parentFieldId);
  const parentFieldKey = parentField?.fieldKey;
  const parentCond = parentField ? getEffectiveCondition(parentField) : undefined;
  const parentStaticVariants =
    parentCond?.variants && !isMasterPoolOnlyVariants(parentCond.variants)
      ? parentCond.variants.filter((v) => v.trim().toUpperCase() !== "__NONE__")
      : undefined;

  const rawExistingCond = getEffectiveCondition(target);
  const existingCond = stripMasterPoolFromCondition(rawExistingCond, parentStaticVariants) ?? {};
  const existingDeps = existingCond.fieldDependencies ?? [];
  const alreadyLinked = existingDeps.some(
    (d) =>
      depMatchesParent(d, parentFieldId, parentFieldKey) &&
      d.operator === "equals" &&
      normOptionToken(d.value) === normOptionToken(optionValue)
  );
  if (alreadyLinked && !isMasterPoolOnlyVariants(rawExistingCond?.variants)) return { fields };

  const hasSameParentEquals = existingDeps.some(
    (d) => depMatchesParent(d, parentFieldId, parentFieldKey) && d.operator === "equals"
  );

  const newDep: FieldDependencyRule = {
    fieldKey: parentRefKey,
    operator: "equals",
    value: optionValue,
  };
  const nextDeps: FieldDependencyRule[] = alreadyLinked ? existingDeps : [...existingDeps, newDep];

  const nextCondition: FieldCondition = {
    ...existingCond,
    ...(hasSameParentEquals && !alreadyLinked ? { combinator: "OR" } : {}),
    fieldDependencies: nextDeps,
  };

  const cycleCheck = detectCircularDependency(fields, targetId, nextCondition);
  if (cycleCheck.hasCycle) {
    return {
      fields,
      error: `Circular dependency blocked: ${cycleCheck.cyclePath.join(" → ")}`,
    };
  }

  // If linking a section-header from the Master Pool, also release any direct child fields
  // inside that section block from `variants: ["__NONE__"]` so the section isn't dropped empty.
  const childIdsToRelease = new Set<string>();
  if (target.type === "section-header") {
    const endIdx = getSectionBlockEnd(fields, targetIdx);
    for (let i = targetIdx + 1; i < endIdx; i++) {
      const child = fields[i];
      if (!child || child.type === "divider") continue;
      const childCond = getEffectiveCondition(child);
      if (isMasterPoolOnlyVariants(childCond?.variants)) {
        childIdsToRelease.add(child.id);
      }
    }
  }

  const nextFields = fields.map((f) => {
    if (f.id === targetId) {
      return {
        ...f,
        condition: nextCondition,
        visibilityCondition: JSON.stringify(nextCondition),
      };
    }
    if (childIdsToRelease.has(f.id)) {
      const cleanedChildCond = stripMasterPoolFromCondition(getEffectiveCondition(f), parentStaticVariants);
      return {
        ...f,
        condition: cleanedChildCond,
        visibilityCondition: cleanedChildCond ? JSON.stringify(cleanedChildCond) : undefined,
      };
    }
    return f;
  });
  return { fields: nextFields };
}

/**
 * Removes the `(parentFieldId === optionValue)` rule from `targetId` while keeping any other
 * variant/service/field rules intact.
 */
export function unlinkItemFromOption(
  fields: FormField[],
  parentFieldId: string,
  optionValue: string,
  targetId: string
): FormField[] {
  const targetVal = normOptionToken(optionValue);
  const parentFieldKey = fields.find((f) => f.id === parentFieldId)?.fieldKey;
  return fields.map((f) => {
    if (f.id !== targetId) return f;
    const cond = getEffectiveCondition(f);
    if (!cond?.fieldDependencies) return f;

    const remainingDeps = cond.fieldDependencies.filter(
      (d) =>
        !(
          depMatchesParent(d, parentFieldId, parentFieldKey) &&
          d.operator === "equals" &&
          normOptionToken(d.value) === targetVal
        )
    );

    const nextCond: FieldCondition = {
      ...cond,
      fieldDependencies: remainingDeps.length > 0 ? remainingDeps : undefined,
      combinator: remainingDeps.length > 1 ? cond.combinator : undefined,
    };

    const hasAnyRemaining = Boolean(
      (nextCond.services && nextCond.services.length > 0) ||
        (nextCond.variants && nextCond.variants.length > 0) ||
        (nextCond.excludedVariants && nextCond.excludedVariants.length > 0) ||
        (nextCond.applicationTypes && nextCond.applicationTypes.length > 0) ||
        (nextCond.elements && nextCond.elements.length > 0) ||
        (nextCond.applicantTypes && nextCond.applicantTypes.length > 0) ||
        (nextCond.fieldDependencies && nextCond.fieldDependencies.length > 0) ||
        (nextCond.behaviorRules && nextCond.behaviorRules.length > 0)
    );

    return {
      ...f,
      condition: hasAnyRemaining ? nextCond : undefined,
      visibilityCondition: hasAnyRemaining ? JSON.stringify(nextCond) : undefined,
    };
  });
}

/**
 * Cascades an option rename across all fields, sections, and behaviorRules referencing
 * `(parentFieldId, oldValue)` so conditional branches never break when an option is edited!
 */
export function cascadeRenameOptionDependencies(
  fields: FormField[],
  parentFieldId: string,
  oldValue: string,
  newValue: string
): FormField[] {
  const normOld = normOptionToken(oldValue);
  if (!normOld || normOld === normOptionToken(newValue)) return fields;
  const parentFieldKey = fields.find((f) => f.id === parentFieldId)?.fieldKey;

  return fields.map((f) => {
    if (f.id === parentFieldId) return f;
    const cond = getEffectiveCondition(f);
    if (!cond) return f;

    let mutated = false;
    const updatedDeps = cond.fieldDependencies?.map((dep) => {
      if (depMatchesParent(dep, parentFieldId, parentFieldKey) && normOptionToken(dep.value) === normOld) {
        mutated = true;
        return { ...dep, value: newValue };
      }
      return dep;
    });

    const updatedBehaviorRules = cond.behaviorRules?.map((rule) => {
      if (!rule.fieldDependencies) return rule;
      let ruleMutated = false;
      const nextRuleDeps = rule.fieldDependencies.map((dep) => {
        if (depMatchesParent(dep, parentFieldId, parentFieldKey) && normOptionToken(dep.value) === normOld) {
          ruleMutated = true;
          mutated = true;
          return { ...dep, value: newValue };
        }
        return dep;
      });
      return ruleMutated ? { ...rule, fieldDependencies: nextRuleDeps } : rule;
    });

    if (!mutated) return f;

    const nextCond: FieldCondition = {
      ...cond,
      fieldDependencies: updatedDeps,
      behaviorRules: updatedBehaviorRules,
    };

    return {
      ...f,
      condition: nextCond,
      visibilityCondition: JSON.stringify(nextCond),
    };
  });
}

/**
 * Handles deleting an option from `parentFieldId` safely:
 * - `"unlink"`: keeps linked fields/sections and removes the dependency on the deleted option.
 * - `"delete_branches"`: removes all fields & sections linked to that option (including branch section children).
 */
export function handleOptionDeletionCascade(
  fields: FormField[],
  parentFieldId: string,
  optionId: string,
  optionValue: string,
  mode: "unlink" | "delete_branches"
): FormField[] {
  let nextFields = fields.map((f) =>
    f.id === parentFieldId
      ? { ...f, options: (f.options ?? []).filter((o) => o.id !== optionId) }
      : f
  );

  const branch = getOptionBranchItems(nextFields, parentFieldId, optionValue);
  const linkedIds = [
    ...branch.sections.map((s) => s.header.id),
    ...branch.fields.map((f) => f.id),
  ];

  if (mode === "unlink") {
    for (const id of linkedIds) {
      nextFields = unlinkItemFromOption(nextFields, parentFieldId, optionValue, id);
    }
    return nextFields;
  }

  // Delete branch sections (with their children) and branch fields
  for (const sec of branch.sections) {
    nextFields = deleteFieldWithSection(nextFields, sec.header.id);
  }
  for (const bf of branch.fields) {
    nextFields = nextFields.filter((f) => f.id !== bf.id);
  }
  return nextFields;
}

/**
 * Finds the parent choice field and option value if `field` (or its enclosing conditional section)
 * has a direct `equals` dependency on a select / radio / checkbox field (used for the quick
 * "Back to Dropdown / Radio / Checkbox" breadcrumb).
 */
export function findParentChoiceBranch(
  fields: FormField[],
  field: FormField
): { parentField: FormField; optionValue: string } | null {
  const findDirectParent = (candidate: FormField): { parentField: FormField; optionValue: string } | null => {
    const cond = getEffectiveCondition(candidate);
    const deps = cond?.fieldDependencies ?? [];
    for (const dep of deps) {
      if (dep.operator !== "equals" || !dep.value) continue;
      const parent = fields.find(
        (f) =>
          depMatchesParent(dep, f.id, f.fieldKey) &&
          (f.type === "select" || f.type === "radio" || f.type === "checkbox")
      );
      if (parent) {
        return { parentField: parent, optionValue: dep.value };
      }
    }
    return null;
  };

  const direct = findDirectParent(field);
  if (direct) return direct;

  // If `field` is a child inside a conditional branch section, walk up to its section header!
  if (field.type !== "section-header") {
    const idx = fields.findIndex((f) => f.id === field.id);
    if (idx > 0) {
      for (let i = idx - 1; i >= 0; i--) {
        const prev = fields[i];
        if (prev?.type === "section-header") {
          return findDirectParent(prev);
        }
      }
    }
  }

  return null;
}
