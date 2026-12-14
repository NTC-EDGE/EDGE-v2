import {
  getEligibleTemplatesForApplication,
  generateAccountableFormOverlayHtml,
  generateAlignmentTestSheetHtml,
  buildAccountableFieldValuesMap,
  extractTechnicalFieldsFromFormResponses,
  sanitizeDisplayText,
} from './documentPrintGenerator';
import { ApplicationData } from '../../../types/application';
import { DocumentPrintOptions, ACCOUNTABLE_FORM_TEMPLATES } from '../types/documentPrintTypes';

function createMockExamApp(overrides?: Partial<ApplicationData>): ApplicationData {
  const base: ApplicationData = {
    id: 'app-exam-001',
    referenceNumber: 'REF-EXAM-2026-001',
    applicationNumber: 'NTC-R07-2026-EXAM-001',
    applicant: 'JUAN DELA CRUZ',
    applicantType: 'Individual',
    permitTitle: 'Admission Slip for Radio Operator Examination',
    serviceName: 'Admission Slip for Radio Operator Examination',
    serviceCategory: 'Exams',
    category: 'Exams',
    status: 'Approved',
    queueTab: 'issuance',
    createdAt: '2026-10-29T08:00:00.000Z',
    dateLabel: 'Oct 29, 2026',
    assignedTo: 'NTC Regional Office VII',
    office: 'NTC Regional Office VII - Mandaue City',
    applicationType: 'SINGLE',
    isBeingViewed: false,
    isUrgent: false,
    isPinned: false,
    address: {
      streetAddress: '123 Osmeña Blvd',
      barangay: 'Kamputhaw',
      city: 'Cebu City',
      province: 'Cebu',
      region: 'Region VII',
      zipCode: '6000',
    },
    contactDetails: { contactNumber: '0917-123-4567', email: 'juan.delacruz@example.com' },
    basicInfo: {
      lastName: 'Dela Cruz',
      firstName: 'Juan',
      middleName: 'Mercado',
      extensionName: '',
      dob: '1995-05-15',
      placeOfBirth: 'Cebu City',
      sex: 'Male',
      weight: 65,
      height: 170,
      nationality: 'Filipino',
      employmentStatus: 'Employed',
      occupation: 'Radio Technician',
    },
    applicationDetails: {
      noOfYears: 1,
      permitCategory: 'Commercial',
      formType: 'NTC 1-01',
      submittedAt: '2026-10-29T08:00:00.000Z',
    },
    requirements: [
      {
        label: '1x1 ID Picture',
        filename: 'juan_1x1.jpg',
        thumbnailUri: 'https://cdn.example.com/photos/juan_1x1.jpg',
      },
    ],
    forms: [],
    soaItems: [],
    totalAmountDue: 250,
    dueDate: '2026-11-29',
    payment: {
      amountReceived: 250,
      method: 'cash',
      orNumber: 'OR-7788990',
      checkNumber: '',
      checkName: '',
    },
    correctionAuditTrail: [],
    history: [],
    note: 'First time exam applicant',
  };

  return { ...base, ...overrides };
}

function createPrintOptions(overrides?: Partial<DocumentPrintOptions>): DocumentPrintOptions {
  const base: DocumentPrintOptions = {
    paperSize: 'letter',
    outputMode: 'accountable_form',
    orientation: 'portrait',
    calibration: { offsetXmm: 0, offsetYmm: 0, scalePercent: 100 },
    formNumber: 'AS-2026-0001',
    licenseNumber: 'AS-2026-0001',
    signatoryName: 'DIR. ENGR. JUANITA SANTOS',
    signatoryTitle: 'Regional Director',
  };

  return { ...base, ...overrides };
}

