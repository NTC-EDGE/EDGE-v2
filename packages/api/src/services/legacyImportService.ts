import { apiClient } from '../apiClient';
import type { ApiResponse } from '../types';
import { safeAsync } from '../utils/safeAsync';
import {
  extractNamedSheetsFromXlsxBytesAsync,
  generateMultiSheetXlsxBytes,
  isXlsxBinary,
  type ExtractedXlsxSheet,
  type XlsxDropdownValidation,
  type XlsxNamedSheetSpec,
} from '../utils/xlsxCodec';

export interface LegacyImportServiceVariantOptionDto {
  id: string;
  type: string;
  description: string;
  displayName: string;
}

export interface LegacyImportScalarFieldSchemaDto {
  fieldId: string;
  key: string;
  label: string;
  sectionTitle: string;
  fieldType: string;
  isRequired: boolean;
  allowedOptions: string[];
  sampleValue: string;
}

export interface LegacyImportTabularColumnSchemaDto {
  key: string;
  label: string;
  columnType: string;
  isRequired: boolean;
  allowedOptions: string[];
  sampleValue: string;
}

export interface LegacyImportTabularFieldSchemaDto {
  fieldId: string;
  key: string;
  label: string;
  sectionTitle: string;
  sheetName: string;
  storageMode: string; // 'spreadsheet' | 'repeater'
  isRequired: boolean;
  columns: LegacyImportTabularColumnSchemaDto[];
}

export interface LegacyImportServiceSchemaDto {
  serviceId: string;
  serviceCode: string;
  serviceName: string;
  serviceCategory: string;
  canonicalDocumentType: string;
  formId?: string | null;
  formName?: string | null;
  formVersion?: string | null;
  selectedVariantId?: string | null;
  selectedVariantName?: string | null;
  variants: LegacyImportServiceVariantOptionDto[];
  fieldOffices: string[];
  scalarFields: LegacyImportScalarFieldSchemaDto[];
  tabularFields: LegacyImportTabularFieldSchemaDto[];
}

export interface LegacyImportOrphanChildRowDto {
  sheetName: string;
  rowNumber: number;
  recordKey: string;
  summary?: string | null;
}

export interface LegacyImportRowInputDto {
  rowNumber: number;
  recordKey?: string;
  service: string;
  transactionType?: string;
  documentType?: string;
  fieldOffice?: string;
  applicantType: string;
  companyName?: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  suffix?: string;
  region?: string;
  province?: string;
  cityMunicipality?: string;
  barangay?: string;
  streetAddress?: string;
  zipCode?: string;
  address?: string;
  contactNumber?: string;
  email?: string;
  formNumber?: string;
  licenseNumber?: string;
  callSign?: string;
  stationClass?: string;
  frequencyBand?: string;
  issueDate: string;
  expiryDate?: string;
  officialReceiptNumber?: string;
  amountPaid?: number;
  issuedByStaffName?: string;
  sourceSystem?: string;
  remarks?: string;
  formFieldValues?: Record<string, string>;
  tabularFieldRows?: Record<string, Array<Record<string, string>>>;
}

export type LegacyImportRowStatus = 'Valid' | 'Duplicate' | 'Error';

export interface LegacyImportRowValidationDto {
  rowNumber: number;
  recordKey?: string | null;
  status: LegacyImportRowStatus | string;
  resolvedServiceId?: string | null;
  resolvedServiceName?: string | null;
  resolvedServiceVariantId?: string | null;
  resolvedTransactionType?: string | null;
  resolvedDocumentType?: string | null;
  resolvedFieldOffice?: string | null;
  primaryNumber?: string | null;
  granteeName?: string | null;
  parsedIssueDate?: string | null;
  parsedExpiryDate?: string | null;
  matchedClientUserId?: string | null;
  matchedClientEmail?: string | null;
  duplicateExistingRecordSummary?: string | null;
  scalarFieldsCapturedCount: number;
  childEquipmentRowCount: number;
  tabularSummaries: string[];
  errors: string[];
  warnings: string[];
}

export interface LegacyImportValidationResultDto {
  serviceId?: string | null;
  serviceName?: string | null;
  serviceVariantId?: string | null;
  serviceVariantName?: string | null;
  totalRows: number;
  validCount: number;
  duplicateCount: number;
  errorCount: number;
  matchedClientCount: number;
  totalChildRows: number;
  orphanChildRows: LegacyImportOrphanChildRowDto[];
  rows: LegacyImportRowValidationDto[];
}

export interface LegacyImportFailedRowDto {
  rowNumber: number;
  granteeName?: string | null;
  primaryNumber?: string | null;
  reason: string;
}

export interface LegacyImportCommitResultDto {
  batchCode: string;
  sourceSystem: string;
  totalProcessed: number;
  importedCount: number;
  skippedDuplicateCount: number;
  failedCount: number;
  linkedClientCount: number;
  importedAtUtc: string;
  failedRows: LegacyImportFailedRowDto[];
}

export interface LegacyImportBatchSummaryDto {
  id: string;
  batchCode: string;
  sourceSystem: string;
  importedByName: string;
  importedAtUtc: string;
  importedCount: number;
  skippedDuplicateCount: number;
  failedCount: number;
  linkedClientCount: number;
  serviceSummary?: string | null;
}

export interface LegacyImportBatchesPageDto {
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
  items: LegacyImportBatchSummaryDto[];
}

export interface ParsedLegacyImportWorkbook {
  rows: LegacyImportRowInputDto[];
  orphanChildRows: LegacyImportOrphanChildRowDto[];
  detectedSheetNames: string[];
}

