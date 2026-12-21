export interface UploadedFileItem {
  name: string;
  uri?: string;
  type?: string;
  file?: File | Blob;
  storedFileId?: string;
  submittedRequirementId?: string;
}

export type UploadSlotValue =
  | UploadedFileItem
  | UploadedFileItem[]
  | string
  | undefined;

export const MAX_ATTACHMENTS_PER_REQUIREMENT = 15;

export function isUploadedFileItem(value: unknown): value is UploadedFileItem {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  return 'name' in value && typeof value.name === 'string';
}

/**
 * Normalizes any legacy single-file value, filename string, or multi-file array
 * into a clean array of valid UploadedFileItem entries.
 */
export function normalizeUploadSlot(value: unknown): UploadedFileItem[] {
  if (value === undefined || value === null) {
    return [];
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? [{ name: trimmed }] : [];
  }

  if (Array.isArray(value)) {
    const items: UploadedFileItem[] = [];
    for (const entry of value) {
      if (typeof entry === 'string') {
        const trimmed = entry.trim();
        if (trimmed.length > 0) {
          items.push({ name: trimmed });
        }
      } else if (isUploadedFileItem(entry)) {
        const hasName = entry.name.trim().length > 0;
        const hasUri = typeof entry.uri === 'string' && entry.uri.trim().length > 0;
        const hasStored = typeof entry.storedFileId === 'string' && entry.storedFileId.trim().length > 0;
        if (hasName || hasUri || hasStored || entry.file !== undefined) {
          items.push(entry);
        }
      }
    }
    return items;
  }

  if (isUploadedFileItem(value)) {
    const hasName = value.name.trim().length > 0;
    const hasUri = typeof value.uri === 'string' && value.uri.trim().length > 0;
    const hasStored = typeof value.storedFileId === 'string' && value.storedFileId.trim().length > 0;
    if (hasName || hasUri || hasStored || value.file !== undefined) {
      return [value];
    }
  }

  return [];
}

/**
 * Appends one or more files to a requirement slot, enforcing the per-requirement cap.
 * Returns the updated slot value and how many files were skipped due to the limit.
 */
export function appendUploadFiles(
  current: UploadSlotValue,
  incoming: UploadedFileItem[],
  maxFiles: number = MAX_ATTACHMENTS_PER_REQUIREMENT
): { next: UploadedFileItem[]; skippedCount: number } {
  const existing = normalizeUploadSlot(current);
  const available = Math.max(0, maxFiles - existing.length);
  const toAdd = incoming.slice(0, available);
  const skippedCount = Math.max(0, incoming.length - toAdd.length);
  return {
    next: [...existing, ...toAdd],
    skippedCount,
  };
}

/**
 * Removes a single file at the specified index from a requirement slot.
 * Returns undefined when no files remain so the slot key can be cleared cleanly.
 */
export function removeUploadFileAt(
  current: UploadSlotValue,
  index: number
): UploadedFileItem[] | undefined {
  const existing = normalizeUploadSlot(current);
  if (index < 0 || index >= existing.length) {
    return existing.length > 0 ? existing : undefined;
  }
  const remaining = existing.filter((_, idx) => idx !== index);
  return remaining.length > 0 ? remaining : undefined;
}

/**
 * Replaces a single file at the specified index (e.g., after cropping/rotating Page 2).
 */
export function replaceUploadFileAt(
  current: UploadSlotValue,
  index: number,
  replacement: UploadedFileItem
): UploadedFileItem[] {
  const existing = normalizeUploadSlot(current);
  if (index < 0 || index >= existing.length) {
    return [...existing, replacement];
  }
  return existing.map((item, idx) => (idx === index ? replacement : item));
}
