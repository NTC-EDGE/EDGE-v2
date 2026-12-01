// @ts-expect-error - bun test runtime module
import { describe, expect, it } from 'bun:test';
import { buildServiceInformationsQueryUrl } from './serviceInformationQueryUtils';

describe('buildServiceInformationsQueryUrl', () => {
  it('builds default paginated query URL when optional filters are omitted', () => {
    const url = buildServiceInformationsQueryUrl({});
    expect(url).toBe('/api/v2/service-informations?pageNumber=1&pageSize=10');
  });

  it('includes trimmed search, serviceId, and serviceCategoryId params', () => {
    const url = buildServiceInformationsQueryUrl({
      pageNumber: 2,
      pageSize: 25,
      search: '  Radio Operator  ',
      serviceId: '50000000-0000-0000-0000-000000000002',
      serviceCategoryId: '40000000-0000-0000-0000-000000000001',
    });

    expect(url).toBe(
      '/api/v2/service-informations?pageNumber=2&pageSize=25&search=Radio+Operator&serviceId=50000000-0000-0000-0000-000000000002&serviceCategoryId=40000000-0000-0000-0000-000000000001'
    );
  });

  it('ignores blank or whitespace-only filters and normalizes non-positive pagination values', () => {
    const url = buildServiceInformationsQueryUrl({
      pageNumber: 0,
      pageSize: -5,
      search: '   ',
      serviceId: '',
      serviceCategoryId: '  ',
    });

    expect(url).toBe('/api/v2/service-informations?pageNumber=1&pageSize=10');
  });
});
