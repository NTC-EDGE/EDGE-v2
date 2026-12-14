import { ApplicationData } from '../../../types/application';
import {
  buildDocumentVerificationUrl,
  buildReportLogoConfig,
  extractOrNumbers,
  formatOrDisplay,
} from '@edge/api';
import {
  DocumentPrintOptions,
  PAPER_DIMENSIONS,
  ACCOUNTABLE_FORM_TEMPLATES,
  AccountableFormTemplate,
} from '../types/documentPrintTypes';
import { resolveTemplateFields } from './calibrationGeometry';
import {
  extractHumanReadableOptionOrObject,
  formatDisplayScalar,
  unwrapJsonValue,
} from '@edge/api';
import { generateScannableQrSvg } from './qrSvgGenerator';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

/**
 * Sanitizes text values for printable HTML output so raw JSON form responses
 * (repeater arrays or serialized objects) never appear verbatim inside issued forms.
 */
export function sanitizeDisplayText(val: unknown, fallback = ''): string {
  if (val === null || val === undefined) return fallback;
  const unwrapped = unwrapJsonValue(val, 3);
  if (unwrapped === null || unwrapped === undefined) return fallback;

  if (Array.isArray(unwrapped)) {
    const scalars: string[] = [];
    for (const item of unwrapped) {
      if (typeof item === 'string' && item.trim().length > 0) {
        scalars.push(item.trim());
      } else if (typeof item === 'number' && Number.isFinite(item)) {
        scalars.push(String(item));
      } else if (isPlainRecord(item)) {
        // Unwrap single-value option/element objects, reject full multi-column repeater rows
        const simple = extractHumanReadableOptionOrObject(item);
        if (simple === null) {
          return fallback;
        }
        if (simple.length > 0) {
          scalars.push(simple);
        }
      } else {
        return fallback;
      }
    }
    return scalars.length > 0 ? scalars.join(', ') : fallback;
  }

  if (isPlainRecord(unwrapped)) {
    const simple = extractHumanReadableOptionOrObject(unwrapped);
    return simple !== null && simple.length > 0 ? simple : fallback;
  }

  const str = formatDisplayScalar(unwrapped);
  if (str.length === 0) return fallback;
  if (str.startsWith('[{') || str.startsWith('{"')) {
    return fallback;
  }
  return str;
}

function safeStr(val: unknown, fallback = ''): string {
  return sanitizeDisplayText(val, fallback);
}

function normalizePropKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function extractTechnicalFieldsFromFormResponses(
  fields: ReadonlyArray<{ fieldLabel?: string; value?: string }> | undefined
): {
  callSign: string;
  stationClass: string;
  frequencyBand: string;
  equipmentDetails: string;
  stationLocation: string;
} {
  const result = {
    callSign: '',
    stationClass: '',
    frequencyBand: '',
    equipmentDetails: '',
    stationLocation: '',
  };
  if (!fields || fields.length === 0) return result;

  const makes: string[] = [];
  const models: string[] = [];
  const freqs: string[] = [];

  for (const field of fields) {
    const label = (field.fieldLabel ?? '').toLowerCase();
    const raw = (field.value ?? '').trim();
    if (!raw) continue;

    if ((raw.startsWith('[') && raw.endsWith(']')) || (raw.startsWith('{') && raw.endsWith('}'))) {
      try {
        const parsed: unknown = JSON.parse(raw);
        const rows = Array.isArray(parsed) ? parsed : [parsed];
        for (const row of rows) {
          if (!isPlainRecord(row)) continue;
          for (const [k, v] of Object.entries(row)) {
            const cleanV = sanitizeDisplayText(v);
            if (!cleanV) continue;
            const nk = normalizePropKey(k);
            if (nk === 'make' || nk === 'maketype' || nk === 'maketypemodel' || nk === 'brand') {
              makes.push(cleanV);
            } else if (nk === 'model' || nk === 'typemodel') {
              models.push(cleanV);
            } else if (nk.includes('freq') && !nk.includes('unit')) {
              freqs.push(cleanV);
            } else if (!result.stationClass && (nk === 'stationclass' || nk === 'classofstation')) {
              result.stationClass = cleanV;
            } else if (!result.stationLocation && (nk === 'stationlocation' || nk === 'location')) {
              result.stationLocation = cleanV;
            }
          }
        }
      } catch {
        // Ignore malformed JSON
      }
      continue;
    }

    if (!result.callSign && (label.includes('call sign') || label.includes('preferred call sign'))) {
      result.callSign = raw.toUpperCase();
    } else if (!result.stationClass && (label.includes('station class') || label.includes('class of station') || label.includes('class of amateur'))) {
      result.stationClass = raw;
    } else if (label.includes('frequency') && !label.includes('unit')) {
      freqs.push(raw);
    } else if (label.includes('make') && !label.includes('serial')) {
      makes.push(raw);
    } else if (label.includes('model') && !label.includes('serial')) {
      models.push(raw);
    } else if (!result.stationLocation && (label.includes('station location') || label.includes('exact location') || label.includes('station address'))) {
      result.stationLocation = raw;
    }
  }

  const combinedEquip = Array.from(new Set([...makes, ...models])).filter((s) => s.length > 0);
  if (combinedEquip.length > 0) {
    result.equipmentDetails = combinedEquip.join(' / ');
  }
  const uniqueFreqs = Array.from(new Set(freqs)).filter((s) => s.length > 0);
  if (uniqueFreqs.length > 0) {
    result.frequencyBand = uniqueFreqs.join(', ');
  }

  return result;
}

function formatDate(val?: string | null): string {
  if (!val || typeof val !== 'string' || val.trim().length === 0) return 'N/A';
  try {
    const d = new Date(val);
    if (isNaN(d.getTime())) return val;
    return d.toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return val;
  }
}

