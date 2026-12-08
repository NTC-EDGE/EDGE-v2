import { apiClient } from '../apiClient';
import type { ApiResponse } from '../types';

export type DocumentVerificationStatus =
  | 'Valid'
  | 'Expired'
  | 'Cancelled'
  | 'Pending'
  | 'NotFound';

export type DocumentVerificationCategory =
  | 'IssuedDocument'
  | 'OfficialReceipt'
  | 'StatementOfAccount'
  | 'OrderOfPayment'
  | 'Unknown';

export interface DocumentVerificationDto {
  isValid: boolean;
  status: DocumentVerificationStatus | string;
  statusMessage: string;
  documentCategory: DocumentVerificationCategory | string;
  documentType: string;
  verificationCode: string;
  controlNumber?: string | null;
  licenseNumber?: string | null;
  callSign?: string | null;
  stationClass?: string | null;
  granteeName?: string | null;
  issuingOffice?: string | null;
  issueDate?: string | null;
  expiryDate?: string | null;
  officialReceiptNumber?: string | null;
  amount?: number | null;
  verifiedAtUtc: string;
}

export function extractVerificationCodeFromPayload(rawValue: string): string {
  const cleaned = rawValue.replace(/[\r\n]+/g, ' ').trim();
  if (cleaned.length === 0) {
    return '';
  }

  if (/^https?:\/\//i.test(cleaned) || cleaned.includes('?')) {
    try {
      const parsed = new URL(
        /^https?:\/\//i.test(cleaned)
          ? cleaned
          : `https://verify.local/${cleaned.replace(/^\/+/, '')}`
      );
      const paramKeys = ['code', 'qr', 'qrCode', 'verificationCode', 'verify', 'token', 'ref'];
      for (const key of paramKeys) {
        const candidate = parsed.searchParams.get(key);
        if (candidate !== null && candidate.trim().length > 0) {
          return candidate.trim();
        }
      }
      const segments = parsed.pathname.split('/').filter((s) => s.length > 0);
      if (
        segments.length >= 2 &&
        segments[segments.length - 2].toLowerCase() === 'verify'
      ) {
        return decodeURIComponent(segments[segments.length - 1]).trim();
      }
    } catch {
      // Fall through to raw string
    }
  }

  return cleaned;
}

export function buildDocumentVerificationUrl(
  verificationCode: string,
  clientPortalBaseUrl?: string
): string {
  const cleanCode = verificationCode.trim();
  if (cleanCode.length === 0) {
    return '';
  }

  const trimmedBase =
    typeof clientPortalBaseUrl === 'string' && clientPortalBaseUrl.trim().length > 0
      ? clientPortalBaseUrl.trim().replace(/\/+$/, '')
      : '';

  if (/^https?:\/\//i.test(trimmedBase)) {
    return `${trimmedBase}/verify?code=${encodeURIComponent(cleanCode)}`;
  }

  return cleanCode;
}

export const verificationService = {
  verifyDocumentByCode: async (code: string): Promise<DocumentVerificationDto> => {
    const cleanCode = extractVerificationCodeFromPayload(code);
    const response = await apiClient.get<ApiResponse<DocumentVerificationDto>>(
      `/api/v2/verify?code=${encodeURIComponent(cleanCode)}`
    );
    const payload = response.data;
    if (payload.data !== undefined && payload.data !== null) {
      return payload.data;
    }

    return {
      isValid: false,
      status: 'NotFound',
      statusMessage: payload.message ?? 'Document verification record not found.',
      documentCategory: 'Unknown',
      documentType: '',
      verificationCode: cleanCode,
      verifiedAtUtc: new Date().toISOString(),
    };
  },
};
