import { FieldAccessPolicy, FieldCondition, FieldDependencyRule, FormField, LinkedServiceItem, SectionRepeatConfig } from "../types";
import { generateId, isRecord } from "./fieldDefaults";
import { deriveUniqueFieldKey, isValidFieldKey, normalizeFieldKey } from "./fieldKeyUtils";
import { parseFieldCondition } from "./fieldParsers";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extractStaticVariantConditionOnly(visJson: string | undefined): string | undefined {
  if (!visJson || !visJson.trim().startsWith("{")) return undefined;
  try {
    const parsed: unknown = JSON.parse(visJson.trim());
    if (!isRecord(parsed)) return undefined;
    const staticOnly: Record<string, unknown> = {};
    for (const key of ["services", "serviceCodes", "variants", "variantType", "excludedVariants", "applicationTypes", "variantDescription", "elements"]) {
      if (parsed[key] !== undefined) {
        staticOnly[key] = parsed[key];
      }
    }
    return Object.keys(staticOnly).length > 0 ? JSON.stringify(staticOnly) : undefined;
  } catch {
    return undefined;
  }
}

function remapConditionReferences(
  cond: FieldCondition | undefined,
  optionRenamesByFieldKey: ReadonlyMap<string, ReadonlyMap<string, string>>,
  refToFieldKey: ReadonlyMap<string, string>
): FieldCondition | undefined {
  if (!cond) return cond;

  let changed = false;
  const remapDepList = (deps: FieldDependencyRule[] | undefined): FieldDependencyRule[] | undefined =>
    deps?.map((dep) => {
      const rawToken = (dep.fieldKey || dep.fieldId || "").trim();
      const resolvedKey =
        refToFieldKey.get(rawToken.toLowerCase()) ??
        (dep.fieldId ? refToFieldKey.get(dep.fieldId.trim().toLowerCase()) : undefined) ??
        rawToken;

      let nextValue = dep.value;
      const renameMap =
        optionRenamesByFieldKey.get(resolvedKey.toLowerCase()) ??
        optionRenamesByFieldKey.get(rawToken.toLowerCase());
      if (renameMap && nextValue) {
        const mappedVal = renameMap.get(nextValue.trim().toLowerCase());
        if (mappedVal && mappedVal !== nextValue) {
          nextValue = mappedVal;
        }
      }

      if (resolvedKey !== dep.fieldKey || dep.fieldId !== undefined || nextValue !== dep.value) {
        changed = true;
      }

      return {
        fieldKey: resolvedKey,
        operator: dep.operator,
        ...(nextValue !== undefined ? { value: nextValue } : {}),
      };
    });

  const nextDeps = remapDepList(cond.fieldDependencies);
  const nextBehaviorRules = cond.behaviorRules?.map((rule) => {
    if (!rule.fieldDependencies) return rule;
    const updatedRuleDeps = remapDepList(rule.fieldDependencies);
    return updatedRuleDeps ? { ...rule, fieldDependencies: updatedRuleDeps } : rule;
  });

  if (!changed) return cond;
  return {
    ...cond,
    fieldDependencies: nextDeps,
    behaviorRules: nextBehaviorRules,
  };
}

export interface FormBackendMetadata {
  description?: string;
  linkedServices?: LinkedServiceItem[];
  linkedVariants?: string[];
}

function buildSectionMetadataJson(params: {
  visibilityCondition?: string;
  accessPolicy?: FieldAccessPolicy;
  sectionVariantTitles?: Record<string, string>;
  repeatConfig?: SectionRepeatConfig;
}): string | undefined {
  const payload: Record<string, unknown> = {};
  if (params.visibilityCondition && params.visibilityCondition.trim().length > 0) {
    payload["visibilityCondition"] = params.visibilityCondition.trim();
  }
  if (params.accessPolicy && params.accessPolicy.mode !== "client_editable") {
    payload["accessPolicy"] = params.accessPolicy;
  } else if (params.accessPolicy?.requiredForEvaluator || params.accessPolicy?.clientDisabledNotice) {
    payload["accessPolicy"] = params.accessPolicy;
  }
  if (params.sectionVariantTitles && Object.keys(params.sectionVariantTitles).length > 0) {
    payload["sectionVariantTitles"] = params.sectionVariantTitles;
  }
  if (params.repeatConfig?.enabled) {
    payload["repeatConfig"] = params.repeatConfig;
  }
  return Object.keys(payload).length > 0 ? JSON.stringify(payload) : undefined;
}

