import type { ReportLogoConfig } from '@edge/api';

export type PaperSize = 'letter' | 'a4' | 'legal' | 'folio' | 'custom';

export type PrintOutputMode = 'plain_paper' | 'accountable_form' | 'alignment_test';

export type PageOrientation = 'portrait' | 'landscape';

export interface PaperDimensions {
  name: string;
  widthMm: number;
  heightMm: number;
  description: string;
}

export const PAPER_DIMENSIONS: Record<PaperSize, PaperDimensions> = {
  letter: {
    name: 'Letter (Short Bond)',
    widthMm: 215.9,
    heightMm: 279.4,
    description: '8.5" x 11" (Standard Certificates & Slips)',
  },
  a4: {
    name: 'A4 (ISO Standard)',
    widthMm: 210,
    heightMm: 297,
    description: '210 x 297 mm (Official SOA & International Permits)',
  },
  folio: {
    name: 'Folio (Short Legal / 8.5" x 13")',
    widthMm: 215.9,
    heightMm: 330.2,
    description: '8.5" x 13" (Philippine Government Standard Long Bond)',
  },
  legal: {
    name: 'Legal (8.5" x 14")',
    widthMm: 215.9,
    heightMm: 355.6,
    description: '8.5" x 14" (Commercial Station Licenses)',
  },
  custom: {
    name: 'Custom Dimensions',
    widthMm: 215.9,
    heightMm: 279.4,
    description: 'Custom Width x Height in Millimeters',
  },
};

export interface FieldCoordinateOverride {
  topMm?: number;
  leftMm?: number;
  widthMm?: number;
  heightMm?: number;
  fontSizePt?: number;
  hidden?: boolean;
}

export interface PrinterCalibration {
  offsetXmm: number;
  offsetYmm: number;
  scalePercent: number;
  fieldOverrides?: Record<string, FieldCoordinateOverride>;
}

export interface NamedPrinterProfile {
  id: string;
  name: string;
  updatedAt: string;
}

export const DEFAULT_PRINTER_PROFILE_ID = 'default';

export const DEFAULT_PRINTER_PROFILE: NamedPrinterProfile = {
  id: DEFAULT_PRINTER_PROFILE_ID,
  name: 'Default Printer',
  updatedAt: '',
};

export interface DocumentPrintOptions {
  paperSize: PaperSize;
  outputMode: PrintOutputMode;
  orientation: PageOrientation;
  customWidthMm?: number;
  customHeightMm?: number;
  calibration: PrinterCalibration;
  showGhostWatermark?: boolean;
  selectedTemplateId?: string;
  issuedDocumentType?: string;
  formNumber?: string;
  licenseNumber?: string;
  callSign?: string;
  stationClass?: string;
  frequencyBand?: string;
  issueDate?: string;
  expiryDate?: string;
  officialReceiptNumber?: string;
  orDate?: string;
  signatoryName?: string;
  signatoryTitle?: string;
  remarks?: string;
  serviceNotes?: string;
  applicantPhotoUrl?: string;
  applicantPhotosById?: Record<string, string>;
  qrCodeValue?: string;
  reportLogos?: ReportLogoConfig;
  verificationPortalBaseUrl?: string;
}

export interface AccountableFormFieldCoordinate {
  id: string;
  label: string;
  topMm: number;
  leftMm: number;
  widthMm?: number;
  heightMm?: number;
  fontSizePt?: number;
  fontWeight?: 'normal' | 'bold' | '600' | '700';
  textAlign?: 'left' | 'center' | 'right';
  isMonospace?: boolean;
  uppercase?: boolean;
}

export interface AccountableFormTemplate {
  id: string;
  code: string;
  title: string;
  category: 'Licenses' | 'Permits' | 'Certificates' | 'Receipts' | 'General' | 'Exams';
  defaultPaperSize: PaperSize;
  defaultOrientation: PageOrientation;
  dimensions: {
    widthMm: number;
    heightMm: number;
  };
  fields: AccountableFormFieldCoordinate[];
}

