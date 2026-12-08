import { getNormalizedApiBaseUrl } from '../apiClient';

export type ReportLogoSlot = 'left_seal' | 'agency_seal';

export interface ReportLogoConfig {
  leftSealUrl: string;
  agencySealUrl: string;
  leftSealVersion: string;
  agencySealVersion: string;
}

export interface ReportLogoMetadataDto {
  slot: string;
  label: string;
  description: string;
  isCustom: boolean;
  fileName: string;
  contentType: string;
  version: string;
  updatedAt: string | null;
  url: string;
}

export interface ReportLogosConfigurationDto {
  logos: ReportLogoMetadataDto[];
  applyToEmails: boolean;
}

export function normalizeReportLogoBaseUrl(apiBaseUrl?: string): string {
  const candidate =
    typeof apiBaseUrl === 'string' && apiBaseUrl.trim().length > 0
      ? apiBaseUrl.trim()
      : getNormalizedApiBaseUrl();

  const stripped = candidate.replace(/\/+$/, '');
  if (stripped.toLowerCase().endsWith('/api/v2')) {
    return stripped.slice(0, -'/api/v2'.length);
  }
  return stripped;
}

export function buildReportLogoUrl(
  slot: ReportLogoSlot,
  version?: string,
  apiBaseUrl?: string
): string {
  const base = normalizeReportLogoBaseUrl(apiBaseUrl);
  const safeVersion =
    typeof version === 'string' && version.trim().length > 0
      ? version.trim()
      : 'default';

  const path = `/api/v2/system-config/report-logos/${slot}?v=${encodeURIComponent(safeVersion)}`;
  return base.length > 0 ? `${base}${path}` : path;
}

export function buildReportLogoConfig(
  versions?: {
    leftSealVersion?: string;
    agencySealVersion?: string;
  },
  apiBaseUrl?: string
): ReportLogoConfig {
  const leftSealVersion =
    typeof versions?.leftSealVersion === 'string' && versions.leftSealVersion.trim().length > 0
      ? versions.leftSealVersion.trim()
      : 'default';
  const agencySealVersion =
    typeof versions?.agencySealVersion === 'string' && versions.agencySealVersion.trim().length > 0
      ? versions.agencySealVersion.trim()
      : 'default';

  return {
    leftSealUrl: buildReportLogoUrl('left_seal', leftSealVersion, apiBaseUrl),
    agencySealUrl: buildReportLogoUrl('agency_seal', agencySealVersion, apiBaseUrl),
    leftSealVersion,
    agencySealVersion,
  };
}
