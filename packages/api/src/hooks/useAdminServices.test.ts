import { describe, expect, test } from 'bun:test';
import { buildAdminServicesUrl } from './useAdminServices';

describe('buildAdminServicesUrl', () => {
  test('uses default pagination (pageNumber=1, pageSize=200) when called without params', () => {
    expect(buildAdminServicesUrl()).toBe('/api/v2/services?pageNumber=1&pageSize=200');
  });

  test('attaches trimmed serviceCategoryId and searchTerm for backend filtering', () => {
    const url = buildAdminServicesUrl({
      serviceCategoryId: '  c0000000-0000-0000-0000-000000000003  ',
      searchTerm: '  amateur radio  ',
      pageNumber: 2,
      pageSize: 50,
    });
    expect(url).toBe(
      '/api/v2/services?serviceCategoryId=c0000000-0000-0000-0000-000000000003&searchTerm=amateur+radio&pageNumber=2&pageSize=50'
    );
  });

  test('omits empty category/search params and clamps excessive pageSize to 500', () => {
    const url = buildAdminServicesUrl({
      serviceCategoryId: '   ',
      searchTerm: '',
      pageNumber: 0,
      pageSize: 9999,
    });
    expect(url).toBe('/api/v2/services?pageNumber=1&pageSize=500');
  });
});