export const ACCOUNTABLE_FORM_TEMPLATES: AccountableFormTemplate[] = [
  {
    id: 'NTC-FORM-ADMISSION',
    code: 'NTC Form No. 1-01',
    title: 'Admission Slip for Radio Operator Examination',
    category: 'Exams',
    defaultPaperSize: 'letter',
    defaultOrientation: 'portrait',
    dimensions: { widthMm: 215.9, heightMm: 279.4 },
    fields: [
      { id: 'formNumber', label: 'Admission Slip No.', topMm: 36, leftMm: 140, widthMm: 55, fontSizePt: 11, fontWeight: 'bold', textAlign: 'right', isMonospace: true },
      { id: 'applicantName', label: 'Examinee Name', topMm: 58, leftMm: 28, widthMm: 120, fontSizePt: 12, fontWeight: 'bold', uppercase: true },
      { id: 'address', label: 'Mailing Address', topMm: 68, leftMm: 28, widthMm: 120, fontSizePt: 9.5 },
      { id: 'examFor', label: 'Examination For', topMm: 86, leftMm: 28, widthMm: 120, fontSizePt: 10.5, fontWeight: '600' },
      { id: 'examVenue', label: 'Place of Examination', topMm: 104, leftMm: 28, widthMm: 120, fontSizePt: 9.5 },
      { id: 'examDate', label: 'Date of Examination', topMm: 118, leftMm: 28, widthMm: 45, fontSizePt: 9.5, fontWeight: 'bold' },
      { id: 'examTime', label: 'Time of Examination', topMm: 118, leftMm: 80, widthMm: 45, fontSizePt: 9.5 },
      { id: 'orNumber', label: 'Official Receipt No.', topMm: 132, leftMm: 28, widthMm: 45, fontSizePt: 9.5, isMonospace: true },
      { id: 'remarks', label: 'Service Notes / Remarks', topMm: 140, leftMm: 28, widthMm: 155, fontSizePt: 8.5 },
      { id: 'signatoryName', label: 'Authorized Officer', topMm: 155, leftMm: 28, widthMm: 70, fontSizePt: 10.5, fontWeight: 'bold', textAlign: 'center', uppercase: true },
      { id: 'signatoryTitle', label: 'Designation', topMm: 161, leftMm: 28, widthMm: 70, fontSizePt: 8.5, textAlign: 'center' },
      { id: 'applicantPhoto', label: '1x1 ID Picture (Upper Left)', topMm: 14, leftMm: 18, widthMm: 26, heightMm: 26 },
      { id: 'qrCode', label: 'Admission QR Code (Upper Right)', topMm: 14, leftMm: 170, widthMm: 26, heightMm: 26 },
    ],
  },
  {
    id: 'NTC-FORM-101',
    code: 'NTC Form No. 101',
    title: 'Radio Station License (RSL)',
    category: 'Licenses',
    defaultPaperSize: 'folio',
    defaultOrientation: 'portrait',
    dimensions: { widthMm: 215.9, heightMm: 330.2 },
    fields: [
      { id: 'licenseNumber', label: 'License No.', topMm: 42, leftMm: 145, widthMm: 55, fontSizePt: 11, fontWeight: 'bold', textAlign: 'right', isMonospace: true },
      { id: 'formNumber', label: 'Form Serial No.', topMm: 48, leftMm: 145, widthMm: 55, fontSizePt: 10, textAlign: 'right', isMonospace: true },
      { id: 'applicantName', label: 'Name of Licensee', topMm: 62, leftMm: 30, widthMm: 155, fontSizePt: 12, fontWeight: 'bold', uppercase: true },
      { id: 'address', label: 'Postal / Station Address', topMm: 73, leftMm: 30, widthMm: 155, fontSizePt: 9.5 },
      { id: 'callSign', label: 'Call Sign', topMm: 92, leftMm: 30, widthMm: 45, fontSizePt: 12, fontWeight: 'bold', isMonospace: true, uppercase: true },
      { id: 'stationClass', label: 'Class of Station', topMm: 92, leftMm: 85, widthMm: 50, fontSizePt: 10 },
      { id: 'serviceCategory', label: 'Service Type', topMm: 92, leftMm: 140, widthMm: 45, fontSizePt: 10 },
      { id: 'frequencyBand', label: 'Authorized Frequencies', topMm: 112, leftMm: 30, widthMm: 155, fontSizePt: 9.5, isMonospace: true },
      { id: 'equipmentDetails', label: 'Transceiver Make / Model / Power', topMm: 130, leftMm: 30, widthMm: 155, fontSizePt: 9.5 },
      { id: 'remarks', label: 'Service Notes / Remarks', topMm: 150, leftMm: 30, widthMm: 155, fontSizePt: 8.5 },
      { id: 'issueDate', label: 'Date Issued', topMm: 195, leftMm: 30, widthMm: 45, fontSizePt: 9.5 },
      { id: 'expiryDate', label: 'Date of Expiration', topMm: 195, leftMm: 85, widthMm: 45, fontSizePt: 10, fontWeight: 'bold' },
      { id: 'orNumber', label: 'Official Receipt No.', topMm: 195, leftMm: 140, widthMm: 45, fontSizePt: 9.5, isMonospace: true },
      { id: 'signatoryName', label: 'Authorized Signatory', topMm: 245, leftMm: 120, widthMm: 70, fontSizePt: 11, fontWeight: 'bold', textAlign: 'center', uppercase: true },
      { id: 'signatoryTitle', label: 'Signatory Position', topMm: 251, leftMm: 120, widthMm: 70, fontSizePt: 9, textAlign: 'center' },
      { id: 'qrCode', label: 'Verification QR Code (Upper Right)', topMm: 16, leftMm: 172, widthMm: 24, heightMm: 24 },
    ],
  },
  {
    id: 'NTC-FORM-102',
    code: 'NTC Form No. 102',
    title: 'Radio Operator Certificate / Amateur License',
    category: 'Certificates',
    defaultPaperSize: 'letter',
    defaultOrientation: 'portrait',
    dimensions: { widthMm: 215.9, heightMm: 279.4 },
    fields: [
      { id: 'formNumber', label: 'Certificate No.', topMm: 38, leftMm: 140, widthMm: 55, fontSizePt: 11, fontWeight: 'bold', textAlign: 'right', isMonospace: true },
      { id: 'applicantName', label: 'Operator Full Name', topMm: 58, leftMm: 28, widthMm: 160, fontSizePt: 13, fontWeight: 'bold', uppercase: true },
      { id: 'address', label: 'Home Address', topMm: 68, leftMm: 28, widthMm: 160, fontSizePt: 9.5 },
      { id: 'callSign', label: 'Amateur Call Sign', topMm: 86, leftMm: 28, widthMm: 50, fontSizePt: 12, fontWeight: 'bold', isMonospace: true, uppercase: true },
      { id: 'stationClass', label: 'Operator Class / Level', topMm: 86, leftMm: 88, widthMm: 50, fontSizePt: 10.5, fontWeight: '600' },
      { id: 'birthDate', label: 'Date of Birth', topMm: 86, leftMm: 142, widthMm: 45, fontSizePt: 9.5 },
      { id: 'remarks', label: 'Service Notes / Remarks', topMm: 108, leftMm: 28, widthMm: 160, fontSizePt: 8.5 },
      { id: 'issueDate', label: 'Issued Date', topMm: 155, leftMm: 28, widthMm: 45, fontSizePt: 9.5 },
      { id: 'expiryDate', label: 'Valid Until', topMm: 155, leftMm: 85, widthMm: 45, fontSizePt: 10, fontWeight: 'bold' },
      { id: 'orNumber', label: 'OR Reference', topMm: 155, leftMm: 140, widthMm: 45, fontSizePt: 9.5, isMonospace: true },
      { id: 'signatoryName', label: 'Regional Director / Officer', topMm: 210, leftMm: 115, widthMm: 75, fontSizePt: 11, fontWeight: 'bold', textAlign: 'center', uppercase: true },
      { id: 'signatoryTitle', label: 'Official Designation', topMm: 216, leftMm: 115, widthMm: 75, fontSizePt: 9, textAlign: 'center' },
      { id: 'applicantPhoto', label: '1x1 ID Picture (Upper Left)', topMm: 16, leftMm: 18, widthMm: 24, heightMm: 24 },
      { id: 'qrCode', label: 'QR Authenticator (Upper Right)', topMm: 16, leftMm: 172, widthMm: 24, heightMm: 24 },
    ],
  },
  {
    id: 'NTC-FORM-301',
    code: 'NTC Form No. 301',
    title: 'Certificate of Registration & Permits',
    category: 'Permits',
    defaultPaperSize: 'letter',
    defaultOrientation: 'portrait',
    dimensions: { widthMm: 215.9, heightMm: 279.4 },
    fields: [
      { id: 'formNumber', label: 'Permit / Cert No.', topMm: 40, leftMm: 135, widthMm: 60, fontSizePt: 11, fontWeight: 'bold', textAlign: 'right', isMonospace: true },
      { id: 'applicantName', label: 'Registrant / Company Name', topMm: 60, leftMm: 28, widthMm: 160, fontSizePt: 12, fontWeight: 'bold', uppercase: true },
      { id: 'address', label: 'Registered Business Address', topMm: 71, leftMm: 28, widthMm: 160, fontSizePt: 9.5 },
      { id: 'serviceName', label: 'Service / Equipment Description', topMm: 88, leftMm: 28, widthMm: 160, fontSizePt: 10 },
      { id: 'remarks', label: 'Conditions & Authorizations', topMm: 108, leftMm: 28, widthMm: 160, fontSizePt: 9 },
      { id: 'issueDate', label: 'Issued On', topMm: 165, leftMm: 28, widthMm: 45, fontSizePt: 9.5 },
      { id: 'expiryDate', label: 'Expiry Date', topMm: 165, leftMm: 85, widthMm: 45, fontSizePt: 10, fontWeight: 'bold' },
      { id: 'orNumber', label: 'OR Number', topMm: 165, leftMm: 140, widthMm: 45, fontSizePt: 9.5, isMonospace: true },
      { id: 'signatoryName', label: 'Commissioner / Director', topMm: 215, leftMm: 115, widthMm: 75, fontSizePt: 11, fontWeight: 'bold', textAlign: 'center', uppercase: true },
      { id: 'signatoryTitle', label: 'Official Title', topMm: 221, leftMm: 115, widthMm: 75, fontSizePt: 9, textAlign: 'center' },
      { id: 'qrCode', label: 'Digital Seal QR (Upper Right)', topMm: 16, leftMm: 172, widthMm: 24, heightMm: 24 },
    ],
  },
  {
    id: 'AF-51',
    code: 'Accountable Form No. 51',
    title: 'Official Receipt (General)',
    category: 'Receipts',
    defaultPaperSize: 'letter',
    defaultOrientation: 'portrait',
    dimensions: { widthMm: 215.9, heightMm: 279.4 },
    fields: [
      { id: 'orNumber', label: 'OR Serial No.', topMm: 32, leftMm: 145, widthMm: 50, fontSizePt: 12, fontWeight: 'bold', textAlign: 'right', isMonospace: true },
      { id: 'issueDate', label: 'Payment Date', topMm: 32, leftMm: 35, widthMm: 50, fontSizePt: 10 },
      { id: 'agency', label: 'Agency / Office', topMm: 45, leftMm: 35, widthMm: 140, fontSizePt: 9.5 },
      { id: 'applicantName', label: 'Payor Full Name', topMm: 54, leftMm: 35, widthMm: 140, fontSizePt: 11, fontWeight: 'bold', uppercase: true },
      { id: 'totalAmount', label: 'Total Amount (PHP)', topMm: 120, leftMm: 135, widthMm: 45, fontSizePt: 11, fontWeight: 'bold', textAlign: 'right' },
      { id: 'amountInWords', label: 'Amount in Words', topMm: 132, leftMm: 35, widthMm: 145, fontSizePt: 9, uppercase: true },
      { id: 'signatoryName', label: 'Collecting Officer', topMm: 160, leftMm: 115, widthMm: 65, fontSizePt: 10, fontWeight: 'bold', textAlign: 'center', uppercase: true },
    ],
  },
];