describe('documentPrintGenerator - Admission Slip & Accountable Forms', () => {
  it('identifies NTC-FORM-ADMISSION for Exam category applications', () => {
    const examApp = createMockExamApp();
    const templates = getEligibleTemplatesForApplication(examApp, 'issuance');

    expect(templates.length).toBeGreaterThan(0);
    const firstTemplate = templates[0];
    expect(firstTemplate?.id).toBe('NTC-FORM-ADMISSION');
    expect(firstTemplate?.code).toBe('NTC Form No. 1-01');
    expect(firstTemplate?.title).toContain('Admission Slip');
  });

  it('identifies NTC-FORM-102 for Radio Operator Certificate services', () => {
    const rocApp = createMockExamApp({
      serviceCategory: 'Certificates',
      serviceName: 'Radio Operator Certificate (ROC)',
    });
    const templates = getEligibleTemplatesForApplication(rocApp, 'issuance');
    expect(templates[0]?.id).toBe('NTC-FORM-102');
  });

  it('identifies NTC-FORM-101 for Radio Station License services', () => {
    const rslApp = createMockExamApp({
      serviceCategory: 'Licenses',
      serviceName: 'Radio Station License (RSL)',
    });
    const templates = getEligibleTemplatesForApplication(rslApp, 'issuance');
    expect(templates[0]?.id).toBe('NTC-FORM-101');
  });

  it('renders examinee name, mailing address, exam venue and date on Admission Slip accountable overlay', () => {
    const examApp = createMockExamApp();
    const admissionTemplate = ACCOUNTABLE_FORM_TEMPLATES.find((t) => t.id === 'NTC-FORM-ADMISSION');
    expect(admissionTemplate).toBeDefined();

    const options = createPrintOptions({
      selectedTemplateId: 'NTC-FORM-ADMISSION',
      applicantPhotoUrl: 'https://cdn.example.com/photos/juan_1x1.jpg',
      qrCodeValue: 'NTC-VERIFY-EXAM-2026',
    });

    const html = generateAccountableFormOverlayHtml(examApp, options, admissionTemplate);

    expect(html).toContain('JUAN DELA CRUZ');
    expect(html).toContain('123 Osmeña Blvd');
    expect(html).toContain('NTC Regional Office VII');
    expect(html).toContain('AS-2026-0001');
  });

  it('renders applicant 1x1 photo image tag when applicantPhotoUrl is supplied', () => {
    const examApp = createMockExamApp();
    const admissionTemplate = ACCOUNTABLE_FORM_TEMPLATES.find((t) => t.id === 'NTC-FORM-ADMISSION');
    const photoUrl = 'https://storage.edge.ntc.gov.ph/files/applicant-1x1-photo.jpg';

    const options = createPrintOptions({
      selectedTemplateId: 'NTC-FORM-ADMISSION',
      applicantPhotoUrl: photoUrl,
    });

    const html = generateAccountableFormOverlayHtml(examApp, options, admissionTemplate);

    expect(html).toContain('<img src="https://storage.edge.ntc.gov.ph/files/applicant-1x1-photo.jpg"');
    expect(html).toContain('alt="1x1 ID Picture"');
    expect(html).toContain('object-fit: cover');
  });

  it('renders a dashed 1x1 placeholder box when applicant photo is not yet uploaded', () => {
    const examApp = createMockExamApp({ requirements: [] });
    const admissionTemplate = ACCOUNTABLE_FORM_TEMPLATES.find((t) => t.id === 'NTC-FORM-ADMISSION');

    const options = createPrintOptions({
      selectedTemplateId: 'NTC-FORM-ADMISSION',
      applicantPhotoUrl: undefined,
    });

    const html = generateAccountableFormOverlayHtml(examApp, options, admissionTemplate);

    expect(html).toContain('1" × 1"');
    expect(html).toContain('PHOTO');
  });

  it('renders verification QR code and reference value on accountable overlay', () => {
    const examApp = createMockExamApp();
    const admissionTemplate = ACCOUNTABLE_FORM_TEMPLATES.find((t) => t.id === 'NTC-FORM-ADMISSION');

    const options = createPrintOptions({
      selectedTemplateId: 'NTC-FORM-ADMISSION',
      qrCodeValue: 'NTC-VERIFY-ADMISSION-REF001',
    });

    const html = generateAccountableFormOverlayHtml(examApp, options, admissionTemplate);

    expect(html).toContain('<svg');
    expect(html).toContain('NTC-VERIFY-ADMISSION-REF001');
  });

  it('applies per-field coordinate overrides, protects core fields from hiding, and keeps scale parity across overlay and alignment sheets', () => {
    const examApp = createMockExamApp();
    const admissionTemplate = ACCOUNTABLE_FORM_TEMPLATES.find((t) => t.id === 'NTC-FORM-ADMISSION');
    expect(admissionTemplate).toBeDefined();

    const options = createPrintOptions({
      selectedTemplateId: 'NTC-FORM-ADMISSION',
      calibration: {
        offsetXmm: 2,
        offsetYmm: -1,
        scalePercent: 98,
        fieldOverrides: {
          applicantName: { leftMm: 35, topMm: 62, widthMm: 135, fontSizePt: 14 },
          signatoryTitle: { hidden: true },
          examTime: { hidden: true },
        },
      },
    });

    const overlayHtml = generateAccountableFormOverlayHtml(examApp, options, admissionTemplate);
    expect(overlayHtml).toContain('top: 61mm; left: 37mm;');
    expect(overlayHtml).toContain('width: 135mm;');
    expect(overlayHtml).toContain('transform: scale(0.98)');
    // Core required field (examTime) cannot be silently hidden
    expect(overlayHtml).toContain('08:00 AM');

    const alignmentHtml = generateAlignmentTestSheetHtml(options, admissionTemplate);
    expect(alignmentHtml).toContain('top: 61mm; left: 37mm; width: 135mm;');
    expect(alignmentHtml).toContain('border: 1pt solid #b91c1c');
    expect(alignmentHtml).toContain('transform: scale(0.98)');
    expect(alignmentHtml).not.toContain('[signatoryTitle]');
    expect(alignmentHtml).toContain('[examTime]');
  });

  it('sanitizes raw JSON form responses and escapes HTML characters in accountable overlay output', () => {
    expect(sanitizeDisplayText('["Element 1", "Element 2"]')).toBe('Element 1, Element 2');
    expect(sanitizeDisplayText('[{"make":"Motorola","model":"GP328"}]', 'Fallback')).toBe('Fallback');
    expect(sanitizeDisplayText('{"raw":"object"}', 'Fallback')).toBe('Fallback');

    const rslApp = createMockExamApp({
      serviceCategory: 'Licenses',
      serviceName: 'Radio Station License (RSL)',
      applicant: 'ACME <TELECOM> & CORP',
      note: '[{"rawKey":"shouldNotAppear"}]',
      formFieldValues: [
        {
          fieldId: 'eq-1',
          fieldLabel: 'Particulars of Equipment',
          value: '[{"make":"Motorola","model":"GP328","frequency":"145.500 MHz","stationClass":"FX"}]',
        },
      ],
    });
    const rslTemplate = ACCOUNTABLE_FORM_TEMPLATES.find((t) => t.id === 'NTC-FORM-101');
    const options = createPrintOptions({ selectedTemplateId: 'NTC-FORM-101' });

    const fieldMap = buildAccountableFieldValuesMap(rslApp, options);
    expect(fieldMap.equipmentDetails).toBe('Motorola / GP328');
    expect(fieldMap.frequencyBand).toBe('145.500 MHz');
    expect(fieldMap.stationClass).toBe('FX');
    expect(fieldMap.remarks).toBe('');

    const html = generateAccountableFormOverlayHtml(rslApp, options, rslTemplate);
    expect(html).toContain('ACME &lt;TELECOM&gt; &amp; CORP');
    expect(html).toContain('Motorola / GP328');
    expect(html).not.toContain('shouldNotAppear');
    expect(html).not.toContain('Make: Standard / Transceiver Power: Compliant');
  });

  it('extracts nested equipments[] frequencies, serials, call signs, exactLocation, and __sectionInstances cleanly', () => {
    const nestedRslApp = createMockExamApp({
      serviceCategory: 'Licenses',
      serviceName: 'LICENSES FOR GOVERNMENT AND PRIVATE RADIO STATIONS IN THE FIXED AND LAND MOBILE SERVICE',
      formFieldValues: [
        {
          fieldId: 'particulars-1',
          fieldLabel: 'Particulars of Station',
          value: JSON.stringify([
            {
              stationClass: 'FX - Fixed Station',
              exactLocation: 'Unit 1405 Skyrise Tower 4B, Cebu IT Park, Brgy. Apas, Cebu City, Cebu 6000',
              makeTypeModel: 'ICOM IC-F5061D',
              equipments: JSON.stringify([
                { id: 'e1', serialNumber: 'SN-1001', frequency: '156.800 MHz', callSign: 'DX7NTC', powerOutput: '50W' },
                { id: 'e2', serialNumber: 'SN-1002', frequency: '162.450 MHz', callSign: 'DX7NTD', powerOutput: '25W' },
              ]),
            },
          ]),
        },
      ],
    });

    const fieldMap = buildAccountableFieldValuesMap(
      nestedRslApp,
      createPrintOptions({ selectedTemplateId: 'NTC-FORM-101' })
    );
    expect(fieldMap.frequencyBand).toBe('156.800 MHz, 162.450 MHz');
    expect(fieldMap.callSign).toBe('DX7NTC, DX7NTD');
    expect(fieldMap.stationClass).toBe('FX - Fixed Station');
    expect(fieldMap.equipmentDetails).toContain('ICOM IC-F5061D');
    expect(fieldMap.equipmentDetails).toContain('SN-1001');
    expect(fieldMap.address).toContain('Cebu IT Park');

    const rslTemplate = ACCOUNTABLE_FORM_TEMPLATES.find((t) => t.id === 'NTC-FORM-101');
    const overlayHtml = generateAccountableFormOverlayHtml(
      nestedRslApp,
      createPrintOptions({
        selectedTemplateId: 'NTC-FORM-101',
        calibration: {
          offsetXmm: 0,
          offsetYmm: 0,
          scalePercent: 100,
          fieldOverrides: {
            frequencyBand: { hidden: true },
            address: { hidden: true },
          },
        },
      }),
      rslTemplate
    );
    expect(overlayHtml).toContain('156.800 MHz, 162.450 MHz');
    expect(overlayHtml).toContain('Cebu IT Park');
    expect(overlayHtml).toContain('overflow: visible;');
  });

  it('routes Amateur Radio Station License to NTC-FORM-101 and populates schedule date/time & AF-51 words', () => {
    const amateurRsl = createMockExamApp({
      serviceCategory: 'Licenses',
      serviceName: 'Amateur Radio Station License',
    });
    expect(getEligibleTemplatesForApplication(amateurRsl, 'issuance')[0]?.id).toBe('NTC-FORM-101');

    const scheduledExam = createMockExamApp({
      scheduleStartDate: '2026-12-20T00:00:00Z',
      scheduleStartTime: '09:30 AM',
      totalAmountDue: 1250.5,
    });
    const map = buildAccountableFieldValuesMap(scheduledExam, createPrintOptions());
    expect(map.examDate).toContain('December 20, 2026');
    expect(map.examTime).toBe('09:30 AM');
    expect(map.amountInWords).toBe('ONE THOUSAND TWO HUNDRED FIFTY PESOS AND 50/100 ONLY');
    // Admission Slip must not fabricate a license number or expiry date
    expect(map.licenseNumber).toBe('');
    expect(map.expiryDate).toBe('');
  });

  it('keeps Form Builder, Application Preview, and Accountable Form data consistent (resolves option labels & excludes hidden branches)', () => {
    const extracted = extractTechnicalFieldsFromFormResponses(
      [
        { fieldId: 'mode-field', fieldLabel: 'Band Mode', value: 'VHF' },
        { fieldId: 'class-field', fieldLabel: 'Station Class', value: 'fx_fixed' },
        { fieldId: 'hidden-uhf-freq', fieldLabel: 'Assigned Frequency', value: '450.000 MHz' },
        { fieldId: 'active-vhf-freq', fieldLabel: 'Assigned Frequency', value: '156.800 MHz' },
      ],
      {
        formSchema: {
          sections: [
            {
              id: 'sec-main',
              fields: [
                { id: 'mode-field', label: 'Band Mode' },
                {
                  id: 'class-field',
                  label: 'Station Class',
                  validationRules: JSON.stringify({
                    options: [
                      { label: 'FX - Fixed Station', value: 'fx_fixed' },
                      { label: 'MO - Mobile Station', value: 'mo_mobile' },
                    ],
                  }),
                },
              ],
            },
            {
              id: 'sec-uhf',
              visibilityCondition: JSON.stringify({
                fieldDependencies: [{ fieldId: 'mode-field', operator: 'equals', value: 'UHF' }],
              }),
              fields: [{ id: 'hidden-uhf-freq', label: 'Assigned Frequency' }],
            },
            {
              id: 'sec-vhf',
              visibilityCondition: JSON.stringify({
                fieldDependencies: [{ fieldId: 'mode-field', operator: 'equals', value: 'VHF' }],
              }),
              fields: [{ id: 'active-vhf-freq', label: 'Assigned Frequency' }],
            },
          ],
        },
      }
    );

    expect(extracted.stationClass).toBe('FX - Fixed Station');
    expect(extracted.frequencyBand).toBe('156.800 MHz');
  });
});
