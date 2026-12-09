import type { TenantMemberDto } from '../hooks/useTenantMembers';
import { isGuid } from './tenantUtils';

const EXCLUDED_NON_EMPLOYEE_ROLE_TOKENS = new Set<string>([
  'client',
  'applicant',
  'standard_user',
  'standarduser',
  'customer',
  'public',
  'guest',
  'external',
]);

function normalizeRoleToken(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

/**
 * Returns true if the given role key or role name represents an external client,
 * applicant, or non-employee account that must never be assignable as an internal signatory.
 */
export function isClientOrExternalRole(
  roleKey?: string | null,
  roleName?: string | null
): boolean {
  const keyNorm = normalizeRoleToken(roleKey);
  const nameNorm = normalizeRoleToken(roleName);

  if (keyNorm.length === 0 && nameNorm.length === 0) {
    return true;
  }

  if (
    EXCLUDED_NON_EMPLOYEE_ROLE_TOKENS.has(keyNorm) ||
    EXCLUDED_NON_EMPLOYEE_ROLE_TOKENS.has(nameNorm)
  ) {
    return true;
  }

  return (
    keyNorm.includes('client') ||
    keyNorm.includes('applicant') ||
    nameNorm.includes('client') ||
    nameNorm.includes('applicant')
  );
}

/**
 * Returns true only when the member is an active, occupied internal employee belonging
 * strictly to `requiredTenantId` (excluding deleted, vacant, cross-tenant, and client accounts).
 */
export function isEligibleTenantEmployee(
  member: TenantMemberDto,
  requiredTenantId?: string | null
): boolean {
  if (!isGuid(requiredTenantId)) {
    return false;
  }

  if (member.isDeleted || member.isVacant === true) {
    return false;
  }

  if (typeof member.userId !== 'string' || member.userId.trim().length === 0) {
    return false;
  }

  if (
    typeof member.tenantId !== 'string' ||
    member.tenantId.trim().toLowerCase() !== requiredTenantId.trim().toLowerCase()
  ) {
    return false;
  }

  if (isClientOrExternalRole(member.roleKey, member.roleName)) {
    return false;
  }

  return true;
}

/**
 * Filters a list of TenantMemberDto records down to unique active internal employees
 * belonging strictly to `requiredTenantId`, excluding non-tenant users and client accounts.
 */
export function filterEligibleTenantEmployees(
  members: readonly TenantMemberDto[],
  requiredTenantId?: string | null
): TenantMemberDto[] {
  if (!isGuid(requiredTenantId)) {
    return [];
  }

  const seenUserIds = new Set<string>();
  const eligible: TenantMemberDto[] = [];

  for (const member of members) {
    if (!isEligibleTenantEmployee(member, requiredTenantId)) {
      continue;
    }

    const normalizedUserId = member.userId.trim().toLowerCase();
    if (seenUserIds.has(normalizedUserId)) {
      continue;
    }
    seenUserIds.add(normalizedUserId);
    eligible.push(member);
  }

  return eligible;
}