export interface ReportPrintProfile {
  id: string;
  name: string;
  category: 'Cashier' | 'Licensing' | 'Permits' | 'Exams';
  description: string;
  defaultPaperSize: PaperSize;
  defaultOutputMode: PrintOutputMode;
  defaultOrientation: PageOrientation;
  defaultCustomWidthMm?: number;
  defaultCustomHeightMm?: number;
  associatedTemplateId: string;
}

export const REPORT_PRINT_PROFILES: ReportPrintProfile[] = [
  {
    id: 'AF-51',
    name: 'Official Receipt (Accountable Form 51)',
    category: 'Cashier',
    description: 'Cashier & Collection Officer receipts for verified payments',
    defaultPaperSize: 'letter',
    defaultOutputMode: 'accountable_form',
    defaultOrientation: 'portrait',
    associatedTemplateId: 'AF-51',
  },
  {
    id: 'NTC-FORM-101',
    name: 'Radio Station License (RSL - Form 101)',
    category: 'Licensing',
    description: 'Commercial & Amateur Radio Station Licenses (Folio Long Bond)',
    defaultPaperSize: 'folio',
    defaultOutputMode: 'accountable_form',
    defaultOrientation: 'portrait',
    associatedTemplateId: 'NTC-FORM-101',
  },
  {
    id: 'NTC-FORM-102',
    name: 'Radio Operator Certificate (Form 102)',
    category: 'Licensing',
    description: 'Commercial & Amateur Radio Operator Certificate of Authority',
    defaultPaperSize: 'letter',
    defaultOutputMode: 'accountable_form',
    defaultOrientation: 'portrait',
    associatedTemplateId: 'NTC-FORM-102',
  },
  {
    id: 'NTC-FORM-301',
    name: 'Permits & Certificates of Registration (Form 301)',
    category: 'Permits',
    description: 'Equipment registration, dealer permits, and clearances',
    defaultPaperSize: 'letter',
    defaultOutputMode: 'accountable_form',
    defaultOrientation: 'portrait',
    associatedTemplateId: 'NTC-FORM-301',
  },
  {
    id: 'NTC-FORM-ADMISSION',
    name: 'Radio Operator Examination Admission Slip (Form 1-01)',
    category: 'Exams',
    description: 'Examination Admission Slip with 1x1 Photo & QR Verification',
    defaultPaperSize: 'letter',
    defaultOutputMode: 'accountable_form',
    defaultOrientation: 'portrait',
    associatedTemplateId: 'NTC-FORM-ADMISSION',
  },
];

