import {
  classifyNgcdsFeeBucket,
  computeNgcdsBucketAllocations,
  computeReceiptsDepositSeparation,
  isDstDepositoryAccount,
  NGCDS_BUCKET_META,
} from './ngcdsFeeClassification';
import {
  extractCombinedCheckDetails,
  parsePaymentBreakdown,
  PaymentBreakdown,
  serializePaymentBreakdown,
} from './paymentBreakdown';

describe('NTC MO No. 007-07-2026 NGCDS Fee Classification & Check Separation', () => {
  it('classifies all 4 official NGCDS buckets with exact LBP BTr clearing account numbers', () => {
    expect(classifyNgcdsFeeBucket('SUF', 'Spectrum Users Fee')).toBe('SUF');
    expect(classifyNgcdsFeeBucket('DST', 'Documentary Stamp Tax')).toBe('DST');
    expect(classifyNgcdsFeeBucket('UPLRF', 'UP Legal Research Fund')).toBe('UPLRF');
    expect(classifyNgcdsFeeBucket('LIC', 'Radio Station License Renewal Fee')).toBe('OTHER_FEES');

    expect(NGCDS_BUCKET_META.SUF.lbpAccountNumber).toBe('3402-2848-45');
    expect(NGCDS_BUCKET_META.DST.lbpAccountNumber).toBe('3402-2829-15');
    expect(NGCDS_BUCKET_META.UPLRF.lbpAccountNumber).toBe('3402-2844-46');
    expect(NGCDS_BUCKET_META.OTHER_FEES.lbpAccountNumber).toBe('3402-2870-11');
  });

  it('aggregates SOA line items into non-zero NGCDS buckets in deterministic order', () => {
    const allocations = computeNgcdsBucketAllocations([
      { itemCode: 'LIC', particular: 'License Fee', amount: 1000 },
      { itemCode: 'PER', particular: 'Permit Fee', amount: 500 },
      { itemCode: 'SUF', particular: 'Spectrum Usage Fee', amount: 250 },
      { itemCode: 'DST', particular: 'Documentary Stamp Tax', amount: 30 },
    ]);

    expect(allocations.map((a) => [a.key, a.amount])).toEqual([
      ['OTHER_FEES', 1500],
      ['SUF', 250],
      ['DST', 30],
    ]);
  });

  it('round-trips NGCDS separated multi-check breakdown and combines check metadata for 1 OR per OP', () => {
    const breakdown: PaymentBreakdown = {
      isCombination: true,
      isNgcdsSeparated: true,
      totalAmount: 1530,
      items: [
        {
          id: 'ngcds-other_fees-1',
          mode: 'Check',
          ngcdsBucket: 'OTHER_FEES',
          bucketLabel: 'All Other Fees',
          amount: 1500,
          checkNumber: '001234',
          checkBank: 'BDO',
          checkDate: '2026-07-02',
        },
        {
          id: 'ngcds-dst-2',
          mode: 'Check',
          ngcdsBucket: 'DST',
          bucketLabel: 'DST',
          amount: 30,
          checkNumber: '001235',
          checkBank: 'BPI',
          checkDate: '2026-07-02',
        },
      ],
    };

    const serialized = serializePaymentBreakdown(breakdown);
    expect(serialized).toContain('[All Other Fees] Check (BDO #001234, 2026-07-02): ₱1,500.00');
    expect(serialized).toContain('[DST] Check (BPI #001235, 2026-07-02): ₱30.00');

    const parsed = parsePaymentBreakdown(serialized);
    expect(parsed?.isNgcdsSeparated).toBe(true);
    expect(parsed?.items).toHaveLength(2);
    expect(parsed?.items[0]?.ngcdsBucket).toBe('OTHER_FEES');
    expect(parsed?.items[1]?.ngcdsBucket).toBe('DST');

    const combined = extractCombinedCheckDetails(parsed?.items ?? []);
    expect(combined.checkCount).toBe(2);
    expect(combined.checkNumber).toBe('001234 (All Other Fees), 001235 (DST)');
    expect(combined.checkBank).toBe('BDO / BPI');
    expect(combined.checkDate).toBe('2026-07-02');
  });

  it('detects DST depository accounts and separates DST vs Other Collections for bank deposits', () => {
    expect(
      isDstDepositoryAccount({
        accountNumber: '3402-2829-15',
        accountName: 'BTr Clearing',
        fundCluster: '01',
      })
    ).toBe(true);
    expect(
      isDstDepositoryAccount({
        accountNumber: '0000-1111-22',
        accountName: 'NTC DST Remittance',
        fundCluster: 'DST - Documentary Stamp Tax',
      })
    ).toBe(true);
    expect(
      isDstDepositoryAccount({
        accountNumber: '3402-2870-11',
        accountName: 'BTr-NGAs Fees and Charges',
        fundCluster: '01 - Regular Agency Fund',
      })
    ).toBe(false);

    const summary = computeReceiptsDepositSeparation([
      {
        id: 'or-1',
        amount: 1530,
        paymentMethod: 'Cash',
        lineItems: [
          { feeCode: 'LF', description: 'License Fee', amount: 1500 },
          { feeCode: 'DST', description: 'Documentary Stamp Tax', amount: 30 },
        ],
      },
    ]);

    expect(summary.requiresSeparation).toBe(true);
    expect(summary.dstTotal).toBe(30);
    expect(summary.dstCash).toBe(30);
    expect(summary.otherTotal).toBe(1500);
    expect(summary.otherCash).toBe(1500);
    expect(summary.receiptDstAmounts['or-1']).toBe(30);
    expect(summary.receiptOtherAmounts['or-1']).toBe(1500);

    // Partial leg: Other Collections already deposited -> only DST remains
    const partialSummary = computeReceiptsDepositSeparation([
      {
        id: 'or-1',
        amount: 1530,
        paymentMethod: 'Cash',
        depositId: 'dep-other-1',
        dstDepositId: null,
        lineItems: [
          { feeCode: 'LF', description: 'License Fee', amount: 1500 },
          { feeCode: 'DST', description: 'Documentary Stamp Tax', amount: 30 },
        ],
      },
    ]);
    expect(partialSummary.requiresSeparation).toBe(false);
    expect(partialSummary.otherTotal).toBe(0);
    expect(partialSummary.dstTotal).toBe(30);
    expect(partialSummary.receiptOtherAmounts['or-1']).toBe(0);
    expect(partialSummary.receiptDstAmounts['or-1']).toBe(30);
  });
});
