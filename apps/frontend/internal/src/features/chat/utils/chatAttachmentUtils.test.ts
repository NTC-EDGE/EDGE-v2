// @ts-expect-error - bun test runtime module
import { describe, expect, it } from 'bun:test';
import type { ApiUser } from '@edge/api';
import {
  CHAT_ATTACHMENT_MAX_BYTES,
  filterEligibleStaffUsers,
  formatAttachmentSize,
  isImageAttachment,
  isPdfAttachment,
  validateChatAttachmentFile,
} from './chatAttachmentUtils';

function makeApiUser(overrides: Partial<ApiUser> & Pick<ApiUser, 'id' | 'email' | 'firstName' | 'lastName'>): ApiUser {
  return {
    authUserId: 'auth-test',
    isSuperAdmin: false,
    createdAt: '2026-01-01T00:00:00Z',
    tenantMemberships: [],
    ...overrides,
  };
}

describe('chatAttachmentUtils & strict tenant-member filtering', () => {
  it('excludes client, applicant, and non-member accounts from Chat & Meet user lists', () => {
    const users: ApiUser[] = [
      makeApiUser({
        id: 'u-eval',
        email: 'eval@ntc.gov.ph',
        firstName: 'Ana',
        lastName: 'Evaluator',
        tenantMemberships: [
          { id: 'm1', tenantId: 't-1', roleId: 'r1', role: { id: 'r1', key: 'evaluator', name: 'Evaluator' } },
        ],
      }),
      makeApiUser({
        id: 'u-client-member',
        email: 'juan@gmail.com',
        firstName: 'Juan',
        lastName: 'Client',
        tenantMemberships: [
          { id: 'm2', tenantId: 't-1', roleId: 'r2', role: { id: 'r2', key: 'client', name: 'Client' } },
        ],
      }),
      makeApiUser({
        id: 'u-applicant',
        email: 'applicant@gmail.com',
        firstName: 'Pedro',
        lastName: 'Applicant',
        tenantMemberships: [
          { id: 'm3', tenantId: 't-1', roleId: 'r3', role: { id: 'r3', key: 'applicant', name: 'Applicant' } },
        ],
      }),
      makeApiUser({
        id: 'u-no-tenant',
        email: 'external@gmail.com',
        firstName: 'No',
        lastName: 'Tenant',
        tenantMemberships: [],
      }),
      makeApiUser({
        id: 'u-self',
        email: 'self@ntc.gov.ph',
        firstName: 'Me',
        lastName: 'Officer',
        tenantMemberships: [
          { id: 'm4', tenantId: 't-1', roleId: 'r4', role: { id: 'r4', key: 'cashier', name: 'Cashier' } },
        ],
      }),
    ];

    const filtered = filterEligibleStaffUsers(users, ['u-self']);
    expect(filtered.map((u) => u.id)).toEqual(['u-eval']);
  });

  it('validates allowed chat attachment extensions and size caps', () => {
    expect(validateChatAttachmentFile('endorsement_memo.pdf', 1024 * 500)).toEqual({ valid: true });
    expect(validateChatAttachmentFile('station_photo.png', 2048)).toEqual({ valid: true });
    expect(validateChatAttachmentFile('report.xlsx', 4096)).toEqual({ valid: true });

    const badExt = validateChatAttachmentFile('malware.exe', 1024);
    expect(badExt.valid).toBe(false);

    const tooLarge = validateChatAttachmentFile('huge.pdf', CHAT_ATTACHMENT_MAX_BYTES + 1);
    expect(tooLarge.valid).toBe(false);

    const empty = validateChatAttachmentFile('empty.txt', 0);
    expect(empty.valid).toBe(false);
  });

  it('detects image/PDF attachments and formats human-readable file sizes', () => {
    expect(isImageAttachment('image/png', 'photo.png')).toBe(true);
    expect(isImageAttachment('application/octet-stream', 'scan.webp')).toBe(true);
    expect(isImageAttachment('application/pdf', 'memo.pdf')).toBe(false);
    expect(isPdfAttachment('application/pdf', 'memo.pdf')).toBe(true);
    expect(isPdfAttachment(undefined, 'form.PDF')).toBe(true);

    expect(formatAttachmentSize(512)).toBe('512 B');
    expect(formatAttachmentSize(1536)).toBe('1.5 KB');
    expect(formatAttachmentSize(2 * 1024 * 1024)).toBe('2.0 MB');
  });
});
