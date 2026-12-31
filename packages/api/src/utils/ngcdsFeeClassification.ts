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

export interface DepositoryAccountLike {
  accountNumber?: string | null;
  fundCluster?: string | null;
  accountName?: string | null;
  remarks?: string | null;
}

export interface ReceiptDepositLike {
  id: string;
  amount: number;
  paymentMethod?: string | null;
  remarks?: string | null;
  depositId?: string | null;
  dstDepositId?: string | null;
  lineItems?: readonly NgcdsFeeLineLike[] | null;
}

export interface ReceiptDepositSeparationSummary {
  dstTotal: number;
  dstCash: number;
  dstCheck: number;
  otherTotal: number;
  otherCash: number;
  otherCheck: number;
  otherFeesTotal: number;
  sufTotal: number;
  uplrfTotal: number;
  hasDst: boolean;
  hasOtherCollections: boolean;
  requiresSeparation: boolean;
  receiptDstAmounts: Record<string, number>;
  receiptOtherAmounts: Record<string, number>;
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

/**
 * Detects whether a depository bank account is designated for Documentary Stamp Tax (DST)
 * remittance per NTC MO No. 007-07-2026 / BTr TC No. 03-2025 (BTr-BIR-Doc Stamp / 3402-2829-15).
 */
export function isDstDepositoryAccount(account?: DepositoryAccountLike | null): boolean {
  if (account === null || account === undefined) return false;
  const digits = (account.accountNumber ?? '').replace(/\D+/g, '');
  if (digits === '3402282915') {
    return true;
  }

  const combined = `${account.fundCluster ?? ''} ${account.accountName ?? ''} ${account.remarks ?? ''}`.toLowerCase();
  return (
    combined.includes('documentary stamp') ||
    combined.includes('doc stamp') ||
    combined.includes('docstamp') ||
    combined.includes('btr-bir') ||
    /\bdst\b/.test(combined)
  );
}

interface RawBreakdownItem {
  mode: string;
  amount: number;
  ngcdsBucket?: string;
  bucketLabel?: string;
}

function extractRawBreakdownItems(remarks?: string | null): RawBreakdownItem[] {
  if (typeof remarks !== 'string' || remarks.length === 0) return [];
  const startTag = '[PAYMENT_BREAKDOWN:';
  const startIdx = remarks.indexOf(startTag);
  if (startIdx < 0) return [];

  const jsonStart = startIdx + startTag.length;
  const endTag = ':END_PAYMENT_BREAKDOWN]';
  const endIdx = remarks.indexOf(endTag, jsonStart);
  if (endIdx < 0) return [];

  const rawJson = remarks.slice(jsonStart, endIdx).trim();
  if (rawJson.length === 0) return [];

  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (typeof parsed !== 'object' || parsed === null) return [];
    const itemsVal = 'items' in parsed ? parsed.items : null;
    if (!Array.isArray(itemsVal)) return [];

    const result: RawBreakdownItem[] = [];
    for (const entry of itemsVal) {
      if (typeof entry !== 'object' || entry === null) continue;
      const modeVal = 'mode' in entry && typeof entry.mode === 'string' ? entry.mode.trim() : '';
      const amountVal = 'amount' in entry && typeof entry.amount === 'number' && Number.isFinite(entry.amount) ? entry.amount : 0;
      const bucketVal = 'ngcdsBucket' in entry && typeof entry.ngcdsBucket === 'string' ? entry.ngcdsBucket.trim() : undefined;
      const labelVal = 'bucketLabel' in entry && typeof entry.bucketLabel === 'string' ? entry.bucketLabel.trim() : undefined;
      if (modeVal.length > 0 && amountVal > 0) {
        result.push({ mode: modeVal, amount: amountVal, ngcdsBucket: bucketVal, bucketLabel: labelVal });
      }
    }
    return result;
  } catch {
    return [];
  }
}

/**
 * Splits a batch of Official Receipts into Documentary Stamp Tax (DST) vs. Other Collections
 * with Cash/Check totals pursuant to NTC MO No. 007-07-2026 (BTr TC No. 03-2025).
 */