function formatFullAddress(app: ApplicationData): string {
  if (!app.address) return 'N/A';
  const parts = [
    app.address.streetAddress || app.address.address,
    app.address.barangay,
    app.address.city,
    app.address.province,
    app.address.region,
    app.address.zipCode ? `Zip: ${app.address.zipCode}` : undefined,
  ].filter((p): p is string => Boolean(p && typeof p === 'string' && p.trim().length > 0));
  return parts.length > 0 ? parts.join(', ') : 'N/A';
}

function getPaperSizeCss(options: DocumentPrintOptions): { widthMm: number; heightMm: number; sizeCss: string } {
  const dim = PAPER_DIMENSIONS[options.paperSize] || PAPER_DIMENSIONS.letter;
  const widthMm = options.paperSize === 'custom' && options.customWidthMm ? options.customWidthMm : dim.widthMm;
  const heightMm = options.paperSize === 'custom' && options.customHeightMm ? options.customHeightMm : dim.heightMm;

  const actualWidth = options.orientation === 'landscape' ? heightMm : widthMm;
  const actualHeight = options.orientation === 'landscape' ? widthMm : heightMm;

  const sizeCss = `${actualWidth}mm ${actualHeight}mm`;
  return { widthMm: actualWidth, heightMm: actualHeight, sizeCss };
}

export function getEligibleTemplatesForApplication(
  app: ApplicationData,
  documentCategory: 'billing' | 'issuance' | 'receipt' = 'issuance'
): AccountableFormTemplate[] {
  // 1. Billing Context (Statement of Account)
  if (documentCategory === 'billing') {
    const soaTemplates = ACCOUNTABLE_FORM_TEMPLATES.filter((t) => t.id === 'NTC-FORM-SOA');
    return soaTemplates.length > 0 ? soaTemplates : [ACCOUNTABLE_FORM_TEMPLATES[0]];
  }

  // 2. Receipt Context (Official Receipt)
  if (documentCategory === 'receipt') {
    const receiptTemplates = ACCOUNTABLE_FORM_TEMPLATES.filter((t) => t.id === 'AF-51');
    return receiptTemplates.length > 0 ? receiptTemplates : [ACCOUNTABLE_FORM_TEMPLATES[0]];
  }

  // 3. Issuance Context: Strictly match to the specific service and service variant
  const category = (app.serviceCategory || app.category || '').toLowerCase();
  const service = (app.serviceName || app.permitTitle || '').toLowerCase();
  const serviceVariant = (app.serviceVariantName || '').toLowerCase();

  // Radio Operator Examination Admission Slip (Form 1-01)
  if (
    category.includes('exam') ||
    service.includes('admission') ||
    service.includes('examination') ||
    serviceVariant.includes('exam')
  ) {
    const admissionTemplates = ACCOUNTABLE_FORM_TEMPLATES.filter((t) => t.id === 'NTC-FORM-ADMISSION');
    if (admissionTemplates.length > 0) return admissionTemplates;
  }

  // Radio Operator Certificate (ROC) / Amateur Operator
  if (
    category.includes('operator') ||
    service.includes('operator') ||
    service.includes('roc') ||
    serviceVariant.includes('roc') ||
    service.includes('amateur')
  ) {
    const operatorTemplates = ACCOUNTABLE_FORM_TEMPLATES.filter((t) => t.id === 'NTC-FORM-102');
    if (operatorTemplates.length > 0) return operatorTemplates;
  }

  // Radio Station License (RSL) / Commercial Station
  if (
    category.includes('station') ||
    service.includes('radio station') ||
    service.includes('rsl') ||
    serviceVariant.includes('rsl') ||
    category.includes('license')
  ) {
    const licenseTemplates = ACCOUNTABLE_FORM_TEMPLATES.filter((t) => t.id === 'NTC-FORM-101');
    if (licenseTemplates.length > 0) return licenseTemplates;
  }

  // Certificate of Registration / Dealer Permit / Purchase & Possess
  if (
    category.includes('permit') ||
    service.includes('permit') ||
    service.includes('registration') ||
    service.includes('cor') ||
    serviceVariant.includes('cor') ||
    service.includes('dealer')
  ) {
    const permitTemplates = ACCOUNTABLE_FORM_TEMPLATES.filter((t) => t.id === 'NTC-FORM-301');
    if (permitTemplates.length > 0) return permitTemplates;
  }

  // Fallback: match by closest non-financial category
  const matchedByCategory = ACCOUNTABLE_FORM_TEMPLATES.filter((t) => {
    if (t.id === 'NTC-FORM-SOA' || t.id === 'AF-51') return false;
    if (category.includes('exam') && t.category === 'Exams') return true;
    if (category.includes('license') && t.category === 'Licenses') return true;
    if (category.includes('cert') && t.category === 'Certificates') return true;
    if (category.includes('permit') && t.category === 'Permits') return true;
    return false;
  });

  return matchedByCategory.length > 0 ? matchedByCategory : [ACCOUNTABLE_FORM_TEMPLATES[0]];
}

export function findMatchingTemplate(app: ApplicationData, templateId?: string): AccountableFormTemplate {
  if (templateId && templateId.trim().length > 0) {
    const matched = ACCOUNTABLE_FORM_TEMPLATES.find((t) => t.id === templateId);
    if (matched) return matched;
  }

  const eligible = getEligibleTemplatesForApplication(app, 'issuance');
  return eligible[0] ?? ACCOUNTABLE_FORM_TEMPLATES[0];
}

function formatApplicantItemAddress(item: NonNullable<ApplicationData['applicantsList']>[number], fallbackAddress: string): string {
  const parts = [
    item.streetAddress || item.address,
    item.barangay,
    item.city,
    item.province,
    item.region,
    item.zipCode ? `Zip: ${item.zipCode}` : undefined,
  ].filter((p): p is string => Boolean(p && typeof p === 'string' && p.trim().length > 0));
  return parts.length > 0 ? parts.join(', ') : fallbackAddress;
}