// Device-scoped localStorage keys (persist across user logouts/account switches on this computer)
const DEVICE_PROFILE_PREFIX = 'ntc_edge_device_print_profile_';
const DEVICE_PRINTER_LIST_KEY = 'ntc_edge_device_printer_devices';
const DEVICE_ACTIVE_PRINTER_KEY = 'ntc_edge_device_active_printer';

// Legacy per-user / global prefixes (read-only fallback for automatic one-time migration to device scope)
const LEGACY_PROFILE_PREFIX = 'ntc_edge_printer_profile_';
const LEGACY_PRINTER_LIST_PREFIX = 'ntc_edge_printer_devices_';
const LEGACY_ACTIVE_PRINTER_PREFIX = 'ntc_edge_active_printer_';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPaperSize(value: unknown): value is PaperSize {
  return value === 'letter' || value === 'a4' || value === 'legal' || value === 'folio' || value === 'custom';
}

function isPrintOutputMode(value: unknown): value is PrintOutputMode {
  return value === 'plain_paper' || value === 'accountable_form' || value === 'alignment_test';
}

function isPageOrientation(value: unknown): value is PageOrientation {
  return value === 'portrait' || value === 'landscape';
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function sanitizeSegment(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
}

function parseFieldOverride(raw: unknown): FieldCoordinateOverride | null {
  if (!isRecord(raw)) return null;
  const parsed: FieldCoordinateOverride = {};
  let hasAny = false;
  if (isFiniteNumber(raw.topMm)) {
    parsed.topMm = raw.topMm;
    hasAny = true;
  }
  if (isFiniteNumber(raw.leftMm)) {
    parsed.leftMm = raw.leftMm;
    hasAny = true;
  }
  if (isFiniteNumber(raw.widthMm) && raw.widthMm > 0) {
    parsed.widthMm = raw.widthMm;
    hasAny = true;
  }
  if (isFiniteNumber(raw.heightMm) && raw.heightMm > 0) {
    parsed.heightMm = raw.heightMm;
    hasAny = true;
  }
  if (isFiniteNumber(raw.fontSizePt) && raw.fontSizePt > 0) {
    parsed.fontSizePt = raw.fontSizePt;
    hasAny = true;
  }
  if (typeof raw.hidden === 'boolean') {
    parsed.hidden = raw.hidden;
    hasAny = true;
  }
  return hasAny ? parsed : null;
}

function parseFieldOverridesMap(raw: unknown): Record<string, FieldCoordinateOverride> | undefined {
  if (!isRecord(raw)) return undefined;
  const result: Record<string, FieldCoordinateOverride> = {};
  let count = 0;
  for (const [fieldId, value] of Object.entries(raw)) {
    const parsed = parseFieldOverride(value);
    if (parsed !== null) {
      result[fieldId] = parsed;
      count += 1;
    }
  }
  return count > 0 ? result : undefined;
}

export interface StoredUserReportPrintConfig {
  paperSize?: PaperSize;
  outputMode?: PrintOutputMode;
  orientation?: PageOrientation;
  orTemplate?: 'landscape' | 'portrait';
  customWidthMm?: number;
  customHeightMm?: number;
  calibration: PrinterCalibration;
  updatedAt?: string;
  updatedByName?: string;
}

/**
 * Safely parses both the structured calibration schema and legacy flat offset storage.
 */
export function parseStoredPrintConfig(raw: unknown): StoredUserReportPrintConfig | null {
  if (!isRecord(raw)) return null;

  const nestedCalib = isRecord(raw.calibration) ? raw.calibration : null;
  const offsetXmm = isFiniteNumber(nestedCalib?.offsetXmm)
    ? nestedCalib.offsetXmm
    : isFiniteNumber(raw.offsetXmm)
      ? raw.offsetXmm
      : 0;
  const offsetYmm = isFiniteNumber(nestedCalib?.offsetYmm)
    ? nestedCalib.offsetYmm
    : isFiniteNumber(raw.offsetYmm)
      ? raw.offsetYmm
      : 0;
  const rawScale = isFiniteNumber(nestedCalib?.scalePercent)
    ? nestedCalib.scalePercent
    : isFiniteNumber(raw.scalePercent)
      ? raw.scalePercent
      : 100;
  const scalePercent = Math.min(120, Math.max(80, rawScale));
  const fieldOverrides =
    parseFieldOverridesMap(nestedCalib?.fieldOverrides) ?? parseFieldOverridesMap(raw.fieldOverrides);

  const parsed: StoredUserReportPrintConfig = {
    calibration: {
      offsetXmm,
      offsetYmm,
      scalePercent,
      ...(fieldOverrides !== undefined ? { fieldOverrides } : {}),
    },
  };

  if (isPaperSize(raw.paperSize)) parsed.paperSize = raw.paperSize;
  if (isPrintOutputMode(raw.outputMode)) parsed.outputMode = raw.outputMode;
  if (isPageOrientation(raw.orientation)) parsed.orientation = raw.orientation;
  if (raw.orTemplate === 'landscape' || raw.orTemplate === 'portrait') {
    parsed.orTemplate = raw.orTemplate;
  }
  if (isFiniteNumber(raw.customWidthMm) && raw.customWidthMm > 0) {
    parsed.customWidthMm = raw.customWidthMm;
  }
  if (isFiniteNumber(raw.customHeightMm) && raw.customHeightMm > 0) {
    parsed.customHeightMm = raw.customHeightMm;
  }
  if (typeof raw.updatedAt === 'string') parsed.updatedAt = raw.updatedAt;
  if (typeof raw.updatedByName === 'string' && raw.updatedByName.trim().length > 0) {
    parsed.updatedByName = raw.updatedByName.trim();
  }

  return parsed;
}

function getLegacyPrinterListStorageKey(userId?: string | null): string {
  const userSegment = userId !== null && userId !== undefined && userId.trim() !== ''
    ? sanitizeSegment(userId)
    : 'global';
  return `${LEGACY_PRINTER_LIST_PREFIX}${userSegment}`;
}

function getLegacyActivePrinterStorageKey(userId?: string | null): string {
  const userSegment = userId !== null && userId !== undefined && userId.trim() !== ''
    ? sanitizeSegment(userId)
    : 'global';
  return `${LEGACY_ACTIVE_PRINTER_PREFIX}${userSegment}`;
}

function getLegacyReportProfileStorageKey(
  profileId: string,
  userId?: string | null,
  printerProfileId?: string | null
): string {
  const userSegment =
    userId !== null && userId !== undefined && userId.trim() !== '' ? `${userId.trim()}_` : '';
  const normalizedPrinter =
    printerProfileId !== null &&
    printerProfileId !== undefined &&
    printerProfileId.trim() !== '' &&
    printerProfileId.trim() !== DEFAULT_PRINTER_PROFILE_ID
      ? `__printer_${sanitizeSegment(printerProfileId)}`
      : '';
  return `${LEGACY_PROFILE_PREFIX}${userSegment}${profileId}${normalizedPrinter}`;
}

/**
 * Returns the device-scoped storage key for an accountable form calibration profile.
 * Intentionally excludes userId so calibration persists on this computer across user logins/logouts.
 */
export function getReportProfileStorageKey(
  profileId: string,
  _userId?: string | null,
  printerProfileId?: string | null
): string {
  const normalizedPrinter =
    printerProfileId !== null &&
    printerProfileId !== undefined &&
    printerProfileId.trim() !== '' &&
    printerProfileId.trim() !== DEFAULT_PRINTER_PROFILE_ID
      ? `__printer_${sanitizeSegment(printerProfileId)}`
      : '';
  return `${DEVICE_PROFILE_PREFIX}${sanitizeSegment(profileId)}${normalizedPrinter}`;
}

function parsePrinterProfilesListJson(rawJson: string | null): NamedPrinterProfile[] | null {
  if (rawJson === null) return null;
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return null;
    const profiles: NamedPrinterProfile[] = [];
    for (const item of parsed) {
      if (isRecord(item) && typeof item.id === 'string' && typeof item.name === 'string') {
        const trimmedId = item.id.trim();
        const trimmedName = item.name.trim();
        if (trimmedId !== '' && trimmedName !== '') {
          profiles.push({
            id: trimmedId,
            name: trimmedName,
            updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : '',
          });
        }
      }
    }
    if (profiles.length === 0) return null;
    const hasDefault = profiles.some((p) => p.id === DEFAULT_PRINTER_PROFILE_ID);
    return hasDefault ? profiles : [DEFAULT_PRINTER_PROFILE, ...profiles];
  } catch {
    return null;
  }
}

