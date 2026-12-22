import { z } from 'zod';
import type { InternalVerificationStatusFilter } from '@edge/api';

export const DOCUMENT_TYPE_FILTERS = [
  'All',
  'License',
  'Permit',
  'Certificate',
  'Accreditation',
  'Admission Slip',
] as const;

export type DocumentTypeFilter = (typeof DOCUMENT_TYPE_FILTERS)[number];

export const VERIFICATION_STATUS_FILTERS: readonly InternalVerificationStatusFilter[] = [
  'All',
  'Valid',
  'Expired',
  'Cancelled',
] as const;

export const licenseVerificationSearchSchema = z.object({
  query: z
    .string()
    .trim()
    .min(2, 'Enter at least 2 characters (license no., permit no., call sign, QR code, or name).')
    .max(250, 'Search query must not exceed 250 characters.'),
  documentType: z.enum(DOCUMENT_TYPE_FILTERS),
  status: z.enum(['All', 'Valid', 'Expired', 'Cancelled']),
  regionId: z.string(),
});

export type LicenseVerificationSearchValues = z.infer<typeof licenseVerificationSearchSchema>;

export const VERIFICATION_PAGE_SIZES = [10, 20, 50] as const;

export type VerificationPageSize = (typeof VERIFICATION_PAGE_SIZES)[number];

export interface LicenseVerificationCompareContext {
  applicantName?: string | null;
  licenseNumber?: string | null;
  permitNumber?: string | null;
  callSign?: string | null;
  applicationReference?: string | null;
  documentTypeLabel?: string | null;
  serviceName?: string | null;
}