export const LEGACY_PHILIPPINE_REGION_OPTIONS: readonly string[] = [
  'National Capital Region (NCR)',
  'Cordillera Administrative Region (CAR)',
  'Region I (Ilocos Region)',
  'Region II (Cagayan Valley)',
  'Region III (Central Luzon)',
  'Region IV-A (Calabarzon)',
  'Mimaropa Region',
  'Region V (Bicol Region)',
  'Region VI (Western Visayas)',
  'Region VII (Central Visayas)',
  'Region VIII (Eastern Visayas)',
  'Negros Island Region (NIR)',
  'Region IX (Zamboanga Peninsula)',
  'Region X (Northern Mindanao)',
  'Region XI (Davao Region)',
  'Region XII (Soccsksargen)',
  'Region XIII (Caraga)',
  'Bangsamoro Autonomous Region In Muslim Mindanao (BARMM)',
] as const;

export const LEGACY_IMPORT_CORE_HEADERS: readonly string[] = [
  'Record Key / Control No. *',
  'Field Office',
  'Applicant Type *',
  'Company / Business Name',
  'First Name',
  'Middle Name',
  'Last Name',
  'Suffix',
  'Region',
  'Province',
  'City / Municipality',
  'Barangay',
  'Street Address',
  'Zip Code',
  'Contact Number',
  'Email Address',
  'Permit / Form No.',
  'License / Certificate No.',
  'Issue Date (YYYY-MM-DD) *',
  'Expiry Date (YYYY-MM-DD)',
  'Official Receipt No.',
  'Amount Paid',
  'Issued By / Signatory',
  'Remarks',
] as const;

function varySecondSampleValue(sample: string, colLabel: string): string {
  const l = colLabel.toLowerCase();
  if (l.includes('serial')) return sample.replace(/001$/, '002') || 'SN-2024-002';
  if (l.includes('freq')) {
    if (sample.includes('144.500')) return '145.000 MHz';
    return '145.500 MHz';
  }
  if (l.includes('model') || l.includes('make')) {
    return sample === 'ICOM IC-2300H' ? 'YAESU FT-2980R' : sample;
  }
  return sample;
}

/**
 * Generates a service-scoped Multi-Sheet .xlsx workbook directly from the live Form Builder schema:
 * - Sheet 1 ("Transactions"): Core legacy columns + all Service-specific scalar Form Builder fields.
 * - Sheet 2..N: One child sheet per Form Builder repeater/spreadsheet field linked by Record Key / Control No.
 */
export function buildLegacyImportXlsxTemplate(
  schema: LegacyImportServiceSchemaDto,
  options?: { defaultSourceSystem?: string }
): { filename: string; bytes: Uint8Array } {
  const sampleRecordKey = 'LEG-SAMPLE-001';
  const uniqueVariants = Array.from(
    new Set(schema.variants.map((v) => v.displayName.trim()).filter((v) => v.length > 0))
  );
  const hasVariants = uniqueVariants.length > 0;
  const variantHeader = uniqueVariants.length > 1 ? 'Service Variant *' : 'Service Variant';
  const sampleVariant = uniqueVariants[0] ?? '';

  const uniqueOffices = Array.from(
    new Set(schema.fieldOffices.map((o) => o.trim()).filter((o) => o.length > 0))
  );
  const sampleOffice = uniqueOffices[0] ?? '';
  const sourceNote =
    typeof options?.defaultSourceSystem === 'string' && options.defaultSourceSystem.trim().length > 0
      ? `Sample (${options.defaultSourceSystem.trim()}) - replace or delete before uploading`
      : 'Sample row - replace or delete before uploading';

  // Sheet 1: Transactions (Core + optional Service Variant dropdown + Scalar Form Builder fields)
  const sheet1Headers: string[] = hasVariants
    ? [LEGACY_IMPORT_CORE_HEADERS[0], variantHeader, ...LEGACY_IMPORT_CORE_HEADERS.slice(1)]
    : [...LEGACY_IMPORT_CORE_HEADERS];

  const baseSampleRest: string[] = [
    sampleOffice,
    'Individual',
    '',
    'Juan',
    'M.',
    'Dela Cruz',
    '',
    'Region I (Ilocos Region)',
    'La Union',
    'San Fernando City',
    'Catbangen',
    '123 Quezon Ave',
    '2500',
    '09171234567',
    'juan.delacruz@example.com',
    'NTC-R01-2023-0001',
    'LIC-R01-2023-0001',
    '2023-06-15',
    '2026-06-15',
    'OR-2023-001234',
    '650.00',
    'Engr. Regional Director',
    sourceNote,
  ];

  const sheet1Sample: string[] = hasVariants
    ? [sampleRecordKey, sampleVariant, ...baseSampleRest]
    : [sampleRecordKey, ...baseSampleRest];

  const sheet1Dropdowns: XlsxDropdownValidation[] = [
    {
      header: 'Applicant Type *',
      label: 'Applicant Type',
      allowedOptions: ['Individual', 'Company'],
    },
    {
      header: 'Region',
      label: 'Region',
      allowedOptions: [...LEGACY_PHILIPPINE_REGION_OPTIONS],
    },
  ];

  if (hasVariants) {
    sheet1Dropdowns.push({
      header: variantHeader,
      label: 'Service Variant',
      allowedOptions: uniqueVariants,
    });
  }

  if (uniqueOffices.length > 0) {
    sheet1Dropdowns.push({
      header: 'Field Office',
      label: 'Field Office',
      allowedOptions: uniqueOffices,
    });
  }

  for (const scalar of schema.scalarFields) {
    const headerLabel = scalar.isRequired ? `${scalar.label} *` : scalar.label;
    sheet1Headers.push(headerLabel);
    sheet1Sample.push(scalar.sampleValue || '');

    if (scalar.allowedOptions.length > 0) {
      sheet1Dropdowns.push({
        header: headerLabel,
        label: scalar.label,
        allowedOptions: scalar.allowedOptions,
      });
    }
  }

  const sheets: XlsxNamedSheetSpec[] = [
    {
      name: 'Transactions',
      headers: sheet1Headers,
      sampleRows: [sheet1Sample],
      dropdownValidations: sheet1Dropdowns,
    },
  ];

  // Sheet 2..N: One child sheet per Form Builder Repeater / Spreadsheet field
  for (const tabular of schema.tabularFields) {
    const childHeaders: string[] = ['Record Key / Control No. *'];
    const childSample1: string[] = [sampleRecordKey];
    const childSample2: string[] = [sampleRecordKey];
    const childDropdowns: XlsxDropdownValidation[] = [];

    for (const col of tabular.columns) {
      const colHeader = col.isRequired ? `${col.label} *` : col.label;
      childHeaders.push(colHeader);
      const s1 = col.sampleValue || '';
      childSample1.push(s1);
      childSample2.push(varySecondSampleValue(s1, col.label));

      if (col.allowedOptions.length > 0) {
        childDropdowns.push({
          header: colHeader,
          label: col.label,
          allowedOptions: col.allowedOptions,
        });
      }
    }

    sheets.push({
      name: tabular.sheetName,
      headers: childHeaders,
      sampleRows: [childSample1, childSample2],
      dropdownValidations: childDropdowns,
    });
  }

  const bytes = generateMultiSheetXlsxBytes(sheets);

  const svcSlug = (schema.serviceCode || schema.serviceName || 'Service')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);

  return {
    filename: `NTC_EDGE_Legacy_${svcSlug}.xlsx`,
    bytes,
  };
}

