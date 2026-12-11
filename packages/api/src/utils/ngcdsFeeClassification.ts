/**
 * Official fee bucket classification and LBP BTr clearing account metadata
 * pursuant to NTC Memorandum Order No. 007-07-2026 (01 July 2026),
 * implementing BTr Treasury Circular No. 03-2025 (NGCDS).
 */

export type NgcdsFeeBucketKey = 'SUF' | 'DST' | 'UPLRF' | 'OTHER_FEES';

export interface NgcdsBucketMeta {
  key: NgcdsFeeBucketKey;
  label: string;
  shortLabel: string;
  btrClearingAccount: string;
  lbpAccountNumber: string;
}

export interface NgcdsBucketAllocation extends NgcdsBucketMeta {
  amount: number;
}

export interface NgcdsFeeLineLike {
  feeCode?: string | null;
  itemCode?: string | null;
  description?: string | null;
  particular?: string | null;
  amount: number;
}

export const NTC_CHECK_PAYEE_NAME = 'National Telecommunications Commission';

export const NGCDS_BUCKET_ORDER: readonly NgcdsFeeBucketKey[] = [
  'OTHER_FEES',
  'SUF',
  'UPLRF',
  'DST',
];

export const NGCDS_BUCKET_META: Record<NgcdsFeeBucketKey, NgcdsBucketMeta> = {
  SUF: {
    key: 'SUF',
    label: 'Spectrum Users Fee (SUF)',
    shortLabel: 'SUF',
    btrClearingAccount: 'BTr-NTC DICT-SAGF',
    lbpAccountNumber: '3402-2848-45',
  },
  DST: {
    key: 'DST',
    label: 'Documentary Stamp Tax (DST)',
    shortLabel: 'DST',
    btrClearingAccount: 'BTr-BIR-Doc Stamp',
    lbpAccountNumber: '3402-2829-15',
  },
  UPLRF: {
    key: 'UPLRF',
    label: 'UP Legal Research Fund (UPLRF)',
    shortLabel: 'UPLRF',
    btrClearingAccount: 'BTr-Other than IATF',
    lbpAccountNumber: '3402-2844-46',
  },
  OTHER_FEES: {
    key: 'OTHER_FEES',
    label: 'All Other Fees',
    shortLabel: 'All Other Fees',
    btrClearingAccount: 'BTr-NGAs Fees and Charges',
    lbpAccountNumber: '3402-2870-11',
  },
};

export function isNgcdsFeeBucketKey(value: unknown): value is NgcdsFeeBucketKey {
  return value === 'SUF' || value === 'DST' || value === 'UPLRF' || value === 'OTHER_FEES';
}

export function classifyNgcdsFeeBucket(
  feeCode?: string | null,
  description?: string | null
): NgcdsFeeBucketKey {
  const code = (feeCode ?? '').trim().toUpperCase();
  const desc = (description ?? '').trim().toLowerCase();

  if (
    code === 'DST' ||
    code === 'DOC_STAMP' ||
    code === 'DOCSTAMP' ||
    desc.includes('documentary stamp') ||
    /\bdst\b/.test(desc)
  ) {
    return 'DST';
  }

  if (
    code === 'SUF' ||
    code.startsWith('SUF-') ||
    code.startsWith('SUF_') ||
    desc.includes('spectrum user') ||
    desc.includes('spectrum usage') ||
    /\bsuf\b/.test(desc)
  ) {
    return 'SUF';
  }

  if (
    code === 'UPLRF' ||
    code === 'LRF' ||
    code === 'UP_LRF' ||
    desc.includes('legal research fund') ||
    desc.includes('up legal research') ||
    /\buplrf\b/.test(desc)
  ) {
    return 'UPLRF';
  }

  return 'OTHER_FEES';
}

export function isDstFeeLine(
  feeCode?: string | null,
  description?: string | null
): boolean {
  return classifyNgcdsFeeBucket(feeCode, description) === 'DST';
}

/**
 * Aggregates SOA / OP line items into the non-zero official NTC MO 007-07-2026 fee buckets.
 * Preserves deterministic order (All Other Fees, SUF, UPLRF, DST) and rounds to 2 decimals.
 */
export function computeNgcdsBucketAllocations(
  lineItems?: readonly NgcdsFeeLineLike[] | null
): NgcdsBucketAllocation[] {
  if (!Array.isArray(lineItems) || lineItems.length === 0) {
    return [];
  }

  const totals: Record<NgcdsFeeBucketKey, number> = {
    SUF: 0,
    DST: 0,
    UPLRF: 0,
    OTHER_FEES: 0,
  };

  for (const li of lineItems) {
    const amt = typeof li.amount === 'number' && Number.isFinite(li.amount) ? li.amount : 0;
    if (amt <= 0) continue;
    const code = li.feeCode ?? li.itemCode;
    const desc = li.description ?? li.particular;
    const bucket = classifyNgcdsFeeBucket(code, desc);
    totals[bucket] = Math.round((totals[bucket] + amt) * 100) / 100;
  }

  const result: NgcdsBucketAllocation[] = [];
  for (const key of NGCDS_BUCKET_ORDER) {
    const amount = totals[key];
    if (amount > 0) {
      result.push({
        ...NGCDS_BUCKET_META[key],
        amount,
      });
    }
  }

  return result;
}
