import {
  filterVisibleNotesForTenant,
  filterVisibleRequirementsForTenant,
  filterVisibleServicesCatalog,
  filterVisibleTenantsForService,
  filterVisibleVariantsForTenant,
  parseClientServiceVisibility,
} from './serviceVisibilityHelper';

describe('serviceVisibilityHelper', () => {
  const sampleEnvelope = {
    succeeded: true,
    data: {
      globallyHiddenServiceIds: ['srv-global-hidden'],
      tenantVisibilityMap: {
        'tenant-ncr': {
          hiddenServiceIds: ['srv-global-hidden', 'srv-ncr-hidden'],
          hiddenVariantIds: ['var-renew'],
          hiddenRequirementIds: ['svr-req-1', 'req-master-2'],
          hiddenNoteIds: ['note-hidden'],
        },
        'tenant-r4a': {
          hiddenServiceIds: ['srv-global-hidden'],
          hiddenVariantIds: [],
          hiddenRequirementIds: [],
          hiddenNoteIds: [],
        },
      },
    },
  };

  it('parses wrapped API payloads safely and handles null/invalid payloads', () => {
    const parsed = parseClientServiceVisibility(sampleEnvelope);
    expect(parsed.globallyHiddenServiceIds).toEqual(['srv-global-hidden']);
    expect(parsed.tenantVisibilityMap['tenant-ncr']?.hiddenVariantIds).toEqual(['var-renew']);

    const empty = parseClientServiceVisibility(null);
    expect(empty.globallyHiddenServiceIds).toEqual([]);
    expect(empty.tenantVisibilityMap).toEqual({});
  });

  it('hides globally hidden services from catalog while keeping partially hidden services', () => {
    const visibility = parseClientServiceVisibility(sampleEnvelope);
    const catalog = [
      { id: 'srv-global-hidden', name: 'Hidden Everywhere' },
      { id: 'srv-ncr-hidden', name: 'Hidden in NCR Only' },
      { id: 'srv-visible', name: 'Open Everywhere' },
    ];

    const filtered = filterVisibleServicesCatalog(catalog, visibility);
    expect(filtered.map((s) => s.id)).toEqual(['srv-ncr-hidden', 'srv-visible']);
  });

  it('hides regional offices where a service is disabled in Step 1 tenant selector', () => {
    const visibility = parseClientServiceVisibility(sampleEnvelope);
    const tenants = [
      { id: 'tenant-ncr', name: 'NCR' },
      { id: 'tenant-r4a', name: 'Region IV-A' },
    ];

    const forNcrHidden = filterVisibleTenantsForService(tenants, 'srv-ncr-hidden', visibility);
    expect(forNcrHidden.map((t) => t.id)).toEqual(['tenant-r4a']);

    const forVisible = filterVisibleTenantsForService(tenants, 'srv-visible', visibility);
    expect(forVisible.map((t) => t.id)).toEqual(['tenant-ncr', 'tenant-r4a']);
  });

  it('filters hidden variants and notes per selected regional office (case-insensitive)', () => {
    const visibility = parseClientServiceVisibility(sampleEnvelope);
    const variants = [
      { id: 'var-new', type: 'New' },
      { id: 'VAR-RENEW', type: 'Renewal' },
    ];

    expect(filterVisibleVariantsForTenant(variants, 'TENANT-NCR', visibility).map((v) => v.id)).toEqual([
      'var-new',
    ]);
    expect(filterVisibleVariantsForTenant(variants, 'tenant-r4a', visibility).map((v) => v.id)).toEqual([
      'var-new',
      'VAR-RENEW',
    ]);

    const notes = [
      { id: 'note-visible', notes: 'Show me' },
      { id: 'note-hidden', notes: 'Hide me' },
    ];
    expect(filterVisibleNotesForTenant(notes, 'tenant-ncr', visibility).map((n) => n.id)).toEqual([
      'note-visible',
    ]);
  });

  it('filters hidden requirements by serviceVariantRequirementId, requirementId, or id', () => {
    const visibility = parseClientServiceVisibility(sampleEnvelope);
    const rawReqs = [
      { requirementId: 'req-1', serviceVariantRequirementId: 'svr-req-1', name: 'Hidden by SVR ID' },
      { requirementId: 'req-master-2', serviceVariantRequirementId: 'svr-req-2', name: 'Hidden by Req ID' },
      { requirementId: 'req-3', serviceVariantRequirementId: 'svr-req-3', name: 'Visible Requirement' },
      'Plain string requirement',
    ];

    const ncrFiltered = filterVisibleRequirementsForTenant(rawReqs, 'tenant-ncr', visibility);
    expect(ncrFiltered).toHaveLength(2);
    expect(ncrFiltered[0]).toMatchObject({ requirementId: 'req-3' });
    expect(ncrFiltered[1]).toBe('Plain string requirement');

    const r4aFiltered = filterVisibleRequirementsForTenant(rawReqs, 'tenant-r4a', visibility);
    expect(r4aFiltered).toHaveLength(4);
  });
});
