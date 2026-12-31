// @ts-expect-error - bun test runtime module
import { describe, expect, it } from 'bun:test';
import type { Role } from '@edge/api';
import {
  buildTenantEndorsementRoleOptions,
  resolveRealSelectedEndorsementTokens,
  resolveTenantDefaultEndorsementTokens,
} from './endorsementRoleOptions';

const TENANT_A = '11111111-1111-1111-1111-111111111111';
const TENANT_B = '22222222-2222-2222-2222-222222222222';

function makeRole(overrides: Partial<Role> & Pick<Role, 'id' | 'name' | 'key'>): Role {
  return {
    tenantId: null,
    isSystemRole: false,
    description: null,
    ...overrides,
  };
}

describe('endorsementRoleOptions (dynamic tenant & standard roles)', () => {
  it('reflects ONLY real standard and tenant-exclusive roles and never injects phantom Chief of EOD', () => {
    const apiRoles: Role[] = [
      makeRole({ id: 'r-admin', name: 'Regional Admin', key: 'tenant_admin', tenantId: null }),
      makeRole({ id: 'r-sys', name: 'Super Administrator', key: 'super_admin', tenantId: null, isSystemRole: true }),
      makeRole({ id: 'r-client', name: 'Client', key: 'client', tenantId: null }),
      makeRole({ id: 'r-rd', name: 'Regional Director', key: 'regional_director', tenantId: null }),
      makeRole({ id: 'r-legal', name: 'Legal Officer', key: 'legal_officer', tenantId: null }),
      makeRole({ id: 'r-eval', name: 'Evaluator', key: 'evaluator', tenantId: null }),
      makeRole({ id: 'r-acc', name: 'Accountant', key: 'accountant', tenantId: null }),
      makeRole({ id: 'r-cash', name: 'Cashier', key: 'cashier', tenantId: null }),
      makeRole({ id: 'r-custom-1', name: 'Higher-Ups', key: 'higherups', tenantId: TENANT_A }),
      makeRole({ id: 'r-custom-2', name: 'Head of Licensing', key: 'head_of_licensing', tenantId: TENANT_A }),
      makeRole({ id: 'r-other-tenant', name: 'Other Office Chief', key: 'other_office_chief', tenantId: TENANT_B }),
    ];

    const options = buildTenantEndorsementRoleOptions(apiRoles, TENANT_A);
    const labels = options.map((o) => o.label);
    const tokens = options.map((o) => o.token);

    // No phantom Chief of EOD, no admin/system/client roles, no foreign-tenant roles
    expect(tokens).not.toContain('chief_eod');
    expect(labels).not.toContain('Chief of EOD');
    expect(labels).not.toContain('Regional Admin');
    expect(labels).not.toContain('Super Administrator');
    expect(labels).not.toContain('Client');
    expect(labels).not.toContain('Other Office Chief');

    // Standard roles come first (alphabetical), followed by Tenant-exclusive custom roles (alphabetical)
    expect(options.filter((o) => o.scope === 'standard').map((o) => o.label)).toEqual([
      'Accountant',
      'Cashier',
      'Evaluator',
      'Legal Officer',
      'Regional Director',
    ]);
    expect(options.filter((o) => o.scope === 'tenant').map((o) => o.label)).toEqual([
      'Head of Licensing',
      'Higher-Ups',
    ]);
  });

  it('intersects default endorsement-only roles with real tenant roles and drops non-existent saved tokens', () => {
    const apiRoles: Role[] = [
      makeRole({ id: 'r-rd', name: 'Regional Director', key: 'regional_director', tenantId: null }),
      makeRole({ id: 'r-legal', name: 'Legal Officer', key: 'legal_officer', tenantId: null }),
      makeRole({ id: 'r-custom', name: 'Higher-Ups', key: 'higherups', tenantId: TENANT_A }),
    ];

    const options = buildTenantEndorsementRoleOptions(apiRoles, TENANT_A);

    // Default should NOT include chief_eod because this tenant does not have Chief of EOD
    expect(resolveTenantDefaultEndorsementTokens(options)).toEqual(['regional_director', 'legal']);

    // Stale chief_eod token is dropped, while hyphenated custom role ("Higher-Ups" / "higher_ups") matches key "higherups"
    expect(
      resolveRealSelectedEndorsementTokens(['regional_director', 'chief_eod', 'Higher-Ups'], options)
    ).toEqual(['regional_director', 'higherups']);
  });
});