function normalizeHeaderKey(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .replace(/\*+$/g, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function normalizeJoinKey(raw: string): string {
  return raw.trim().toLowerCase();
}

function parseCsvMatrix(csvText: string): { rows: string[][]; rowNumbers: number[] } {
  const rows: string[][] = [];
  const rowNumbers: number[] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;
  let logicalRowNumber = 1;

  const cleaned = csvText.replace(/^\uFEFF/, '');
  const flushRow = (): void => {
    if (currentRow.some((cell) => cell.trim().length > 0)) {
      rows.push(currentRow);
      rowNumbers.push(logicalRowNumber);
    }
    logicalRowNumber++;
    currentRow = [];
    currentField = '';
  };

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField.trim());
      flushRow();
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField.trim());
      flushRow();
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    flushRow();
  }

  return { rows, rowNumbers };
}

type CanonicalColumnKey =
  | 'recordKey'
  | 'service'
  | 'transactionType'
  | 'documentType'
  | 'fieldOffice'
  | 'applicantType'
  | 'companyName'
  | 'firstName'
  | 'middleName'
  | 'lastName'
  | 'suffix'
  | 'region'
  | 'province'
  | 'cityMunicipality'
  | 'barangay'
  | 'streetAddress'
  | 'zipCode'
  | 'address'
  | 'contactNumber'
  | 'email'
  | 'formNumber'
  | 'licenseNumber'
  | 'callSign'
  | 'stationClass'
  | 'frequencyBand'
  | 'issueDate'
  | 'expiryDate'
  | 'officialReceiptNumber'
  | 'amountPaid'
  | 'issuedByStaffName'
  | 'sourceSystem'
  | 'remarks';