/**
 * Generates the full statutory document HTML for Plain Bond Paper printing.
 * For bulk applications with multiple applicants in app.applicantsList, generates one page per applicant.
 */
export function generateStatutoryDocumentHtml(
  app: ApplicationData,
  options: DocumentPrintOptions
): string {
  const { sizeCss, widthMm, heightMm } = getPaperSizeCss(options);

  const techFields = extractTechnicalFieldsFromFormResponses(
    app.applicantsList?.[0]?.formFieldValues ?? app.formFieldValues
  );
  const docTitle = safeStr(options.issuedDocumentType || app.serviceName, 'STATUTORY REGULATORY LICENSE');
  const baseFormNum = safeStr(options.formNumber || app.applicationNumber, `NTC-${app.office || 'R07'}-${new Date().getFullYear()}-FORM-001`);
  const baseLicNum = safeStr(options.licenseNumber, baseFormNum);
  const callSign = safeStr(options.callSign || techFields.callSign, 'N/A');
  const stationClass = safeStr(options.stationClass || techFields.stationClass, 'N/A');
  const freqBand = safeStr(options.frequencyBand || techFields.frequencyBand, 'N/A');
  const equipmentSummary = safeStr(techFields.equipmentDetails, 'As Registered on Record');
  const serviceAreaSummary = safeStr(techFields.stationLocation || formatFullAddress(app), 'Authorized NTC Service Area');
  const issueDateStr = formatDate(options.issueDate || new Date().toISOString());
  const expiryDateStr = formatDate(options.expiryDate || new Date(Date.now() + 3 * 365 * 24 * 3600 * 1000).toISOString());
  const orList = extractOrNumbers(options.officialReceiptNumber, app.payment?.orNumbers, app.orNumbers, app.payment?.orNumber);
  const orNumber = formatOrDisplay(orList) || 'N/A';
  const defaultAddress = formatFullAddress(app);
  const signatoryName = safeStr(options.signatoryName || app.issuingOfficer || app.evaluatingOfficer, 'REGIONAL DIRECTOR');
  const signatoryTitle = safeStr(options.signatoryTitle, 'Regional Director / Authorized Signatory');
  const officeName = safeStr(app.office || app.assignedTo, 'National Telecommunications Commission - Regional Office');
  const activeLogos = options.reportLogos ?? buildReportLogoConfig();

  const applicants = app.applicantsList && app.applicantsList.length > 0
    ? app.applicantsList
    : [{ id: app.id, name: safeStr(app.applicant, 'Applicant Name'), applicantType: app.applicantType, status: 'Complete' as const }];

  const baseQrCodeVal = options.qrCodeValue || safeStr(app.referenceNumber || app.applicationNumber || app.id, 'NTC-VERIFY');

  const pagesHtml = applicants.map((appItem, idx) => {
    const applicantName = safeStr(appItem.name || app.applicant, 'Applicant Name');
    const fullAddress = 'streetAddress' in appItem || 'address' in appItem
      ? formatApplicantItemAddress(appItem, defaultAddress)
      : defaultAddress;
    const formNum = applicants.length > 1 ? `${baseFormNum}-${String(idx + 1).padStart(2, '0')}` : baseFormNum;
    const licNum = applicants.length > 1 ? `${baseLicNum}-${String(idx + 1).padStart(2, '0')}` : baseLicNum;
    const itemQrCodeVal = applicants.length > 1 ? `${baseQrCodeVal}-${String(idx + 1).padStart(2, '0')}` : baseQrCodeVal;
    const itemPhotoSrc = (appItem.id && options.applicantPhotosById?.[appItem.id]) || options.applicantPhotoUrl || '';
    const pageBreakStyle = idx < applicants.length - 1 ? 'page-break-after: always;' : '';

    const headerPhotoHtml = itemPhotoSrc && itemPhotoSrc.trim().length > 0
      ? `<div class="photo-box"><img src="${itemPhotoSrc}" alt="1x1 ID Picture" style="width: 100%; height: 100%; object-fit: cover; display: block;" /></div>`
      : `<div class="photo-box photo-box-placeholder">
           <div style="font-family: Arial, sans-serif; font-size: 7.5pt; font-weight: bold; color: #475569;">1" × 1"</div>
           <div style="font-family: Arial, sans-serif; font-size: 6pt; color: #94a3b8; margin-top: 1mm;">PHOTO</div>
         </div>`;

    const itemQrPayload = buildDocumentVerificationUrl(
      itemQrCodeVal,
      options.verificationPortalBaseUrl
    );
    const headerQrHtml = `
      <div class="qr-box">
        ${generateScannableQrSvg(itemQrPayload)}
      </div>
      <div class="qr-sub-text">${itemQrCodeVal}</div>`;

    return `
  <div class="page-sheet" style="${pageBreakStyle}">
    <div class="page-border">
      <img
        class="watermark"
        src="${activeLogos.agencySealUrl}"
        alt="Official NTC Seal Watermark"
        style="object-fit: contain;"
        onerror="this.style.display='none'; if (this.nextElementSibling) { this.nextElementSibling.style.display='block'; }"
      />
      <svg class="watermark" viewBox="0 0 100 100" fill="none" stroke="#1e3a8a" stroke-width="1.5" style="display: none;">
        <circle cx="50" cy="50" r="46" stroke-width="2" />
        <circle cx="50" cy="50" r="41" stroke-dasharray="2,2" />
        <polygon points="50,15 61,38 85,38 66,54 73,78 50,63 27,78 34,54 15,38 39,38" fill="none" stroke-width="1.2" />
        <text x="50" y="93" text-anchor="middle" font-size="6" font-family="Arial" font-weight="bold">OFFICIAL SEAL • NTC</text>
      </svg>

      <div class="content-layer">
        <div>
          <div class="header-section">
            <div class="header-photo-corner">
              ${headerPhotoHtml}
            </div>
            <div class="header-text-block">
              <div class="republic-text">Republic of the Philippines</div>
              <div class="dept-text">Department of Information and Communications Technology</div>
              <div class="agency-name">National Telecommunications Commission</div>
              <div class="office-sub">${escapeHtml(officeName)}</div>
            </div>
            <div class="header-qr-corner">
              ${headerQrHtml}
            </div>
          </div>

          <div class="doc-title-box">
            <div class="doc-main-title">${escapeHtml(docTitle)}</div>
          </div>

          <div class="control-row">
            <div class="control-item">FORM NO: <strong class="mono">${escapeHtml(formNum)}</strong></div>
            <div class="control-item">LICENSE / CERT NO: <strong class="mono">${escapeHtml(licNum)}</strong></div>
            <div class="control-item">OR NO: <strong>${escapeHtml(orNumber)}</strong></div>
          </div>

          <div class="licensee-box">
            <div class="licensee-label">Grantee / Registered Entity:</div>
            <div class="licensee-name">${escapeHtml(applicantName)}</div>
            <div class="licensee-addr">${escapeHtml(fullAddress)}</div>
          </div>

          <table class="data-table">
            <thead>
              <tr>
                <th>Call Sign</th>
                <th>Station Class</th>
                <th>Service Category</th>
                <th>Date Issued</th>
                <th>Expiration Date</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="val-bold mono" style="font-size: 11pt; color: #1e3a8a;">${escapeHtml(callSign)}</td>
                <td class="val-bold">${escapeHtml(stationClass)}</td>
                <td>${escapeHtml(safeStr(app.serviceCategory, 'Telecommunications'))}</td>
                <td>${escapeHtml(issueDateStr)}</td>
                <td class="val-bold" style="color: #b91c1c;">${escapeHtml(expiryDateStr)}</td>
              </tr>
            </tbody>
          </table>

          <table class="data-table">
            <thead>
              <tr>
                <th style="width: 40%;">Authorized Frequencies</th>
                <th style="width: 35%;">Transmitter Specifications</th>
                <th style="width: 25%;">Points of Communication</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="mono">${escapeHtml(freqBand)}</td>
                <td>${escapeHtml(equipmentSummary)}</td>
                <td>${escapeHtml(serviceAreaSummary)}</td>
              </tr>
            </tbody>
          </table>

          <div class="statutory-clauses">
            Pursuant to the provisions of the Public Telecommunications Policy Act (RA 7925), Act No. 3846 as amended, and existing NTC rules and regulations, the grantee is hereby authorized to install, operate, and maintain the radio station described above. This authority is subject to the terms and conditions prescribed herein and on the reverse side hereof.
          </div>
        </div>

        <div>
          <div class="footer-sign-section">
            <div class="signature-box">
              <div class="sign-line"></div>
              <div class="sign-name">${escapeHtml(signatoryName)}</div>
              <div class="sign-title">${escapeHtml(signatoryTitle)}</div>
            </div>
          </div>

          <div class="bottom-footnote">
            NTC-EDGE Official Digital System • Generated on ${formatDate(new Date().toISOString())} • RA 11032 Ease of Doing Business Certified
          </div>
        </div>
      </div>
    </div>
  </div>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${docTitle} - #${baseFormNum}</title>
  <style>
    @page {
      size: ${sizeCss};
      margin: 0;
    }
    *, *::before, *::after {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: "Times New Roman", Times, "Liberation Serif", serif;
      color: #0f172a;
      background: #ffffff;
      margin: 0 auto;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .page-sheet {
      width: ${widthMm}mm;
      height: ${heightMm}mm;
      padding: 14mm 16mm;
      position: relative;
      overflow: hidden;
      margin: 0 auto;
    }
    .page-border {
      width: 100%;
      height: 100%;
      border: 3.5pt double #1e3a8a;
      padding: 8mm 10mm;
      position: relative;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .watermark {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: 120mm;
      height: 120mm;
      opacity: 0.055;
      pointer-events: none;
      z-index: 0;
    }
    .content-layer {
      position: relative;
      z-index: 1;
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .header-section {
      position: relative;
      display: flex;
      justify-content: center;
      align-items: center;
      margin-bottom: 5mm;
      border-bottom: 1.5pt solid #1e3a8a;
      padding-bottom: 4mm;
      min-height: 24mm;
    }
    .header-text-block {
      text-align: center;
      flex: 1;
      padding: 0 26mm;
    }
    .header-photo-corner {
      position: absolute;
      top: 0;
      left: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
    }
    .photo-box {
      width: 22mm;
      height: 22mm;
      border: 1pt solid #1e3a8a;
      background: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
    }
    .photo-box-placeholder {
      border: 1.2pt dashed #94a3b8;
      background: #f8fafc;
      flex-direction: column;
      padding: 1.5mm;
    }
    .header-qr-corner {
      position: absolute;
      top: 0;
      right: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
    }
    .republic-text {
      font-size: 11pt;
      font-weight: bold;
      letter-spacing: 0.5px;
      color: #1e293b;
      text-transform: uppercase;
    }
    .dept-text {
      font-size: 9pt;
      color: #334155;
      margin-top: 1mm;
    }
    .agency-name {
      font-size: 14.5pt;
      font-weight: bold;
      color: #1e3a8a;
      letter-spacing: 0.8px;
      margin-top: 1.5mm;
      text-transform: uppercase;
    }
    .office-sub {
      font-size: 9.5pt;
      color: #475569;
      font-style: italic;
      margin-top: 0.8mm;
    }
    .doc-title-box {
      text-align: center;
      margin: 4mm 0;
    }
    .doc-main-title {
      font-size: 16.5pt;
      font-weight: bold;
      letter-spacing: 1.2px;
      color: #1e3a8a;
      text-transform: uppercase;
      text-decoration: underline;
    }
    .control-row {
      display: flex;
      justify-content: space-between;
      margin-bottom: 4mm;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 9pt;
    }
    .control-item strong {
      color: #1e3a8a;
    }
    .licensee-box {
      border: 1pt solid #cbd5e1;
      background: #f8fafc;
      padding: 3mm 4mm;
      margin-bottom: 4mm;
      font-family: Arial, Helvetica, sans-serif;
    }
    .licensee-label {
      font-size: 8pt;
      color: #64748b;
      text-transform: uppercase;
      font-weight: bold;
    }
    .licensee-name {
      font-size: 13pt;
      font-weight: bold;
      color: #0f172a;
      margin-top: 1mm;
    }
    .licensee-addr {
      font-size: 9pt;
      color: #334155;
      margin-top: 1mm;
    }
    .data-table {
      width: 100%;
      border-collapse: collapse;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 8.5pt;
      margin-bottom: 4mm;
    }
    .data-table th, .data-table td {
      border: 1pt solid #cbd5e1;
      padding: 2.2mm 3mm;
      vertical-align: middle;
    }
    .data-table th {
      background: #f1f5f9;
      font-weight: bold;
      color: #334155;
      text-transform: uppercase;
      font-size: 7.8pt;
    }
    .data-table td.val-bold {
      font-weight: bold;
      color: #0f172a;
    }
    .data-table td.mono {
      font-family: "Courier New", Courier, monospace;
      font-size: 9.5pt;
    }
    .statutory-clauses {
      font-size: 8pt;
      color: #475569;
      line-height: 1.35;
      text-align: justify;
      margin-bottom: 4mm;
      font-style: italic;
    }
    .footer-sign-section {
      display: flex;
      justify-content: flex-end;
      align-items: flex-end;
      margin-top: 4mm;
      padding-top: 3mm;
      border-top: 1pt solid #e2e8f0;
    }
    .qr-box {
      width: 22mm;
      height: 22mm;
      border: 1pt solid #1e3a8a;
      background: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1mm;
    }
    .qr-sub-text {
      font-family: Arial, Helvetica, sans-serif;
      font-size: 5.5pt;
      font-weight: bold;
      color: #1e3a8a;
      letter-spacing: 0.5px;
      margin-top: 1mm;
    }
    .signature-box {
      text-align: center;
      width: 70mm;
    }
    .sign-line {
      border-bottom: 1.2pt solid #0f172a;
      margin-bottom: 1.5mm;
      height: 12mm;
    }
    .sign-name {
      font-size: 10.5pt;
      font-weight: bold;
      text-transform: uppercase;
      color: #0f172a;
    }
    .sign-title {
      font-size: 8pt;
      color: #475569;
      font-style: italic;
    }
    .bottom-footnote {
      text-align: center;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 6.5pt;
      color: #94a3b8;
      margin-top: 2mm;
    }
  </style>
</head>
<body>
${pagesHtml}
</body>
</html>`;
}

/**
 * Builds the flat fieldId -> display value map used by both the Accountable Form print overlay
 * and the interactive calibration canvas preview.
 */
export function buildAccountableFieldValuesMap(
  app: ApplicationData,
  options: DocumentPrintOptions
): Record<string, string> {
  const firstApplicant = app.applicantsList?.[0];
  const techFields = extractTechnicalFieldsFromFormResponses(
    firstApplicant?.formFieldValues ?? app.formFieldValues
  );
  const baseFormNum = safeStr(
    options.formNumber || app.applicationNumber,
    `NTC-${app.office || 'R07'}-${new Date().getFullYear()}-001`
  );
  const baseLicNum = safeStr(options.licenseNumber, baseFormNum);
  const callSign = safeStr(options.callSign || techFields.callSign, 'N/A');
  const stationClass = safeStr(options.stationClass || techFields.stationClass, 'N/A');
  const freqBand = safeStr(options.frequencyBand || techFields.frequencyBand, 'N/A');
  const equipmentDetails = safeStr(techFields.equipmentDetails, 'As Registered on Record');
  const issueDateStr = formatDate(options.issueDate || new Date().toISOString());
  const expiryDateStr = formatDate(
    options.expiryDate || new Date(Date.now() + 3 * 365 * 24 * 3600 * 1000).toISOString()
  );
  const orList = extractOrNumbers(
    options.officialReceiptNumber,
    app.payment?.orNumbers,
    app.orNumbers,
    app.payment?.orNumber
  );
  const orNumber = formatOrDisplay(orList) || 'N/A';
  const defaultAddress = formatFullAddress(app);
  const signatoryName = safeStr(
    options.signatoryName || app.issuingOfficer || app.evaluatingOfficer,
    'REGIONAL DIRECTOR'
  );
  const signatoryTitle = safeStr(options.signatoryTitle, 'Regional Director / Authorized Signatory');
  const serviceName = safeStr(app.serviceName, 'Radio Service');
  const serviceCategory = safeStr(app.serviceCategory, 'Commercial');
  const remarks = safeStr(options.remarks || app.note, '');
  const totalAmount = app.totalAmountDue
    ? `PHP ${app.totalAmountDue.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
    : 'N/A';
  const examFor = safeStr(
    app.serviceVariantName || app.serviceName || options.issuedDocumentType,
    'Commercial Radio Operator Examination'
  );
  const examVenue = safeStr(
    app.scheduleVenue || app.office,
    'NTC Central Office / Regional Examination Center'
  );
  const examDate = formatDate(options.issueDate || app.createdAt);
  const examTime = safeStr(
    options.remarks && options.remarks.includes(':') ? options.remarks : '08:00 AM'
  );
  const applicantName = safeStr(firstApplicant?.name || app.applicant, 'Applicant Name');
  const fullAddress =
    firstApplicant !== undefined &&
    ('streetAddress' in firstApplicant || 'address' in firstApplicant)
      ? formatApplicantItemAddress(firstApplicant, defaultAddress)
      : defaultAddress;
  const itemPhotoSrc =
    (firstApplicant?.id !== undefined && options.applicantPhotosById?.[firstApplicant.id]) ||
    options.applicantPhotoUrl ||
    '';
  const itemDob =
    firstApplicant !== undefined && 'basicInfo' in firstApplicant && firstApplicant.basicInfo?.dob
      ? formatDate(firstApplicant.basicInfo.dob)
      : app.basicInfo?.dob
        ? formatDate(app.basicInfo.dob)
        : 'N/A';

  return {
    formNumber: baseFormNum,
    licenseNumber: baseLicNum,
    applicantName,
    address: fullAddress,
    callSign,
    stationClass,
    serviceCategory,
    serviceName,
    examFor,
    examVenue,
    examDate,
    examTime,
    applicantPhoto: safeStr(itemPhotoSrc, ''),
    frequencyBand: freqBand,
    equipmentDetails,
    issueDate: issueDateStr,
    expiryDate: expiryDateStr,
    orNumber,
    signatoryName,
    signatoryTitle,
    remarks,
    totalAmount,
    amountInWords: totalAmount,
    agency: 'National Telecommunications Commission',
    birthDate: itemDob,
    qrCode:
      options.qrCodeValue ||
      safeStr(app.referenceNumber || app.applicationNumber || app.id, 'NTC-VERIFY'),
  };
}

/**
 * Generates the precision data overlay HTML for Accountable Form printing.
 * Suppresses background graphics and prints ONLY dynamic fields at exact millimeter coordinates.
 * For bulk applications with multiple applicants in app.applicantsList, generates one page per applicant.
 */
export function generateAccountableFormOverlayHtml(
  app: ApplicationData,
  options: DocumentPrintOptions,
  template?: AccountableFormTemplate
): string {
  const activeTemplate = template || findMatchingTemplate(app, options.selectedTemplateId);
  const { sizeCss, widthMm, heightMm } = getPaperSizeCss(options);

  const offsetX = options.calibration.offsetXmm || 0;
  const offsetY = options.calibration.offsetYmm || 0;
  const scale = (options.calibration.scalePercent || 100) / 100;
  const resolvedFields = resolveTemplateFields(activeTemplate, options.calibration);

  const baseFormNum = safeStr(options.formNumber || app.applicationNumber, `NTC-${app.office || 'R07'}-${new Date().getFullYear()}-001`);
  const baseLicNum = safeStr(options.licenseNumber, baseFormNum);
  const issueDateStr = formatDate(options.issueDate || new Date().toISOString());
  const expiryDateStr = formatDate(options.expiryDate || new Date(Date.now() + 3 * 365 * 24 * 3600 * 1000).toISOString());
  const orList = extractOrNumbers(options.officialReceiptNumber, app.payment?.orNumbers, app.orNumbers, app.payment?.orNumber);
  const orNumber = formatOrDisplay(orList) || 'N/A';
  const defaultAddress = formatFullAddress(app);
  const signatoryName = safeStr(options.signatoryName || app.issuingOfficer || app.evaluatingOfficer, 'REGIONAL DIRECTOR');
  const signatoryTitle = safeStr(options.signatoryTitle, 'Regional Director / Authorized Signatory');
  const serviceName = safeStr(app.serviceName, 'Radio Service');
  const serviceCategory = safeStr(app.serviceCategory, 'Commercial');
  const remarks = safeStr(options.remarks || app.note, '');
  const totalAmount = app.totalAmountDue ? `PHP ${app.totalAmountDue.toLocaleString('en-US', { minimumFractionDigits: 2 })}` : 'N/A';

  const examFor = safeStr(app.serviceVariantName || app.serviceName || options.issuedDocumentType, 'Commercial Radio Operator Examination');
  const examVenue = safeStr(app.scheduleVenue || app.office, 'NTC Central Office / Regional Examination Center');
  const examDate = formatDate(options.issueDate || app.createdAt);
  const examTime = safeStr(options.remarks && options.remarks.includes(':') ? options.remarks : '08:00 AM');

  const applicants = app.applicantsList && app.applicantsList.length > 0
    ? app.applicantsList
    : [{ id: app.id, name: safeStr(app.applicant, 'Applicant Name'), applicantType: app.applicantType, status: 'Complete' as const }];

  const baseQrCodeVal = options.qrCodeValue || safeStr(app.referenceNumber || app.applicationNumber || app.id, 'NTC-VERIFY');

  const sheetsHtml = applicants.map((appItem, idx) => {
    const itemFields = 'formFieldValues' in appItem ? appItem.formFieldValues : app.formFieldValues;
    const itemTech = extractTechnicalFieldsFromFormResponses(itemFields ?? app.formFieldValues);
    const callSign = safeStr(options.callSign || itemTech.callSign, 'N/A');
    const stationClass = safeStr(options.stationClass || itemTech.stationClass, 'N/A');
    const freqBand = safeStr(options.frequencyBand || itemTech.frequencyBand, 'N/A');
    const equipmentDetails = safeStr(itemTech.equipmentDetails, 'As Registered on Record');

    const applicantName = safeStr(appItem.name || app.applicant, 'Applicant Name');
    const fullAddress = 'streetAddress' in appItem || 'address' in appItem
      ? formatApplicantItemAddress(appItem, defaultAddress)
      : defaultAddress;
    const formNum = applicants.length > 1 ? `${baseFormNum}-${String(idx + 1).padStart(2, '0')}` : baseFormNum;
    const licNum = applicants.length > 1 ? `${baseLicNum}-${String(idx + 1).padStart(2, '0')}` : baseLicNum;
    const itemQrCodeVal = applicants.length > 1 ? `${baseQrCodeVal}-${String(idx + 1).padStart(2, '0')}` : baseQrCodeVal;
    const itemPhotoSrc = (appItem.id && options.applicantPhotosById?.[appItem.id]) || options.applicantPhotoUrl || '';
    const itemDob = ('basicInfo' in appItem && appItem.basicInfo?.dob)
      ? formatDate(appItem.basicInfo.dob)
      : (app.basicInfo?.dob ? formatDate(app.basicInfo.dob) : 'N/A');

    const valuesMap: Record<string, string> = {
      formNumber: formNum,
      licenseNumber: licNum,
      applicantName: applicantName,
      address: fullAddress,
      callSign: callSign,
      stationClass: stationClass,
      serviceCategory: serviceCategory,
      serviceName: serviceName,
      examFor: examFor,
      examVenue: examVenue,
      examDate: examDate,
      examTime: examTime,
      applicantPhoto: safeStr(itemPhotoSrc, ''),
      frequencyBand: freqBand,
      equipmentDetails: equipmentDetails,
      issueDate: issueDateStr,
      expiryDate: expiryDateStr,
      orNumber: orNumber,
      signatoryName: signatoryName,
      signatoryTitle: signatoryTitle,
      remarks: remarks,
      totalAmount: totalAmount,
      amountInWords: totalAmount,
      agency: 'National Telecommunications Commission',
      birthDate: itemDob,
    };

    const fieldsHtml = resolvedFields
      .filter((f) => !f.hidden)
      .map((f) => {
      const rawVal = valuesMap[f.id] || '';
      const displayVal = f.uppercase ? rawVal.toUpperCase() : rawVal;
      const topPos = f.effectiveTopMm;
      const leftPos = f.effectiveLeftMm;
      const widthStyle = f.effectiveWidthMm ? `width: ${f.effectiveWidthMm}mm;` : '';
      const heightStyle = f.effectiveHeightMm ? `height: ${f.effectiveHeightMm}mm;` : '';
      const fontStyle = `font-size: ${f.effectiveFontSizePt}pt;`;
      const weightStyle = f.fontWeight ? `font-weight: ${f.fontWeight};` : '';
      const alignStyle = f.textAlign ? `text-align: ${f.textAlign};` : 'text-align: left;';
      const fontFam = f.isMonospace ? 'font-family: "Courier New", Courier, monospace;' : 'font-family: Arial, Helvetica, sans-serif;';

      if (f.id === 'applicantPhoto' || f.id === 'photo') {
        const photoSrc = itemPhotoSrc || valuesMap.applicantPhoto || '';
        if (photoSrc && photoSrc.trim().length > 0) {
          return `
            <div class="overlay-field" style="top: ${topPos}mm; left: ${leftPos}mm; ${widthStyle} ${heightStyle} overflow: hidden; border: 1pt solid #cbd5e1; background: #ffffff; display: flex; align-items: center; justify-content: center; box-sizing: border-box;">
              <img src="${photoSrc}" alt="1x1 ID Picture" style="width: 100%; height: 100%; object-fit: cover; display: block;" />
            </div>
          `;
        }
        return `
          <div class="overlay-field" style="top: ${topPos}mm; left: ${leftPos}mm; ${widthStyle} ${heightStyle} border: 1.5pt dashed #94a3b8; background: #f8fafc; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; box-sizing: border-box; padding: 2mm;">
            <div style="font-family: Arial, sans-serif; font-size: 7.5pt; font-weight: bold; color: #475569;">1" × 1"</div>
            <div style="font-family: Arial, sans-serif; font-size: 6pt; color: #94a3b8; margin-top: 1mm;">PHOTO</div>
          </div>
        `;
      }

      if (f.id === 'qrCode') {
        const qrCodeVal = itemQrCodeVal;
        const qrPayload = buildDocumentVerificationUrl(
          qrCodeVal,
          options.verificationPortalBaseUrl
        );
        return `
          <div class="overlay-field" style="top: ${topPos}mm; left: ${leftPos}mm; ${widthStyle} ${heightStyle} display: flex; flex-direction: column; align-items: center; justify-content: center; box-sizing: border-box;">
            ${generateScannableQrSvg(qrPayload)}
            <div style="font-family: 'Courier New', monospace; font-size: 5pt; font-weight: bold; color: #000000; text-align: center; margin-top: 0.5mm; letter-spacing: 0.2px;">
              ${qrCodeVal}
            </div>
          </div>
        `;
      }

      return `
        <div class="overlay-field" style="top: ${topPos}mm; left: ${leftPos}mm; ${widthStyle} ${fontStyle} ${weightStyle} ${alignStyle} ${fontFam}">
          ${escapeHtml(displayVal)}
        </div>
      `;
    }).join('\n');

    const ghostHeaderHtml = options.showGhostWatermark !== false
      ? `
        <div style="position: absolute; top: ${14 + offsetY}mm; left: ${48 + offsetX}mm; width: 118mm; text-align: center; font-family: Arial, sans-serif; pointer-events: none; opacity: 0.35;">
          <div style="font-size: 7.5pt; font-weight: bold; color: #334155; text-transform: uppercase;">Republic of the Philippines</div>
          <div style="font-size: 9.5pt; font-weight: bold; color: #1e3a8a; text-transform: uppercase; margin-top: 0.8mm;">National Telecommunications Commission</div>
          <div style="font-size: 11pt; font-weight: bold; color: #0f172a; text-transform: uppercase; margin-top: 1.2mm; letter-spacing: 0.6px;">
            ${activeTemplate.id === 'NTC-FORM-ADMISSION' ? 'NOTICE OF ADMISSION' : activeTemplate.title}
          </div>
        </div>
      `
      : '';

    const pageBreakStyle = idx < applicants.length - 1 ? 'page-break-after: always;' : '';
    return `<div class="overlay-sheet" style="${pageBreakStyle}">${ghostHeaderHtml}${fieldsHtml}</div>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Accountable Form Overlay - ${activeTemplate.code} - ${baseFormNum}</title>
  <style>
    @page {
      size: ${sizeCss};
      margin: 0;
    }
    *, *::before, *::after {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      margin: 0;
      padding: 0;
      background: transparent;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .overlay-sheet {
      width: ${widthMm}mm;
      height: ${heightMm}mm;
      position: relative;
      overflow: hidden;
      transform: scale(${scale});
      transform-origin: top left;
    }
    .overlay-field {
      position: absolute;
      color: #000000;
      line-height: 1.25;
      white-space: normal;
      word-break: break-word;
    }
  </style>
</head>
<body>
  ${sheetsHtml}
</body>
</html>`;
}

/**
 * Generates an Alignment Test Sheet with coordinate grids and bounding boxes
 * so officers can test-feed on blank paper before using official accountable forms.
 */
export function generateAlignmentTestSheetHtml(
  options: DocumentPrintOptions,
  template?: AccountableFormTemplate
): string {
  const activeTemplate = template ?? ACCOUNTABLE_FORM_TEMPLATES[0];
  const { sizeCss, widthMm, heightMm } = getPaperSizeCss(options);

  const offsetX = options.calibration.offsetXmm || 0;
  const offsetY = options.calibration.offsetYmm || 0;
  const scalePercent = options.calibration.scalePercent || 100;
  const scale = scalePercent / 100;
  const resolvedFields = resolveTemplateFields(activeTemplate, options.calibration);
  const modifiedCount = resolvedFields.filter((f) => f.isModified).length;

  const boxesHtml = resolvedFields
    .filter((f) => !f.hidden)
    .map((f) => {
      const topPos = f.effectiveTopMm;
      const leftPos = f.effectiveLeftMm;
      const w = f.effectiveWidthMm;
      const h = f.effectiveHeightMm;
      const borderColor = f.isModified ? '#b91c1c' : '#dc2626';
      const fillColor = f.isModified ? 'rgba(220, 38, 38, 0.10)' : 'rgba(239, 68, 68, 0.05)';
      const badge = f.isModified ? ' • CUSTOM' : '';

      return `
      <div class="calib-box" style="top: ${topPos}mm; left: ${leftPos}mm; width: ${w}mm; height: ${h}mm; border: 1pt solid ${borderColor}; background: ${fillColor};">
        <span class="calib-box-label">[${f.id}] ${f.label}${badge}</span>
        <span class="calib-box-coords">X:${leftPos.toFixed(1)} Y:${topPos.toFixed(1)} mm</span>
      </div>
    `;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Printer Calibration &amp; Alignment Test Sheet</title>
  <style>
    @page {
      size: ${sizeCss};
      margin: 0;
    }
    *, *::before, *::after {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      font-family: Arial, Helvetica, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .alignment-sheet {
      width: ${widthMm}mm;
      height: ${heightMm}mm;
      position: relative;
      overflow: hidden;
      transform: scale(${scale});
      transform-origin: top left;
      background-image:
        linear-gradient(to right, rgba(148, 163, 184, 0.22) 0.2pt, transparent 0.2pt),
        linear-gradient(to bottom, rgba(148, 163, 184, 0.22) 0.2pt, transparent 0.2pt);
      background-size: 10mm 10mm;
    }
    .corner-mark {
      position: absolute;
      width: 6mm;
      height: 6mm;
      pointer-events: none;
    }
    .corner-tl { top: 4mm; left: 4mm; border-top: 0.8pt solid #94a3b8; border-left: 0.8pt solid #94a3b8; }
    .corner-tr { top: 4mm; right: 4mm; border-top: 0.8pt solid #94a3b8; border-right: 0.8pt solid #94a3b8; }
    .corner-bl { bottom: 4mm; left: 4mm; border-bottom: 0.8pt solid #94a3b8; border-left: 0.8pt solid #94a3b8; }
    .corner-br { bottom: 4mm; right: 4mm; border-bottom: 0.8pt solid #94a3b8; border-right: 0.8pt solid #94a3b8; }
    .calib-box {
      position: absolute;
      font-family: "Courier New", Courier, monospace;
      font-size: 6.5pt;
      line-height: 1.15;
      color: #991b1b;
      padding: 0.6mm 1mm;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .calib-box-label {
      font-weight: bold;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .calib-box-coords {
      font-size: 5.5pt;
      color: #b91c1c;
      opacity: 0.85;
    }
    .footer-banner {
      position: absolute;
      bottom: 4mm;
      left: 10mm;
      right: 10mm;
      padding: 1.5mm 3mm;
      background: #fef2f2;
      border: 0.8pt solid #f87171;
      font-size: 7pt;
      color: #991b1b;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
  </style>
</head>
<body>
  <div class="alignment-sheet">
    <div class="corner-mark corner-tl"></div>
    <div class="corner-mark corner-tr"></div>
    <div class="corner-mark corner-bl"></div>
    <div class="corner-mark corner-br"></div>

    ${boxesHtml}

    <div class="footer-banner">
      <div><strong>NTC-EDGE ALIGNMENT CALIBRATION SHEET</strong> • ${activeTemplate.title} (${activeTemplate.code})</div>
      <div>Tray: X=${offsetX > 0 ? `+${offsetX}` : offsetX}mm, Y=${offsetY > 0 ? `+${offsetY}` : offsetY}mm • Scale: ${scalePercent}% • Custom Fields: ${modifiedCount}</div>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Robust document popup print trigger.
 */
export function openDocumentPrintWindow(htmlContent: string): void {
  if (typeof window !== 'undefined') {
    const printWindow = window.open('', '_blank', 'width=880,height=960');
    if (printWindow !== null) {
      printWindow.document.open();
      printWindow.document.write(htmlContent);
      printWindow.document.close();
      printWindow.focus();
      setTimeout(() => {
        printWindow.print();
      }, 400);
    }
  }
}
