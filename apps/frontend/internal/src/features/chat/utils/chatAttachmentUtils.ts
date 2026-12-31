import { isClientOrExternalRole } from '@edge/api';
import type { ApiUser, ChatAttachmentUploadInput } from '@edge/api';

export const CHAT_ATTACHMENT_MAX_FILES = 5;
export const CHAT_ATTACHMENT_MAX_BYTES = 25 * 1024 * 1024; // 25 MB

export const ALLOWED_CHAT_ATTACHMENT_EXTENSIONS: ReadonlySet<string> = new Set([
  '.pdf',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.txt',
  '.csv',
  '.zip',
]);

const IMAGE_EXTENSIONS: ReadonlySet<string> = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
]);

export interface StagedChatAttachment {
  localId: string;
  fileName: string;
  fileExtension: string;
  mimeType: string;
  fileSizeBytes: number;
  previewUri?: string;
  uploadInput: ChatAttachmentUploadInput;
}

export function extractFileExtension(fileName: string): string {
  const trimmed = fileName.trim();
  const dotIdx = trimmed.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === trimmed.length - 1) {
    return '';
  }
  return trimmed.slice(dotIdx).toLowerCase();
}

export function isImageAttachment(mimeType?: string | null, fileName?: string | null): boolean {
  if (typeof mimeType === 'string' && mimeType.trim().toLowerCase().startsWith('image/')) {
    return true;
  }
  if (typeof fileName === 'string' && fileName.trim().length > 0) {
    return IMAGE_EXTENSIONS.has(extractFileExtension(fileName));
  }
  return false;
}

export function isPdfAttachment(mimeType?: string | null, fileName?: string | null): boolean {
  if (typeof mimeType === 'string' && mimeType.trim().toLowerCase() === 'application/pdf') {
    return true;
  }
  if (typeof fileName === 'string' && extractFileExtension(fileName) === '.pdf') {
    return true;
  }
  return false;
}

export function formatAttachmentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

export function validateChatAttachmentFile(
  fileName: string,
  sizeBytes: number
): { valid: true } | { valid: false; error: string } {
  const ext = extractFileExtension(fileName);
  if (ext.length === 0 || !ALLOWED_CHAT_ATTACHMENT_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: `"${fileName}" is not a supported file type. Allowed: PDF, images, Office docs, TXT, CSV, ZIP.`,
    };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return {
      valid: false,
      error: `"${fileName}" is empty and cannot be attached.`,
    };
  }
  if (sizeBytes > CHAT_ATTACHMENT_MAX_BYTES) {
    return {
      valid: false,
      error: `"${fileName}" exceeds the 25 MB attachment limit.`,
    };
  }
  return { valid: true };
}

/**
 * Strictly filters platform ApiUser entries for Chat and Meet pickers so ONLY users with
 * at least one active, non-client TenantMember record (with a valid tenantId) are returned.
 * Client/applicant accounts and users without staff tenant memberships are always excluded.
 */
export function filterEligibleStaffUsers(
  users: readonly ApiUser[],
  excludeUserIds?: readonly string[] | null
): ApiUser[] {
  const excludeSet =
    excludeUserIds !== undefined && excludeUserIds !== null && excludeUserIds.length > 0
      ? new Set(excludeUserIds.map((id) => id.trim().toLowerCase()))
      : null;

  return users.filter((u) => {
    if (!u.id || u.id.trim().length === 0) return false;
    if (excludeSet !== null && excludeSet.has(u.id.trim().toLowerCase())) return false;

    const memberships = Array.isArray(u.tenantMemberships) ? u.tenantMemberships : [];
    return memberships.some((m) => {
      if (!m.tenantId || m.tenantId.trim().length === 0) return false;
      const roleKey = m.role?.key;
      const roleName = m.role?.name;
      if (!roleKey && !roleName) return false;
      return !isClientOrExternalRole(roleKey, roleName);
    });
  });
}
