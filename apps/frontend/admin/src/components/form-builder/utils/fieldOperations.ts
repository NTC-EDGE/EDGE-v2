import { FieldCondition, FieldDependencyRule, FormField } from "../types";
import { generateId } from "./fieldDefaults";
import { buildUsedFieldKeySet, deriveUniqueFieldKey, findSectionKeyForField, normalizeFieldKey } from "./fieldKeyUtils";
import { parseFieldCondition } from "./fieldParsers";
import { isFieldApplicableForVariant, deleteFieldWithSection } from "./variantConditionUtils";
export { deleteFieldWithSection };

function remapDepArray(
  deps: FieldDependencyRule[] | undefined,
  refMap: ReadonlyMap<string, string>
): { next: FieldDependencyRule[] | undefined; changed: boolean } {
  if (!deps || deps.length === 0) return { next: deps, changed: false };
  let changed = false;
  const next = deps.map((dep) => {
    const token = (dep.fieldKey || dep.fieldId || "").trim();
    const mapped =
      refMap.get(token) ??
      refMap.get(token.toLowerCase()) ??
      (dep.fieldId ? refMap.get(dep.fieldId) ?? refMap.get(dep.fieldId.toLowerCase()) : undefined);
    if (mapped && (mapped !== dep.fieldKey || dep.fieldId !== undefined)) {
      changed = true;
      return {
        fieldKey: mapped,
        operator: dep.operator,
        ...(dep.value !== undefined ? { value: dep.value } : {}),
      };
    }
    return dep;
  });
  return { next, changed };
}

export function remapFieldDependenciesWithIdMap(
  field: FormField,
  idMap: Map<string, string>
): FormField {
  const existingCond =
    field.condition ??
    (field.visibilityCondition && field.visibilityCondition.trim().startsWith("{")
      ? parseFieldCondition(field.visibilityCondition)
      : undefined);

  if (!existingCond) {
    return field;
  }

  let didRemap = false;
  const mainDeps = remapDepArray(existingCond.fieldDependencies, idMap);
  if (mainDeps.changed) didRemap = true;

  let nextBehaviorRules = existingCond.behaviorRules;
  if (Array.isArray(existingCond.behaviorRules) && existingCond.behaviorRules.length > 0) {
    nextBehaviorRules = existingCond.behaviorRules.map((rule) => {
      const rDeps = remapDepArray(rule.fieldDependencies, idMap);
      if (rDeps.changed) {
        didRemap = true;
        return { ...rule, fieldDependencies: rDeps.next };
      }
      return rule;
    });
  }

  if (!didRemap) return field;

  const updatedCondition: FieldCondition = {
    ...existingCond,
    fieldDependencies: mainDeps.next,
    behaviorRules: nextBehaviorRules,
  };

  return {
    ...field,
    condition: updatedCondition,
    visibilityCondition: JSON.stringify(updatedCondition),
  };
}

export function cloneFormFieldsWithFreshIds(
  fields: FormField[],
  globalKeyToFieldId?: ReadonlyMap<string, string>
): FormField[] {
  const refMap = new Map<string, string>();
  const idMap = new Map<string, string>();
  const usedKeys = buildUsedFieldKeySet([], globalKeyToFieldId);
  let curSectionKey: string | undefined;

  const mintedKeys = new Map<string, string>();
  for (const f of fields) {
    const freshId = generateId();
    idMap.set(f.id, freshId);
    if (f.type === "section-header") {
      curSectionKey = f.sectionKey || f.sectionTitle || f.label;
      continue;
    }
    const freshKey = deriveUniqueFieldKey(f.fieldKey || f.label, curSectionKey, usedKeys);
    mintedKeys.set(f.id, freshKey);
    refMap.set(f.id, freshKey);
    refMap.set(f.id.toLowerCase(), freshKey);
    if (f.fieldKey) {
      refMap.set(f.fieldKey, freshKey);
      refMap.set(f.fieldKey.toLowerCase(), freshKey);
    }
  }
  return fields.map((f) => {
    const freshId = idMap.get(f.id) ?? generateId();
    const freshKey = f.type === "section-header" ? f.fieldKey : mintedKeys.get(f.id);
    return remapFieldDependenciesWithIdMap(
      { ...f, id: freshId, fieldKey: freshKey, originalFieldKey: undefined, isPersisted: false, isFieldKeyManual: false },
      refMap
    );
  });
}

