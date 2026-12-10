import { FieldAccessPolicy, FieldCondition, FormField, LinkedServiceItem, SectionRepeatConfig } from "../types";
import { generateId, isRecord } from "./fieldDefaults";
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

function remapConditionOptionValues(
  cond: FieldCondition | undefined,
  optionRenamesByFieldId: ReadonlyMap<string, ReadonlyMap<string, string>>
): FieldCondition | undefined {
  if (!cond || optionRenamesByFieldId.size === 0) return cond;

  let changed = false;
  const remapDepList = (deps: FieldCondition["fieldDependencies"]) =>
    deps?.map((dep) => {
      const renameMap = optionRenamesByFieldId.get(dep.fieldId);
      if (!renameMap || !dep.value) return dep;
      const mapped = renameMap.get(dep.value.trim().toLowerCase());
      if (mapped && mapped !== dep.value) {
        changed = true;
        return { ...dep, value: mapped };
      }
      return dep;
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

  // Pre-scan choice fields for legacy option value normalization (e.g. "option_1" -> "Option 1")
  // so any dependent fields or sections referencing the old token are auto-remapped on save!
  const optionRenamesByFieldId = new Map<string, Map<string, string>>();
  for (const field of fields) {
    if (
      (field.type === "select" || field.type === "radio" || field.type === "checkbox") &&
      Array.isArray(field.options) &&
      field.options.length > 0
    ) {
      const renameMap = new Map<string, string>();
      field.options.forEach((opt, idx) => {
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
        const finalVal = rawVal.length > 0 && !isDefaultVal ? rawVal : resolvedText;
        if (rawVal.length > 0 && rawVal.toLowerCase() !== finalVal.toLowerCase()) {
          renameMap.set(rawVal.toLowerCase(), finalVal);
        }
      });
      if (renameMap.size > 0) {
        optionRenamesByFieldId.set(field.id, renameMap);
      }
    }
  }
  const getUniqueSectionKey = (baseKey: string): string => {
    let key = baseKey;
    let suffix = 1;
    while (usedSectionKeys.has(key)) {
      suffix++;
      key = `${baseKey}-${suffix}`;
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
  const seenFieldIds = new Set<string>();
  let hasEncounteredExplicitSection = false;
  let currentSectionVariantTitles: Record<string, string> | undefined = undefined;
  let currentSectionAccessPolicy: FieldAccessPolicy | undefined = undefined;
  let currentSectionRepeatConfig: SectionRepeatConfig | undefined = undefined;
  let didAttachFormMetadata = false;

  for (const field of fields) {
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
      const baseKey =
        field.sectionKey && field.sectionKey.trim().length > 0
          ? field.sectionKey.trim()
          : title
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/(^-|-$)/g, "") || `section-${sectionIndex}`;
      const key = getUniqueSectionKey(baseKey);
      const parsedSecCond = remapConditionOptionValues(
        field.condition ?? (field.visibilityCondition ? parseFieldCondition(field.visibilityCondition) : undefined),
        optionRenamesByFieldId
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

    let fieldId = field.id;
    if (!fieldId || !UUID_REGEX.test(fieldId) || seenFieldIds.has(fieldId)) {
      fieldId = generateId();
    }
    seenFieldIds.add(fieldId);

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

    let resolvedCondition = remapConditionOptionValues(
      field.condition ?? (field.visibilityCondition ? parseFieldCondition(field.visibilityCondition) : undefined),
      optionRenamesByFieldId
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

    const fieldDto = {
      fieldId,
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
        repeaterColumns: field.repeaterColumns,
        minRows: field.minRows,
        maxRows: field.maxRows,
        addButtonLabel: field.addButtonLabel,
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
