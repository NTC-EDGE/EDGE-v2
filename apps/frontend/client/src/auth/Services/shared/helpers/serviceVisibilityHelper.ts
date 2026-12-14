import type {
  ClientServiceVisibilitySummaryDto,
  ServicePrerequisiteVisibilityDto,
} from '@edge/api';

export const EMPTY_SERVICE_VISIBILITY: ServicePrerequisiteVisibilityDto = {
  hiddenServiceIds: [],
  hiddenVariantIds: [],
  hiddenRequirementIds: [],
  hiddenNoteIds: [],
};

export const EMPTY_CLIENT_VISIBILITY_SUMMARY: ClientServiceVisibilitySummaryDto = {
  globallyHiddenServiceIds: [],
  tenantVisibilityMap: {},
  tenantCombinationApplicationsMap: {},
  tenantAssessmentApplicationsMap: {},
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeIds(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') {
      continue;
    }
    const trimmed = entry.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const lower = trimmed.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      result.push(trimmed);
    }
  }
  return result;
}

function parseSingleVisibility(raw: unknown): ServicePrerequisiteVisibilityDto {
  if (!isRecord(raw)) {
    return EMPTY_SERVICE_VISIBILITY;
  }
  const source = 'data' in raw && isRecord(raw.data) ? raw.data : raw;
  return {
    hiddenServiceIds: normalizeIds(source.hiddenServiceIds),
    hiddenVariantIds: normalizeIds(source.hiddenVariantIds),
    hiddenRequirementIds: normalizeIds(source.hiddenRequirementIds),
    hiddenNoteIds: normalizeIds(source.hiddenNoteIds),
  };
}

export function parseClientServiceVisibility(raw: unknown): ClientServiceVisibilitySummaryDto {
  if (!isRecord(raw)) {
    return EMPTY_CLIENT_VISIBILITY_SUMMARY;
  }
  const source = 'data' in raw && isRecord(raw.data) ? raw.data : raw;
  const globallyHiddenServiceIds = normalizeIds(source.globallyHiddenServiceIds);
  const tenantVisibilityMap: Record<string, ServicePrerequisiteVisibilityDto> = {};

  if (isRecord(source.tenantVisibilityMap)) {
    for (const [tenantKey, tenantRaw] of Object.entries(source.tenantVisibilityMap)) {
      const normalizedKey = tenantKey.trim();
      if (normalizedKey.length > 0) {
        tenantVisibilityMap[normalizedKey] = parseSingleVisibility(tenantRaw);
      }
    }
  }

  const tenantCombinationApplicationsMap: Record<string, boolean> = {};
  if (isRecord(source.tenantCombinationApplicationsMap)) {
    for (const [tenantKey, allowedRaw] of Object.entries(source.tenantCombinationApplicationsMap)) {
      const normalizedKey = tenantKey.trim();
      if (normalizedKey.length > 0 && typeof allowedRaw === 'boolean') {
        tenantCombinationApplicationsMap[normalizedKey] = allowedRaw;
      }
    }
  }

  const tenantAssessmentApplicationsMap: Record<string, boolean> = {};
  if (isRecord(source.tenantAssessmentApplicationsMap)) {
    for (const [tenantKey, allowedRaw] of Object.entries(source.tenantAssessmentApplicationsMap)) {
      const normalizedKey = tenantKey.trim();
      if (normalizedKey.length > 0 && typeof allowedRaw === 'boolean') {
        tenantAssessmentApplicationsMap[normalizedKey] = allowedRaw;
      }
    }
  }

  return {
    globallyHiddenServiceIds,
    tenantVisibilityMap,
    tenantCombinationApplicationsMap,
    tenantAssessmentApplicationsMap,
  };
}

/**
 * Checks whether the selected Regional Office offers Applications for Assessment ("For Assessment Only").
 * Enabled (`true`) by default unless explicitly disabled by the Regional Administrator.
 */
export function isAssessmentApplicationsAllowedForTenant(
  tenantId: string | null | undefined,
  summary: ClientServiceVisibilitySummaryDto | null | undefined
): boolean {
  if (summary === null || summary === undefined) {
    return true;
  }
  const map = summary.tenantAssessmentApplicationsMap;
  if (map === undefined || typeof tenantId !== 'string') {
    return true;
  }
  const trimmed = tenantId.trim();
  if (trimmed.length === 0) {
    return true;
  }
  const direct = map[trimmed];
  if (typeof direct === 'boolean') {
    return direct;
  }
  const target = trimmed.toLowerCase();
  for (const [key, value] of Object.entries(map)) {
    if (key.trim().toLowerCase() === target) {
      return value !== false;
    }
  }
  return true;
}

/**
 * Checks whether the selected Regional Office allows NTC/ARTA Combination Applications.
 * Disabled (`false` — separate application per form) by default unless explicitly enabled by the Tenant Admin.
 */
export function isCombinationApplicationsAllowedForTenant(
  tenantId: string | null | undefined,
  summary: ClientServiceVisibilitySummaryDto | null | undefined
): boolean {
  if (summary === null || summary === undefined) {
    return false;
  }
  const map = summary.tenantCombinationApplicationsMap;
  if (map === undefined || typeof tenantId !== 'string') {
    return false;
  }
  const trimmed = tenantId.trim();
  if (trimmed.length === 0) {
    return false;
  }
  const direct = map[trimmed];
  if (typeof direct === 'boolean') {
    return direct;
  }
  const target = trimmed.toLowerCase();
  for (const [key, value] of Object.entries(map)) {
    if (key.trim().toLowerCase() === target) {
      return value === true;
    }
  }
  return false;
}