export function listNamedPrinterProfiles(legacyUserId?: string | null): NamedPrinterProfile[] {
  const fallbackList: NamedPrinterProfile[] = [DEFAULT_PRINTER_PROFILE];
  if (typeof localStorage === 'undefined') return fallbackList;
  try {
    const deviceParsed = parsePrinterProfilesListJson(localStorage.getItem(DEVICE_PRINTER_LIST_KEY));
    if (deviceParsed !== null) return deviceParsed;

    // One-time migration from legacy user/global printer list on this device
    const legacyCandidates: string[] = [];
    if (legacyUserId !== null && legacyUserId !== undefined && legacyUserId.trim() !== '') {
      legacyCandidates.push(getLegacyPrinterListStorageKey(legacyUserId));
    }
    legacyCandidates.push(getLegacyPrinterListStorageKey(null));

    for (const candidateKey of legacyCandidates) {
      const migrated = parsePrinterProfilesListJson(localStorage.getItem(candidateKey));
      if (migrated !== null) {
        saveNamedPrinterProfilesList(migrated);
        return migrated;
      }
    }
    return fallbackList;
  } catch {
    return fallbackList;
  }
}

function saveNamedPrinterProfilesList(
  profiles: NamedPrinterProfile[],
  _legacyUserId?: string | null
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(DEVICE_PRINTER_LIST_KEY, JSON.stringify(profiles));
  } catch {
    // ignore storage quota errors
  }
}

