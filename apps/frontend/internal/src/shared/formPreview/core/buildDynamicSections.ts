/**
 * buildDynamicSections.ts
 *
 * Shared section-building engine used by Internal Queue Evaluator record review.
 *
 * Evaluates per-service-variant conditional visibility, role-based access policy,
 * repeatable section instances, and repeater column schemas so each application
 * preview strictly reflects only what is included in the application form.
 */

import {
  formatDisplayScalar,
  parseFormDisplayOptions,
  parseSectionInstancesSafe,
} from '@edge/api';
import {
  DynamicSectionGroup,
  FormFieldValue,
  BuildDynamicSectionsOptions,
  BuildDynamicSectionsResult,
  PreviewRepeaterColumnCondition,
  PreviewRepeaterColumnDef,
} from './formPreviewTypes';
import {
  isUnrelatedSection,
  isRemovedAmateurSection,
  isApplicantParticularField,
  isSignatureOrDeclarationField,
  isJurisdictionOrVariantField,
  isRemovedAmateurField,
  isRemovedVasField,
  isRepeaterSubField,
  isSuppressedValue,
} from './formPreviewFieldCheckers';
import { getSectionIcon, getSectionAccentColor, isRecord } from './formPreviewHelpers';

export type PreviewRawField = {
  id?: string;
  fieldId?: string;
  fieldKey?: string;
  label?: string;
  type?: string | null;
  fieldType?: string | null;
  options?: unknown[];
  validationRules?: string | null;
  visibilityCondition?: string | null;
  repeaterColumns?: unknown[];
};

export type PreviewRawSection = {
  id?: string;
  key?: string;
  title?: string;
  metadataJson?: string | null;
  visibilityCondition?: string | null;
  fields?: PreviewRawField[];
};

type ServiceFormSchema = {
  sections?: PreviewRawSection[];
};

type AccessMode = 'client_editable' | 'client_readonly' | 'evaluator_only' | 'readonly_all';

function parseJsonObjectSafe(raw?: string | null): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    let parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed === 'string' && parsed.trim().startsWith('{')) {
      parsed = JSON.parse(parsed.trim());
    }
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function parseAccessModeFromUnknown(raw: unknown): AccessMode | undefined {
  if (!isRecord(raw)) return undefined;
  const mode = typeof raw['mode'] === 'string' ? raw['mode'].trim().toLowerCase() : '';
  if (
    mode === 'client_editable' ||
    mode === 'client_readonly' ||
    mode === 'evaluator_only' ||
    mode === 'readonly_all'
  ) {
    return mode;
  }
  return undefined;
}

function extractSectionAccessMode(section: PreviewRawSection): AccessMode | undefined {
  const secMeta = parseJsonObjectSafe(section.metadataJson);
  if (secMeta) {
    const mode = parseAccessModeFromUnknown(secMeta['accessPolicy']);
    if (mode !== undefined) return mode;
  }
  const firstRules = parseJsonObjectSafe(section.fields?.[0]?.validationRules);
  if (firstRules) {
    const mode = parseAccessModeFromUnknown(firstRules['sectionAccessPolicy']);
    if (mode !== undefined) return mode;
  }
  return undefined;
}

function extractFieldAccessMode(
  field: PreviewRawField,
  sectionAccessMode?: AccessMode
): AccessMode | undefined {
  const rulesObj = parseJsonObjectSafe(field.validationRules);
  if (rulesObj) {
    const mode = parseAccessModeFromUnknown(rulesObj['accessPolicy']);
    if (mode !== undefined) return mode;
  }
  return sectionAccessMode;
}

function extractFieldDefaultValue(validationRules?: string | null): string | undefined {
  const rulesObj = parseJsonObjectSafe(validationRules);
  if (!rulesObj) return undefined;
  const raw =
    typeof rulesObj['defaultValue'] === 'string'
      ? rulesObj['defaultValue']
      : typeof rulesObj['standardValue'] === 'string'
      ? rulesObj['standardValue']
      : undefined;
  return raw !== undefined && raw.trim().length > 0 ? raw.trim() : undefined;
}

function parseRepeaterColumnCondition(raw: unknown): PreviewRepeaterColumnCondition | undefined {
  if (!isRecord(raw)) return undefined;
  const columnKey =
    typeof raw['columnKey'] === 'string'
      ? raw['columnKey'].trim()
      : typeof raw['fieldId'] === 'string'
      ? raw['fieldId'].trim()
      : typeof raw['fieldKey'] === 'string'
      ? raw['fieldKey'].trim()
      : '';
  if (!columnKey) return undefined;
  const rawOp = typeof raw['operator'] === 'string' ? raw['operator'].trim().toLowerCase() : 'equals';
  let operator: PreviewRepeaterColumnCondition['operator'] = 'equals';
  if (rawOp === 'not_equals' || rawOp === 'notequals' || rawOp === 'not equals') {
    operator = 'not_equals';
  } else if (rawOp === 'contains') {
    operator = 'contains';
  } else if (rawOp === 'is_not_empty' || rawOp === 'isnotempty') {
    operator = 'is_not_empty';
  } else if (rawOp === 'is_empty' || rawOp === 'isempty') {
    operator = 'is_empty';
  }
  const value = typeof raw['value'] === 'string' ? raw['value'] : undefined;
  return { columnKey, operator, value };
}

