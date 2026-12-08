import {
  NgcdsFeeBucketKey,
  NGCDS_BUCKET_META,
  isNgcdsFeeBucketKey,
} from './ngcdsFeeClassification';

export type PaymentItemMode = 'Cash' | 'Check' | 'Online';

export interface PaymentBreakdownItem {
  id: string;
  mode: PaymentItemMode;
  amount: number;
  ngcdsBucket?: NgcdsFeeBucketKey;
  bucketLabel?: string;
  checkNumber?: string;
  checkBank?: string;
  checkDate?: string;
  referenceNumber?: string;
  remarks?: string;
  isIssued?: boolean;
  orNumber?: string | null;
  issuedAt?: string | null;
  proofFileId?: string;
  proofFileName?: string;
  proofFileUri?: string;
}

export interface PaymentBreakdown {
  isCombination: boolean;
  isNgcdsSeparated?: boolean;
  totalAmount: number;
  items: PaymentBreakdownItem[];
  payorName?: string;
  userNotes?: string;
  proofOfPaymentFileId?: string;
  proofFileName?: string;
  proofFileUri?: string;
}

const BREAKDOWN_TAG_START = '[PAYMENT_BREAKDOWN:';
const BREAKDOWN_TAG_END = ']';
const EXPLICIT_TAG_END = ':END_PAYMENT_BREAKDOWN]';

/**
 * Serializes a PaymentBreakdown into a human-readable string with embedded JSON metadata.
 */