export function getActivePrinterProfileId(legacyUserId?: string | null): string {
  if (typeof localStorage === 'undefined') return DEFAULT_PRINTER_PROFILE_ID;
  try {
    const profiles = listNamedPrinterProfiles(legacyUserId);
    const saved = localStorage.getItem(DEVICE_ACTIVE_PRINTER_KEY);
    if (saved !== null && saved.trim() !== '') {
      if (profiles.some((p) => p.id === saved.trim())) {
        return saved.trim();
      }
    }

    const legacyKeys: string[] = [];
    if (legacyUserId !== null && legacyUserId !== undefined && legacyUserId.trim() !== '') {
      legacyKeys.push(getLegacyActivePrinterStorageKey(legacyUserId));
    }
    legacyKeys.push(getLegacyActivePrinterStorageKey(null));
    for (const key of legacyKeys) {
      const legacySaved = localStorage.getItem(key);
      if (legacySaved !== null && legacySaved.trim() !== '' && profiles.some((p) => p.id === legacySaved.trim())) {
        setActivePrinterProfileId(legacySaved.trim());
        return legacySaved.trim();
      }
    }
  } catch {
    // ignore
  }
  return DEFAULT_PRINTER_PROFILE_ID;
}

export function setActivePrinterProfileId(
  printerProfileId: string,
  _legacyUserId?: string | null
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(DEVICE_ACTIVE_PRINTER_KEY, printerProfileId);
  } catch {
    // ignore
  }
}