export function convertSchemaToBackendSections(
  fields: FormField[],
  scopedVariantId?: string,
  formMetadata?: FormBackendMetadata
) {
  type SectionItemOutput = {
    key: string;
    title: string;
    required: boolean;
    orderIndex: number;
    visibilityCondition?: string;
    metadataJson?: string;
    fields: Array<{
      fieldId: string;
      fieldKey: string;
      label: string;
      type: string;
      isRequired: boolean;
      orderIndex: number;
      validationRules?: string;
      visibilityCondition?: string;
    }>;
  };

  const sections: SectionItemOutput[] = [];
  const usedSectionKeys = new Set<string>();

  // Two-pass pre-scan so EXISTING persisted fields ALWAYS reserve their exact persisted
  // FieldId and fieldKey first, and brand-new fields never displace or rename existing keys.
  const refToFieldKey = new Map<string, string>();
  const resolvedFieldIdsByIndex = new Map<number, string>();
  const resolvedFieldKeysByIndex = new Map<number, string>();
  const preScannedFieldIds = new Set<string>();
  const preScannedFieldKeys = new Set<string>();
  const sectionKeyByIndex = new Map<number, string | undefined>();

  let scanSectionKey: string | undefined = "general";
  fields.forEach((field, idx) => {
    if (field.type === "section-header") {
      scanSectionKey = field.sectionKey || field.sectionTitle || field.label || undefined;
      return;
    }
    sectionKeyByIndex.set(idx, scanSectionKey);
  });

  const registerFieldAtIndex = (field: FormField, idx: number, isExistingPass: boolean) => {
    let finalId = field.id;
    if (!finalId || !UUID_REGEX.test(finalId) || preScannedFieldIds.has(finalId)) {
      finalId = generateId();
    }
    preScannedFieldIds.add(finalId);
    resolvedFieldIdsByIndex.set(idx, finalId);

    const candidateKey = typeof field.fieldKey === "string" ? field.fieldKey.trim().toLowerCase() : "";
    const originalKey = typeof field.originalFieldKey === "string" ? field.originalFieldKey.trim().toLowerCase() : "";
    const secKey = sectionKeyByIndex.get(idx);

    let finalKey: string;
    if (
      candidateKey.length > 0 &&
      isValidFieldKey(candidateKey) &&
      !preScannedFieldKeys.has(candidateKey)
    ) {
      finalKey = candidateKey;
      preScannedFieldKeys.add(finalKey);
    } else if (
      isExistingPass &&
      originalKey.length > 0 &&
      isValidFieldKey(originalKey) &&
      !preScannedFieldKeys.has(originalKey)
    ) {
      finalKey = originalKey;
      preScannedFieldKeys.add(finalKey);
    } else {
      finalKey = deriveUniqueFieldKey(
        candidateKey.length > 0 ? candidateKey : field.label,
        secKey,
        preScannedFieldKeys
      );
    }
    resolvedFieldKeysByIndex.set(idx, finalKey);

    if (field.id) {
      refToFieldKey.set(field.id.trim().toLowerCase(), finalKey);
    }
    refToFieldKey.set(finalId.trim().toLowerCase(), finalKey);
    if (candidateKey.length > 0) {
      refToFieldKey.set(candidateKey, finalKey);
    }
    if (originalKey.length > 0) {
      refToFieldKey.set(originalKey, finalKey);
    }
    refToFieldKey.set(finalKey, finalKey);
  };

  // Pass 1: Reserve existing persisted fields first
  fields.forEach((field, idx) => {
    if (field.type === "section-header") return;
    if (field.isPersisted === true) {
      registerFieldAtIndex(field, idx, true);
    }
  });

  // Pass 2: Resolve brand-new (unsaved) fields against already-reserved existing keys
  fields.forEach((field, idx) => {
    if (field.type === "section-header") return;
    if (field.isPersisted !== true) {
      registerFieldAtIndex(field, idx, false);
    }
  });

  // Pre-scan choice fields for legacy option value normalization (e.g. "option_1" -> "Option 1")
  // so any dependent fields or sections referencing the old token are auto-remapped on save!
  const optionRenamesByFieldKey = new Map<string, Map<string, string>>();
  fields.forEach((field, idx) => {
    if (
      (field.type === "select" || field.type === "radio" || field.type === "checkbox") &&
      Array.isArray(field.options) &&
      field.options.length > 0
    ) {
      const renameMap = new Map<string, string>();
      field.options.forEach((opt, optIdx) => {
        const rawLbl = (opt.label || "").trim();
        const rawVal = (opt.value || "").trim();
        const isDefaultLbl = /^option\s*\d+$/i.test(rawLbl);
        const isDefaultVal = /^option[_\s]*\d+$/i.test(rawVal);
        const resolvedText =
          isDefaultLbl && rawVal.length > 0 && !isDefaultVal
            ? rawVal
            : isDefaultVal && rawLbl.length > 0 && !isDefaultLbl
            ? rawLbl
            : rawLbl || rawVal || `Option ${optIdx + 1}`;
        const finalVal = rawVal.length > 0 && !isDefaultVal ? rawVal : resolvedText;
        if (rawVal.length > 0 && rawVal.toLowerCase() !== finalVal.toLowerCase()) {
          renameMap.set(rawVal.toLowerCase(), finalVal);
        }
      });
      if (renameMap.size > 0) {
        const finalKey = resolvedFieldKeysByIndex.get(idx);
        if (finalKey) {
          optionRenamesByFieldKey.set(finalKey.toLowerCase(), renameMap);
        }
        if (field.id) {
          optionRenamesByFieldKey.set(field.id.toLowerCase(), renameMap);
        }
        const mappedId = resolvedFieldIdsByIndex.get(idx);
        if (mappedId && mappedId !== field.id) {
          optionRenamesByFieldKey.set(mappedId.toLowerCase(), renameMap);
        }
      }
    }
  });
  const getUniqueSectionKey = (baseKey: string): string => {
    const cleanBase = normalizeFieldKey(baseKey, "section");
    let key = cleanBase;
    let suffix = 1;
    while (usedSectionKeys.has(key)) {
      suffix++;
      key = `${cleanBase}_${suffix}`;
    }
    usedSectionKeys.add(key);
    return key;
  };

  const initialKey = getUniqueSectionKey("general");
  let currentSection: SectionItemOutput = {
    key: initialKey,
    title: "General Information",
    required: true,
    orderIndex: 0,
    visibilityCondition: undefined,
    metadataJson: undefined,
    fields: [],
  };

  let sectionIndex = 0;
  let fieldIndex = 0;
  let hasEncounteredExplicitSection = false;
  let currentSectionVariantTitles: Record<string, string> | undefined = undefined;
  let currentSectionAccessPolicy: FieldAccessPolicy | undefined = undefined;
  let currentSectionRepeatConfig: SectionRepeatConfig | undefined = undefined;
  let didAttachFormMetadata = false;

  for (let i = 0; i < fields.length; i++) {
    const field = fields[i];
    if (!field) continue;
    if (field.type === "section-header") {
      if (hasEncounteredExplicitSection || currentSection.fields.length > 0) {
        sections.push(currentSection);
        sectionIndex++;
      }
      hasEncounteredExplicitSection = true;
      currentSectionVariantTitles = field.variantTitles;
      currentSectionAccessPolicy = field.accessPolicy;
      currentSectionRepeatConfig = field.repeatConfig?.enabled ? field.repeatConfig : undefined;
      const title = field.sectionTitle || field.label || `Section ${sectionIndex + 1}`;
      const baseKey = normalizeFieldKey(
        field.sectionKey && field.sectionKey.trim().length > 0 ? field.sectionKey : title,
        `section_${sectionIndex + 1}`
      );
      const key = getUniqueSectionKey(baseKey);
      const parsedSecCond = remapConditionReferences(
        field.condition ?? (field.visibilityCondition ? parseFieldCondition(field.visibilityCondition) : undefined),
        optionRenamesByFieldKey,
        refToFieldKey
      );
      const sectionVis = parsedSecCond
        ? JSON.stringify(parsedSecCond)
        : field.visibilityCondition;

      currentSection = {
        key,
        title,
        required: true,
        orderIndex: sectionIndex,
        visibilityCondition: sectionVis,
        metadataJson: buildSectionMetadataJson({
          visibilityCondition: sectionVis,
          accessPolicy: field.accessPolicy,
          sectionVariantTitles: field.variantTitles,
          repeatConfig: currentSectionRepeatConfig,
        }),
        fields: [],
      };
      fieldIndex = 0;
      continue;
    }

    const fieldId = resolvedFieldIdsByIndex.get(i) ?? generateId();
    const fieldKey =
      resolvedFieldKeysByIndex.get(i) ??
      deriveUniqueFieldKey(field.fieldKey || field.label, currentSection.key, preScannedFieldKeys);

    let cleanOptions = field.options;
    if (field.type === "select" || field.type === "radio" || field.type === "checkbox") {
      if (Array.isArray(field.options) && field.options.length > 0) {
        cleanOptions = field.options.map((opt, idx) => {
          const rawLbl = (opt.label || "").trim();
          const rawVal = (opt.value || "").trim();
          const isDefaultLbl = /^option\s*\d+$/i.test(rawLbl);
          const isDefaultVal = /^option[_\s]*\d+$/i.test(rawVal);
          const resolvedText =
            isDefaultLbl && rawVal.length > 0 && !isDefaultVal
              ? rawVal
              : isDefaultVal && rawLbl.length > 0 && !isDefaultLbl
              ? rawLbl
              : rawLbl || rawVal || `Option ${idx + 1}`;
          return {
            id: opt.id || generateId(),
            label: resolvedText,
            value: rawVal.length > 0 && !isDefaultVal ? rawVal : resolvedText,
          };
        });
      }
    }

    let resolvedCondition = remapConditionReferences(
      field.condition ?? (field.visibilityCondition ? parseFieldCondition(field.visibilityCondition) : undefined),
      optionRenamesByFieldKey,
      refToFieldKey
    );
    if (scopedVariantId && resolvedCondition?.variants && resolvedCondition.variants.length > 0) {
      if (!resolvedCondition.variants.includes(scopedVariantId)) {
        resolvedCondition = {
          ...resolvedCondition,
          variants: [...resolvedCondition.variants, scopedVariantId],
        };
      }
    }

    // Only inherit static variant/service filters from the parent section onto child fields;
    // runtime `fieldDependencies` / `behaviorRules` stay exclusively on the section itself so
    // child fields inside a conditional section are never duplicated or stuck with stale rules.
    const inheritedStaticSectionVis = extractStaticVariantConditionOnly(currentSection.visibilityCondition);
    const resolvedFieldVisibility = resolvedCondition
      ? JSON.stringify(resolvedCondition)
      : field.visibilityCondition || inheritedStaticSectionVis;

    const attachMeta =
      !didAttachFormMetadata &&
      formMetadata &&
      (Boolean(formMetadata.description) ||
        Boolean(formMetadata.linkedServices && formMetadata.linkedServices.length > 0) ||
        Boolean(formMetadata.linkedVariants && formMetadata.linkedVariants.length > 0));
    if (attachMeta) {
      didAttachFormMetadata = true;
    }

    const normalizedRepeaterColumns = Array.isArray(field.repeaterColumns)
      ? field.repeaterColumns.map((col) => {
          const resolvedSourceKey =
            col.sourceFieldKey ??
            (col.sourceFieldId ? refToFieldKey.get(col.sourceFieldId.trim().toLowerCase()) : undefined);
          return resolvedSourceKey ? { ...col, sourceFieldKey: resolvedSourceKey } : col;
        })
      : field.repeaterColumns;

    const fieldDto = {
      fieldId,
      fieldKey,
      label: field.label || (field.type === "divider" ? "Divider" : "Untitled Field"),
      type: field.type,
      isRequired: Boolean(field.required),
      orderIndex: fieldIndex++,
      visibilityCondition: resolvedFieldVisibility,
      validationRules: JSON.stringify({
        placeholder: field.placeholder,
        defaultValue: field.defaultValue,
        helpText: field.helpText,
        minLength: field.minLength,
        maxLength: field.maxLength,
        min: field.min,
        max: field.max,
        acceptedFileTypes: field.acceptedFileTypes,
        maxFileSizeMb: field.maxFileSizeMb,
        options: cleanOptions,
        cols: field.cols,
        repeaterColumns: normalizedRepeaterColumns,
        minRows: field.minRows,
        maxRows: field.maxRows,
        addButtonLabel: field.addButtonLabel,
        allowCsvImport: field.allowCsvImport,
        allowDuplicateRows: field.allowDuplicateRows,
        feeCountTarget: field.feeCountTarget,
        accessPolicy: field.accessPolicy,
        condition: resolvedCondition,
        sectionVisibilityCondition: currentSection.visibilityCondition,
        sectionAccessPolicy: currentSectionAccessPolicy,
        sectionVariantTitles: currentSectionVariantTitles,
        sectionRepeatConfig: currentSectionRepeatConfig,
        variantOverrides: field.variantOverrides,
        formMetadata: attachMeta ? formMetadata : undefined,
      }),
    };

    currentSection.fields.push(fieldDto);
  }

  if (hasEncounteredExplicitSection || currentSection.fields.length > 0) {
    sections.push(currentSection);
  }

  return sections;
}
