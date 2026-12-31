import {
  FieldCondition,
  FieldVariantOverride,
  FormField,
  FormSchema,
  ServiceVariantToolbarItem,
  SharedChangesImpact,
} from "../types";
import { parseFieldCondition } from "./fieldParsers";
import { isFormSchema } from "./fieldDefaults";

export function deleteFieldWithSection(fields: FormField[], id: string): FormField[] {
  if (id === "default-section") {
    let firstSectionIndex = 0;
    while (firstSectionIndex < fields.length && fields[firstSectionIndex]?.type !== "section-header") {
      firstSectionIndex++;
    }
    return fields.slice(firstSectionIndex);
  }

  const fromIndex = fields.findIndex((f) => f.id === id);
  if (fromIndex < 0) return fields;

  const targetField = fields[fromIndex];
  if (targetField?.type === "section-header") {
    const blockStart = fromIndex;
    let blockEnd = fromIndex + 1;
    while (blockEnd < fields.length && fields[blockEnd]?.type !== "section-header") {
      blockEnd++;
    }
    return [...fields.slice(0, blockStart), ...fields.slice(blockEnd)];
  }

  return fields.filter((f) => f.id !== id);
}

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function splitServiceDisambiguation(value: string): { base: string; serviceSuffix: string | null } {
  const idx = value.indexOf(" — ");
  if (idx < 0) {
    return { base: value.trim(), serviceSuffix: null };
  }
  const base = value.slice(0, idx).trim();
  const suffix = value.slice(idx + 3).trim();
  return { base, serviceSuffix: suffix.length > 0 ? suffix : null };
}

function variantMatchesServiceSuffix(variant: ServiceVariantToolbarItem, serviceSuffix: string): boolean {
  const normSuffix = normalize(serviceSuffix);
  if (!normSuffix) return false;
  const normSvcName = variant.serviceName ? normalize(variant.serviceName) : "";
  const normSvcCode = variant.serviceCode ? normalize(variant.serviceCode) : "";
  const normNameSuffix = splitServiceDisambiguation(variant.name).serviceSuffix;
  if (normNameSuffix && normalize(normNameSuffix) === normSuffix) return true;
  if (normSvcName && (normSvcName === normSuffix || normSvcName.includes(normSuffix) || normSuffix.includes(normSvcName))) {
    return true;
  }
  if (normSvcCode && (normSvcCode === normSuffix || normSvcCode.includes(normSuffix))) {
    return true;
  }
  return false;
}

export function formatApplicationTypeLabel(rawType?: string): string {
  if (!rawType) return "";
  const trimmed = rawType.trim();
  if (!trimmed || trimmed.toUpperCase() === "NA") return "";
  if (trimmed === "FirstTaker" || trimmed.toLowerCase() === "firsttaker") return "First Taker";
  if (trimmed === "CivicActionGroup" || trimmed.toLowerCase() === "civicactiongroup") return "Civic Action Group";
  return trimmed;
}

export function formatServiceVariantDisplayName(description?: string, type?: string): string {
  const desc = (description ?? "").trim();
  const typeLabel = formatApplicationTypeLabel(type);
  const rawType = type && type.trim().toUpperCase() !== "NA" ? type.trim() : "";

  if (!desc) {
    return typeLabel || "Variant";
  }
  if (!typeLabel) {
    return desc;
  }

  const lowerDesc = desc.toLowerCase();
  if (
    lowerDesc.endsWith(`(${typeLabel.toLowerCase()})`) ||
    (rawType.length > 0 && lowerDesc.endsWith(`(${rawType.toLowerCase()})`)) ||
    lowerDesc.endsWith(`- ${typeLabel.toLowerCase()}`)
  ) {
    return desc;
  }

  return `${desc} (${typeLabel})`;
}

export function inferApplicationTypeFromVariantName(
  variantName: string,
  explicitType?: string
): string | undefined {
  const formattedExplicit = formatApplicationTypeLabel(explicitType);
  if (formattedExplicit) return formattedExplicit;

  const lower = variantName.toLowerCase();
  if (lower.includes("first taker") || lower.includes("firsttaker")) return "First Taker";
  if (lower.includes("retaker")) return "Retaker";
  if (lower.includes("upgrade")) return "Upgrade";
  if (lower.includes("modification")) return "Modification";
  if (lower.includes("renewal")) return "Renewal";
  if (lower.includes("(new)") || lower.endsWith("- new")) return "New";
  if (lower.includes("duplicate copy")) return "Duplicate Copy";
  if (lower.includes("certified true copy")) return "Certified True Copy";
  return undefined;
}

