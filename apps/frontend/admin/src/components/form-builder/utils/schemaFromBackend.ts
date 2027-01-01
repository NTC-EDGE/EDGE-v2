import {
  FieldAccessPolicy,
  FieldCondition,
  FieldDependencyRule,
  FieldOption,
  FormField,
  FormSchema,
  FormVersionSummary,
  LinkedServiceItem,
  RepeaterColumn,
  SectionRepeatConfig,
} from "../types";
import { generateId, isRecord, normalizeFieldType } from "./fieldDefaults";
import { deriveUniqueFieldKey, isValidFieldKey, normalizeFieldKey } from "./fieldKeyUtils";
import {
  parseFieldAccessPolicy,
  parseFieldCondition,
  parseFieldOptions,
  parseFieldVariantOverrides,
  parseFormMetadata,
  parseRepeaterColumns,
  parseSectionRepeatConfig,
} from "./fieldParsers";
import { resolveDefaultRepeaterColumns } from "./repeaterPresets";

export interface BackendFormDtoLike {
  formId?: string;
  id?: string;
  key?: string;
  serviceId?: string;
  serviceVariantId?: string;
  serviceVariantName?: string;
  baseFormId?: string;
  baseFormKey?: string;
  version?: string;
  serviceName?: string;
  serviceCode?: string;
  name?: string;
  isActive?: boolean;
  isCustomized?: boolean;
  createdAt?: string;
  updatedAt?: string;
  linkedVariantsCount?: number;
  customizedVariantIds?: string[];
  availableVersions?: FormVersionSummary[];
  sections?: Array<{
    key?: string;
    title?: string;
    required?: boolean;
    orderIndex?: number;
    visibilityCondition?: string;
    metadataJson?: string | null;
    fields?: Array<{
      fieldId?: string;
      fieldKey?: string;
      label?: string;
      type?: string;
      isRequired?: boolean;
      orderIndex?: number;
      validationRules?: string;
      visibilityCondition?: string;
      options?: unknown[];
    }>;
  }>;
}

