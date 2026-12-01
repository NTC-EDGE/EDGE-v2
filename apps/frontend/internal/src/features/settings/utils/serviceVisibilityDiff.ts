import type { ServicePrerequisiteVisibilityDto } from '@edge/api';

export interface VisibilityLabelLookup {
  services?: Readonly<Record<string, string>>;
  variants?: Readonly<Record<string, string>>;
  requirements?: Readonly<Record<string, string>>;
  notes?: Readonly<Record<string, string>>;
}

export interface ServiceVisibilityDiff {
  hasChanges: boolean;
  totalChanges: number;
  newlyHiddenServices: string[];
  newlyShownServices: string[];
  newlyHiddenVariants: string[];
  newlyShownVariants: string[];
  newlyHiddenRequirements: string[];
  newlyShownRequirements: string[];
  newlyHiddenNotes: string[];
  newlyShownNotes: string[];
}

export interface VisibilityDiffSummaryLine {
  id: string;
  category: 'Service' | 'Variant' | 'Requirement' | 'Guidance Note';
  action: 'hide' | 'show';
  label: string;
}

function normalizeIdList(ids: readonly string[] | undefined): string[] {
  if (!Array.isArray(ids)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of ids) {
    if (typeof raw !== 'string') {
      continue;
    }
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  return result.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
}

export function normalizeVisibility(
  visibility: ServicePrerequisiteVisibilityDto
): ServicePrerequisiteVisibilityDto {
  return {
    hiddenServiceIds: normalizeIdList(visibility.hiddenServiceIds),
    hiddenVariantIds: normalizeIdList(visibility.hiddenVariantIds),
    hiddenRequirementIds: normalizeIdList(visibility.hiddenRequirementIds),
    hiddenNoteIds: normalizeIdList(visibility.hiddenNoteIds),
  };
}

export function hasIdCaseInsensitive(list: readonly string[], id: string): boolean {
  const target = id.trim().toLowerCase();
  if (target.length === 0) {
    return false;
  }
  return list.some((entry) => entry.trim().toLowerCase() === target);
}

export function toggleHiddenId(
  list: readonly string[],
  id: string,
  shouldHide: boolean
): string[] {
  const trimmed = id.trim();
  if (trimmed.length === 0) {
    return normalizeIdList(list);
  }
  const targetLower = trimmed.toLowerCase();
  const filtered = list.filter((entry) => entry.trim().toLowerCase() !== targetLower);
  if (shouldHide) {
    return normalizeIdList([...filtered, trimmed]);
  }
  return normalizeIdList(filtered);
}

function diffIdLists(
  saved: readonly string[],
  draft: readonly string[]
): { newlyAdded: string[]; newlyRemoved: string[] } {
  const savedSet = new Set(saved.map((id) => id.trim().toLowerCase()));
  const draftSet = new Set(draft.map((id) => id.trim().toLowerCase()));

  const newlyAdded: string[] = [];
  const newlyRemoved: string[] = [];

  for (const id of normalizeIdList(draft)) {
    if (!savedSet.has(id.toLowerCase())) {
      newlyAdded.push(id);
    }
  }
  for (const id of normalizeIdList(saved)) {
    if (!draftSet.has(id.toLowerCase())) {
      newlyRemoved.push(id);
    }
  }

  return { newlyAdded, newlyRemoved };
}

export function computeServiceVisibilityDiff(
  saved: ServicePrerequisiteVisibilityDto,
  draft: ServicePrerequisiteVisibilityDto
): ServiceVisibilityDiff {
  const services = diffIdLists(saved.hiddenServiceIds, draft.hiddenServiceIds);
  const variants = diffIdLists(saved.hiddenVariantIds, draft.hiddenVariantIds);
  const requirements = diffIdLists(saved.hiddenRequirementIds, draft.hiddenRequirementIds);
  const notes = diffIdLists(saved.hiddenNoteIds, draft.hiddenNoteIds);

  const totalChanges =
    services.newlyAdded.length +
    services.newlyRemoved.length +
    variants.newlyAdded.length +
    variants.newlyRemoved.length +
    requirements.newlyAdded.length +
    requirements.newlyRemoved.length +
    notes.newlyAdded.length +
    notes.newlyRemoved.length;

  return {
    hasChanges: totalChanges > 0,
    totalChanges,
    newlyHiddenServices: services.newlyAdded,
    newlyShownServices: services.newlyRemoved,
    newlyHiddenVariants: variants.newlyAdded,
    newlyShownVariants: variants.newlyRemoved,
    newlyHiddenRequirements: requirements.newlyAdded,
    newlyShownRequirements: requirements.newlyRemoved,
    newlyHiddenNotes: notes.newlyAdded,
    newlyShownNotes: notes.newlyRemoved,
  };
}

export function isVisibilityItemModified(
  id: string,
  savedList: readonly string[],
  draftList: readonly string[]
): boolean {
  return hasIdCaseInsensitive(savedList, id) !== hasIdCaseInsensitive(draftList, id);
}

function resolveLabel(
  id: string,
  map: Readonly<Record<string, string>> | undefined,
  fallbackPrefix: string
): string {
  if (map !== undefined) {
    const exact = map[id];
    if (typeof exact === 'string' && exact.trim().length > 0) {
      return exact.trim();
    }
    const lower = id.toLowerCase();
    for (const [k, v] of Object.entries(map)) {
      if (k.toLowerCase() === lower && v.trim().length > 0) {
        return v.trim();
      }
    }
  }
  return `${fallbackPrefix} (${id.slice(0, 8)})`;
}

export function buildVisibilityDiffSummaryLines(
  diff: ServiceVisibilityDiff,
  labels?: VisibilityLabelLookup
): VisibilityDiffSummaryLine[] {
  const lines: VisibilityDiffSummaryLine[] = [];

  for (const id of diff.newlyHiddenServices) {
    lines.push({
      id: `hide-srv-${id}`,
      category: 'Service',
      action: 'hide',
      label: resolveLabel(id, labels?.services, 'Service'),
    });
  }
  for (const id of diff.newlyShownServices) {
    lines.push({
      id: `show-srv-${id}`,
      category: 'Service',
      action: 'show',
      label: resolveLabel(id, labels?.services, 'Service'),
    });
  }
  for (const id of diff.newlyHiddenVariants) {
    lines.push({
      id: `hide-var-${id}`,
      category: 'Variant',
      action: 'hide',
      label: resolveLabel(id, labels?.variants, 'Variant'),
    });
  }
  for (const id of diff.newlyShownVariants) {
    lines.push({
      id: `show-var-${id}`,
      category: 'Variant',
      action: 'show',
      label: resolveLabel(id, labels?.variants, 'Variant'),
    });
  }
  for (const id of diff.newlyHiddenRequirements) {
    lines.push({
      id: `hide-req-${id}`,
      category: 'Requirement',
      action: 'hide',
      label: resolveLabel(id, labels?.requirements, 'Requirement'),
    });
  }
  for (const id of diff.newlyShownRequirements) {
    lines.push({
      id: `show-req-${id}`,
      category: 'Requirement',
      action: 'show',
      label: resolveLabel(id, labels?.requirements, 'Requirement'),
    });
  }
  for (const id of diff.newlyHiddenNotes) {
    lines.push({
      id: `hide-note-${id}`,
      category: 'Guidance Note',
      action: 'hide',
      label: resolveLabel(id, labels?.notes, 'Guidance Note'),
    });
  }
  for (const id of diff.newlyShownNotes) {
    lines.push({
      id: `show-note-${id}`,
      category: 'Guidance Note',
      action: 'show',
      label: resolveLabel(id, labels?.notes, 'Guidance Note'),
    });
  }

  return lines;
}