export function findMatchingVariant(
  variants: ServiceVariantToolbarItem[] | undefined,
  targetVariant: string | undefined,
  targetVariantId?: string | null
): ServiceVariantToolbarItem | undefined {
  if (!variants || variants.length === 0) {
    return undefined;
  }

  // 1. Authoritative match by explicit ServiceVariant.Id (GUID)
  if (targetVariantId && targetVariantId.trim().length > 0) {
    const idLower = targetVariantId.trim().toLowerCase();
    const byExplicitId = variants.find((v) => v.id && v.id.trim().toLowerCase() === idLower);
    if (byExplicitId) return byExplicitId;
  }

  if (!targetVariant || targetVariant === "ALL") {
    return undefined;
  }
  const trimmed = targetVariant.trim();
  const trimmedLower = trimmed.toLowerCase();

  // 2. Direct match when targetVariant itself is a variant ID
  const byId = variants.find((v) => v.id && v.id.trim().toLowerCase() === trimmedLower);
  if (byId) return byId;

  // 3. Exact match by full display name (handles disambiguated "Certified True Copy — LICENSES")
  const byName = variants.find((v) => v.name.toLowerCase().trim() === trimmedLower);
  if (byName) return byName;

  // 4. If target carries a service suffix ("Variant — SERVICE"), NEVER match a variant from a different service!
  const targetParts = splitServiceDisambiguation(trimmed);
  if (targetParts.serviceSuffix !== null) {
    const normTargetBase = normalize(targetParts.base);
    const bySuffixedService = variants.find((v) => {
      const vParts = splitServiceDisambiguation(v.name);
      return (
        normalize(vParts.base) === normTargetBase &&
        variantMatchesServiceSuffix(v, targetParts.serviceSuffix ?? "")
      );
    });
    return bySuffixedService;
  }

  // 5. Exact normalized name match (strict — never substring containment, which collides
  //    "MOBILE PHONES" <-> "NON-MOBILE PHONES", "Commercial" <-> "Non-Commercial",
  //    "Radio Station License" <-> "Radio Station License - Microwave", etc.)
  const normTarget = normalize(trimmed);
  const byNorm = variants.find((v) => normalize(v.name) === normTarget);
  if (byNorm) return byNorm;

  // 6. Strict variantNamesMatch (only if uniquely unambiguous)
  const matching = variants.filter((v) => variantNamesMatch(v.name, trimmed));
  if (matching.length === 1) {
    return matching[0];
  }

  return undefined;
}

export function variantNamesMatch(
  item: string,
  targetVariant: string,
  targetVariantId?: string | null
): boolean {
  const trimmedItem = (item ?? "").trim();
  const trimmedTarget = (targetVariant ?? "").trim();
  if (!trimmedItem || !trimmedTarget) return false;

  // Strict UUID check: a UUID token ONLY matches when the exact targetVariantId (or UUID target) matches
  if (UUID_PATTERN.test(trimmedItem)) {
    const lowerItem = trimmedItem.toLowerCase();
    if (targetVariantId && targetVariantId.trim().toLowerCase() === lowerItem) {
      return true;
    }
    return trimmedTarget.toLowerCase() === lowerItem;
  }
  if (UUID_PATTERN.test(trimmedTarget)) {
    return trimmedItem.toLowerCase() === trimmedTarget.toLowerCase();
  }

  const normItem = normalize(trimmedItem);
  const normTarget = normalize(trimmedTarget);
  if (!normItem || !normTarget || normItem === "none" || normItem === "all") return false;
  if (normItem === normTarget) return true;

  const itemParts = splitServiceDisambiguation(trimmedItem);
  const targetParts = splitServiceDisambiguation(trimmedTarget);

  // If BOTH carry a service suffix (" — SERVICE"), BOTH base AND suffix must match strictly!
  if (itemParts.serviceSuffix !== null && targetParts.serviceSuffix !== null) {
    const normItemSuffix = normalize(itemParts.serviceSuffix);
    const normTargetSuffix = normalize(targetParts.serviceSuffix);
    if (normItemSuffix !== normTargetSuffix) {
      return false;
    }
    return normalize(itemParts.base) === normalize(targetParts.base);
  }

  // If ONLY ONE side carries a service suffix (e.g. legacy unsuffixed condition token vs disambiguated variant name),
  // compare the clean base strings without corrupting the other side.
  const cleanItem = itemParts.base;
  const cleanTarget = targetParts.base;
  const normCleanItem = normalize(cleanItem);
  const normCleanTarget = normalize(cleanTarget);
  if (normCleanItem.length > 0 && normCleanItem === normCleanTarget) return true;

  const parenMatch = cleanTarget.match(/\(([^()]+)\)\s*$/) ?? cleanTarget.match(/\(([^)]+)\)/);
  if (parenMatch && normalize(parenMatch[1]) === normCleanItem) return true;
  const itemParenMatch = cleanItem.match(/\(([^()]+)\)\s*$/) ?? cleanItem.match(/\(([^)]+)\)/);
  if (itemParenMatch && normalize(itemParenMatch[1]) === normCleanTarget) return true;
  const baseTarget = normalize(cleanTarget.replace(/\([^()]*\)\s*$/, ""));
  if (baseTarget && baseTarget === normCleanItem) return true;
  const baseItem = normalize(cleanItem.replace(/\([^()]*\)\s*$/, ""));
  if (baseItem && baseItem === normCleanTarget) return true;
  return false;
}