export function serializePaymentBreakdown(breakdown: PaymentBreakdown): string {
  const modeSummaries = breakdown.items.map((item) => {
    const formattedAmount = `₱${item.amount.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

    const issuedTag = item.isIssued && item.orNumber ? ` [Issued OR #${item.orNumber}]` : '';
    const resolvedBucketLabel =
      item.bucketLabel && item.bucketLabel.trim().length > 0
        ? item.bucketLabel.trim()
        : item.ngcdsBucket !== undefined && isNgcdsFeeBucketKey(item.ngcdsBucket)
        ? NGCDS_BUCKET_META[item.ngcdsBucket].shortLabel
        : '';
    const bucketPrefix = resolvedBucketLabel.length > 0 ? `[${resolvedBucketLabel}] ` : '';

    if (item.mode === 'Check') {
      const bankInfo = item.checkBank ? ` (${item.checkBank}` : '';
      const numInfo = item.checkNumber ? ` #${item.checkNumber}` : '';
      const dateInfo = item.checkDate ? `, ${item.checkDate}` : '';
      const closeParen = bankInfo || numInfo || dateInfo ? ')' : '';
      return `${bucketPrefix}Check${bankInfo}${numInfo}${dateInfo}${closeParen}: ${formattedAmount}${issuedTag}`;
    }

    if (item.mode === 'Online') {
      const gatewayMatch = item.remarks ? item.remarks.replace(/^Gateway:\s*/i, '').trim() : '';
      const gatewayInfo = gatewayMatch && gatewayMatch.toLowerCase() !== 'online' ? ` - ${gatewayMatch}` : '';
      const refInfo = item.referenceNumber ? ` (Ref: ${item.referenceNumber})` : '';
      return `${bucketPrefix}Online${gatewayInfo}${refInfo}: ${formattedAmount}${issuedTag}`;
    }

    return `${bucketPrefix}Cash: ${formattedAmount}${issuedTag}`;
  });

  const humanReadable = breakdown.isCombination
    ? `Combination Payment: ${modeSummaries.join(' + ')} (Total: ₱${breakdown.totalAmount.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })})`
    : modeSummaries.join(', ');

  const notesPart = breakdown.userNotes && breakdown.userNotes.trim().length > 0
    ? ` Note: ${breakdown.userNotes.trim()}`
    : '';

  const jsonPayload = JSON.stringify(breakdown);

  return `${humanReadable}.${notesPart} ${BREAKDOWN_TAG_START}${jsonPayload}${EXPLICIT_TAG_END}`.trim();
}

/**
 * Parses a PaymentBreakdown from remarks text if present.
 */
export function parsePaymentBreakdown(remarks?: string | null): PaymentBreakdown | null {
  if (!remarks || typeof remarks !== 'string') {
    return null;
  }

  const startIndex = remarks.indexOf(BREAKDOWN_TAG_START);
  if (startIndex !== -1) {
    const jsonStartIndex = startIndex + BREAKDOWN_TAG_START.length;
    let jsonString: string | null = null;

    // Check for explicit end delimiter first
    const explicitEnd = remarks.indexOf(EXPLICIT_TAG_END, jsonStartIndex);
    if (explicitEnd !== -1) {
      jsonString = remarks.substring(jsonStartIndex, explicitEnd).trim();
    } else {
      // Find matching root JSON object by counting braces
      let braceCount = 0;
      let started = false;
      for (let i = jsonStartIndex; i < remarks.length; i++) {
        if (remarks[i] === '{') {
          braceCount++;
          started = true;
        } else if (remarks[i] === '}') {
          braceCount--;
          if (started && braceCount === 0) {
            jsonString = remarks.substring(jsonStartIndex, i + 1).trim();
            break;
          }
        }
      }

      // Fallback: look for last closing bracket in remarks
      if (!jsonString) {
        const lastBracket = remarks.lastIndexOf(']');
        if (lastBracket > jsonStartIndex) {
          jsonString = remarks.substring(jsonStartIndex, lastBracket).trim();
        }
      }
    }

    if (jsonString) {
      try {
        const parsed: unknown = JSON.parse(jsonString);
        if (isValidPaymentBreakdown(parsed)) {
          return parsed;
        }
      } catch {
        // Fall back to text parsing below
      }
    }
  }

  // Fallback: extract combination amounts and modes from human-readable text if JSON was stripped
  const lower = remarks.toLowerCase();
  if (lower.includes('combination payment:')) {
    const items: PaymentBreakdownItem[] = [];
    const checkMatch = remarks.match(/Check(?:\s*\(([^#)]*?)(?:\s*#([^\s,)]+))?(?:,\s*([^\s)]+))?\))?:\s*₱?([0-9,.]+)/i);
    if (checkMatch) {
      const parsedAmt = parseFloat((checkMatch[4] ?? '0').replace(/,/g, ''));
      if (parsedAmt > 0) {
        items.push({
          id: 'text-check',
          mode: 'Check',
          amount: parsedAmt,
          checkBank: checkMatch[1]?.trim() || undefined,
          checkNumber: checkMatch[2]?.trim() || undefined,
          checkDate: checkMatch[3]?.trim() || undefined,
        });
      }
    }

    const cashMatch = remarks.match(/Cash:\s*₱?([0-9,.]+)/i);
    if (cashMatch) {
      const parsedAmt = parseFloat((cashMatch[1] ?? '0').replace(/,/g, ''));
      if (parsedAmt > 0) {
        items.push({
          id: 'text-cash',
          mode: 'Cash',
          amount: parsedAmt,
        });
      }
    }

    const onlineMatch = remarks.match(/Online(?:\s*-\s*[^(:]+)?(?:\s*\(Ref:\s*([^)]+)\))?:\s*₱?([0-9,.]+)/i);
    if (onlineMatch) {
      const parsedAmt = parseFloat((onlineMatch[2] ?? '0').replace(/,/g, ''));
      if (parsedAmt > 0) {
        items.push({
          id: 'text-online',
          mode: 'Online',
          amount: parsedAmt,
          referenceNumber: onlineMatch[1]?.trim() || undefined,
        });
      }
    }

    if (items.length > 0) {
      const totalAmount = items.reduce((sum, it) => sum + it.amount, 0);
      return {
        isCombination: true,
        totalAmount,
        items,
      };
    }
  }

  return null;
}

function isValidPaymentBreakdown(data: unknown): data is PaymentBreakdown {
  if (typeof data !== 'object' || data === null) {
    return false;
  }
  return (
    typeof Reflect.get(data, 'isCombination') === 'boolean' &&
    typeof Reflect.get(data, 'totalAmount') === 'number' &&
    Array.isArray(Reflect.get(data, 'items'))
  );
}

/**
 * Formats all Check items from a PaymentBreakdown into combined Check Number and Drawee Bank strings
 * for single-OR issuance (NTC MO 007-07-2026 Sec. 4).
 */
export function extractCombinedCheckDetails(items: readonly PaymentBreakdownItem[]): {
  checkNumber: string;
  checkBank: string;
  checkDate: string;
  checkCount: number;
} {
  const checkItems = items.filter((item) => item.mode === 'Check');
  if (checkItems.length === 0) {
    return { checkNumber: '', checkBank: '', checkDate: '', checkCount: 0 };
  }

  if (checkItems.length === 1) {
    const only = checkItems[0];
    return {
      checkNumber: only?.checkNumber?.trim() ?? '',
      checkBank: only?.checkBank?.trim() ?? '',
      checkDate: only?.checkDate?.trim() ?? '',
      checkCount: 1,
    };
  }

  const numbers: string[] = [];
  const banks: string[] = [];
  let firstDate = '';

  for (const item of checkItems) {
    const num = item.checkNumber?.trim() ?? '';
    const bank = item.checkBank?.trim() ?? '';
    const date = item.checkDate?.trim() ?? '';
    const tag =
      item.bucketLabel && item.bucketLabel.trim().length > 0
        ? item.bucketLabel.trim()
        : item.ngcdsBucket !== undefined && isNgcdsFeeBucketKey(item.ngcdsBucket)
        ? NGCDS_BUCKET_META[item.ngcdsBucket].shortLabel
        : '';

    if (num.length > 0) {
      numbers.push(tag.length > 0 ? `${num} (${tag})` : num);
    }
    if (bank.length > 0 && !banks.includes(bank)) {
      banks.push(bank);
    }
    if (firstDate.length === 0 && date.length > 0) {
      firstDate = date;
    }
  }

  return {
    checkNumber: numbers.join(', '),
    checkBank: banks.join(' / '),
    checkDate: firstDate,
    checkCount: checkItems.length,
  };
}
