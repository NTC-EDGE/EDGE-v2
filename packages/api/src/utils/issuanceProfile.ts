export type CanonicalDocumentType =
  | 'License'
  | 'Certificate'
  | 'Permit'
  | 'Accreditation'
  | 'Admission Slip';

export interface IssuanceFormProfile {
  canonicalDocumentType: CanonicalDocumentType;
  allowedDocumentTypes: readonly CanonicalDocumentType[];
  modalTitle: string;
  primaryNumberLabel: string;
  primaryNumberPlaceholder: string;
  showSecondaryNumber: boolean;
  secondaryNumberLabel: string;
  secondaryNumberPlaceholder: string;
  showCallSign: boolean;
  showStationClass: boolean;
  stationClassLabel: string;
  stationClassPlaceholder: string;
  showFrequencyBand: boolean;
  showExpiryDate: boolean;
  defaultValidityYears: number | null;
  isExamAdmission: boolean;
  isRadioOperatorCertificate: boolean;
  isRadioStationLicense: boolean;
}

export interface IssuanceProfileInput {
  serviceCode?: string | null;
  serviceName?: string | null;
  serviceCategory?: string | null;
  variantName?: string | null;
  formFieldValues?: ReadonlyArray<{ fieldLabel?: string; value?: string }> | null;
}