function containsIdCaseInsensitive(list: readonly string[], candidate: string | null | undefined): boolean {
  if (typeof candidate !== 'string') {
    return false;
  }
  const target = candidate.trim().toLowerCase();
  if (target.length === 0) {
    return false;
  }
  return list.some((item) => item.trim().toLowerCase() === target);
}

export function getTenantVisibility(
  summary: ClientServiceVisibilitySummaryDto | null | undefined,
  tenantId: string | null | undefined
): ServicePrerequisiteVisibilityDto | null {
  if (summary === null || summary === undefined) {
    return null;
  }
  if (typeof tenantId !== 'string') {
    return null;
  }
  const target = tenantId.trim().toLowerCase();
  if (target.length === 0) {
    return null;
  }

  const direct = summary.tenantVisibilityMap[tenantId.trim()];
  if (direct !== undefined) {
    return direct;
  }

  for (const [key, value] of Object.entries(summary.tenantVisibilityMap)) {
    if (key.trim().toLowerCase() === target) {
      return value;
    }
  }
  return null;
}

export function isServiceGloballyHidden(
  serviceId: string | null | undefined,
  summary: ClientServiceVisibilitySummaryDto | null | undefined
): boolean {
  if (summary === null || summary === undefined) {
    return false;
  }
  return containsIdCaseInsensitive(summary.globallyHiddenServiceIds, serviceId);
}

export function isServiceHiddenInTenant(
  serviceId: string | null | undefined,
  tenantId: string | null | undefined,
  summary: ClientServiceVisibilitySummaryDto | null | undefined
): boolean {
  if (isServiceGloballyHidden(serviceId, summary)) {
    return true;
  }
  const tenantVis = getTenantVisibility(summary, tenantId);
  if (tenantVis === null) {
    return false;
  }
  return containsIdCaseInsensitive(tenantVis.hiddenServiceIds, serviceId);
}

export function filterVisibleServicesCatalog<T extends { id?: string | null }>(
  services: readonly T[],
  summary: ClientServiceVisibilitySummaryDto | null | undefined
): T[] {
  if (summary === null || summary === undefined || summary.globallyHiddenServiceIds.length === 0) {
    return [...services];
  }
  return services.filter((service) => !isServiceGloballyHidden(service.id, summary));
}

export function filterVisibleTenantsForService<T extends { id: string }>(
  tenants: readonly T[],
  serviceId: string | null | undefined,
  summary: ClientServiceVisibilitySummaryDto | null | undefined
): T[] {
  if (
    summary === null ||
    summary === undefined ||
    typeof serviceId !== 'string' ||
    serviceId.trim().length === 0
  ) {
    return [...tenants];
  }
  return tenants.filter((tenant) => !isServiceHiddenInTenant(serviceId, tenant.id, summary));
}

export function filterVisibleVariantsForTenant<T extends { id?: string | null }>(
  variants: readonly T[],
  tenantId: string | null | undefined,
  summary: ClientServiceVisibilitySummaryDto | null | undefined
): T[] {
  const tenantVis = getTenantVisibility(summary, tenantId);
  if (tenantVis === null || tenantVis.hiddenVariantIds.length === 0) {
    return [...variants];
  }
  return variants.filter(
    (variant) => !containsIdCaseInsensitive(tenantVis.hiddenVariantIds, variant.id)
  );
}

function readCandidateString(obj: Record<string, unknown>, key: string): string | null {
  const value = obj[key];
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }
  return null;
}

export function filterVisibleRequirementsForTenant<T>(
  requirements: readonly T[],
  tenantId: string | null | undefined,
  summary: ClientServiceVisibilitySummaryDto | null | undefined
): T[] {
  const tenantVis = getTenantVisibility(summary, tenantId);
  if (tenantVis === null || tenantVis.hiddenRequirementIds.length === 0) {
    return [...requirements];
  }

  return requirements.filter((item) => {
    if (!isRecord(item)) {
      return true;
    }
    const candidateIds: string[] = [];
    const keys = [
      'serviceVariantRequirementId',
      'ServiceVariantRequirementId',
      'requirementId',
      'RequirementId',
      'id',
      'Id',
    ];
    for (const key of keys) {
      const val = readCandidateString(item, key);
      if (val !== null) {
        candidateIds.push(val);
      }
    }

    for (const candidateId of candidateIds) {
      if (containsIdCaseInsensitive(tenantVis.hiddenRequirementIds, candidateId)) {
        return false;
      }
    }
    return true;
  });
}

export function filterVisibleNotesForTenant<T extends { id?: string | null }>(
  notes: readonly T[],
  tenantId: string | null | undefined,
  summary: ClientServiceVisibilitySummaryDto | null | undefined
): T[] {
  const tenantVis = getTenantVisibility(summary, tenantId);
  if (tenantVis === null || tenantVis.hiddenNoteIds.length === 0) {
    return [...notes];
  }
  return notes.filter((note) => !containsIdCaseInsensitive(tenantVis.hiddenNoteIds, note.id));
}
