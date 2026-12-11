// @ts-expect-error - bun test runtime module
import { describe, it, expect } from 'bun:test';
import { fieldOfficeSchema } from './fieldOffice.schema';

describe('fieldOfficeSchema', () => {
  it('accepts a valid field office with optional empty contactEmail, provinceId, and officerInChargeId', () => {
    const result = fieldOfficeSchema.safeParse({
      name: 'Cagayan de Oro Main Office',
      code: 'CDO-001',
      category: 'Main',
      address: 'Kauswagan, Cagayan de Oro City',
      provinceId: null,
      contactPhone: '(088) 856-1234',
      contactEmail: '',
      officerInChargeId: '11111111-1111-1111-1111-111111111111',
      description: 'Main regional hub',
      isActive: true,
    });

    expect(result.success).toBe(true);
  });

  it('rejects an invalid contactEmail when non-empty', () => {
    const result = fieldOfficeSchema.safeParse({
      name: 'Cagayan de Oro Main Office',
      code: 'CDO-001',
      category: 'Extension',
      address: 'Iligan City',
      contactPhone: '(063) 221-1234',
      contactEmail: 'not-an-email',
    });

    expect(result.success).toBe(false);
  });
});