export function createNamedPrinterProfile(
  name: string,
  userId?: string | null,
  duplicateFromPrinterId?: string | null
): NamedPrinterProfile {
  const trimmedName = name.trim() || 'Custom Printer';
  const id = `printer_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const created: NamedPrinterProfile = {
    id,
    name: trimmedName,
    updatedAt: new Date().toISOString(),
  };
  const existing = listNamedPrinterProfiles(userId);
  saveNamedPrinterProfilesList([...existing, created], userId);

  if (
    duplicateFromPrinterId !== null &&
    duplicateFromPrinterId !== undefined &&
    duplicateFromPrinterId.trim() !== '' &&
    typeof localStorage !== 'undefined'
  ) {
    const allProfileIds = new Set<string>([
      ...ACCOUNTABLE_FORM_TEMPLATES.map((t) => t.id),
      ...REPORT_PRINT_PROFILES.map((p) => p.id),
    ]);
    for (const templateId of allProfileIds) {
      const sourceConfig = loadUserReportPrintConfig(templateId, userId, duplicateFromPrinterId);
      if (sourceConfig !== null) {
        saveUserReportPrintConfig(
          templateId,
          {
            paperSize: sourceConfig.paperSize ?? 'letter',
            outputMode: sourceConfig.outputMode ?? 'accountable_form',
            orientation: sourceConfig.orientation ?? 'portrait',
            customWidthMm: sourceConfig.customWidthMm,
            customHeightMm: sourceConfig.customHeightMm,
            offsetXmm: sourceConfig.calibration.offsetXmm,
            offsetYmm: sourceConfig.calibration.offsetYmm,
            scalePercent: sourceConfig.calibration.scalePercent,
            fieldOverrides: sourceConfig.calibration.fieldOverrides,
          },
          userId,
          id
        );
      }
    }
  }

  return created;
}

export function renameNamedPrinterProfile(
  printerProfileId: string,
  newName: string,
  userId?: string | null
): NamedPrinterProfile[] {
  const trimmedName = newName.trim();
  const existing = listNamedPrinterProfiles(userId);
  if (trimmedName === '') return existing;
  const updated = existing.map((profile) =>
    profile.id === printerProfileId
      ? { ...profile, name: trimmedName, updatedAt: new Date().toISOString() }
      : profile
  );
  saveNamedPrinterProfilesList(updated, userId);
  return updated;
}

export function deleteNamedPrinterProfile(
  printerProfileId: string,
  userId?: string | null
): NamedPrinterProfile[] {
  const existing = listNamedPrinterProfiles(userId);
  if (printerProfileId === DEFAULT_PRINTER_PROFILE_ID) return existing;
  const filtered = existing.filter((p) => p.id !== printerProfileId);
  saveNamedPrinterProfilesList(filtered, userId);

  if (typeof localStorage !== 'undefined') {
    const allProfileIds = new Set<string>([
      ...ACCOUNTABLE_FORM_TEMPLATES.map((t) => t.id),
      ...REPORT_PRINT_PROFILES.map((p) => p.id),
    ]);
    for (const templateId of allProfileIds) {
      try {
        localStorage.removeItem(getReportProfileStorageKey(templateId, userId, printerProfileId));
      } catch {
        // ignore
      }
    }
  }

  if (getActivePrinterProfileId(userId) === printerProfileId) {
    setActivePrinterProfileId(DEFAULT_PRINTER_PROFILE_ID, userId);
  }
  return filtered;
}

export function loadUserReportPrintConfig(
  profileId: string,
  legacyUserId?: string | null,
  printerProfileId?: string | null
): StoredUserReportPrintConfig | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const deviceKey = getReportProfileStorageKey(profileId, null, printerProfileId);
    const saved = localStorage.getItem(deviceKey);
    if (saved !== null) {
      const parsed: unknown = JSON.parse(saved);
      const normalized = parseStoredPrintConfig(parsed);
      if (normalized !== null) return normalized;
    }

    // One-time migration from legacy user/global calibration keys on this device
    const legacyKeys: string[] = [];
    if (legacyUserId !== null && legacyUserId !== undefined && legacyUserId.trim() !== '') {
      legacyKeys.push(getLegacyReportProfileStorageKey(profileId, legacyUserId, printerProfileId));
    }
    legacyKeys.push(getLegacyReportProfileStorageKey(profileId, null, printerProfileId));

    for (const legacyKey of legacyKeys) {
      const legacySaved = localStorage.getItem(legacyKey);
      if (legacySaved !== null) {
        const parsed: unknown = JSON.parse(legacySaved);
        const normalized = parseStoredPrintConfig(parsed);
        if (normalized !== null) {
          saveUserReportPrintConfig(
            profileId,
            {
              paperSize: normalized.paperSize ?? 'letter',
              outputMode: normalized.outputMode ?? 'accountable_form',
              orientation: normalized.orientation ?? 'portrait',
              orTemplate: normalized.orTemplate,
              customWidthMm: normalized.customWidthMm,
              customHeightMm: normalized.customHeightMm,
              offsetXmm: normalized.calibration.offsetXmm,
              offsetYmm: normalized.calibration.offsetYmm,
              scalePercent: normalized.calibration.scalePercent,
              fieldOverrides: normalized.calibration.fieldOverrides,
              updatedByName: normalized.updatedByName,
            },
            null,
            printerProfileId
          );
          return normalized;
        }
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export interface SaveUserReportPrintConfigOptions {
  paperSize: PaperSize;
  outputMode: PrintOutputMode;
  orientation: PageOrientation;
  orTemplate?: 'landscape' | 'portrait';
  customWidthMm?: number;
  customHeightMm?: number;
  offsetXmm: number;
  offsetYmm: number;
  scalePercent?: number;
  fieldOverrides?: Record<string, FieldCoordinateOverride>;
  updatedByName?: string;
}

export function saveUserReportPrintConfig(
  profileId: string,
  options: SaveUserReportPrintConfigOptions,
  _legacyUserId?: string | null,
  printerProfileId?: string | null
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const key = getReportProfileStorageKey(profileId, null, printerProfileId);
    const scalePercent = isFiniteNumber(options.scalePercent)
      ? Math.min(120, Math.max(80, options.scalePercent))
      : 100;
    const cleanedOverrides = parseFieldOverridesMap(options.fieldOverrides);
    const calibration: PrinterCalibration = {
      offsetXmm: options.offsetXmm,
      offsetYmm: options.offsetYmm,
      scalePercent,
      ...(cleanedOverrides !== undefined ? { fieldOverrides: cleanedOverrides } : {}),
    };

    localStorage.setItem(
      key,
      JSON.stringify({
        paperSize: options.paperSize,
        outputMode: options.outputMode,
        orientation: options.orientation,
        ...(options.orTemplate === 'landscape' || options.orTemplate === 'portrait'
          ? { orTemplate: options.orTemplate }
          : {}),
        ...(isFiniteNumber(options.customWidthMm) ? { customWidthMm: options.customWidthMm } : {}),
        ...(isFiniteNumber(options.customHeightMm) ? { customHeightMm: options.customHeightMm } : {}),
        offsetXmm: options.offsetXmm,
        offsetYmm: options.offsetYmm,
        scalePercent,
        calibration,
        updatedAt: new Date().toISOString(),
        ...(typeof options.updatedByName === 'string' && options.updatedByName.trim().length > 0
          ? { updatedByName: options.updatedByName.trim() }
          : {}),
      })
    );
  } catch {
    // ignore
  }
}

export function exportPrinterProfileBundle(
  printerProfileId: string,
  userId?: string | null
): string {
  const profiles = listNamedPrinterProfiles(userId);
  const activeProfile =
    profiles.find((p) => p.id === printerProfileId) ?? DEFAULT_PRINTER_PROFILE;
  const templates: Record<string, StoredUserReportPrintConfig> = {};
  const allProfileIds = new Set<string>([
    ...ACCOUNTABLE_FORM_TEMPLATES.map((t) => t.id),
    ...REPORT_PRINT_PROFILES.map((p) => p.id),
  ]);

  for (const templateId of allProfileIds) {
    const config = loadUserReportPrintConfig(templateId, userId, printerProfileId);
    if (config !== null) {
      templates[templateId] = config;
    }
  }

  return JSON.stringify(
    {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      printerName: activeProfile.name,
      templates,
    },
    null,
    2
  );
}

export type ImportPrinterProfileResult =
  | { ok: true; profile: NamedPrinterProfile; importedCount: number }
  | { ok: false; error: string };

export function importPrinterProfileBundle(
  jsonText: string,
  userId?: string | null
): ImportPrinterProfileResult {
  try {
    const raw: unknown = JSON.parse(jsonText);
    if (!isRecord(raw) || !isRecord(raw.templates)) {
      return { ok: false, error: 'Invalid calibration JSON: missing templates object.' };
    }
    const printerName =
      typeof raw.printerName === 'string' && raw.printerName.trim() !== ''
        ? `${raw.printerName.trim()} (Imported)`
        : 'Imported Printer Profile';
    const profile = createNamedPrinterProfile(printerName, userId);
    let importedCount = 0;

    for (const [templateId, rawConfig] of Object.entries(raw.templates)) {
      const parsed = parseStoredPrintConfig(rawConfig);
      if (parsed !== null) {
        saveUserReportPrintConfig(
          templateId,
          {
            paperSize: parsed.paperSize ?? 'letter',
            outputMode: parsed.outputMode ?? 'accountable_form',
            orientation: parsed.orientation ?? 'portrait',
            customWidthMm: parsed.customWidthMm,
            customHeightMm: parsed.customHeightMm,
            offsetXmm: parsed.calibration.offsetXmm,
            offsetYmm: parsed.calibration.offsetYmm,
            scalePercent: parsed.calibration.scalePercent,
            fieldOverrides: parsed.calibration.fieldOverrides,
          },
          userId,
          profile.id
        );
        importedCount += 1;
      }
    }

    return { ok: true, profile, importedCount };
  } catch {
    return { ok: false, error: 'Unable to parse calibration JSON file.' };
  }
}