export function convertBackendFormToSchema(dto: BackendFormDtoLike): FormSchema {
  const formId = dto.formId ?? dto.id ?? generateId();
  const fields: FormField[] = [];
  const seenIds = new Set<string>();
  const usedFieldKeys = new Set<string>();
  const fieldIdToKeyMap = new Map<string, string>();
  let extractedDescription: string | undefined = undefined;
  let extractedLinkedServices: LinkedServiceItem[] | undefined = undefined;
  let extractedLinkedVariants: string[] | undefined = undefined;

  const normalizeAlphaNum = (val?: string) =>
    (val ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");

  const hasDistinctSectionMetaOrCond = (
    sec: NonNullable<BackendFormDtoLike["sections"]>[number]
  ): boolean => {
    if (typeof sec.visibilityCondition === "string" && sec.visibilityCondition.trim().length > 0) {
      return true;
    }
    if (typeof sec.metadataJson === "string" && sec.metadataJson.trim().startsWith("{")) {
      try {
        const parsedMeta: unknown = JSON.parse(sec.metadataJson.trim());
        if (isRecord(parsedMeta)) {
          const vis = parsedMeta["visibilityCondition"] ?? parsedMeta["sectionVisibilityCondition"];
          if (
            (typeof vis === "string" && vis.trim().length > 0) ||
            isRecord(vis) ||
            isRecord(parsedMeta["repeatConfig"]) ||
            isRecord(parsedMeta["accessPolicy"])
          ) {
            return true;
          }
        }
      } catch {
        // ignore malformed metadataJson
      }
    }
    return false;
  };

  const extractStaticVariantConditionSubset = (visJson: string | undefined): string | undefined => {
    if (!visJson || !visJson.trim().startsWith("{")) return undefined;
    try {
      const parsed: unknown = JSON.parse(visJson.trim());
      if (!isRecord(parsed)) return undefined;
      const staticOnly: Record<string, unknown> = {};
      for (const key of [
        "services",
        "serviceCodes",
        "variants",
        "variantType",
        "excludedVariants",
        "applicationTypes",
        "variantDescription",
        "elements",
      ]) {
        if (parsed[key] !== undefined) {
          staticOnly[key] = parsed[key];
        }
      }
      return Object.keys(staticOnly).length > 0 ? JSON.stringify(staticOnly) : undefined;
    } catch {
      return undefined;
    }
  };

  if (Array.isArray(dto.sections)) {
    // Deduplicate sections sharing the same normalized key (or normalized title ONLY when neither section has distinct metadata/conditions)
    const deduplicatedSections: NonNullable<BackendFormDtoLike["sections"]> = [];
    const secByKey = new Map<string, NonNullable<BackendFormDtoLike["sections"]>[number]>();
    const secByTitle = new Map<string, NonNullable<BackendFormDtoLike["sections"]>[number]>();

    for (const rawSec of dto.sections) {
      const k = (rawSec.key ?? "").trim().toLowerCase();
      const normTitle = normalizeAlphaNum(rawSec.title);
      const rawHasMeta = hasDistinctSectionMetaOrCond(rawSec);
      const byKey = k.length > 0 ? secByKey.get(k) : undefined;
      const byTitleCandidate = !rawHasMeta && normTitle.length > 0 ? secByTitle.get(normTitle) : undefined;
      const byTitle =
        byTitleCandidate && !hasDistinctSectionMetaOrCond(byTitleCandidate)
          ? byTitleCandidate
          : undefined;
      const existing = byKey ?? byTitle;

      if (existing) {
        if (Array.isArray(rawSec.fields) && rawSec.fields.length > 0) {
          existing.fields = [...(existing.fields ?? []), ...rawSec.fields];
        }
        continue;
      }

      const clonedSec = {
        ...rawSec,
        fields: Array.isArray(rawSec.fields) ? [...rawSec.fields] : [],
      };
      deduplicatedSections.push(clonedSec);
      if (k.length > 0) secByKey.set(k, clonedSec);
      if (!rawHasMeta && normTitle.length > 0 && !secByTitle.has(normTitle)) {
        secByTitle.set(normTitle, clonedSec);
      }
    }

    for (const section of deduplicatedSections) {
      let inferredSecVis: string | undefined = section.visibilityCondition || undefined;
      let inferredVariantTitles: Record<string, string> | undefined = undefined;
      let inferredSecAccessPolicy: FieldAccessPolicy | undefined = undefined;
      let inferredRepeatConfig: SectionRepeatConfig | undefined = undefined;

      // 1. Prefer dedicated FormSection.MetadataJson (survives empty sections & field 0 deletion)
      if (typeof section.metadataJson === "string" && section.metadataJson.trim().startsWith("{")) {
        try {
          const parsedMeta: unknown = JSON.parse(section.metadataJson.trim());
          if (isRecord(parsedMeta)) {
            if (typeof parsedMeta["visibilityCondition"] === "string" && parsedMeta["visibilityCondition"].trim().length > 0) {
              inferredSecVis = parsedMeta["visibilityCondition"];
            } else if (isRecord(parsedMeta["visibilityCondition"])) {
              inferredSecVis = JSON.stringify(parsedMeta["visibilityCondition"]);
            }
            const parsedSecPolicy = parseFieldAccessPolicy(parsedMeta["accessPolicy"]);
            if (parsedSecPolicy) {
              inferredSecAccessPolicy = parsedSecPolicy;
            }
            const parsedRepeat = parseSectionRepeatConfig(parsedMeta["repeatConfig"]);
            if (parsedRepeat) {
              inferredRepeatConfig = parsedRepeat;
            }
            const rawMetaTitles = parsedMeta["sectionVariantTitles"];
            if (isRecord(rawMetaTitles)) {
              const map: Record<string, string> = {};
              for (const [k, v] of Object.entries(rawMetaTitles)) {
                if (typeof v === "string") map[k] = v;
              }
              if (Object.keys(map).length > 0) inferredVariantTitles = map;
            }
          }
        } catch {
          // ignore malformed metadataJson
        }
      }

      // 2. Fallback to legacy fields[0].validationRules
      if (Array.isArray(section.fields) && section.fields.length > 0) {
        const firstRules = section.fields[0]?.validationRules;
        if (typeof firstRules === "string" && firstRules.trim().startsWith("{")) {
          try {
            const parsedFirst: unknown = JSON.parse(firstRules);
            if (isRecord(parsedFirst)) {
              if (!extractedDescription && !extractedLinkedServices && !extractedLinkedVariants) {
                const formMeta = parseFormMetadata(parsedFirst["formMetadata"]);
                if (formMeta) {
                  extractedDescription = formMeta.description;
                  extractedLinkedServices = formMeta.linkedServices;
                  extractedLinkedVariants = formMeta.linkedVariants;
                }
              }
              if (!inferredSecVis && typeof parsedFirst["sectionVisibilityCondition"] === "string") {
                inferredSecVis = parsedFirst["sectionVisibilityCondition"];
              }
              if (!inferredSecAccessPolicy) {
                const legacySecPolicy = parseFieldAccessPolicy(parsedFirst["sectionAccessPolicy"]);
                if (legacySecPolicy) inferredSecAccessPolicy = legacySecPolicy;
              }
              if (!inferredRepeatConfig) {
                const legacyRepeat = parseSectionRepeatConfig(parsedFirst["sectionRepeatConfig"]);
                if (legacyRepeat) inferredRepeatConfig = legacyRepeat;
              }
              if (!inferredVariantTitles) {
                const rawTitles = parsedFirst["sectionVariantTitles"];
                if (isRecord(rawTitles)) {
                  const map: Record<string, string> = {};
                  for (const [k, v] of Object.entries(rawTitles)) {
                    if (typeof v === "string") map[k] = v;
                  }
                  if (Object.keys(map).length > 0) inferredVariantTitles = map;
                }
              }
            }
          } catch {
            // ignore
          }
        }
      }

      if (section.title) {
        const normalizedSecKey = normalizeFieldKey(section.key || section.title, "section");
        const secId = seenIds.has(`sec-${normalizedSecKey}`)
          ? `sec-${normalizedSecKey}-${generateId().slice(0, 6)}`
          : `sec-${normalizedSecKey}`;
        seenIds.add(secId);

        fields.push({
          id: secId,
          type: "section-header",
          label: section.title,
          sectionTitle: section.title,
          sectionKey: normalizedSecKey,
          contractRequired: Boolean(section.required),
          required: false,
          cols: 2,
          accessPolicy: inferredSecAccessPolicy,
          repeatConfig: inferredRepeatConfig,
          visibilityCondition: inferredSecVis,
          condition: parseFieldCondition(inferredSecVis),
          variantTitles: inferredVariantTitles,
        });
      }

      if (Array.isArray(section.fields)) {
        const seenSectionFieldIds = new Set<string>();
        const canonicalLabelTypes = new Set<string>();
        for (const f of section.fields) {
          const fidLower = (f.fieldId ?? "").trim().toLowerCase();
          const fType = normalizeFieldType(f.type ?? "text");
          const normLbl = normalizeAlphaNum(f.label);
          if (fType !== "divider" && fType !== "repeater" && fType !== "spreadsheet" && normLbl.length > 0 && fidLower.startsWith("fd000000-")) {
            canonicalLabelTypes.add(`${normLbl}::${fType}`);
          }
        }

        for (const f of section.fields) {
          const normType = normalizeFieldType(f.type ?? "text");
          const rawFieldIdLower = (f.fieldId ?? "").trim().toLowerCase();
          if (rawFieldIdLower.length > 0) {
            if (seenSectionFieldIds.has(rawFieldIdLower)) continue;
            seenSectionFieldIds.add(rawFieldIdLower);
          }

          // Deduplicate ONLY bare, unconditioned legacy non-canonical copies of a canonical fd000000-... seeded scalar field;
          // always preserve admin-added repeaters, conditional branch fields, and fields with custom rules!
          const hasExplicitVis = typeof f.visibilityCondition === "string" && f.visibilityCondition.trim().length > 0;
          const trimmedRules = typeof f.validationRules === "string" ? f.validationRules.trim() : "";
          const hasCustomRules = trimmedRules.length > 0 && trimmedRules !== "{}" && trimmedRules !== "[]";
          if (
            normType !== "divider" &&
            normType !== "repeater" &&
            normType !== "spreadsheet" &&
            !rawFieldIdLower.startsWith("fd000000-") &&
            !hasExplicitVis &&
            !hasCustomRules
          ) {
            const normLbl = normalizeAlphaNum(f.label);
            if (normLbl.length > 0 && canonicalLabelTypes.has(`${normLbl}::${normType}`)) {
              continue;
            }
          }

          let parsedRules: Record<string, unknown> = {};
          let rawArrayPayload: unknown[] | null = null;

          if (typeof f.validationRules === "string") {
            try {
              const parsed: unknown = JSON.parse(f.validationRules);
              if (Array.isArray(parsed)) rawArrayPayload = parsed;
              else if (isRecord(parsed)) {
                parsedRules = parsed;
                if (Array.isArray(parsed["options"])) rawArrayPayload = parsed["options"];
              }
            } catch {
              parsedRules = {};
            }
          }
          if (rawArrayPayload === null && Array.isArray(f.options)) rawArrayPayload = f.options;

          let resolvedOptions: FieldOption[] | undefined;
          let resolvedRepeaterColumns: RepeaterColumn[] | undefined;

          if (normType === "repeater" || normType === "spreadsheet") {
            if (rawArrayPayload && rawArrayPayload.length > 0 && isRecord(rawArrayPayload[0])) {
              resolvedRepeaterColumns = parseRepeaterColumns(rawArrayPayload);
            } else if (Array.isArray(parsedRules["repeaterColumns"])) {
              resolvedRepeaterColumns = parseRepeaterColumns(parsedRules["repeaterColumns"]);
            }
            if (!resolvedRepeaterColumns) {
              resolvedRepeaterColumns = resolveDefaultRepeaterColumns(f.label, f.fieldId);
            }
          } else if (normType === "select" || normType === "radio" || normType === "checkbox") {
            resolvedOptions = parseFieldOptions(rawArrayPayload);
          }

          const rawId = f.fieldId || generateId();
          const uniqueId = seenIds.has(rawId) ? generateId() : rawId;
          seenIds.add(uniqueId);

          const inheritedSecVis =
            typeof parsedRules["sectionVisibilityCondition"] === "string"
              ? parsedRules["sectionVisibilityCondition"]
              : undefined;
          const inheritedStaticSecVis = extractStaticVariantConditionSubset(inheritedSecVis);
          const isInheritedOnly =
            !isRecord(parsedRules["condition"]) &&
            inheritedSecVis !== undefined &&
            (f.visibilityCondition === inheritedSecVis ||
              (inheritedStaticSecVis !== undefined && f.visibilityCondition === inheritedStaticSecVis));

          const parsedCond = parsedRules["condition"];
          const explicitVisCond = !isInheritedOnly && f.visibilityCondition
            ? parseFieldCondition(f.visibilityCondition)
            : undefined;
          const fieldCondition = explicitVisCond
            ? explicitVisCond
            : isInheritedOnly
            ? undefined
            : isRecord(parsedCond)
            ? parseFieldCondition(parsedCond)
            : undefined;

          const parsedOverrides = parseFieldVariantOverrides(parsedRules["variantOverrides"]);
          const parsedAccessPolicy = parseFieldAccessPolicy(parsedRules["accessPolicy"]);

          const rawBackendKey = typeof f.fieldKey === "string" ? f.fieldKey.trim().toLowerCase() : "";
          let resolvedFieldKey: string;
          if (rawBackendKey.length > 0 && isValidFieldKey(rawBackendKey) && !usedFieldKeys.has(rawBackendKey)) {
            resolvedFieldKey = rawBackendKey;
            usedFieldKeys.add(resolvedFieldKey);
          } else {
            resolvedFieldKey = deriveUniqueFieldKey(
              rawBackendKey.length > 0 ? rawBackendKey : f.label,
              section.key || section.title,
              usedFieldKeys
            );
          }
          fieldIdToKeyMap.set(uniqueId.toLowerCase(), resolvedFieldKey);
          if (rawFieldIdLower.length > 0) {
            fieldIdToKeyMap.set(rawFieldIdLower, resolvedFieldKey);
          }

          fields.push({
            id: uniqueId,
            fieldKey: resolvedFieldKey,
            originalFieldKey: resolvedFieldKey,
            isPersisted: true,
            type: normType,
            label: f.label ?? "Untitled Field",
            required: Boolean(f.isRequired),
            cols: parsedRules["cols"] === 1 ? 1 : 2,
            placeholder: typeof parsedRules["placeholder"] === "string" ? parsedRules["placeholder"] : undefined,
            defaultValue:
              typeof parsedRules["defaultValue"] === "string" && parsedRules["defaultValue"].length > 0
                ? parsedRules["defaultValue"]
                : typeof parsedRules["standardValue"] === "string" && parsedRules["standardValue"].length > 0
                ? parsedRules["standardValue"]
                : undefined,
            helpText: typeof parsedRules["helpText"] === "string" ? parsedRules["helpText"] : undefined,
            minLength: typeof parsedRules["minLength"] === "number" ? parsedRules["minLength"] : undefined,
            maxLength: typeof parsedRules["maxLength"] === "number" ? parsedRules["maxLength"] : undefined,
            min: typeof parsedRules["min"] === "number" ? parsedRules["min"] : undefined,
            max: typeof parsedRules["max"] === "number" ? parsedRules["max"] : undefined,
            acceptedFileTypes: typeof parsedRules["acceptedFileTypes"] === "string" ? parsedRules["acceptedFileTypes"] : undefined,
            maxFileSizeMb: typeof parsedRules["maxFileSizeMb"] === "number" ? parsedRules["maxFileSizeMb"] : undefined,
            options: resolvedOptions,
            repeaterColumns: resolvedRepeaterColumns,
            minRows: typeof parsedRules["minRows"] === "number" ? parsedRules["minRows"] : undefined,
            maxRows: typeof parsedRules["maxRows"] === "number" ? parsedRules["maxRows"] : undefined,
            addButtonLabel: typeof parsedRules["addButtonLabel"] === "string" ? parsedRules["addButtonLabel"] : undefined,
            allowCsvImport: typeof parsedRules["allowCsvImport"] === "boolean" ? parsedRules["allowCsvImport"] : undefined,
            allowDuplicateRows: typeof parsedRules["allowDuplicateRows"] === "boolean" ? parsedRules["allowDuplicateRows"] : undefined,
            feeCountTarget:
              parsedRules["feeCountTarget"] === "none" ||
              parsedRules["feeCountTarget"] === "units" ||
              parsedRules["feeCountTarget"] === "channels"
                ? parsedRules["feeCountTarget"]
                : undefined,
            accessPolicy: parsedAccessPolicy,
            visibilityCondition: isInheritedOnly ? undefined : f.visibilityCondition || undefined,
            condition: fieldCondition,
            variantOverrides: parsedOverrides,
          });
        }
      }
    }
  }

  // Normalize any legacy fieldId references inside loaded condition/behaviorRules/repeaterColumns
  // to their deterministic fieldKey so the builder works exclusively with fieldKey.
  const normalizeDepList = (deps: FieldDependencyRule[] | undefined): FieldDependencyRule[] | undefined => {
    if (!Array.isArray(deps) || deps.length === 0) return deps;
    return deps.map((dep) => {
      const lookupToken = (dep.fieldKey || dep.fieldId || "").trim();
      const mappedKey =
        fieldIdToKeyMap.get(lookupToken.toLowerCase()) ??
        (dep.fieldId ? fieldIdToKeyMap.get(dep.fieldId.trim().toLowerCase()) : undefined);
      const finalKey = mappedKey ?? lookupToken;
      return {
        fieldKey: finalKey,
        operator: dep.operator,
        ...(dep.value !== undefined ? { value: dep.value } : {}),
      };
    });
  };

  const normalizeCond = (cond: FieldCondition | undefined): FieldCondition | undefined => {
    if (!cond) return undefined;
    const nextDeps = normalizeDepList(cond.fieldDependencies);
    const nextBehavior = cond.behaviorRules?.map((rule) =>
      rule.fieldDependencies
        ? { ...rule, fieldDependencies: normalizeDepList(rule.fieldDependencies) }
        : rule
    );
    return {
      ...cond,
      fieldDependencies: nextDeps,
      behaviorRules: nextBehavior,
    };
  };

  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (!f) continue;
    let updated = f;
    if (f.condition !== undefined) {
      const normalized = normalizeCond(f.condition);
      if (normalized !== undefined) {
        updated = {
          ...updated,
          condition: normalized,
          visibilityCondition: JSON.stringify(normalized),
        };
      }
    }
    if (Array.isArray(f.repeaterColumns) && f.repeaterColumns.length > 0) {
      let colsChanged = false;
      const mappedCols = f.repeaterColumns.map((col) => {
        if (!col.sourceFieldKey && col.sourceFieldId) {
          const mappedKey = fieldIdToKeyMap.get(col.sourceFieldId.trim().toLowerCase());
          if (mappedKey) {
            colsChanged = true;
            return { ...col, sourceFieldKey: mappedKey };
          }
        }
        return col;
      });
      if (colsChanged) {
        updated = { ...updated, repeaterColumns: mappedCols };
      }
    }
    fields[i] = updated;
  }

  return {
    id: formId,
    key: dto.key,
    serviceId: dto.serviceId,
    serviceVariantId: dto.serviceVariantId,
    serviceVariantName: dto.serviceVariantName,
    baseFormId: dto.baseFormId,
    baseFormKey: dto.baseFormKey,
    serviceName: dto.serviceName,
    serviceCode: dto.serviceCode,
    name: dto.name ?? (dto.serviceName ? `${dto.serviceName} Form` : `Service Form (v${dto.version ?? "1.0"})`),
    description:
      extractedDescription ??
      (dto.serviceName
        ? `Form template for ${dto.serviceName} (v${dto.version ?? "1.0"})`
        : `Dynamic form schema version ${dto.version ?? "1.0"}`),
    version: dto.version ?? "1.0",
    fields,
    createdAt: dto.createdAt ?? new Date().toISOString(),
    updatedAt: dto.updatedAt ?? dto.createdAt ?? new Date().toISOString(),
    isPublished: dto.isActive !== false,
    isActive: dto.isActive !== false,
    isCustomized: Boolean(dto.isCustomized),
    availableVersions: Array.isArray(dto.availableVersions) ? dto.availableVersions : undefined,
    linkedServices: extractedLinkedServices,
    linkedVariants: extractedLinkedVariants,
    customizedVariantIds: Array.isArray(dto.customizedVariantIds) ? dto.customizedVariantIds : undefined,
    linkedVariantsCount: typeof dto.linkedVariantsCount === "number" ? dto.linkedVariantsCount : undefined,
  };
}
