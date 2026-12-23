import { z } from 'zod';

export const LEGACY_SOURCE_PRESETS = [
  'MS Access',
  'Regional Excel',
  'Legacy Database',
  'Paper Archive',
] as const;

export const LEGACY_PREVIEW_STATUS_FILTERS = [
  'All',
  'Valid',
  'Duplicate',
  'Error',
] as const;

export type LegacyPreviewStatusFilter = (typeof LEGACY_PREVIEW_STATUS_FILTERS)[number];

export const LEGACY_PAGE_SIZES = [10, 20, 50] as const;
export type LegacyPageSize = (typeof LEGACY_PAGE_SIZES)[number];

export const legacyImportConfigSchema = z.object({
  sourceSystem: z
    .string()
    .trim()
    .min(2, 'Enter a source system name (e.g., MS Access).')
    .max(100, 'Source system must not exceed 100 characters.'),
  serviceId: z.string().trim().min(1, 'Select a target service first.'),
  serviceVariantId: z.string(),
  skipDuplicates: z.boolean(),
});

export type LegacyImportConfigValues = z.infer<typeof legacyImportConfigSchema>;
