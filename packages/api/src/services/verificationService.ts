import { apiClient } from '../apiClient';
import type { ApiResponse } from '../types';
import { safeAsync } from '../utils/safeAsync';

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

export type InternalVerificationStatusFilter = 'All' | 'Valid' | 'Expired' | 'Cancelled';

export interface IssuedDocumentLineageItemDto {
  issuedDocumentId: string;
  applicationId: string;
  relationship: 'Previous' | 'Current' | 'RenewedBy' | string;
  documentType: string;
  formNumber: string;
  licenseNumber?: string | null;
  issuingOffice: string;
  issuingRegionName?: string | null;
  issueDate: string;
  expiryDate?: string | null;
  authenticityStatus: string;
}

export interface InternalLicenseVerificationItemDto {
  issuedDocumentId: string;
  applicationId: string;
  authenticityStatus: 'Valid' | 'Expired' | 'Cancelled' | string;
  isValid: boolean;
  statusMessage: string;
  documentType: string;
  primaryNumberLabel?: string | null;
  serviceName?: string | null;
  serviceCode?: string | null;
  serviceCategory?: string | null;
  serviceVariantName?: string | null;
  formNumber: string;
  licenseNumber?: string | null;
  callSign?: string | null;
  stationClass?: string | null;
  frequencyBand?: string | null;
  granteeName: string;
  applicantType: 'Individual' | 'Company' | string;
  issuingTenantId: string;
  issuingRegionId?: string | null;
  issuingRegionName: string;
  issuingRegionCode?: string | null;
  issuingOffice: string;
  isCrossRegion: boolean;
  issueDate: string;
  expiryDate?: string | null;
  daysUntilExpiry?: number | null;
  officialReceiptNumber?: string | null;
  qrVerificationCode?: string | null;
  issuedByStaffName?: string | null;
  originalEvaluatorName?: string | null;
  applicationReferenceNumber?: string | null;
  renewalChain: IssuedDocumentLineageItemDto[];
}

export interface InternalLicenseVerificationSearchResultDto {
  query: string;
  detectedQrCode?: string | null;
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
  verifiedAtUtc: string;
  items: InternalLicenseVerificationItemDto[];
}

export interface SearchIssuedDocumentsParams {
  query: string;
  documentType?: string;
  status?: InternalVerificationStatusFilter;
  regionId?: string;
  page?: number;
  pageSize?: number;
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

  searchIssuedDocuments: async (
    params: SearchIssuedDocumentsParams
  ): Promise<[InternalLicenseVerificationSearchResultDto | null, string | null]> => {
    const trimmedQuery = params.query.trim();
    const queryParts: string[] = [`q=${encodeURIComponent(trimmedQuery)}`];

    if (
      typeof params.documentType === 'string' &&
      params.documentType.trim().length > 0 &&
      params.documentType.trim().toLowerCase() !== 'all'
    ) {
      queryParts.push(`documentType=${encodeURIComponent(params.documentType.trim())}`);
    }

    if (
      typeof params.status === 'string' &&
      params.status.trim().length > 0 &&
      params.status.trim().toLowerCase() !== 'all'
    ) {
      queryParts.push(`status=${encodeURIComponent(params.status.trim())}`);
    }

    if (typeof params.regionId === 'string' && params.regionId.trim().length > 0) {
      queryParts.push(`regionId=${encodeURIComponent(params.regionId.trim())}`);
    }

    if (typeof params.page === 'number' && params.page >= 1) {
      queryParts.push(`page=${params.page}`);
    }

    if (typeof params.pageSize === 'number' && params.pageSize >= 1) {
      queryParts.push(`pageSize=${params.pageSize}`);
    }

    const [response, err] = await safeAsync(
      apiClient.get<ApiResponse<InternalLicenseVerificationSearchResultDto>>(
        `/api/v2/verify/internal/search?${queryParts.join('&')}`
      )
    );

    if (err !== null || response === null) {
      const errorMessage =
        typeof err === 'string' && err.trim().length > 0
          ? err
          : 'Unable to search official issued records right now.';
      return [null, errorMessage];
    }

    const payload = response.data;
    if (payload.data !== undefined && payload.data !== null) {
      return [payload.data, null];
    }

    return [
      {
        query: trimmedQuery,
        detectedQrCode: null,
        totalCount: 0,
        page: params.page ?? 1,
        pageSize: params.pageSize ?? 10,
        totalPages: 1,
        hasPreviousPage: false,
        hasNextPage: false,
        verifiedAtUtc: new Date().toISOString(),
        items: [],
      },
      null,
    ];
  },
};