function parseRepeaterColumnsFromArray(rawArr: unknown[]): PreviewRepeaterColumnDef[] {
  const cols: PreviewRepeaterColumnDef[] = [];
  for (const item of rawArr) {
    if (!isRecord(item)) continue;
    const rawLabel = typeof item['label'] === 'string' ? item['label'].trim() : '';
    const key =
      (typeof item['key'] === 'string' && item['key'].trim()) ||
      (typeof item['id'] === 'string' && item['id'].trim()) ||
      (typeof item['name'] === 'string' && item['name'].trim()) ||
      (rawLabel.length > 0 ? rawLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') : '');
    const label = rawLabel || key;
    if (!key) continue;
    const type = typeof item['type'] === 'string' && item['type'].trim().length > 0 ? item['type'].trim() : undefined;
    const options = parseFormDisplayOptions(item['options']);
    const condition = parseRepeaterColumnCondition(item['condition']);
    cols.push({
      key,
      label: label || key,
      ...(type ? { type } : {}),
      ...(options.length > 0 ? { options } : {}),
      ...(condition ? { condition } : {}),
    });
  }
  return cols;
}

export function parseRepeaterColumnsFromField(
  field: Pick<PreviewRawField, 'validationRules' | 'repeaterColumns'>
): PreviewRepeaterColumnDef[] | undefined {
  if (Array.isArray(field.repeaterColumns) && field.repeaterColumns.length > 0) {
    const parsed = parseRepeaterColumnsFromArray(field.repeaterColumns);
    if (parsed.length > 0) return parsed;
  }
  const rulesObj = parseJsonObjectSafe(field.validationRules);
  if (!rulesObj) return undefined;
  const rawCols = Array.isArray(rulesObj['repeaterColumns'])
    ? rulesObj['repeaterColumns']
    : Array.isArray(rulesObj['columns'])
    ? rulesObj['columns']
    : null;
  if (!rawCols || rawCols.length === 0) return undefined;
  const parsed = parseRepeaterColumnsFromArray(rawCols);
  return parsed.length > 0 ? parsed : undefined;
}

function parseSectionInstancesEnvelope(rawVal: string): string[] | null {
  return parseSectionInstancesSafe(rawVal);
}

function toStringArray(val: unknown): string[] {
  if (typeof val === 'string' && val.trim().length > 0) {
    return [val.trim()];
  }
  if (Array.isArray(val)) {
    return val
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim());
  }
  return [];
}

function matchesPreviewVariant(
  ruleItem: string,
  variantName: string,
  variantId?: string | null
): boolean {
  const rTrim = ruleItem.trim();
  if (!rTrim || rTrim.toUpperCase() === '__NONE__') return false;

  if (variantId && variantId.trim().length > 0 && rTrim.toLowerCase() === variantId.trim().toLowerCase()) {
    return true;
  }

  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const rNorm = norm(rTrim);
  const vNorm = norm(variantName);
  if (!rNorm || !vNorm) return false;
  if (rNorm === vNorm) return true;

  const rParen = rTrim.match(/\(([^()]+)\)\s*$/);
  const vParen = variantName.match(/\(([^()]+)\)\s*$/);
  if (rParen && vParen && norm(rParen[1] ?? '') !== norm(vParen[1] ?? '')) {
    return false;
  }

  // Prevent conflicting application types (e.g. "renewal" containing substring "new", "unblock" containing "block")
  const exclusiveTokens = ['renewal', 'modification', 'upgrading', 'duplicate', 'certifiedtruecopy', 'unblock'];
  for (const tok of exclusiveTokens) {
    if (rNorm.includes(tok) !== vNorm.includes(tok)) {
      return false;
    }
  }

  if (Math.min(rNorm.length, vNorm.length) >= 4 && (rNorm.includes(vNorm) || vNorm.includes(rNorm))) {
    return true;
  }
  return false;
}

interface PreviewVariantContext {
  variantName: string;
  variantId?: string | null;
}

export function buildPreviewVariantContexts(
  options: Pick<
    BuildDynamicSectionsOptions,
    'selectedVariantName' | 'selectedVariantId' | 'secondaryVariantName' | 'secondaryVariantId' | 'includeModification' | 'includeDuplicate'
  >
): PreviewVariantContext[] {
  const contexts: PreviewVariantContext[] = [];
  const primaryName = (options.selectedVariantName || '').trim();
  const primaryId = (options.selectedVariantId || '').trim();
  if (primaryName.length > 0 || primaryId.length > 0) {
    contexts.push({
      variantName: primaryName,
      variantId: primaryId.length > 0 ? primaryId : null,
    });
  }

  const secondaryName = (options.secondaryVariantName || '').trim();
  const secondaryId = (options.secondaryVariantId || '').trim();
  if (Boolean(options.includeModification) || secondaryId.length > 0 || secondaryName.length > 0) {
    const resolvedModName = secondaryName.length > 0 ? secondaryName : 'Modification';
    contexts.push({
      variantName: resolvedModName,
      variantId: secondaryId.length > 0 ? secondaryId : null,
    });
    if (!resolvedModName.toLowerCase().includes('modification')) {
      contexts.push({
        variantName: 'Modification',
        variantId: secondaryId.length > 0 ? secondaryId : null,
      });
    }
  }

  if (Boolean(options.includeDuplicate)) {
    contexts.push({
      variantName: 'Duplicate',
      variantId: null,
    });
  }

  return contexts;
}

function resolvePreviewFieldLabel(
  field: { label?: string; validationRules?: string | null },
  variantContexts: PreviewVariantContext[]
): string {
  const baseLabel = field.label || '';
  if (variantContexts.length === 0) return baseLabel;
  const parsed = parseJsonObjectSafe(field.validationRules);
  if (parsed && isRecord(parsed['variantOverrides'])) {
    for (const ctx of variantContexts) {
      for (const [key, entry] of Object.entries(parsed['variantOverrides'])) {
        if (
          matchesPreviewVariant(key, ctx.variantName, ctx.variantId) &&
          isRecord(entry) &&
          typeof entry['label'] === 'string' &&
          entry['label'].trim()
        ) {
          return entry['label'].trim();
        }
      }
    }
  }
  return baseLabel;
}