export function getVariantEquivalentKey(variantName: string): string {
  if (!variantName || variantName === "ALL") return "all";
  return variantName
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

/**
 * Master Superset Rule:
 * - When `selectedVariant === "ALL"` ("All Sections & Fields" / Base Form view), EVERY field & section
 *   in the form schema is displayed (even fields added exclusively inside customized Service Variants
 *   orfields temporarily unused across variants).
 * - When a specific `selectedVariant` is active, evaluates variant inclusions, exclusions, and applicationTypes.
 */
export function isFieldApplicableForVariant(
  field: FormField,
  selectedVariant: string,
  selectedVariantId?: string | null
): boolean {
  if (field.type === "divider") return true;

  if (!selectedVariant || selectedVariant === "ALL") {
    return true;
  }

  const cond =
    field.condition ??
    (field.visibilityCondition ? parseFieldCondition(field.visibilityCondition) : undefined);

  if (!cond) return true;

  if (cond.excludedVariants && cond.excludedVariants.length > 0) {
    if (
      cond.excludedVariants.some(
        (v) =>
          v.toUpperCase().trim() === "ALL" ||
          variantNamesMatch(v, selectedVariant, selectedVariantId)
      )
    ) {
      return false;
    }
  }

  const hasVariants = Boolean(cond.variants && cond.variants.length > 0);
  const hasAppTypes = Boolean(cond.applicationTypes && cond.applicationTypes.length > 0);
  if (!hasVariants && !hasAppTypes) return true;

  if (
    hasVariants &&
    cond.variants &&
    cond.variants.every((v) => v.trim().toUpperCase() === "__NONE__")
  ) {
    return false;
  }

  const matchesVariants = hasVariants
    ? Boolean(
        cond.variants &&
          cond.variants.some((v) => variantNamesMatch(v, selectedVariant, selectedVariantId))
      )
    : true;
  const matchesAppTypes = hasAppTypes
    ? Boolean(
        cond.applicationTypes &&
          cond.applicationTypes.some((a) => variantNamesMatch(a, selectedVariant, selectedVariantId))
      )
    : true;

  return hasVariants && hasAppTypes ? matchesVariants || matchesAppTypes : hasVariants ? matchesVariants : matchesAppTypes;
}

export function isFieldUnusedByAllVariants(
  field: FormField,
  allVariants: ServiceVariantToolbarItem[]
): boolean {
  if (field.type === "divider") return true;
  const cond =
    field.condition ??
    (field.visibilityCondition ? parseFieldCondition(field.visibilityCondition) : undefined);

  if (cond?.variants && cond.variants.length > 0 && cond.variants.every((v) => v.trim().toUpperCase() === "__NONE__")) {
    return true;
  }
  if (cond?.excludedVariants && cond.excludedVariants.some((v) => v.trim().toUpperCase() === "ALL")) {
    return true;
  }
  if (allVariants.length === 0) {
    return true;
  }
  return getVariantsUsingField(field, allVariants).length === 0;
}

export function getVariantsUsingField(
  field: FormField,
  allVariants: ServiceVariantToolbarItem[]
): ServiceVariantToolbarItem[] {
  if (field.type === "divider" || allVariants.length === 0) return [];
  return allVariants.filter((v) => isFieldApplicableForVariant(field, v.name, v.id));
}

export function getVariantsUsingSection(
  headerField: FormField | null,
  childFields: FormField[],
  allVariants: ServiceVariantToolbarItem[]
): ServiceVariantToolbarItem[] {
  if (allVariants.length === 0) return [];
  return allVariants.filter((v) => {
    if (headerField && !isFieldApplicableForVariant(headerField, v.name, v.id)) {
      return false;
    }
    const realChildren = childFields.filter((cf) => cf.type !== "divider");
    if (realChildren.length === 0) {
      return headerField ? isFieldApplicableForVariant(headerField, v.name, v.id) : false;
    }
    return realChildren.some((cf) => isFieldApplicableForVariant(cf, v.name, v.id));
  });
}

/**
 * Extracts all field/section IDs from the last persisted form snapshot JSON.
 * Newly added (unsaved) fields and sections will not be in this set, so they can be
 * deleted immediately in "All Sections & Fields" without triggering a multi-variant lock.
 */
export function extractSavedFieldIds(originalFormJson: string | null): ReadonlySet<string> {
  if (!originalFormJson) return new Set<string>();
  try {
    const parsed: unknown = JSON.parse(originalFormJson);
    if (!isFormSchema(parsed)) return new Set<string>();
    return new Set(parsed.fields.map((f) => f.id));
  } catch {
    return new Set<string>();
  }
}

/**
 * Returns the Service Variants blocking deletion of a field in "All Sections & Fields".
 * Unsaved newly added fields (absent from `savedFieldIds`) are never blocked.
 */
export function getBlockingVariantsForFieldDeletion(
  field: FormField,
  allVariants: ServiceVariantToolbarItem[],
  savedFieldIds?: ReadonlySet<string>
): ServiceVariantToolbarItem[] {
  if (field.type === "divider") return [];
  if (savedFieldIds !== undefined && !savedFieldIds.has(field.id)) {
    return [];
  }
  return getVariantsUsingField(field, allVariants);
}

/**
 * Returns the Service Variants blocking deletion of a section in "All Sections & Fields".
 * Brand-new unsaved sections (whose header and children are all absent from `savedFieldIds`)
 * are immediately deletable without locking.
 */
export function getBlockingVariantsForSectionDeletion(
  headerField: FormField | null,
  childFields: FormField[],
  allVariants: ServiceVariantToolbarItem[],
  savedFieldIds?: ReadonlySet<string>
): ServiceVariantToolbarItem[] {
  if (allVariants.length === 0) return [];
  if (savedFieldIds !== undefined) {
    const savedHeader = headerField && savedFieldIds.has(headerField.id) ? headerField : null;
    const savedChildren = childFields.filter((cf) => cf.type !== "divider" && savedFieldIds.has(cf.id));
    if (!savedHeader && savedChildren.length === 0) {
      return [];
    }
    return getVariantsUsingSection(savedHeader, savedChildren, allVariants);
  }
  return getVariantsUsingSection(headerField, childFields, allVariants);
}

export function findVariantOverrideEntry(
  overrides: Record<string, FieldVariantOverride> | undefined,
  selectedVariant: string,
  selectedVariantId?: string | null
): FieldVariantOverride | undefined {
  if (!overrides || !selectedVariant || selectedVariant === "ALL") return undefined;

  // 1. Prefer exact ServiceVariant.Id (GUID) key first
  if (selectedVariantId && selectedVariantId.trim().length > 0) {
    const idLower = selectedVariantId.trim().toLowerCase();
    for (const [key, val] of Object.entries(overrides)) {
      if (key.trim().toLowerCase() === idLower) {
        return val;
      }
    }
  }

  // 2. Exact display name key
  if (selectedVariant in overrides) return overrides[selectedVariant];

  // 3. Fallback matching (skipping other variants' GUID keys)
  for (const [key, val] of Object.entries(overrides)) {
    if (variantNamesMatch(key, selectedVariant, selectedVariantId)) {
      return val;
    }
  }
  return undefined;
}

export function resolveFieldForVariant(
  field: FormField,
  selectedVariant: string,
  selectedVariantId?: string | null
): FormField {
  if (!selectedVariant || selectedVariant === "ALL") return field;
  if (field.type === "section-header") {
    let customTitle: string | undefined;
    if (selectedVariantId && field.variantTitles) {
      const idLower = selectedVariantId.trim().toLowerCase();
      for (const [k, v] of Object.entries(field.variantTitles)) {
        if (k.trim().toLowerCase() === idLower) {
          customTitle = v;
          break;
        }
      }
    }
    if (!customTitle) {
      customTitle = field.variantTitles?.[selectedVariant];
    }
    if (!customTitle && field.variantTitles) {
      for (const [k, v] of Object.entries(field.variantTitles)) {
        if (variantNamesMatch(k, selectedVariant, selectedVariantId)) {
          customTitle = v;
          break;
        }
      }
    }
    if (customTitle) {
      return { ...field, label: customTitle, sectionTitle: customTitle };
    }
    return field;
  }

  const ov = findVariantOverrideEntry(field.variantOverrides, selectedVariant, selectedVariantId);
  if (!ov) return field;

  return {
    ...field,
    label: ov.label !== undefined ? ov.label : field.label,
    required: ov.required !== undefined ? ov.required : field.required,
    placeholder: ov.placeholder !== undefined ? ov.placeholder : field.placeholder,
    helpText: ov.helpText !== undefined ? ov.helpText : field.helpText,
    options: ov.options !== undefined ? ov.options : field.options,
  };
}

export function applyVariantPropertyOverride(
  field: FormField,
  selectedVariant: string,
  updates: Partial<FormField>
): FormField {
  if (!selectedVariant || selectedVariant === "ALL") {
    return { ...field, ...updates };
  }

  // Structural/global constraints (min/max/cols/repeaterColumns) still apply on field if edited,
  // while label/required/placeholder/helpText/options isolate cleanly into variantOverrides[selectedVariant].
  const prevOverrides = field.variantOverrides ?? {};
  let existingKey = selectedVariant;
  for (const k of Object.keys(prevOverrides)) {
    if (variantNamesMatch(k, selectedVariant)) {
      existingKey = k;
      break;
    }
  }

  const currentEntry: FieldVariantOverride = { ...(prevOverrides[existingKey] ?? {}) };
  if ("label" in updates && updates.label !== undefined) {
    if (updates.label === field.label) delete currentEntry.label;
    else currentEntry.label = updates.label;
  }
  if ("required" in updates && updates.required !== undefined) {
    if (updates.required === field.required) delete currentEntry.required;
    else currentEntry.required = updates.required;
  }
  if ("placeholder" in updates) {
    if (updates.placeholder === field.placeholder) delete currentEntry.placeholder;
    else currentEntry.placeholder = updates.placeholder;
  }
  if ("helpText" in updates) {
    if (updates.helpText === field.helpText) delete currentEntry.helpText;
    else currentEntry.helpText = updates.helpText;
  }
  if ("options" in updates && updates.options !== undefined) {
    currentEntry.options = updates.options;
  }

  const nextOverrides: Record<string, FieldVariantOverride> = { ...prevOverrides };
  const hasAnyOverrideProp =
    currentEntry.label !== undefined ||
    currentEntry.required !== undefined ||
    currentEntry.placeholder !== undefined ||
    currentEntry.helpText !== undefined ||
    currentEntry.options !== undefined;

  if (hasAnyOverrideProp) {
    nextOverrides[existingKey] = currentEntry;
  } else {
    delete nextOverrides[existingKey];
  }

  const passthroughUpdates: Partial<FormField> = { ...updates };
  delete passthroughUpdates.label;
  delete passthroughUpdates.required;
  delete passthroughUpdates.placeholder;
  delete passthroughUpdates.helpText;
  delete passthroughUpdates.options;

  return {
    ...field,
    ...passthroughUpdates,
    variantOverrides: Object.keys(nextOverrides).length > 0 ? nextOverrides : undefined,
  };
}

export function isExclusiveToVariant(
  field: FormField,
  variantName: string,
  variantId?: string | null
): boolean {
  if (!variantName || variantName === "ALL") return false;
  const cond =
    field.condition ??
    (field.visibilityCondition ? parseFieldCondition(field.visibilityCondition) : undefined);
  if (!cond?.variants || cond.variants.length === 0) return false;
  const nonUuidTokens = cond.variants.filter((v) => !UUID_PATTERN.test(v.trim()));
  const checkList = nonUuidTokens.length > 0 ? nonUuidTokens : cond.variants;
  return checkList.every((v) => variantNamesMatch(v, variantName, variantId));
}

export function excludeVariantFromField(
  field: FormField,
  variantName: string,
  _allVariantNames: string[]
): FormField {
  const cond =
    field.condition ??
    (field.visibilityCondition ? parseFieldCondition(field.visibilityCondition) : undefined);

  // If field was scoped via explicit `variants`, remove `variantName` (setting `__NONE__` when 0 variants remain
  // so it stays visible in "All Sections & Fields" as an unused/deletable field!)
  if (cond?.variants && cond.variants.length > 0) {
    const remaining = cond.variants.filter((v) => !variantNamesMatch(v, variantName));
    const updatedCond: FieldCondition = {
      ...cond,
      variants: remaining.length > 0 ? remaining : ["__NONE__"],
    };
    return { ...field, condition: updatedCond, visibilityCondition: JSON.stringify(updatedCond) };
  }

  const prevExcluded = cond?.excludedVariants ?? [];
  const nextExcluded = prevExcluded.some((v) => variantNamesMatch(v, variantName))
    ? prevExcluded
    : [...prevExcluded, variantName];

  const updatedCond: FieldCondition = {
    ...cond,
    variants: undefined,
    excludedVariants: nextExcluded,
    applicationTypes: undefined,
  };
  return { ...field, condition: updatedCond, visibilityCondition: JSON.stringify(updatedCond) };
}

export function deleteFieldOrSectionForVariant(
  fields: FormField[],
  id: string,
  selectedVariant: string,
  allVariantNames: string[]
): FormField[] {
  if (!selectedVariant || selectedVariant === "ALL") return deleteFieldWithSection(fields, id);

  const processBlock = (block: FormField[]): FormField[] => {
    return block.map((f) =>
      isFieldApplicableForVariant(f, selectedVariant)
        ? excludeVariantFromField(f, selectedVariant, allVariantNames)
        : f
    );
  };

  if (id === "default-section") {
    let firstIdx = 0;
    while (firstIdx < fields.length && fields[firstIdx].type !== "section-header") firstIdx++;
    return [...processBlock(fields.slice(0, firstIdx)), ...fields.slice(firstIdx)];
  }

  const fromIndex = fields.findIndex((f) => f.id === id);
  if (fromIndex < 0) return fields;

  const targetField = fields[fromIndex];
  if (targetField.type === "section-header") {
    let blockEnd = fromIndex + 1;
    while (blockEnd < fields.length && fields[blockEnd].type !== "section-header") blockEnd++;
    return [
      ...fields.slice(0, fromIndex),
      ...processBlock(fields.slice(fromIndex, blockEnd)),
      ...fields.slice(blockEnd),
    ];
  }

  return fields.map((f) =>
    f.id === id ? excludeVariantFromField(f, selectedVariant, allVariantNames) : f
  );
}

export function resetVariantToBaseFields(
  fields: FormField[],
  selectedVariant: string,
  _allVariantNames: string[]
): FormField[] {
  if (!selectedVariant || selectedVariant === "ALL") return fields;

  return fields
    .filter((f) => !isExclusiveToVariant(f, selectedVariant))
    .map((f) => {
      let cur = f;
      if (f.variantTitles) {
        const restTitles: Record<string, string> = {};
        for (const [k, v] of Object.entries(f.variantTitles)) {
          if (!variantNamesMatch(k, selectedVariant)) restTitles[k] = v;
        }
        cur = { ...cur, variantTitles: Object.keys(restTitles).length > 0 ? restTitles : undefined };
      }
      if (cur.variantOverrides) {
        const restOverrides: Record<string, FieldVariantOverride> = {};
        for (const [k, v] of Object.entries(cur.variantOverrides)) {
          if (!variantNamesMatch(k, selectedVariant)) restOverrides[k] = v;
        }
        cur = { ...cur, variantOverrides: Object.keys(restOverrides).length > 0 ? restOverrides : undefined };
      }
      const cond =
        cur.condition ??
        (cur.visibilityCondition ? parseFieldCondition(cur.visibilityCondition) : undefined);
      if (!cond) return cur;

      const nextExcluded = (cond.excludedVariants ?? []).filter(
        (v) => !variantNamesMatch(v, selectedVariant)
      );
      const activeVariants = (cond.variants ?? []).filter(
        (v) => v !== "__NONE__" && !variantNamesMatch(v, selectedVariant)
      );

      const nextCond: FieldCondition = {
        ...cond,
        variants: activeVariants.length > 0 ? activeVariants : undefined,
        excludedVariants: nextExcluded.length > 0 ? nextExcluded : undefined,
      };

      const hasAnyRule = Boolean(
        nextCond.variants?.length ||
          nextCond.excludedVariants?.length ||
          nextCond.applicationTypes?.length ||
          nextCond.serviceCodes?.length ||
          nextCond.services?.length ||
          nextCond.elements?.length ||
          nextCond.applicantTypes?.length ||
          nextCond.fieldDependencies?.length
      );
      return {
        ...cur,
        condition: hasAnyRule ? nextCond : undefined,
        visibilityCondition: hasAnyRule ? JSON.stringify(nextCond) : undefined,
      };
    });
}

function describeFieldModification(prev: FormField, cur: FormField): string | null {
  const labelChanged =
    (cur.label || "").trim() !== (prev.label || "").trim() ||
    (cur.sectionTitle || "").trim() !== (prev.sectionTitle || "").trim();
  const reqChanged = Boolean(cur.required) !== Boolean(prev.required);
  const typeChanged = cur.type !== prev.type;
  const colsChanged = (cur.cols ?? 2) !== (prev.cols ?? 2);
  const optsChanged = JSON.stringify(cur.options ?? []) !== JSON.stringify(prev.options ?? []);
  const repColsChanged =
    JSON.stringify(cur.repeaterColumns ?? []) !== JSON.stringify(prev.repeaterColumns ?? []);
  const phOrHelpChanged =
    (cur.placeholder ?? "") !== (prev.placeholder ?? "") ||
    (cur.helpText ?? "") !== (prev.helpText ?? "") ||
    (cur.defaultValue ?? "") !== (prev.defaultValue ?? "");
  const boundsChanged =
    cur.min !== prev.min ||
    cur.max !== prev.max ||
    cur.minLength !== prev.minLength ||
    cur.maxLength !== prev.max ||
    JSON.stringify(cur.accessPolicy ?? null) !== JSON.stringify(prev.accessPolicy ?? null);

  if (
    !labelChanged &&
    !reqChanged &&
    !typeChanged &&
    !colsChanged &&
    !optsChanged &&
    !repColsChanged &&
    !phOrHelpChanged &&
    !boundsChanged
  ) {
    return null;
  }

  if (labelChanged) {
    return `Renamed "${prev.sectionTitle || prev.label}" → "${cur.sectionTitle || cur.label}"`;
  }
  if (optsChanged || repColsChanged) {
    return `Updated options/columns on "${cur.sectionTitle || cur.label}"`;
  }
  if (reqChanged && !typeChanged && !colsChanged && !phOrHelpChanged && !boundsChanged) {
    return `Marked "${cur.sectionTitle || cur.label}" as ${cur.required ? "required" : "optional"}`;
  }
  return `Updated properties on "${cur.sectionTitle || cur.label}"`;
}

export function buildFormChangeSummary(
  originalForm: FormSchema | null,
  updatedForm: FormSchema,
  masterBaseForm?: FormSchema | null
): string[] {
  if (!originalForm) return [];

  const origById = new Map<string, FormField>();
  for (const f of originalForm.fields) {
    origById.set(f.id, f);
  }
  const curById = new Map<string, FormField>();
  for (const f of updatedForm.fields) {
    curById.set(f.id, f);
  }
  const masterIds = new Set<string>(
    (masterBaseForm?.fields ?? []).map((f) => f.id)
  );

  const summary: string[] = [];

  for (const cur of updatedForm.fields) {
    if (cur.type === "divider") continue;
    const prev = origById.get(cur.id);
    const kind = cur.type === "section-header" ? "section" : "field";
    const name = cur.sectionTitle || cur.label || "Untitled";
    if (!prev) {
      if (masterIds.has(cur.id)) {
        summary.push(`Added ${kind} "${name}" from Master Fields`);
      } else {
        summary.push(`Added new ${kind} "${name}"`);
      }
      continue;
    }

    const modDesc = describeFieldModification(prev, cur);
    if (modDesc !== null) {
      summary.push(modDesc);
    }
  }

  for (const prev of originalForm.fields) {
    if (prev.type === "divider") continue;
    if (!curById.has(prev.id)) {
      const kind = prev.type === "section-header" ? "section" : "field";
      const name = prev.sectionTitle || prev.label || "Untitled";
      summary.push(`Removed ${kind} "${name}"`);
    }
  }

  return summary;
}

export function detectSharedChangesImpact(
  originalForm: FormSchema | null,
  updatedForm: FormSchema,
  allVariants: ServiceVariantToolbarItem[],
  customizedVariantNames: string[]
): SharedChangesImpact {
  if (!originalForm || allVariants.length === 0) {
    return {
      hasSharedUpdates: false,
      modifiedItems: [],
      affectedVariantNames: [],
      affectedCustomizedVariantNames: [],
    };
  }

  const origById = new Map<string, FormField>();
  for (const f of originalForm.fields) {
    origById.set(f.id, f);
  }

  const modifiedItems: string[] = [];
  const affectedSet = new Set<string>();

  for (const cur of updatedForm.fields) {
    if (cur.type === "divider") continue;
    const prev = origById.get(cur.id);
    const usingVariants = getVariantsUsingField(cur, allVariants);
    if (usingVariants.length === 0) continue;

    if (!prev) {
      modifiedItems.push(`Added ${cur.type === "section-header" ? "section" : "field"} "${cur.sectionTitle || cur.label}"`);
      for (const v of usingVariants) affectedSet.add(v.name);
      continue;
    }

    const modDesc = describeFieldModification(prev, cur);
    if (modDesc !== null) {
      modifiedItems.push(modDesc);
      for (const v of usingVariants) affectedSet.add(v.name);
    }
  }

  // Note: Removing a field/section from Master does NOT remove it from connected services
  // that already use it (services preserve their existing copy), so master-only removals do not
  // require variant propagation confirmation on Save.

  const affectedVariantNames = Array.from(affectedSet);
  const affectedCustomizedVariantNames = affectedVariantNames.filter((vName) =>
    customizedVariantNames.some((cv) => variantNamesMatch(cv, vName))
  );

  return {
    hasSharedUpdates: modifiedItems.length > 0 && affectedVariantNames.length > 0,
    modifiedItems,
    affectedVariantNames,
    affectedCustomizedVariantNames,
  };
}

/**
 * Detects whether edits made inside a specific Service Variant modify any shared Master field
 * that is also used by one or more OTHER Service Variants.
 * Only edits to existing fields present in both the variant and Master trigger propagation choice;
 * variant-only additions, restorations, and removals stay strictly scoped to the current variant.
 */
export function detectVariantSaveImpact(
  originalForm: FormSchema | null,
  updatedForm: FormSchema,
  masterBaseForm: FormSchema | null | undefined,
  selectedVariant: string,
  allVariants: ServiceVariantToolbarItem[],
  customizedVariantNames: string[],
  selectedVariantId?: string | null
): SharedChangesImpact {
  if (
    !originalForm ||
    !masterBaseForm ||
    !selectedVariant ||
    selectedVariant === "ALL" ||
    allVariants.length <= 1
  ) {
    return {
      hasSharedUpdates: false,
      modifiedItems: [],
      affectedVariantNames: [],
      affectedCustomizedVariantNames: [],
    };
  }

  const origById = new Map<string, FormField>();
  for (const f of originalForm.fields) {
    origById.set(f.id, f);
  }

  const masterById = new Map<string, FormField>();
  for (const mf of masterBaseForm.fields) {
    masterById.set(mf.id, mf);
  }

  const modifiedItems: string[] = [];
  const affectedSet = new Set<string>();
  const selectedIdLower = selectedVariantId?.trim().toLowerCase() ?? "";
  const selectedNameLower = selectedVariant.trim().toLowerCase();

  for (const cur of updatedForm.fields) {
    if (cur.type === "divider" || cur.type === "section-header") continue;
    const prev = origById.get(cur.id);
    if (!prev) continue;

    const modDesc = describeFieldModification(prev, cur);
    if (modDesc === null) continue;

    const masterField = masterById.get(cur.id);
    if (!masterField) continue;

    const otherUsingVariants = getVariantsUsingField(masterField, allVariants).filter((v) => {
      if (selectedIdLower.length > 0 && v.id && v.id.trim().toLowerCase() === selectedIdLower) {
        return false;
      }
      if (v.name.trim().toLowerCase() === selectedNameLower) {
        return false;
      }
      return !variantNamesMatch(v.name, selectedVariant, selectedVariantId);
    });
    if (otherUsingVariants.length === 0) continue;

    modifiedItems.push(modDesc);
    for (const v of otherUsingVariants) {
      affectedSet.add(v.name);
    }
  }

  const affectedVariantNames = Array.from(affectedSet);
  const affectedCustomizedVariantNames = affectedVariantNames.filter((vName) =>
    customizedVariantNames.some((cv) => cv.trim().toLowerCase() === vName.trim().toLowerCase())
  );

  return {
    hasSharedUpdates: modifiedItems.length > 0 && affectedVariantNames.length > 0,
    modifiedItems,
    affectedVariantNames,
    affectedCustomizedVariantNames,
  };
}