function matchCanonicalColumn(normalizedHeader: string): CanonicalColumnKey | null {
  if (
    normalizedHeader === 'recordkeycontrolno' ||
    normalizedHeader === 'recordkey' ||
    normalizedHeader === 'linkkey' ||
    normalizedHeader === 'transactionkey'
  ) {
    return 'recordKey';
  }
  if (normalizedHeader === 'service' || normalizedHeader === 'servicecode' || normalizedHeader === 'servicename') {
    return 'service';
  }
  if (
    normalizedHeader === 'servicevariant' ||
    normalizedHeader === 'servicevarianttype' ||
    normalizedHeader === 'transactiontype' ||
    normalizedHeader === 'applicationtype' ||
    normalizedHeader === 'variant'
  ) {
    return 'transactionType';
  }
  if (normalizedHeader === 'documenttype' || normalizedHeader === 'authorizationtype' || normalizedHeader === 'doctype') {
    return 'documentType';
  }
  if (normalizedHeader === 'fieldoffice' || normalizedHeader === 'office' || normalizedHeader === 'branch') {
    return 'fieldOffice';
  }
  if (normalizedHeader === 'applicanttype' || normalizedHeader === 'entitytype' || normalizedHeader === 'granteetype') {
    return 'applicantType';
  }
  if (normalizedHeader === 'companybusinessname' || normalizedHeader === 'companyname' || normalizedHeader === 'businessname') {
    return 'companyName';
  }
  if (normalizedHeader === 'firstname' || normalizedHeader === 'givenname') {
    return 'firstName';
  }
  if (normalizedHeader === 'middlename' || normalizedHeader === 'middleinitial') {
    return 'middleName';
  }
  if (normalizedHeader === 'lastname' || normalizedHeader === 'surname' || normalizedHeader === 'familyname') {
    return 'lastName';
  }
  if (normalizedHeader === 'suffix' || normalizedHeader === 'extension') {
    return 'suffix';
  }
  if (normalizedHeader === 'region') {
    return 'region';
  }
  if (normalizedHeader === 'province') {
    return 'province';
  }
  if (
    normalizedHeader === 'citymunicipality' ||
    normalizedHeader === 'cityormunicipality' ||
    normalizedHeader === 'city' ||
    normalizedHeader === 'municipality'
  ) {
    return 'cityMunicipality';
  }
  if (normalizedHeader === 'barangay' || normalizedHeader === 'brgy') {
    return 'barangay';
  }
  if (
    normalizedHeader === 'streetaddress' ||
    normalizedHeader === 'street' ||
    normalizedHeader === 'housestreet' ||
    normalizedHeader === 'streetbldg' ||
    normalizedHeader === 'buildingstreet'
  ) {
    return 'streetAddress';
  }
  if (normalizedHeader === 'zipcode' || normalizedHeader === 'postalcode' || normalizedHeader === 'zip') {
    return 'zipCode';
  }
  if (normalizedHeader === 'address' || normalizedHeader === 'completeaddress' || normalizedHeader === 'mailingaddress') {
    return 'address';
  }
  if (normalizedHeader === 'contactnumber' || normalizedHeader === 'contactno' || normalizedHeader === 'mobilenumber' || normalizedHeader === 'phonenumber') {
    return 'contactNumber';
  }
  if (normalizedHeader === 'email' || normalizedHeader === 'emailaddress') {
    return 'email';
  }
  if (
    normalizedHeader === 'permitformno' ||
    normalizedHeader === 'permitformcontrolno' ||
    normalizedHeader === 'formnumber' ||
    normalizedHeader === 'formno' ||
    normalizedHeader === 'permitno' ||
    normalizedHeader === 'permitnumber'
  ) {
    return 'formNumber';
  }
  if (
    normalizedHeader === 'licensecertificateno' ||
    normalizedHeader === 'licensenumber' ||
    normalizedHeader === 'licenseno' ||
    normalizedHeader === 'certificateno' ||
    normalizedHeader === 'certificatenumber'
  ) {
    return 'licenseNumber';
  }
  if (normalizedHeader === 'callsign') {
    return 'callSign';
  }
  if (normalizedHeader === 'stationclass') {
    return 'stationClass';
  }
  if (normalizedHeader === 'frequencyband') {
    return 'frequencyBand';
  }
  if (normalizedHeader === 'issuedate' || normalizedHeader === 'dateissued') {
    return 'issueDate';
  }
  if (normalizedHeader === 'expirydate' || normalizedHeader === 'expirationdate' || normalizedHeader === 'validuntil') {
    return 'expiryDate';
  }
  if (normalizedHeader === 'officialreceiptno' || normalizedHeader === 'officialreceiptnumber' || normalizedHeader === 'orno' || normalizedHeader === 'ornumber') {
    return 'officialReceiptNumber';
  }
  if (normalizedHeader === 'amountpaid' || normalizedHeader === 'feepaid') {
    return 'amountPaid';
  }
  if (normalizedHeader === 'issuedbysignatory' || normalizedHeader === 'issuedby' || normalizedHeader === 'signatory') {
    return 'issuedByStaffName';
  }
  if (normalizedHeader === 'sourcesystem') {
    return 'sourceSystem';
  }
  if (normalizedHeader === 'remarks' || normalizedHeader === 'notes') {
    return 'remarks';
  }
  return null;
}

function normalizeFieldAliasKey(norm: string): string {
  if (norm === 'noofyears' || norm === 'numberofyears' || norm === 'validityyears' || norm === 'years') {
    return 'numberofyears';
  }
  return norm.replace(/^noof/, 'numberof').replace(/no$/, 'number');
}

function matchScalarFieldForHeader(
  rawHeader: string,
  scalars: readonly LegacyImportScalarFieldSchemaDto[]
): LegacyImportScalarFieldSchemaDto | null {
  const norm = normalizeHeaderKey(rawHeader);
  if (norm.length === 0) return null;

  for (const s of scalars) {
    if (normalizeHeaderKey(s.label) === norm || normalizeHeaderKey(s.key) === norm) {
      return s;
    }
  }

  const aliasNorm = normalizeFieldAliasKey(norm);
  for (const s of scalars) {
    if (
      normalizeFieldAliasKey(normalizeHeaderKey(s.label)) === aliasNorm ||
      normalizeFieldAliasKey(normalizeHeaderKey(s.key)) === aliasNorm
    ) {
      return s;
    }
  }
  return null;
}

function matchTabularColumnForHeader(
  rawHeader: string,
  columns: readonly LegacyImportTabularColumnSchemaDto[]
): LegacyImportTabularColumnSchemaDto | null {
  const norm = normalizeHeaderKey(rawHeader);
  if (norm.length === 0) return null;

  for (const c of columns) {
    if (normalizeHeaderKey(c.label) === norm || normalizeHeaderKey(c.key) === norm) {
      return c;
    }
  }
  return null;
}