function hasFieldDataMatching(
  fields: ReadonlyArray<{ fieldLabel?: string; value?: string }> | null | undefined,
  patterns: readonly string[]
): boolean {
  if (!fields || fields.length === 0) return false;
  for (const field of fields) {
    const label = (field.fieldLabel ?? '').toLowerCase();
    const val = (field.value ?? '').trim();
    if (!val) continue;
    for (const pattern of patterns) {
      if (label.includes(pattern) || val.toLowerCase().includes(pattern)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Resolves the authoritative issuance document type and dynamic input field profile
 * strictly from the applicant's Service, ServiceCategory, and ServiceVariant.
 *
 * Guarantees that:
 * - An issuer cannot switch a License application to Accreditation or Admission Slip.
 * - Exam Admission Slips hide License Number, Validity Date, Call Sign, Station Class, and Frequency.
 * - Dealer/Retailer/Import Permits and Accreditations hide radio-only fields.
 */
export function resolveIssuanceProfile(input: IssuanceProfileInput): IssuanceFormProfile {
  const sCode = (input.serviceCode ?? '').trim().toUpperCase().replace(/-/g, '_');
  const sName = (input.serviceName ?? '').trim().toUpperCase();
  const cName = (input.serviceCategory ?? '').trim().toUpperCase();
  const vName = (input.variantName ?? '').trim().toUpperCase();
  const combined = `${sCode} ${sName} ${cName} ${vName}`;

  // 1. EXAM / ADMISSION SLIP
  const isExam =
    sCode.startsWith('NTC_1_01') ||
    sCode.startsWith('EXAM_') ||
    cName.includes('EXAM') ||
    sName.includes('ADMISSION SLIP') ||
    sName.includes('EXAMINATION');

  if (isExam) {
    return {
      canonicalDocumentType: 'Admission Slip',
      allowedDocumentTypes: ['Admission Slip'],
      modalTitle: 'Issue Examination Admission Slip',
      primaryNumberLabel: 'Admission Slip / Form Number',
      primaryNumberPlaceholder: 'NTC-R07-2026-ADM-1001',
      showSecondaryNumber: false,
      secondaryNumberLabel: '',
      secondaryNumberPlaceholder: '',
      showCallSign: false,
      showStationClass: false,
      stationClassLabel: '',
      stationClassPlaceholder: '',
      showFrequencyBand: false,
      showExpiryDate: false,
      defaultValidityYears: null,
      isExamAdmission: true,
      isRadioOperatorCertificate: false,
      isRadioStationLicense: false,
    };
  }

  // 2. ACCREDITATION (Supplier / Dealer Accreditation)
  const isAccreditation =
    (cName.includes('ACCREDITATION') || sName.includes('ACCREDITATION')) &&
    !sName.includes('PERMIT');

  if (isAccreditation) {
    return {
      canonicalDocumentType: 'Accreditation',
      allowedDocumentTypes: ['Accreditation'],
      modalTitle: 'Issue Certificate of Accreditation',
      primaryNumberLabel: 'Form Control Number',
      primaryNumberPlaceholder: 'NTC-R07-2026-FORM-1001',
      showSecondaryNumber: true,
      secondaryNumberLabel: 'Accreditation Number',
      secondaryNumberPlaceholder: 'NTC-R07-2026-ACC-1001',
      showCallSign: false,
      showStationClass: false,
      stationClassLabel: '',
      stationClassPlaceholder: '',
      showFrequencyBand: false,
      showExpiryDate: true,
      defaultValidityYears: 1,
      isExamAdmission: false,
      isRadioOperatorCertificate: false,
      isRadioStationLicense: false,
    };
  }

  // 3. PERMITS (Checked before Licenses unless explicitly a combined Construction Permit & License or RSL)
  const isExplicitRsl =
    sName.includes('RADIO STATION LICENSE') ||
    sName.includes('SHIP STATION LICENSE') ||
    sName.includes('COASTAL STATION LICENSE') ||
    sName.includes('AIRCRAFT STATION LICENSE') ||
    sName.includes('STATION LICENSE') ||
    sName.includes('AMATEUR LICENSE') ||
    sCode === 'NTC_AMA_LICENSES' ||
    sCode === 'NTC_FLM_LICENSES' ||
    sCode === 'NTC_AERO_LICENSES' ||
    sCode === 'NTC_MAR_LICENSES' ||
    sCode === 'NTC_COAST_LICENSES';

  const isPermit =
    !isExplicitRsl &&
    (cName.includes('PERMIT') ||
      sName.includes('PERMIT') ||
      sCode === 'NTC_EQUIP_PERMITS' ||
      sCode === 'NTC_MP_PERMITS' ||
      sCode === 'NTC_FLM_PERMITS' ||
      vName.includes('PERMIT TO PURCHASE') ||
      vName.includes('PERMIT TO POSSESS') ||
      vName.includes('PERMIT TO SELL') ||
      vName.includes('PERMIT TO TRANSPORT') ||
      vName.includes('PERMIT TO IMPORT'));

  if (isPermit) {
    const isCommercialDealerOrImportPermit =
      sCode === 'NTC_EQUIP_PERMITS' ||
      sCode === 'NTC_MP_PERMITS' ||
      sName.includes('MOBILE PHONE') ||
      sName.includes('DEALER') ||
      sName.includes('RETAILER') ||
      sName.includes('MANUFACTURER') ||
      sName.includes('SERVICE CENTER') ||
      sName.includes('CPE') ||
      sName.includes('RCE') ||
      sName.includes('RADIO COMMUNICATIONS EQUIPMENT') ||
      sName.includes('PERMIT TO IMPORT') ||
      vName.includes('DEALER') ||
      vName.includes('RETAILER') ||
      vName.includes('MANUFACTURER') ||
      vName.includes('SERVICE CENTER');

    const isAmateurPermit = combined.includes('AMATEUR');
    const hasCallSignData = hasFieldDataMatching(input.formFieldValues, ['call sign', 'callsign']);
    const hasFreqData = hasFieldDataMatching(input.formFieldValues, ['frequency', 'freq']);

    return {
      canonicalDocumentType: 'Permit',
      allowedDocumentTypes: ['Permit'],
      modalTitle: 'Issue Statutory Permit',
      primaryNumberLabel: 'Form Control Number',
      primaryNumberPlaceholder: 'NTC-R07-2026-FORM-1001',
      showSecondaryNumber: true,
      secondaryNumberLabel: 'Permit Number',
      secondaryNumberPlaceholder: 'NTC-R07-2026-PER-1001',
      showCallSign: !isCommercialDealerOrImportPermit && (isAmateurPermit || hasCallSignData),
      showStationClass: !isCommercialDealerOrImportPermit,
      stationClassLabel: 'Station Class',
      stationClassPlaceholder: 'e.g. Fixed (FX) / Mobile (MO)',
      showFrequencyBand: !isCommercialDealerOrImportPermit && (hasFreqData || !sName.includes('IMPORT')),
      showExpiryDate: true,
      defaultValidityYears: 1,
      isExamAdmission: false,
      isRadioOperatorCertificate: false,
      isRadioStationLicense: false,
    };
  }

  // 4. LICENSES (Radio Station License, Amateur RSL, Maritime/Aero/Coastal/BTS/TVRO/CATV License)
  const isLicense =
    isExplicitRsl ||
    cName.includes('LICENSE') ||
    sName.includes('LICENSE') ||
    sName.includes('RSL');

  if (isLicense) {
    const isLifetime = combined.includes('LIFETIME');
    return {
      canonicalDocumentType: 'License',
      allowedDocumentTypes: ['License'],
      modalTitle: 'Issue Radio Station License',
      primaryNumberLabel: 'Form Control Number',
      primaryNumberPlaceholder: 'NTC-R07-2026-FORM-1001',
      showSecondaryNumber: true,
      secondaryNumberLabel: 'License Number',
      secondaryNumberPlaceholder: 'NTC-R07-2026-LIC-1001',
      showCallSign: true,
      showStationClass: true,
      stationClassLabel: 'Station Class',
      stationClassPlaceholder: 'e.g. Fixed (FX) / Mobile (MO)',
      showFrequencyBand: true,
      showExpiryDate: !isLifetime,
      defaultValidityYears: isLifetime ? null : 3,
      isExamAdmission: false,
      isRadioOperatorCertificate: false,
      isRadioStationLicense: true,
    };
  }

  // 5. CERTIFICATES (Radio Operator Certificate, WDN/SRD/RFID COR, TVRO COR, Exemption)
  const isRoc =
    sCode.startsWith('NTC_1_02') ||
    sName.includes('RADIO OPERATOR') ||
    sName.includes('ROC') ||
    sName.includes('GROC') ||
    sName.includes('SROP') ||
    sName.includes('RLM') ||
    sName.includes('RROC') ||
    vName.includes('ROC');

  const isAmateurCert = combined.includes('AMATEUR');
  const isExemption = combined.includes('EXEMPTION');
  const isLifetimeCert = combined.includes('LIFETIME');
  const hasFreqOnCert = hasFieldDataMatching(input.formFieldValues, ['frequency', 'freq']);

  return {
    canonicalDocumentType: 'Certificate',
    allowedDocumentTypes: ['Certificate'],
    modalTitle: isRoc ? 'Issue Radio Operator Certificate' : 'Issue Statutory Certificate',
    primaryNumberLabel: 'Form Control Number',
    primaryNumberPlaceholder: 'NTC-R07-2026-FORM-1001',
    showSecondaryNumber: true,
    secondaryNumberLabel: isRoc ? 'Certificate Number' : 'Certificate / Registration Number',
    secondaryNumberPlaceholder: 'NTC-R07-2026-CERT-1001',
    showCallSign: isAmateurCert,
    showStationClass: isRoc || isAmateurCert,
    stationClassLabel: 'Operator Class / Category',
    stationClassPlaceholder: isRoc ? 'e.g. 1RTG / GROC / SROP' : 'e.g. Class A / B / C',
    showFrequencyBand: !isRoc && !isExemption && hasFreqOnCert,
    showExpiryDate: !isExemption && !isLifetimeCert,
    defaultValidityYears: isExemption || isLifetimeCert ? null : isRoc ? 3 : 1,
    isExamAdmission: false,
    isRadioOperatorCertificate: isRoc,
    isRadioStationLicense: false,
  };
}