export function computeReceiptsDepositSeparation(
  receipts?: readonly ReceiptDepositLike[] | null
): ReceiptDepositSeparationSummary {
  let dstTotal = 0;
  let dstCash = 0;
  let dstCheck = 0;
  let otherTotal = 0;
  let otherCash = 0;
  let otherCheck = 0;
  let otherFeesTotal = 0;
  let sufTotal = 0;
  let uplrfTotal = 0;
  const receiptDstAmounts: Record<string, number> = {};
  const receiptOtherAmounts: Record<string, number> = {};

  if (!Array.isArray(receipts) || receipts.length === 0) {
    return {
      dstTotal: 0,
      dstCash: 0,
      dstCheck: 0,
      otherTotal: 0,
      otherCash: 0,
      otherCheck: 0,
      otherFeesTotal: 0,
      sufTotal: 0,
      uplrfTotal: 0,
      hasDst: false,
      hasOtherCollections: false,
      requiresSeparation: false,
      receiptDstAmounts,
      receiptOtherAmounts,
    };
  }

  for (const receipt of receipts) {
    let rDst = 0;
    let rOtherFees = 0;
    let rSuf = 0;
    let rUplrf = 0;

    const lineItems = receipt.lineItems ?? [];
    if (lineItems.length > 0) {
      for (const li of lineItems) {
        const amt = typeof li.amount === 'number' && Number.isFinite(li.amount) ? li.amount : 0;
        if (amt <= 0) continue;
        const bucket = classifyNgcdsFeeBucket(li.feeCode ?? li.itemCode, li.description ?? li.particular);
        if (bucket === 'DST') {
          rDst = round2(rDst + amt);
        } else if (bucket === 'SUF') {
          rSuf = round2(rSuf + amt);
        } else if (bucket === 'UPLRF') {
          rUplrf = round2(rUplrf + amt);
        } else {
          rOtherFees = round2(rOtherFees + amt);
        }
      }
    } else if (receipt.amount > 0) {
      const fallbackBucket = classifyNgcdsFeeBucket(null, receipt.remarks);
      if (fallbackBucket === 'DST') {
        rDst = round2(receipt.amount);
      } else {
        rOtherFees = round2(receipt.amount);
      }
    }

    let rOther = round2(rOtherFees + rSuf + rUplrf);
    const rLineSum = round2(rDst + rOther);
    if (receipt.amount > 0 && rLineSum > 0 && Math.abs(receipt.amount - rLineSum) > 0.01) {
      const diff = round2(receipt.amount - rLineSum);
      if (rOther > 0) {
        rOther = Math.max(0, round2(rOther + diff));
        rOtherFees = Math.max(0, round2(rOtherFees + diff));
      } else {
        rDst = Math.max(0, round2(rDst + diff));
      }
    }

    const skipOtherLeg =
      typeof receipt.depositId === 'string' && receipt.depositId.trim().length > 0;
    const skipDstLeg =
      typeof receipt.dstDepositId === 'string' && receipt.dstDepositId.trim().length > 0;

    if (skipOtherLeg) {
      rOther = 0;
      rOtherFees = 0;
      rSuf = 0;
      rUplrf = 0;
    }
    if (skipDstLeg) {
      rDst = 0;
    }

    receiptDstAmounts[receipt.id] = rDst;
    receiptOtherAmounts[receipt.id] = rOther;

    if (rDst <= 0 && rOther <= 0) {
      continue;
    }

    dstTotal = round2(dstTotal + rDst);
    otherTotal = round2(otherTotal + rOther);
    otherFeesTotal = round2(otherFeesTotal + rOtherFees);
    sufTotal = round2(sufTotal + rSuf);
    uplrfTotal = round2(uplrfTotal + rUplrf);

    const breakdownItems = extractRawBreakdownItems(receipt.remarks);
    if (breakdownItems.length > 0) {
      let bdDstCash = 0;
      let bdDstCheck = 0;
      let bdOtherCash = 0;
      let bdOtherCheck = 0;
      let matchedAny = false;

      for (const item of breakdownItems) {
        const modeLower = item.mode.toLowerCase();
        const isCheck = modeLower === 'check';
        const isCash = modeLower === 'cash';
        if (!isCheck && !isCash) continue;

        const labelLower = (item.bucketLabel ?? '').toLowerCase();
        const isDstItem =
          item.ngcdsBucket === 'DST' ||
          (labelLower.length > 0 &&
            !labelLower.includes('+') &&
            (labelLower.includes('documentary stamp') || /\bdst\b/.test(labelLower)));

        if (isDstItem) {
          matchedAny = true;
          if (!skipDstLeg) {
            if (isCheck) bdDstCheck = round2(bdDstCheck + item.amount);
            else bdDstCash = round2(bdDstCash + item.amount);
          }
        } else if (item.ngcdsBucket !== undefined && item.ngcdsBucket.length > 0) {
          matchedAny = true;
          if (!skipOtherLeg) {
            if (isCheck) bdOtherCheck = round2(bdOtherCheck + item.amount);
            else bdOtherCash = round2(bdOtherCash + item.amount);
          }
        }
      }

      if (
        matchedAny &&
        Math.abs(bdDstCash + bdDstCheck - rDst) <= 0.05 &&
        Math.abs(bdOtherCash + bdOtherCheck - rOther) <= 0.05
      ) {
        dstCash = round2(dstCash + bdDstCash);
        dstCheck = round2(dstCheck + bdDstCheck);
        otherCash = round2(otherCash + bdOtherCash);
        otherCheck = round2(otherCheck + bdOtherCheck);
        continue;
      }
    }

    const methodLower = (receipt.paymentMethod ?? '').toLowerCase();
    if (methodLower === 'check') {
      dstCheck = round2(dstCheck + rDst);
      otherCheck = round2(otherCheck + rOther);
    } else if (methodLower === 'cash') {
      dstCash = round2(dstCash + rDst);
      otherCash = round2(otherCash + rOther);
    }
  }

  return {
    dstTotal,
    dstCash,
    dstCheck,
    otherTotal,
    otherCash,
    otherCheck,
    otherFeesTotal,
    sufTotal,
    uplrfTotal,
    hasDst: dstTotal > 0,
    hasOtherCollections: otherTotal > 0,
    requiresSeparation: dstTotal > 0 && otherTotal > 0,
    receiptDstAmounts,
    receiptOtherAmounts,
  };
}

export function classifyNgcdsFeeBucket(
  feeCode?: string | null,
  description?: string | null
): NgcdsFeeBucketKey {
  const code = (feeCode ?? '').trim().toUpperCase();
  const digits = code.replace(/\D+/g, '');
  const desc = (description ?? '').trim().toLowerCase();

  if (
    code === 'DST' ||
    code === 'DOC_STAMP' ||
    code === 'DOCSTAMP' ||
    code === 'DOC_STAMP_TAX' ||
    digits === '40104010' ||
    digits === '20201050' ||
    digits === '40101010' ||
    desc.includes('documentary stamp') ||
    /\bdst\b/.test(desc)
  ) {
    return 'DST';
  }

  if (
    code === 'SUF' ||
    code.startsWith('SUF-') ||
    code.startsWith('SUF_') ||
    digits === '40201080' ||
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