function matchChildSheetToTabularField(
  sheet: ExtractedXlsxSheet,
  tabularFields: readonly LegacyImportTabularFieldSchemaDto[],
  claimedFieldIds: Set<string>
): LegacyImportTabularFieldSchemaDto | null {
  const normSheet = normalizeHeaderKey(sheet.name);

  // 1. Direct sheetName / label / key match
  for (const tab of tabularFields) {
    if (claimedFieldIds.has(tab.fieldId)) continue;
    if (
      normalizeHeaderKey(tab.sheetName) === normSheet ||
      normalizeHeaderKey(tab.label) === normSheet ||
      normalizeHeaderKey(tab.key) === normSheet
    ) {
      return tab;
    }
  }

  // 2. Column header overlap fallback (in case staff renamed a tab in Excel)
  const headerRow = sheet.rows[0] ?? [];
  let bestTab: LegacyImportTabularFieldSchemaDto | null = null;
  let bestScore = 0;

  for (const tab of tabularFields) {
    if (claimedFieldIds.has(tab.fieldId)) continue;
    let score = 0;
    for (const h of headerRow) {
      if (matchTabularColumnForHeader(h, tab.columns) !== null) {
        score++;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestTab = tab;
    }
  }

  return bestScore > 0 ? bestTab : null;
}

function isLinkKeyHeader(rawHeader: string): boolean {
  const norm = normalizeHeaderKey(rawHeader);
  return (
    norm === 'recordkeycontrolno' ||
    norm === 'recordkey' ||
    norm === 'linkkey' ||
    norm === 'controlno' ||
    norm === 'controlnumber' ||
    norm === 'licenseno' ||
    norm === 'licensenumber' ||
    norm === 'permitno' ||
    norm === 'permitformno'
  );
}

/**
 * Parses a Multi-Sheet .xlsx workbook (or flat .csv fallback) against the selected Service's
 * Form Builder schema, joining child equipment/frequency rows by Record Key / Control No.
 * and reporting any unmatched child rows as `orphanChildRows`.
 */
export async function parseLegacyImportFileBytes(
  bytes: Uint8Array,
  schema: LegacyImportServiceSchemaDto,
  options?: { defaultSourceSystem?: string }
): Promise<ParsedLegacyImportWorkbook> {
  const sheets: ExtractedXlsxSheet[] = isXlsxBinary(bytes)
    ? await extractNamedSheetsFromXlsxBytesAsync(bytes)
    : (() => {
        const csvText = new TextDecoder('utf-8').decode(bytes);
        const parsed = parseCsvMatrix(csvText);
        return [{ name: 'Transactions', rows: parsed.rows, rowNumbers: parsed.rowNumbers }];
      })();

  if (sheets.length === 0) {
    return { rows: [], orphanChildRows: [], detectedSheetNames: [] };
  }

  const detectedSheetNames = sheets.map((s) => s.name);

  // Pick main parent sheet ("Transactions" if present, else Sheet 1)
  const mainSheetIndex = sheets.findIndex((s) => normalizeHeaderKey(s.name) === 'transactions');
  const mainSheet = sheets[mainSheetIndex >= 0 ? mainSheetIndex : 0];
  const childSheets = sheets.filter((_, idx) => idx !== (mainSheetIndex >= 0 ? mainSheetIndex : 0));

  if (mainSheet === undefined || mainSheet.rows.length < 2) {
    return { rows: [], orphanChildRows: [], detectedSheetNames };
  }

  const headerRow = mainSheet.rows[0] ?? [];
  const coreColumnMap = new Map<number, CanonicalColumnKey>();
  const scalarColumnMap = new Map<number, LegacyImportScalarFieldSchemaDto>();
  const flatTabularColumnMap = new Map<number, { tabularFieldId: string; colKey: string }>();

  const claimedCoreKeys = new Set<CanonicalColumnKey>();
  const claimedScalarIds = new Set<string>();

  for (let c = 0; c < headerRow.length; c++) {
    const rawHeader = headerRow[c] ?? '';
    const norm = normalizeHeaderKey(rawHeader);
    if (norm.length === 0) continue;

    // Prioritize exact scalar Form Builder field match for service-specific fields
    // (e.g., if the Form Builder explicitly defines "Call Sign" or "Class of Station")
    const matchedCore = matchCanonicalColumn(norm);
    const matchedScalar = matchScalarFieldForHeader(rawHeader, schema.scalarFields);

    if (matchedScalar !== null && !claimedScalarIds.has(matchedScalar.fieldId)) {
      // Allow scalar capture AND if it's CallSign/StationClass/FrequencyBand, backend also syncs it to IssuedDocumentDetail
      scalarColumnMap.set(c, matchedScalar);
      claimedScalarIds.add(matchedScalar.fieldId);
      if (
        matchedCore !== null &&
        (matchedCore === 'callSign' || matchedCore === 'stationClass' || matchedCore === 'frequencyBand') &&
        !claimedCoreKeys.has(matchedCore)
      ) {
        coreColumnMap.set(c, matchedCore);
        claimedCoreKeys.add(matchedCore);
      }
      continue;
    }

    if (matchedCore !== null && !claimedCoreKeys.has(matchedCore)) {
      coreColumnMap.set(c, matchedCore);
      claimedCoreKeys.add(matchedCore);
      continue;
    }

    // Flat single-sheet fallback: check if Sheet 1 carries tabular columns directly (for flat CSV exports)
    if (childSheets.length === 0 && schema.tabularFields.length > 0) {
      for (const tab of schema.tabularFields) {
        const matchedTabCol = matchTabularColumnForHeader(rawHeader, tab.columns);
        if (matchedTabCol !== null) {
          flatTabularColumnMap.set(c, { tabularFieldId: tab.fieldId, colKey: matchedTabCol.key });
          break;
        }
      }
    }
  }

  const rows: LegacyImportRowInputDto[] = [];
  const parentByJoinKey = new Map<string, LegacyImportRowInputDto>();
  const hasFlatTabularColumns = flatTabularColumnMap.size > 0;

  for (let r = 1; r < mainSheet.rows.length; r++) {
    const cells = mainSheet.rows[r] ?? [];
    if (!cells.some((cell) => cell.trim().length > 0)) {
      continue;
    }

    const excelRowNum = mainSheet.rowNumbers[r] ?? r + 1;

    const bucket: Record<CanonicalColumnKey, string> = {
      recordKey: '',
      service: '',
      transactionType: '',
      documentType: '',
      fieldOffice: '',
      applicantType: '',
      companyName: '',
      firstName: '',
      middleName: '',
      lastName: '',
      suffix: '',
      region: '',
      province: '',
      cityMunicipality: '',
      barangay: '',
      streetAddress: '',
      zipCode: '',
      address: '',
      contactNumber: '',
      email: '',
      formNumber: '',
      licenseNumber: '',
      callSign: '',
      stationClass: '',
      frequencyBand: '',
      issueDate: '',
      expiryDate: '',
      officialReceiptNumber: '',
      amountPaid: '',
      issuedByStaffName: '',
      sourceSystem: '',
      remarks: '',
    };

    coreColumnMap.forEach((colKey, idx) => {
      bucket[colKey] = (cells[idx] ?? '').trim();
    });

    const scalarValues: Record<string, string> = {};
    scalarColumnMap.forEach((scalar, idx) => {
      const val = (cells[idx] ?? '').trim();
      if (val.length > 0) {
        scalarValues[scalar.fieldId] = val;
      }
    });

    // Extract optional flat-sheet tabular row (if flat CSV/single-sheet export is uploaded)
    const flatRowByTabularId = new Map<string, Record<string, string>>();
    if (hasFlatTabularColumns) {
      flatTabularColumnMap.forEach((meta, idx) => {
        const val = (cells[idx] ?? '').trim();
        if (val.length > 0) {
          let entry = flatRowByTabularId.get(meta.tabularFieldId);
          if (entry === undefined) {
            entry = {};
            flatRowByTabularId.set(meta.tabularFieldId, entry);
          }
          entry[meta.colKey] = val;
        }
      });
    }

    const effectiveKey =
      bucket.recordKey || bucket.licenseNumber || bucket.formNumber || '';
    const normKey = effectiveKey.length > 0 ? normalizeJoinKey(effectiveKey) : '';

    // Flat single-sheet grouping fallback: if a subsequent row repeats the same Record Key / License No.
    // AND carries tabular equipment/frequency columns, merge its equipment into the existing parent row!
    if (hasFlatTabularColumns && normKey.length > 0 && flatRowByTabularId.size > 0) {
      const existingParent = parentByJoinKey.get(normKey);
      if (existingParent !== undefined) {
        if (existingParent.tabularFieldRows === undefined) {
          existingParent.tabularFieldRows = {};
        }
        flatRowByTabularId.forEach((childRow, tabFieldId) => {
          const existingList = existingParent.tabularFieldRows?.[tabFieldId] ?? [];
          existingList.push(childRow);
          if (existingParent.tabularFieldRows !== undefined) {
            existingParent.tabularFieldRows[tabFieldId] = existingList;
          }
        });
        continue;
      }
    }

    const parsedAmount = Number(bucket.amountPaid.replace(/[^0-9.-]/g, ''));
    const hasAmount = bucket.amountPaid.length > 0 && Number.isFinite(parsedAmount) && parsedAmount >= 0;

    const inferredApplicantType =
      bucket.applicantType.length > 0
        ? bucket.applicantType
        : bucket.companyName.length > 0 && bucket.firstName.length === 0
          ? 'Company'
          : 'Individual';

    const tabularFieldRows: Record<string, Array<Record<string, string>>> = {};
    flatRowByTabularId.forEach((childRow, tabFieldId) => {
      tabularFieldRows[tabFieldId] = [childRow];
    });

    const structuredAddressParts: string[] = [];
    if (bucket.streetAddress.length > 0) structuredAddressParts.push(bucket.streetAddress);
    if (bucket.barangay.length > 0) {
      const hasBrgyPrefix = /^(brgy\.?|barangay)\b/i.test(bucket.barangay);
      structuredAddressParts.push(hasBrgyPrefix ? bucket.barangay : `Brgy. ${bucket.barangay}`);
    }
    if (bucket.cityMunicipality.length > 0) structuredAddressParts.push(bucket.cityMunicipality);
    if (bucket.province.length > 0) structuredAddressParts.push(bucket.province);
    if (bucket.region.length > 0) structuredAddressParts.push(bucket.region);
    if (bucket.zipCode.length > 0) structuredAddressParts.push(bucket.zipCode);

    const effectiveAddress =
      structuredAddressParts.length > 0
        ? structuredAddressParts.join(', ')
        : bucket.address || undefined;

    const parentRow: LegacyImportRowInputDto = {
      rowNumber: excelRowNum,
      recordKey: effectiveKey || undefined,
      service: bucket.service || schema.serviceName,
      transactionType: bucket.transactionType || undefined,
      documentType: bucket.documentType || undefined,
      fieldOffice: bucket.fieldOffice || undefined,
      applicantType: inferredApplicantType,
      companyName: bucket.companyName || undefined,
      firstName: bucket.firstName || undefined,
      middleName: bucket.middleName || undefined,
      lastName: bucket.lastName || undefined,
      suffix: bucket.suffix || undefined,
      region: bucket.region || undefined,
      province: bucket.province || undefined,
      cityMunicipality: bucket.cityMunicipality || undefined,
      barangay: bucket.barangay || undefined,
      streetAddress: bucket.streetAddress || undefined,
      zipCode: bucket.zipCode || undefined,
      address: effectiveAddress,
      contactNumber: bucket.contactNumber || undefined,
      email: bucket.email || undefined,
      formNumber: bucket.formNumber || undefined,
      licenseNumber: bucket.licenseNumber || undefined,
      callSign: bucket.callSign || undefined,
      stationClass: bucket.stationClass || undefined,
      frequencyBand: bucket.frequencyBand || undefined,
      issueDate: bucket.issueDate,
      expiryDate: bucket.expiryDate || undefined,
      officialReceiptNumber: bucket.officialReceiptNumber || undefined,
      amountPaid: hasAmount ? parsedAmount : undefined,
      issuedByStaffName: bucket.issuedByStaffName || undefined,
      sourceSystem: bucket.sourceSystem || options?.defaultSourceSystem || undefined,
      remarks: bucket.remarks || undefined,
      formFieldValues: Object.keys(scalarValues).length > 0 ? scalarValues : undefined,
      tabularFieldRows: Object.keys(tabularFieldRows).length > 0 ? tabularFieldRows : undefined,
    };

    rows.push(parentRow);

    // Index parent row by Record Key, License No., and Permit/Form No. so child sheets always find it
    const indexKeys = [bucket.recordKey, bucket.licenseNumber, bucket.formNumber];
    for (const k of indexKeys) {
      const nk = normalizeJoinKey(k);
      if (nk.length > 0 && !parentByJoinKey.has(nk)) {
        parentByJoinKey.set(nk, parentRow);
      }
    }
  }

  // Join Sheet 2..N child equipment/frequency rows onto parent transactions
  const orphanChildRows: LegacyImportOrphanChildRowDto[] = [];
  const claimedTabularFieldIds = new Set<string>();

  for (const childSheet of childSheets) {
    if (childSheet.rows.length < 2) continue;
    const matchedTabular = matchChildSheetToTabularField(
      childSheet,
      schema.tabularFields,
      claimedTabularFieldIds
    );
    if (matchedTabular === null) continue;
    claimedTabularFieldIds.add(matchedTabular.fieldId);

    const childHeaders = childSheet.rows[0] ?? [];
    let linkKeyColIdx = childHeaders.findIndex((h) => isLinkKeyHeader(h));
    if (linkKeyColIdx < 0) {
      linkKeyColIdx = 0;
    }

    const childColMap = new Map<number, string>();
    for (let c = 0; c < childHeaders.length; c++) {
      if (c === linkKeyColIdx) continue;
      const rawH = childHeaders[c] ?? '';
      const matchedCol = matchTabularColumnForHeader(rawH, matchedTabular.columns);
      if (matchedCol !== null) {
        childColMap.set(c, matchedCol.key);
      } else if (rawH.trim().length > 0) {
        childColMap.set(c, rawH.replace(/\*+$/g, '').trim());
      }
    }

    for (let r = 1; r < childSheet.rows.length; r++) {
      const cells = childSheet.rows[r] ?? [];
      if (!cells.some((c) => c.trim().length > 0)) continue;

      const excelRowNum = childSheet.rowNumbers[r] ?? r + 1;
      const rawKey = (cells[linkKeyColIdx] ?? '').trim();
      const childRecord: Record<string, string> = {};
      const summaryParts: string[] = [];

      childColMap.forEach((colKey, colIdx) => {
        const val = (cells[colIdx] ?? '').trim();
        if (val.length > 0) {
          childRecord[colKey] = val;
          if (summaryParts.length < 3) {
            summaryParts.push(val);
          }
        }
      });

      if (Object.keys(childRecord).length === 0 && rawKey.length === 0) {
        continue;
      }

      const parentRow = rawKey.length > 0 ? parentByJoinKey.get(normalizeJoinKey(rawKey)) : undefined;
      if (parentRow === undefined) {
        orphanChildRows.push({
          sheetName: childSheet.name,
          rowNumber: excelRowNum,
          recordKey: rawKey.length > 0 ? rawKey : '(blank)',
          summary: summaryParts.length > 0 ? summaryParts.join(' · ') : null,
        });
        continue;
      }

      if (parentRow.tabularFieldRows === undefined) {
        parentRow.tabularFieldRows = {};
      }
      const list = parentRow.tabularFieldRows[matchedTabular.fieldId] ?? [];
      list.push(childRecord);
      parentRow.tabularFieldRows[matchedTabular.fieldId] = list;
    }
  }

  return {
    rows,
    orphanChildRows,
    detectedSheetNames,
  };
}

function escapeCsvCell(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n') || value.includes('\r')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function buildLegacyErrorRowsCsv(
  rows: readonly LegacyImportRowInputDto[],
  validations: readonly LegacyImportRowValidationDto[],
  schema?: LegacyImportServiceSchemaDto | null
): string {
  const validationByRow = new Map<number, LegacyImportRowValidationDto>();
  for (const v of validations) {
    validationByRow.set(v.rowNumber, v);
  }

  const scalarFields = schema?.scalarFields ?? [];
  const hasVariants = (schema?.variants.length ?? 0) > 0;
  const variantHeader = (schema?.variants.length ?? 0) > 1 ? 'Service Variant *' : 'Service Variant';
  const baseHeaders = hasVariants
    ? [LEGACY_IMPORT_CORE_HEADERS[0], variantHeader, ...LEGACY_IMPORT_CORE_HEADERS.slice(1)]
    : [...LEGACY_IMPORT_CORE_HEADERS];
  const headers: string[] = [
    ...baseHeaders,
    ...scalarFields.map((s) => (s.isRequired ? `${s.label} *` : s.label)),
    'Linked Child Rows',
    'Import Errors',
  ];
  const lines: string[] = [headers.map(escapeCsvCell).join(',')];

  for (const row of rows) {
    const val = validationByRow.get(row.rowNumber);
    if (val === undefined || val.status !== 'Error') continue;

    const scalarCells = scalarFields.map((s) => row.formFieldValues?.[s.fieldId] ?? '');
    const trailingCells: string[] = [
      row.fieldOffice ?? '',
      row.applicantType,
      row.companyName ?? '',
      row.firstName ?? '',
      row.middleName ?? '',
      row.lastName ?? '',
      row.suffix ?? '',
      row.region ?? '',
      row.province ?? '',
      row.cityMunicipality ?? '',
      row.barangay ?? '',
      row.streetAddress ?? '',
      row.zipCode ?? '',
      row.contactNumber ?? '',
      row.email ?? '',
      row.formNumber ?? '',
      row.licenseNumber ?? '',
      row.issueDate,
      row.expiryDate ?? '',
      row.officialReceiptNumber ?? '',
      typeof row.amountPaid === 'number' ? String(row.amountPaid) : '',
      row.issuedByStaffName ?? '',
      row.remarks ?? '',
      ...scalarCells,
      String(val.childEquipmentRowCount),
      val.errors.join(' | '),
    ];
    const cells: string[] = hasVariants
      ? [row.recordKey ?? '', row.transactionType ?? '', ...trailingCells]
      : [row.recordKey ?? '', ...trailingCells];
    lines.push(cells.map(escapeCsvCell).join(','));
  }

  return lines.join('\r\n');
}

export const legacyImportService = {
  getTemplateSchema: async (params: {
    serviceId: string;
    serviceVariantId?: string;
    tenantId?: string;
  }): Promise<[LegacyImportServiceSchemaDto | null, string | null]> => {
    const queryParts: string[] = [`serviceId=${encodeURIComponent(params.serviceId)}`];
    if (typeof params.serviceVariantId === 'string' && params.serviceVariantId.trim().length > 0) {
      queryParts.push(`serviceVariantId=${encodeURIComponent(params.serviceVariantId.trim())}`);
    }
    if (typeof params.tenantId === 'string' && params.tenantId.trim().length > 0) {
      queryParts.push(`tenantId=${encodeURIComponent(params.tenantId.trim())}`);
    }

    const [response, err] = await safeAsync(
      apiClient.get<ApiResponse<LegacyImportServiceSchemaDto>>(
        `/api/v2/applications/legacy-import/template-schema?${queryParts.join('&')}`
      )
    );

    if (err !== null || response === null) {
      return [
        null,
        typeof err === 'string' && err.trim().length > 0
          ? err
          : 'Failed to load Form Builder template schema for this service.',
      ];
    }

    const payload = response.data;
    if (payload.data !== undefined && payload.data !== null) {
      return [payload.data, null];
    }

    return [null, payload.message ?? 'Template schema returned no data.'];
  },

  validateBatch: async (params: {
    targetTenantId?: string;
    serviceId: string;
    serviceVariantId?: string;
    sourceSystem?: string;
    rows: LegacyImportRowInputDto[];
    orphanChildRows?: LegacyImportOrphanChildRowDto[];
  }): Promise<[LegacyImportValidationResultDto | null, string | null]> => {
    const [response, err] = await safeAsync(
      apiClient.post<ApiResponse<LegacyImportValidationResultDto>>(
        '/api/v2/applications/legacy-import/validate',
        {
          targetTenantId: params.targetTenantId,
          serviceId: params.serviceId,
          serviceVariantId: params.serviceVariantId,
          sourceSystem: params.sourceSystem,
          rows: params.rows,
          orphanChildRows: params.orphanChildRows,
        }
      )
    );

    if (err !== null || response === null) {
      return [null, typeof err === 'string' && err.trim().length > 0 ? err : 'Failed to validate uploaded rows.'];
    }

    const payload = response.data;
    if (payload.data !== undefined && payload.data !== null) {
      return [payload.data, null];
    }

    return [null, payload.message ?? 'Validation returned no data.'];
  },

  commitBatch: async (params: {
    targetTenantId?: string;
    serviceId: string;
    serviceVariantId?: string;
    sourceSystem: string;
    batchCode?: string;
    skipDuplicates: boolean;
    rows: LegacyImportRowInputDto[];
  }): Promise<[LegacyImportCommitResultDto | null, string | null]> => {
    const [response, err] = await safeAsync(
      apiClient.post<ApiResponse<LegacyImportCommitResultDto>>(
        '/api/v2/applications/legacy-import/commit',
        {
          targetTenantId: params.targetTenantId,
          serviceId: params.serviceId,
          serviceVariantId: params.serviceVariantId,
          sourceSystem: params.sourceSystem,
          batchCode: params.batchCode,
          skipDuplicates: params.skipDuplicates,
          rows: params.rows,
        }
      )
    );

    if (err !== null || response === null) {
      return [null, typeof err === 'string' && err.trim().length > 0 ? err : 'Failed to import legacy transactions.'];
    }

    const payload = response.data;
    if (payload.data !== undefined && payload.data !== null) {
      return [payload.data, null];
    }

    return [null, payload.message ?? 'Import returned no summary.'];
  },

  getBatches: async (params?: {
    tenantId?: string;
    page?: number;
    pageSize?: number;
  }): Promise<[LegacyImportBatchesPageDto | null, string | null]> => {
    const queryParts: string[] = [];
    if (typeof params?.tenantId === 'string' && params.tenantId.trim().length > 0) {
      queryParts.push(`tenantId=${encodeURIComponent(params.tenantId.trim())}`);
    }
    if (typeof params?.page === 'number' && params.page >= 1) {
      queryParts.push(`page=${params.page}`);
    }
    if (typeof params?.pageSize === 'number' && params.pageSize >= 1) {
      queryParts.push(`pageSize=${params.pageSize}`);
    }

    const qs = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';
    const [response, err] = await safeAsync(
      apiClient.get<ApiResponse<LegacyImportBatchesPageDto>>(
        `/api/v2/applications/legacy-import/batches${qs}`
      )
    );

    if (err !== null || response === null) {
      return [null, typeof err === 'string' && err.trim().length > 0 ? err : 'Failed to load legacy import history.'];
    }

    const payload = response.data;
    if (payload.data !== undefined && payload.data !== null) {
      return [payload.data, null];
    }

    return [
      {
        totalCount: 0,
        page: params?.page ?? 1,
        pageSize: params?.pageSize ?? 10,
        totalPages: 1,
        hasPreviousPage: false,
        hasNextPage: false,
        items: [],
      },
      null,
    ];
  },
};
