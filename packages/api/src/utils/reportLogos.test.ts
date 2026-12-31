import { describe, expect, test } from 'bun:test';
import { normalizeApiBaseUrl } from '../apiClient';
import {
  buildReportLogoConfig,
  buildReportLogoUrl,
  normalizeReportLogoBaseUrl,
} from './reportLogos';
import { parsePublicSystemConfig } from '../hooks/usePublicSystemConfig';

describe('reportLogos utilities & public system config parsing', () => {
  test('normalizeApiBaseUrl strips trailing slashes and /api/v2 suffix to prevent 404 double-prefixing', () => {
    expect(normalizeApiBaseUrl('https://api.ntc-edge.gov.ph/')).toBe(
      'https://api.ntc-edge.gov.ph'
    );
    expect(normalizeApiBaseUrl('https://api.ntc-edge.gov.ph/api/v2')).toBe(
      'https://api.ntc-edge.gov.ph'
    );
    expect(normalizeApiBaseUrl('https://api.ntc-edge.gov.ph/API/V2/')).toBe(
      'https://api.ntc-edge.gov.ph'
    );
    expect(normalizeApiBaseUrl('  https://localhost:7096/api/v2///  ')).toBe(
      'https://localhost:7096'
    );
  });

  test('normalizeReportLogoBaseUrl strips trailing slashes and /api/v2 suffix', () => {
    expect(normalizeReportLogoBaseUrl('https://api.ntc-edge.gov.ph/')).toBe(
      'https://api.ntc-edge.gov.ph'
    );
    expect(normalizeReportLogoBaseUrl('https://api.ntc-edge.gov.ph/api/v2/')).toBe(
      'https://api.ntc-edge.gov.ph'
    );
  });

  test('buildReportLogoUrl constructs versioned cache-busted endpoint URLs', () => {
    expect(
      buildReportLogoUrl('left_seal', '639000123456', 'https://api.ntc-edge.gov.ph')
    ).toBe(
      'https://api.ntc-edge.gov.ph/api/v2/system-config/report-logos/left_seal?v=639000123456'
    );

    expect(buildReportLogoUrl('agency_seal', '', 'http://localhost:5000')).toBe(
      'http://localhost:5000/api/v2/system-config/report-logos/agency_seal?v=default'
    );
  });

  test('buildReportLogoConfig builds both left_seal and agency_seal URLs', () => {
    const config = buildReportLogoConfig(
      { leftSealVersion: 'v-bagong', agencySealVersion: 'v-ntc-2' },
      'https://edge.ntc.gov.ph'
    );

    expect(config.leftSealVersion).toBe('v-bagong');
    expect(config.agencySealVersion).toBe('v-ntc-2');
    expect(config.leftSealUrl).toBe(
      'https://edge.ntc.gov.ph/api/v2/system-config/report-logos/left_seal?v=v-bagong'
    );
    expect(config.agencySealUrl).toBe(
      'https://edge.ntc.gov.ph/api/v2/system-config/report-logos/agency_seal?v=v-ntc-2'
    );
  });

  test('parsePublicSystemConfig parses REPORT_LOGO_*_VERSION keys into reportLogos', () => {
    const parsed = parsePublicSystemConfig([
      {
        id: '1',
        category: 'ReportBranding',
        key: 'REPORT_LOGO_LEFT_VERSION',
        value: '202612080915',
      },
      {
        id: '2',
        category: 'ReportBranding',
        key: 'REPORT_LOGO_AGENCY_VERSION',
        value: '202612080920',
      },
    ]);

    expect(parsed.reportLogoLeftVersion).toBe('202612080915');
    expect(parsed.reportLogoAgencyVersion).toBe('202612080920');
    expect(parsed.reportLogos.leftSealUrl).toContain(
      '/api/v2/system-config/report-logos/left_seal?v=202612080915'
    );
    expect(parsed.reportLogos.agencySealUrl).toContain(
      '/api/v2/system-config/report-logos/agency_seal?v=202612080920'
    );
  });
});