function resolvePreviewSectionTitle(
  section: PreviewRawSection,
  sIdx: number,
  variantContexts: PreviewVariantContext[]
): string {
  const baseTitle = section.title || `Section ${sIdx + 1}`;
  if (variantContexts.length === 0) return baseTitle;
  const metaObj = parseJsonObjectSafe(section.metadataJson);
  if (metaObj && isRecord(metaObj['sectionVariantTitles'])) {
    for (const ctx of variantContexts) {
      for (const [key, titleVal] of Object.entries(metaObj['sectionVariantTitles'])) {
        if (matchesPreviewVariant(key, ctx.variantName, ctx.variantId) && typeof titleVal === 'string' && titleVal.trim()) {
          return titleVal.trim();
        }
      }
    }
  }
  const firstRules = parseJsonObjectSafe(section.fields?.[0]?.validationRules);
  if (firstRules && isRecord(firstRules['sectionVariantTitles'])) {
    for (const ctx of variantContexts) {
      for (const [key, titleVal] of Object.entries(firstRules['sectionVariantTitles'])) {
        if (matchesPreviewVariant(key, ctx.variantName, ctx.variantId) && typeof titleVal === 'string' && titleVal.trim()) {
          return titleVal.trim();
        }
      }
    }
  }
  return baseTitle;
}

function extractComparableValues(rawVal: string): string[] {
  const trimmed = rawVal.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .map((item) => formatDisplayScalar(item).toLowerCase().trim())
          .filter(Boolean);
      }
    } catch {
      // fall through
    }
  }
  if (trimmed.includes(',')) {
    return trimmed
      .split(',')
      .map((part) => part.toLowerCase().trim())
      .filter(Boolean);
  }
  return [trimmed.toLowerCase()];
}

export function extractEffectiveSectionConditions(section: PreviewRawSection): string[] {
  const result: string[] = [];
  const pushCond = (raw: unknown): boolean => {
    if (typeof raw === 'string' && raw.trim().length > 0) {
      const trimmed = raw.trim();
      if (!result.includes(trimmed)) result.push(trimmed);
      return true;
    }
    if (isRecord(raw) && Object.keys(raw).length > 0) {
      const serialized = JSON.stringify(raw);
      if (!result.includes(serialized)) result.push(serialized);
      return true;
    }
    return false;
  };

  // Authoritative precedence: section.visibilityCondition -> section.metadataJson -> legacy fields[0].validationRules
  if (pushCond(section.visibilityCondition)) {
    return result;
  }
  const metaObj = parseJsonObjectSafe(section.metadataJson);
  if (metaObj) {
    if (pushCond(metaObj['visibilityCondition']) || pushCond(metaObj['sectionVisibilityCondition'])) {
      return result;
    }
  }
  const firstRules = parseJsonObjectSafe(section.fields?.[0]?.validationRules);
  if (firstRules) {
    pushCond(firstRules['sectionVisibilityCondition']);
  }
  return result;
}

export function extractEffectiveFieldConditions(field: PreviewRawField): string[] {
  const result: string[] = [];
  const pushCond = (raw: unknown): boolean => {
    if (typeof raw === 'string' && raw.trim().length > 0) {
      const trimmed = raw.trim();
      if (!result.includes(trimmed)) result.push(trimmed);
      return true;
    }
    if (isRecord(raw) && Object.keys(raw).length > 0) {
      const serialized = JSON.stringify(raw);
      if (!result.includes(serialized)) result.push(serialized);
      return true;
    }
    return false;
  };

  // Authoritative precedence: field.visibilityCondition -> legacy field.validationRules.condition / visibilityCondition
  if (pushCond(field.visibilityCondition)) {
    return result;
  }
  const rulesObj = parseJsonObjectSafe(field.validationRules);
  if (rulesObj) {
    if (!pushCond(rulesObj['condition'])) {
      pushCond(rulesObj['visibilityCondition']);
    }
  }
  return result;
}

export function isSectionConditionVisibleForPreview(
  section: PreviewRawSection,
  options: BuildDynamicSectionsOptions
): boolean {
  const conditions = extractEffectiveSectionConditions(section);
  return conditions.every((cond) => evaluateConditionForPreview(cond, options));
}

export function isFieldConditionVisibleForPreview(
  field: PreviewRawField,
  options: BuildDynamicSectionsOptions
): boolean {
  const conditions = extractEffectiveFieldConditions(field);
  return conditions.every((cond) => evaluateConditionForPreview(cond, options));
}

function evaluateSinglePreviewDependency(
  item: Record<string, unknown>,
  formMap: Record<string, string>
): boolean | null {
  const targetField =
    typeof item['fieldKey'] === 'string' && item['fieldKey'].trim().length > 0
      ? item['fieldKey'].trim()
      : typeof item['fieldId'] === 'string' && item['fieldId'].trim().length > 0
      ? item['fieldId'].trim()
      : typeof item['field'] === 'string'
      ? item['field'].trim()
      : '';
  if (!targetField) return null;

  const expectedVal =
    typeof item['value'] === 'string' ? item['value'].toLowerCase().trim() : undefined;
  const expectedValues = toStringArray(item['values']).map((v) => v.toLowerCase().trim());
  const op =
    typeof item['operator'] === 'string' ? item['operator'].toLowerCase().trim() : 'equals';

  const rawActual = formMap[targetField] || formMap[targetField.toLowerCase()] || '';
  const actualLower = rawActual.toLowerCase().trim();
  const actualParts = extractComparableValues(rawActual);

  if (op === 'equals') {
    if (expectedVal === undefined) return true;
    return actualLower === expectedVal || actualParts.includes(expectedVal);
  }
  if (op === 'notequals' || op === 'not_equals') {
    if (expectedVal === undefined) return true;
    return !(actualLower === expectedVal || actualParts.includes(expectedVal));
  }
  if (op === 'contains') {
    if (expectedVal === undefined) return true;
    return actualLower.includes(expectedVal) || actualParts.some((p) => p.includes(expectedVal));
  }
  if (op === 'in') {
    const allowed =
      expectedValues.length > 0
        ? expectedValues
        : expectedVal
        ? expectedVal.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
    if (allowed.length === 0) return true;
    return allowed.some((a) => actualLower === a || actualParts.includes(a));
  }
  if (op === 'not_in' || op === 'notin') {
    const disallowed =
      expectedValues.length > 0
        ? expectedValues
        : expectedVal
        ? expectedVal.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
    if (disallowed.length === 0) return true;
    return !disallowed.some((a) => actualLower === a || actualParts.includes(a));
  }
  if (op === 'is_not_empty' || op === 'isnotempty') {
    return actualLower.length > 0 && actualParts.length > 0;
  }
  if (op === 'is_empty' || op === 'isempty') {
    return actualLower.length === 0 || actualParts.length === 0;
  }
  return true;
}