export function reorderFieldsWithSections(
  fields: FormField[],
  fromIndex: number,
  toIndex: number
): FormField[] {
  if (fromIndex < 0 || fromIndex >= fields.length || toIndex < 0 || toIndex > fields.length) {
    return fields;
  }
  if (fromIndex === toIndex) return fields;

  const targetField = fields[fromIndex];
  const newFields = [...fields];

  if (targetField.type === "section-header") {
    const blockStart = fromIndex;
    let blockEnd = fromIndex + 1;
    while (blockEnd < fields.length && fields[blockEnd].type !== "section-header") {
      blockEnd++;
    }
    if (toIndex >= blockStart && toIndex <= blockEnd) return fields;

    const blockSize = blockEnd - blockStart;
    const sectionBlock = newFields.splice(blockStart, blockSize);
    let insertIndex = toIndex > blockStart ? toIndex - blockSize : toIndex;
    insertIndex = Math.max(0, Math.min(insertIndex, newFields.length));
    newFields.splice(insertIndex, 0, ...sectionBlock);
    return newFields;
  }

  const [removed] = newFields.splice(fromIndex, 1);
  if (!removed) return fields;
  const adjustedTo = toIndex > fromIndex ? toIndex - 1 : toIndex;
  const insertIndex = Math.max(0, Math.min(adjustedTo, newFields.length));
  newFields.splice(insertIndex, 0, removed);
  return newFields;
}

export function duplicateFieldWithSection(
  fields: FormField[],
  id: string,
  selectedVariant?: string,
  globalKeyToFieldId?: ReadonlyMap<string, string>
): FormField[] {
  const fromIndex = fields.findIndex((f) => f.id === id);
  if (fromIndex < 0) return fields;

  const targetField = fields[fromIndex];
  const newFields = [...fields];
  const isVariantScoped = Boolean(selectedVariant && selectedVariant !== "ALL");
  const usedKeys = buildUsedFieldKeySet(fields, globalKeyToFieldId);

  const applyVariantScope = (f: FormField): FormField => {
    if (!isVariantScoped || !selectedVariant) return f;
    const cond: FieldCondition = {
      ...f.condition,
      variants: [selectedVariant],
      applicationTypes: undefined,
    };
    return { ...f, condition: cond, visibilityCondition: JSON.stringify(cond) };
  };

  if (targetField.type === "section-header") {
    const blockStart = fromIndex;
    let blockEnd = fromIndex + 1;
    while (blockEnd < fields.length && fields[blockEnd].type !== "section-header") {
      blockEnd++;
    }

    const rawSlice = fields.slice(blockStart, blockEnd);
    const sliceToDuplicate =
      isVariantScoped && selectedVariant
        ? rawSlice.filter((f, idx) => idx === 0 || isFieldApplicableForVariant(f, selectedVariant))
        : rawSlice;

    const idMap = new Map<string, string>();
    const refMap = new Map<string, string>();
    const keyMap = new Map<string, string>();
    const copySectionKey = targetField.sectionKey
      ? `${normalizeFieldKey(targetField.sectionKey, "section")}_copy`
      : normalizeFieldKey(targetField.sectionTitle || targetField.label, "section");

    for (const f of sliceToDuplicate) {
      idMap.set(f.id, generateId());
      if (f.type !== "section-header") {
        const freshKey = deriveUniqueFieldKey(f.fieldKey || f.label, copySectionKey, usedKeys);
        keyMap.set(f.id, freshKey);
        refMap.set(f.id, freshKey);
        refMap.set(f.id.toLowerCase(), freshKey);
        if (f.fieldKey) {
          refMap.set(f.fieldKey, freshKey);
          refMap.set(f.fieldKey.toLowerCase(), freshKey);
        }
      }
    }

    const duplicatedBlock: FormField[] = sliceToDuplicate.map((field, idx) => {
      const freshId = idMap.get(field.id) ?? generateId();
      const base =
        idx === 0
          ? {
              ...field,
              id: freshId,
              originalFieldKey: undefined,
              isPersisted: false,
              sectionTitle: `${field.sectionTitle || field.label} (Copy)`,
              label: `${field.label} (Copy)`,
              sectionKey: field.sectionKey ? `${normalizeFieldKey(field.sectionKey, "section")}_copy` : undefined,
            }
          : {
              ...field,
              id: freshId,
              fieldKey: keyMap.get(field.id) ?? field.fieldKey,
              originalFieldKey: undefined,
              isPersisted: false,
              isFieldKeyManual: false,
            };
      return applyVariantScope(remapFieldDependenciesWithIdMap(base, refMap));
    });

    newFields.splice(blockEnd, 0, ...duplicatedBlock);
    return newFields;
  }

  const enclosingSectionKey = findSectionKeyForField(fields, targetField.id);
  const freshFieldKey = deriveUniqueFieldKey(
    targetField.fieldKey || targetField.label,
    enclosingSectionKey,
    usedKeys
  );
  const duplicate: FormField = applyVariantScope({
    ...targetField,
    id: generateId(),
    fieldKey: freshFieldKey,
    originalFieldKey: undefined,
    isPersisted: false,
    isFieldKeyManual: false,
    label: `${targetField.label} (Copy)`,
  });
  newFields.splice(fromIndex + 1, 0, duplicate);
  return newFields;
}
