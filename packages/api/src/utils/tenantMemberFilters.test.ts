import { describe, expect, it } from 'bun:test';
import type { TenantMemberDto } from '../hooks/useTenantMembers';
import {
  filterEligibleTenantEmployees,
  isClientOrExternalRole,
  isEligibleTenantEmployee,
} from './tenantMemberFilters';

const TENANT_A = '11111111-1111-1111-1111-111111111111';
const TENANT_B = '22222222-2222-2222-2222-222222222222';

function makeMember(overrides: Partial<TenantMemberDto>): TenantMemberDto {
  return {
    id: 'm-1',
    tenantId: TENANT_A,
    tenantName: 'NTC Region III',
    userId: 'u-1',
    userEmail: 'officer@ntc.gov.ph',
    userFirstName: 'Juan',
    userLastName: 'Dela Cruz',
    roleId: 'r-1',
    roleKey: 'regional_director',
    roleName: 'Regional Director',
    division: 'Office of the Regional Director',
    position: 'Regional Director',
    designation: 'Regional Director',
    isVacant: false,
    isDeleted: false,
    createdAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('tenantMemberFilters — signatory staff eligibility', () => {
  it('identifies client, applicant, and external roles as non-employee roles', () => {
    expect(isClientOrExternalRole('client', 'Client')).toBe(true);
    expect(isClientOrExternalRole('CLIENT', 'Public Client')).toBe(true);
    expect(isClientOrExternalRole('applicant', 'Applicant')).toBe(true);
    expect(isClientOrExternalRole('standard_user', 'Standard User')).toBe(true);
    expect(isClientOrExternalRole('guest', 'Guest')).toBe(true);
    expect(isClientOrExternalRole('', '')).toBe(true);

    expect(isClientOrExternalRole('regional_director', 'Regional Director')).toBe(false);
    expect(isClientOrExternalRole('accountant', 'Accountant')).toBe(false);
    expect(isClientOrExternalRole('cashier', 'Cashier')).toBe(false);
    expect(isClientOrExternalRole('chief_eod', 'Chief of EOD')).toBe(false);
    expect(isClientOrExternalRole('evaluator', 'Evaluator')).toBe(false);
    expect(isClientOrExternalRole('admin', 'Admin')).toBe(false);
  });

  it('includes only active non-vacant employees under the target tenant and excludes clients and other-tenant users', () => {
    const members: TenantMemberDto[] = [
      makeMember({ id: 'm-dir', userId: 'u-dir', roleKey: 'regional_director', roleName: 'Regional Director' }),
      makeMember({ id: 'm-acc', userId: 'u-acc', roleKey: 'accountant', roleName: 'Accountant' }),
      // Duplicate employee assignment for same userId -> deduplicated
      makeMember({ id: 'm-dir-dup', userId: 'u-dir', roleKey: 'admin', roleName: 'Admin' }),
      // Client accounts -> must NEVER be eligible
      makeMember({ id: 'm-cli-1', userId: 'u-cli-1', roleKey: 'client', roleName: 'Client' }),
      makeMember({ id: 'm-cli-2', userId: 'u-cli-2', roleKey: 'standard_user', roleName: 'Standard User' }),
      makeMember({ id: 'm-cli-3', userId: 'u-cli-3', roleKey: 'external_applicant', roleName: 'Applicant' }),
      // Employee from a different tenant -> must be excluded
      makeMember({ id: 'm-other-tenant', tenantId: TENANT_B, userId: 'u-other', roleKey: 'regional_director', roleName: 'Regional Director' }),
      // Vacant seat -> excluded
      makeMember({ id: 'm-vacant', userId: 'u-vacant', isVacant: true }),
      // Deleted member -> excluded
      makeMember({ id: 'm-deleted', userId: 'u-deleted', isDeleted: true }),
      // Unassigned userId -> excluded
      makeMember({ id: 'm-no-user', userId: '' }),
    ];

    const eligible = filterEligibleTenantEmployees(members, TENANT_A);

    expect(eligible.map((m) => m.userId)).toEqual(['u-dir', 'u-acc']);
  });

  it('returns empty list when requiredTenantId is missing or not a valid GUID', () => {
    const validMember = makeMember({});
    expect(isEligibleTenantEmployee(validMember, undefined)).toBe(false);
    expect(isEligibleTenantEmployee(validMember, '')).toBe(false);
    expect(isEligibleTenantEmployee(validMember, 'not-a-guid')).toBe(false);
    expect(filterEligibleTenantEmployees([validMember], null)).toEqual([]);
  });
});
