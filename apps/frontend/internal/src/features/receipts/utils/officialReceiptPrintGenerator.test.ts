import type { OfficialReceiptDto } from '@edge/api';
import {
  generateOfficialReceiptPrintHtml,
  OfficialReceiptPrintOptions,
} from './officialReceiptPrintGenerator';

function createMockReceipt(overrides: Partial<OfficialReceiptDto> = {}): OfficialReceiptDto {
  return {
    id: 'or-1',
    tenantId: 'tenant-r07',
    status: 'Issued',
    officialReceiptNumber: 'OR-2026-000123',
    issuedAt: '2026-12-14T08:00:00Z',
    payorName: 'GLOBAL TELECOMMUNICATIONS & BROADCASTING CORPORATION',
    payorAddress: 'Unit 1405 Skyrise Tower 4B, Cebu IT Park, Brgy. Apas, Cebu City, Cebu, Philippines 6000',
    amount: 4500,
    paymentMethod: 'Cash',
    issuedByUserName: 'JUAN DELA CRUZ',
    lineItems: [
      {
        id: 'li-1',
        feeCode: 'LIC-01',
        description: 'Radio Station License Fee for Fixed and Land Mobile Service (3 Years) <Verified>',
        amount: 4500,
      },
    ],
    ...overrides,
  };
}

function createOverlayOptions(): OfficialReceiptPrintOptions {
  return {
    outputMode: 'accountable_form',
    paperSize: 'letter',
    orientation: 'portrait',
    calibration: { offsetXmm: 0, offsetYmm: 0, scalePercent: 100 },
    agencyOffice: 'NTC REGIONAL OFFICE NO. VII - CEBU CITY',
  };
}

describe('officialReceiptPrintGenerator (AF-51)', () => {
  it('escapes HTML and avoids nowrap/overflow:hidden clipping on long line item descriptions', () => {
    const html = generateOfficialReceiptPrintHtml(createMockReceipt(), createOverlayOptions());

    expect(html).toContain('&lt;Verified&gt;');
    expect(html).toContain('GLOBAL TELECOMMUNICATIONS &amp; BROADCASTING CORPORATION');
    expect(html).not.toContain('white-space: nowrap; overflow: hidden;');
    expect(html).toContain('overflow: visible;');
  });

  it('compresses vertical spacing when more than 8 line items exist so items do not collide with Total Amount at 136mm', () => {
    const manyItems = Array.from({ length: 12 }, (_, idx) => ({
      id: `item-${idx + 1}`,
      feeCode: `FEE-${idx + 1}`,
      description: `Regulatory Assessment Line Item #${idx + 1}`,
      amount: 100,
    }));

    const html = generateOfficialReceiptPrintHtml(
      createMockReceipt({ lineItems: manyItems, amount: 1200 }),
      createOverlayOptions()
    );

    expect(html).toContain('Regulatory Assessment Line Item #12');
    // 12th item index 11: 72 + 11 * 5 = 127mm (< 136mm Total Amount)
    expect(html).toContain('top: 127mm;');
  });

  it('renders the configured collectingOfficerTitle instead of a hardcoded cashier role on plain paper', () => {
    const html = generateOfficialReceiptPrintHtml(createMockReceipt(), {
      ...createOverlayOptions(),
      outputMode: 'plain_paper',
      collectingOfficerName: 'MARIA TERESA REYES',
      collectingOfficerTitle: 'Special Collecting Officer II',
    });

    expect(html).toContain('MARIA TERESA REYES');
    expect(html).toContain('Special Collecting Officer II');
    expect(html).not.toContain('Collecting Officer / Cashier');
  });
});