/**
 * Evaluates whether a section or field with a visibilityCondition JSON rule
 * is applicable to the currently viewed service variant and application context.
 */
export function evaluateConditionForPreview(
  conditionString: string | undefined | null,
  options: BuildDynamicSectionsOptions
): boolean {
  if (!conditionString || !conditionString.trim()) {
    return true;
  }

  const parsed = parseJsonObjectSafe(conditionString);
  if (!parsed) return true;

  const variantContexts = buildPreviewVariantContexts(options);
  const variantName = (options.selectedVariantName || '').toLowerCase().trim();
  const variantId = (options.selectedVariantId || '').toLowerCase().trim();
  const appType = (options.applicationType || '').toLowerCase().trim();
  const sTitle = (options.serviceTitle || '').toLowerCase().trim();
  const sName = (options.serviceName || '').toLowerCase().trim();
  const sCode = (options.serviceCode || '').toLowerCase().trim();
  const applicantType = (options.applicantType || '').toLowerCase().trim();

  // 1. Services constraint
  const services = toStringArray(parsed['services']);
  if (services.length > 0) {
    const matchesService = services.some((s) => {
      const sLower = s.toLowerCase().trim();
      return (
        sLower === sTitle ||
        sLower === sName ||
        sLower === sCode ||
        (sTitle.length > 0 && sTitle.includes(sLower)) ||
        (sLower.length > 0 && sLower.includes(sTitle))
      );
    });
    if (!matchesService) return false;
  }

  // 2. Service Codes constraint
  const serviceCodes = toStringArray(parsed['serviceCodes']);
  if (serviceCodes.length > 0) {
    const matchesCode = serviceCodes.some((c) => c.toLowerCase().trim() === sCode);
    if (!matchesCode) return false;
  }

  // 3. Service Variants constraint (union across primary + combined secondary variants)
  const variantsList = [
    ...toStringArray(parsed['variants']),
    ...toStringArray(parsed['variantType']),
    ...toStringArray(parsed['variantIds']),
    ...toStringArray(parsed['variantId']),
  ];
  if (variantsList.length > 0) {
    if (variantsList.every((v) => v.trim().toUpperCase() === '__NONE__')) {
      return false;
    }
    if (variantContexts.length === 0 && variantName.length === 0 && variantId.length === 0) {
      return false;
    }
    const matchesVariant = variantsList.some((v) =>
      variantContexts.length > 0
        ? variantContexts.some((ctx) => matchesPreviewVariant(v, ctx.variantName, ctx.variantId))
        : matchesPreviewVariant(v, variantName, variantId)
    );
    if (!matchesVariant) return false;
  }

  // 3b. Excluded Variants constraint (only exclude if EVERY active variant context is excluded)
  const excludedVariantsList = toStringArray(parsed['excludedVariants']);
  if (excludedVariantsList.length > 0) {
    if (excludedVariantsList.some((v) => v.trim().toUpperCase() === 'ALL')) {
      return false;
    }
    if (variantContexts.length > 0) {
      const allExcluded = variantContexts.every((ctx) =>
        excludedVariantsList.some((v) => matchesPreviewVariant(v, ctx.variantName, ctx.variantId))
      );
      if (allExcluded) return false;
    } else if (
      (variantName.length > 0 || variantId.length > 0) &&
      excludedVariantsList.some((v) => matchesPreviewVariant(v, variantName, variantId))
    ) {
      return false;
    }
  }

  // 4. Application Types constraint (including variantDescription alias; union across active variants)
  const appTypesList = [
    ...toStringArray(parsed['applicationTypes']),
    ...toStringArray(parsed['variantDescription']),
  ];
  if (appTypesList.length > 0) {
    const candidateNames = [
      appType,
      variantName,
      ...variantContexts.map((ctx) => ctx.variantName.toLowerCase().trim()),
    ].filter((s) => s.length > 0);
    const matchesAppType = appTypesList.some((t) => {
      const tLower = t.toLowerCase().trim();
      return candidateNames.some(
        (cand) => tLower === cand || cand.includes(tLower)
      );
    });
    if (!matchesAppType) return false;
  }

  // 5. Elements constraint (e.g. examinee classifications)
  const elements = toStringArray(parsed['elements']);
  if (elements.length > 0) {
    const candidateNames = [
      appType,
      variantName,
      ...variantContexts.map((ctx) => ctx.variantName.toLowerCase().trim()),
    ].filter((s) => s.length > 0);
    const matchesElement = elements.some((el) => {
      const elLower = el.toLowerCase().trim();
      return candidateNames.some(
        (cand) => elLower === cand || cand.includes(elLower)
      );
    });
    if (!matchesElement) return false;
  }

  // 6. Applicant Types constraint (individual / company)
  const applicantTypesList = [
    ...toStringArray(parsed['applicantTypes']),
    ...toStringArray(parsed['applicantType']),
  ];
  if (applicantTypesList.length > 0 && applicantType.length > 0) {
    const matchesApplicantType = applicantTypesList.some(
      (at) => at.toLowerCase().trim() === applicantType
    );
    if (!matchesApplicantType) return false;
  }

  // 7. Field Dependencies (fieldDependencies and dependsOn)
  const rawDeps = parsed['fieldDependencies'] || parsed['dependsOn'];
  const depList: Record<string, unknown>[] = Array.isArray(rawDeps)
    ? rawDeps.filter(isRecord)
    : rawDeps && isRecord(rawDeps)
    ? [rawDeps]
    : [];

  if (depList.length > 0) {
    const formMap = options.formValuesMap ?? {};
    const rawCombinator =
      typeof parsed['combinator'] === 'string' ? parsed['combinator'].trim().toUpperCase() : '';

    if (rawCombinator === 'OR') {
      const evalResults = depList
        .map((item) => evaluateSinglePreviewDependency(item, formMap))
        .filter((r): r is boolean => r !== null);
      if (evalResults.length > 0 && !evalResults.some(Boolean)) {
        return false;
      }
    } else if (rawCombinator === 'AND') {
      for (const item of depList) {
        const res = evaluateSinglePreviewDependency(item, formMap);
        if (res === false) return false;
      }
    } else {
      // Unspecified combinator: group multiple `equals` rules targeting the SAME parent field with OR
      // (so multi-option links on one dropdown work even on legacy saved forms), while AND-ing across distinct rules.
      const sameFieldEqualsGroups = new Map<string, Record<string, unknown>[]>();
      const standaloneRules: Record<string, unknown>[] = [];
      for (const item of depList) {
        const targetField =
          typeof item['fieldId'] === 'string'
            ? item['fieldId'].trim().toLowerCase()
            : typeof item['fieldKey'] === 'string'
            ? item['fieldKey'].trim().toLowerCase()
            : typeof item['field'] === 'string'
            ? item['field'].trim().toLowerCase()
            : '';
        const op =
          typeof item['operator'] === 'string' ? item['operator'].toLowerCase().trim() : 'equals';
        if (targetField && op === 'equals') {
          const existing = sameFieldEqualsGroups.get(targetField) ?? [];
          existing.push(item);
          sameFieldEqualsGroups.set(targetField, existing);
        } else {
          standaloneRules.push(item);
        }
      }

      for (const groupItems of sameFieldEqualsGroups.values()) {
        const groupResults = groupItems
          .map((item) => evaluateSinglePreviewDependency(item, formMap))
          .filter((r): r is boolean => r !== null);
        if (groupResults.length > 0 && !groupResults.some(Boolean)) {
          return false;
        }
      }
      for (const item of standaloneRules) {
        const res = evaluateSinglePreviewDependency(item, formMap);
        if (res === false) return false;
      }
    }
  }

  // 8. Behavior Rules (e.g., dropdown option triggers action: 'hide' - Row 93)
  const rawBehaviorRules = parsed['behaviorRules'];
  if (Array.isArray(rawBehaviorRules) && rawBehaviorRules.length > 0) {
    const formMap = options.formValuesMap ?? {};
    for (const rawRule of rawBehaviorRules) {
      if (!isRecord(rawRule)) continue;
      const action = typeof rawRule['action'] === 'string' ? rawRule['action'].trim().toLowerCase() : '';
      if (action !== 'hide') continue;
      const whenRaw = rawRule['when'] ?? rawRule['conditions'] ?? rawRule['fieldDependencies'];
      const whenList: Record<string, unknown>[] = Array.isArray(whenRaw)
        ? whenRaw.filter(isRecord)
        : isRecord(whenRaw)
        ? [whenRaw]
        : [];
      if (whenList.length === 0) continue;
      const combinator =
        typeof rawRule['combinator'] === 'string' ? rawRule['combinator'].trim().toUpperCase() : 'AND';
      const evalResults = whenList
        .map((cond) => evaluateSinglePreviewDependency(cond, formMap))
        .filter((r): r is boolean => r !== null);
      if (evalResults.length === 0) continue;
      const ruleTriggered =
        combinator === 'OR' ? evalResults.some(Boolean) : evalResults.every(Boolean);
      if (ruleTriggered) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Builds structured dynamic section groups from the service form schema
 * and a flat list of submitted field values.
 */
export function buildDynamicSections(
  form: ServiceFormSchema | null | undefined,
  formFieldValues: FormFieldValue[],
  options: BuildDynamicSectionsOptions = {}
): BuildDynamicSectionsResult {
  const {
    actorRole = 'evaluator',
    isAmateurCertService = false,
    isVasCertService = false,
    skipFieldIds = [],
    skipFieldLabels = [],
  } = options;

  const renderedIds = new Set<string>();

  // Prepare a lookup map of submitted values for fast dependency and match resolution
  const formFieldMap: Record<string, string> = {};
  for (const fv of formFieldValues) {
    if (fv.fieldKey) {
      formFieldMap[fv.fieldKey] = fv.value;
      formFieldMap[fv.fieldKey.toLowerCase().trim()] = fv.value;
    }
    if (fv.fieldId) {
      formFieldMap[fv.fieldId] = fv.value;
      formFieldMap[fv.fieldId.toLowerCase().trim()] = fv.value;
    }
    if (fv.fieldLabel) {
      formFieldMap[fv.fieldLabel] = fv.value;
      formFieldMap[fv.fieldLabel.toLowerCase().trim()] = fv.value;
    }
  }
  const schemaLabelCounts = new Map<string, number>();
  if (form?.sections && Array.isArray(form.sections)) {
    const previewVariantCtxs = buildPreviewVariantContexts(options);
    for (const sec of form.sections) {
      for (const f of sec.fields || []) {
        const baseLbl = (f.label || '').toLowerCase().trim();
        if (baseLbl.length > 0) {
          schemaLabelCounts.set(baseLbl, (schemaLabelCounts.get(baseLbl) ?? 0) + 1);
        }
        const resLbl = (resolvePreviewFieldLabel(f, previewVariantCtxs) || '').toLowerCase().trim();
        if (resLbl.length > 0 && resLbl !== baseLbl) {
          schemaLabelCounts.set(resLbl, (schemaLabelCounts.get(resLbl) ?? 0) + 1);
        }
      }
    }
  }
  const isUniquePreviewLabel = (lbl: string | undefined): boolean => {
    const norm = (lbl || '').toLowerCase().trim();
    return norm.length > 0 && schemaLabelCounts.get(norm) === 1;
  };

  if (form?.sections && Array.isArray(form.sections)) {
    for (const sec of form.sections) {
      for (const f of sec.fields || []) {
        if (typeof f.fieldKey !== 'string' || f.fieldKey.trim().length === 0) continue;
        const fKey = f.fieldKey.trim();
        const fid = f.fieldId || f.id || '';
        const val =
          (fid ? formFieldMap[fid] ?? formFieldMap[fid.toLowerCase().trim()] : undefined) ??
          (f.label && isUniquePreviewLabel(f.label)
            ? formFieldMap[f.label] ?? formFieldMap[f.label.toLowerCase().trim()]
            : undefined);
        if (val !== undefined) {
          formFieldMap[fKey] = val;
          formFieldMap[fKey.toLowerCase()] = val;
        }
      }
    }
  }

  const effectiveOptions: BuildDynamicSectionsOptions = {
    ...options,
    actorRole,
    formValuesMap: options.formValuesMap || formFieldMap,
  };

  // ── 1. Build structured sections from schema ──────────────────────────────

  const dynamicSectionsToRender: DynamicSectionGroup[] = [];

  if (form?.sections && Array.isArray(form.sections) && form.sections.length > 0) {
    const variantContexts = buildPreviewVariantContexts(options);

    form.sections.forEach((section, sIdx) => {
      const sectionKey = section.key || section.id || '';
      const sectionTitle = resolvePreviewSectionTitle(section, sIdx, variantContexts);
      const sectionAccessMode = extractSectionAccessMode(section);

      const markSectionRendered = () => {
        (section.fields || []).forEach((field) => {
          if (field.fieldId) {
            renderedIds.add(field.fieldId);
            renderedIds.add(field.fieldId.toLowerCase().trim());
          }
          if (field.id) {
            renderedIds.add(field.id);
            renderedIds.add(field.id.toLowerCase().trim());
          }
          if (field.label) {
            renderedIds.add(field.label);
            renderedIds.add(field.label.toLowerCase().trim());
          }
        });
      };

      // Hide evaluator-only sections when previewing as client
      if (actorRole === 'client' && sectionAccessMode === 'evaluator_only') {
        markSectionRendered();
        return;
      }

      // Allow explicitly configured evaluator sections (e.g. "For NTC Official Use Only") on Internal
      const isExplicitEvaluatorSection =
        actorRole === 'evaluator' &&
        (sectionAccessMode === 'evaluator_only' || sectionAccessMode === 'client_readonly');

      if (
        !isExplicitEvaluatorSection &&
        (isUnrelatedSection(sectionTitle) ||
          isUnrelatedSection(sectionKey) ||
          sectionKey.toLowerCase().trim() === 'additionalspecifications' ||
          sectionTitle.toLowerCase().trim() === 'additional technical specifications')
      ) {
        markSectionRendered();
        return;
      }

      if (isAmateurCertService && (isRemovedAmateurSection(sectionTitle) || isRemovedAmateurSection(sectionKey))) {
        markSectionRendered();
        return;
      }

      // Check section-level conditional visibility (section.visibilityCondition + metadataJson + legacy first field)
      if (!isSectionConditionVisibleForPreview(section, effectiveOptions)) {
        markSectionRendered();
        return;
      }

      const matchedFields = (section.fields || []).map((field) => {
        const fieldId = field.fieldId || field.id || '';
        const fieldLabel = field.label || '';
        const idLower = fieldId.toLowerCase().trim();
        const labelLower = fieldLabel.toLowerCase().trim();
        const resolvedLabel = resolvePreviewFieldLabel(field, variantContexts) || fieldLabel;
        const resolvedLabelLower = resolvedLabel.toLowerCase().trim();

        const fKeyLower =
          typeof field.fieldKey === 'string' && field.fieldKey.trim().length > 0
            ? field.fieldKey.trim().toLowerCase()
            : '';

        // Pass 1: Strict match by fieldId / id / fieldKey
        const exactMatchedFv = formFieldValues.find((fv) => {
          const fvId = (fv.fieldId || '').toLowerCase().trim();
          const fvKey = typeof fv.fieldKey === 'string' ? fv.fieldKey.toLowerCase().trim() : '';
          return (
            (idLower.length > 0 && fvId === idLower) ||
            (field.id && fvId === field.id.toLowerCase().trim()) ||
            (field.fieldId && fvId === field.fieldId.toLowerCase().trim()) ||
            (fKeyLower.length > 0 && (fvKey === fKeyLower || fvId === fKeyLower))
          );
        });

        // Pass 2: Label fallback ONLY when the schema label is unique (never cross-contaminate duplicate labels)
        const matchedFv =
          exactMatchedFv ??
          formFieldValues.find((fv) => {
            const fvLbl = (fv.fieldLabel || '').toLowerCase().trim();
            if (fvLbl.length === 0) return false;
            return (
              (isUniquePreviewLabel(fieldLabel) && fvLbl === labelLower) ||
              (isUniquePreviewLabel(resolvedLabel) && fvLbl === resolvedLabelLower)
            );
          });

        const parsedInstances = matchedFv?.value ? parseSectionInstancesEnvelope(matchedFv.value) : null;
        const accessMode = extractFieldAccessMode(field, sectionAccessMode);
        const isEvaluatorManaged =
          actorRole === 'evaluator' &&
          (accessMode === 'client_readonly' || accessMode === 'evaluator_only');

        const fieldType =
          (typeof field.type === 'string' && field.type.trim().length > 0 ? field.type.trim() : undefined) ??
          (typeof field.fieldType === 'string' && field.fieldType.trim().length > 0 ? field.fieldType.trim() : undefined);
        const fieldOptions = parseFormDisplayOptions(field.options, field.validationRules);

        return {
          field,
          fieldId,
          fieldLabel,
          fieldType,
          fieldOptions,
          idLower,
          labelLower,
          resolvedLabel,
          matchedFv,
          parsedInstances,
          repeaterColumns: parseRepeaterColumnsFromField(field),
          accessMode,
          isEvaluatorManaged,
        };
      });

      let maxInstances = 0;
      for (const mf of matchedFields) {
        if (mf.parsedInstances && mf.parsedInstances.length > maxInstances) {
          maxInstances = mf.parsedInstances.length;
        }
      }

      const isFieldStaticallyExcluded = (mf: (typeof matchedFields)[number]): boolean => {
        if (actorRole === 'client' && mf.accessMode === 'evaluator_only') {
          return true;
        }
        if (
          skipFieldIds.some((s) => mf.idLower === s.toLowerCase()) ||
          skipFieldLabels.some((s) => mf.labelLower === s.toLowerCase())
        ) {
          return true;
        }
        if (
          isApplicantParticularField(mf.fieldLabel) ||
          isApplicantParticularField(mf.fieldId) ||
          isSignatureOrDeclarationField(mf.fieldLabel) ||
          isSignatureOrDeclarationField(mf.fieldId) ||
          isJurisdictionOrVariantField(mf.fieldLabel) ||
          isJurisdictionOrVariantField(mf.fieldId) ||
          isRepeaterSubField(mf.fieldLabel, mf.fieldId)
        ) {
          return true;
        }
        return false;
      };

      const markFieldRendered = (mf: (typeof matchedFields)[number]) => {
        if (mf.fieldId) {
          renderedIds.add(mf.fieldId);
          renderedIds.add(mf.idLower);
        }
        if (mf.fieldLabel) {
          renderedIds.add(mf.fieldLabel);
          renderedIds.add(mf.labelLower);
        }
        if (mf.matchedFv) {
          if (mf.matchedFv.fieldId) {
            renderedIds.add(mf.matchedFv.fieldId);
            renderedIds.add(mf.matchedFv.fieldId.toLowerCase().trim());
          }
          if (mf.matchedFv.fieldLabel) {
            renderedIds.add(mf.matchedFv.fieldLabel);
            renderedIds.add(mf.matchedFv.fieldLabel.toLowerCase().trim());
          }
        }
      };

      if (maxInstances > 0) {
        for (let instIdx = 0; instIdx < maxInstances; instIdx++) {
          const instValuesMap: Record<string, string> = { ...(effectiveOptions.formValuesMap || {}) };
          for (const mf of matchedFields) {
            const instVal =
              mf.parsedInstances !== null
                ? mf.parsedInstances[instIdx] ?? ''
                : instIdx === 0
                ? mf.matchedFv?.value ?? ''
                : '';
            if (mf.fieldId) {
              instValuesMap[mf.fieldId] = instVal;
              instValuesMap[mf.idLower] = instVal;
            }
            if (mf.field.id) {
              instValuesMap[mf.field.id] = instVal;
              instValuesMap[mf.field.id.toLowerCase().trim()] = instVal;
            }
            if (typeof mf.field.fieldKey === 'string' && mf.field.fieldKey.trim().length > 0) {
              const fKey = mf.field.fieldKey.trim();
              instValuesMap[fKey] = instVal;
              instValuesMap[fKey.toLowerCase()] = instVal;
            }
            if (mf.fieldLabel && isUniquePreviewLabel(mf.fieldLabel)) {
              instValuesMap[mf.fieldLabel] = instVal;
              instValuesMap[mf.labelLower] = instVal;
            }
          }

          const instOptions: BuildDynamicSectionsOptions = {
            ...effectiveOptions,
            formValuesMap: instValuesMap,
          };

          const instFields: DynamicSectionGroup['fields'] = [];
          for (const mf of matchedFields) {
            if (isFieldStaticallyExcluded(mf)) continue;
            if (!isFieldConditionVisibleForPreview(mf.field, instOptions)) continue;
            const instVal =
              mf.parsedInstances !== null
                ? mf.parsedInstances[instIdx] ?? ''
                : instIdx === 0
                ? mf.matchedFv?.value ?? ''
                : '';
            if (instVal && !isSuppressedValue(instVal)) {
              instFields.push({
                fieldId: `${mf.fieldId}__inst_${instIdx}`,
                label: mf.resolvedLabel || mf.matchedFv?.fieldLabel || mf.fieldLabel,
                value: instVal.trim(),
                ...(mf.fieldType ? { fieldType: mf.fieldType } : {}),
                ...(mf.fieldOptions.length > 0 ? { options: mf.fieldOptions } : {}),
                ...(mf.repeaterColumns ? { repeaterColumns: mf.repeaterColumns } : {}),
              });
            } else if (mf.isEvaluatorManaged && (mf.resolvedLabel || mf.fieldLabel)) {
              const stdVal = extractFieldDefaultValue(mf.field.validationRules);
              instFields.push({
                fieldId: `${mf.fieldId}__inst_${instIdx}`,
                label: mf.resolvedLabel || mf.fieldLabel,
                value: stdVal ?? 'Pending Evaluator Input',
              });
            }
          }

          if (instFields.length > 0) {
            dynamicSectionsToRender.push({
              id: `${section.id || sectionKey || `sec-${sIdx}`}__inst_${instIdx}`,
              title: `${sectionTitle} #${instIdx + 1}`,
              icon: getSectionIcon(sectionTitle),
              accentColor: getSectionAccentColor(dynamicSectionsToRender.length),
              fields: instFields,
            });
          }
        }
        markSectionRendered();
        return;
      }

      // Standard (non-repeatable) section
      const sectionFields: DynamicSectionGroup['fields'] = [];
      for (const mf of matchedFields) {
        if (mf.idLower.length > 0 && renderedIds.has(mf.idLower)) {
          continue;
        }
        if (isFieldStaticallyExcluded(mf)) {
          markFieldRendered(mf);
          continue;
        }
        if (!isFieldConditionVisibleForPreview(mf.field, effectiveOptions)) {
          markFieldRendered(mf);
          continue;
        }

        if (mf.matchedFv?.value && !isSuppressedValue(mf.matchedFv.value)) {
          sectionFields.push({
            fieldId: mf.fieldId,
            label: mf.resolvedLabel || mf.matchedFv.fieldLabel,
            value: mf.matchedFv.value.trim(),
            ...(mf.fieldType ? { fieldType: mf.fieldType } : {}),
            ...(mf.fieldOptions.length > 0 ? { options: mf.fieldOptions } : {}),
            ...(mf.repeaterColumns ? { repeaterColumns: mf.repeaterColumns } : {}),
          });
          markFieldRendered(mf);
        } else if (mf.isEvaluatorManaged && (mf.resolvedLabel || mf.fieldLabel)) {
          const stdVal = extractFieldDefaultValue(mf.field.validationRules);
          sectionFields.push({
            fieldId: mf.fieldId,
            label: mf.resolvedLabel || mf.fieldLabel,
            value: stdVal ?? 'Pending Evaluator Input',
          });
          markFieldRendered(mf);
        } else {
          const stdVal = extractFieldDefaultValue(mf.field.validationRules);
          if (stdVal !== undefined && (mf.resolvedLabel || mf.fieldLabel)) {
            sectionFields.push({
              fieldId: mf.fieldId,
              label: mf.resolvedLabel || mf.fieldLabel,
              value: stdVal,
            });
            markFieldRendered(mf);
          }
        }
      }

      if (sectionFields.length > 0) {
        dynamicSectionsToRender.push({
          id: section.id || sectionKey || `sec-${sIdx}`,
          title: sectionTitle,
          icon: getSectionIcon(sectionTitle),
          accentColor: getSectionAccentColor(dynamicSectionsToRender.length),
          fields: sectionFields,
        });
      }
    });
  }

  // ── 2. Collect remaining fields not yet rendered ───────────────────────────
  // Preserve fallback combination particulars (Modification Reason / Circumstances of Loss)
  // even when a Form Builder schema is loaded without dedicated schema sections for them.
  const hasSchema = Boolean(form?.sections && Array.isArray(form.sections) && form.sections.length > 0);
  if (hasSchema) {
    const combinationFallbackFieldIds = new Set([
      'fd000000-0000-0000-0000-000000000204',
      'fd000000-0000-0000-0000-000000000037',
      'modificationdueto',
      'modificationreason',
      'circumstancesofloss',
      'circumstances',
    ]);
    const combinationFields: DynamicSectionGroup['fields'] = [];
    const seenCombKeys = new Set<string>();
    for (const fv of formFieldValues) {
      const fidLower = (fv.fieldId || '').toLowerCase().trim();
      const lblLower = (fv.fieldLabel || '').toLowerCase().trim();
      if (!fv.value || isSuppressedValue(fv.value)) continue;
      if (
        renderedIds.has(fv.fieldId) ||
        renderedIds.has(fidLower) ||
        renderedIds.has(fv.fieldLabel) ||
        renderedIds.has(lblLower)
      ) {
        continue;
      }
      const isCombField =
        combinationFallbackFieldIds.has(fidLower) ||
        lblLower.includes('modification due to') ||
        lblLower.includes('modification reason') ||
        lblLower.includes('circumstances of loss') ||
        lblLower.includes('circumstances relating to lost');
      if (!isCombField) continue;
      const dedupKey = fidLower || lblLower;
      if (seenCombKeys.has(dedupKey)) continue;
      seenCombKeys.add(dedupKey);
      combinationFields.push({
        fieldId: fv.fieldId || dedupKey,
        label: fv.fieldLabel || (fidLower.includes('0037') || lblLower.includes('circumstances') ? 'Circumstances of Loss or Mutilation' : 'Modification Due To'),
        value: fv.value.trim(),
      });
    }
    if (combinationFields.length > 0) {
      dynamicSectionsToRender.push({
        id: 'combined-application-particulars',
        title: 'Combined Application Particulars',
        icon: 'layers',
        accentColor: getSectionAccentColor(dynamicSectionsToRender.length),
        fields: combinationFields,
      });
    }
    return { dynamicSectionsToRender, remainingFields: [] };
  }

  const remainingFields = formFieldValues.filter((fv) => {
    const fieldId = fv.fieldId || '';
    const label = fv.fieldLabel || '';
    const idLower = fieldId.toLowerCase().trim();
    const labelLower = label.toLowerCase().trim();

    if (
      renderedIds.has(fieldId) ||
      renderedIds.has(label) ||
      renderedIds.has(idLower) ||
      renderedIds.has(labelLower)
    ) {
      return false;
    }

    if (
      skipFieldIds.some((s) => idLower === s.toLowerCase()) ||
      skipFieldLabels.some((s) => labelLower === s.toLowerCase())
    ) {
      return false;
    }

    if (isApplicantParticularField(label) || isApplicantParticularField(fieldId)) return false;
    if (isSignatureOrDeclarationField(label) || isSignatureOrDeclarationField(fieldId)) return false;
    if (isJurisdictionOrVariantField(label) || isJurisdictionOrVariantField(fieldId)) return false;
    if (isRepeaterSubField(label, fieldId)) return false;

    if (isAmateurCertService && isRemovedAmateurField(label, fieldId)) return false;
    if (isVasCertService && isRemovedVasField(label, fieldId)) return false;

    if (isSuppressedValue(fv.value)) return false;

    return true;
  });

  // Deduplicate remaining fields by label/fieldId to ensure no duplicate display
  const seenLabels = new Set<string>();
  const deduplicatedRemainingFields: FormFieldValue[] = [];
  for (let i = remainingFields.length - 1; i >= 0; i--) {
    const fv = remainingFields[i];
    const normalizedKey = (fv.fieldLabel || fv.fieldId || '').toLowerCase().trim();
    if (!seenLabels.has(normalizedKey)) {
      seenLabels.add(normalizedKey);
      deduplicatedRemainingFields.unshift(fv);
    }
  }

  return { dynamicSectionsToRender, remainingFields: deduplicatedRemainingFields };
}
