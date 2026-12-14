import { describe, expect, it } from 'bun:test';
import { resolveIssuanceProfile } from './issuanceProfile';

describe('resolveIssuanceProfile', () => {
  it('locks Exam / Admission Slip applications and hides License Number, Expiry, and radio technical fields', () => {
    const profile = resolveIssuanceProfile({
      serviceCode: 'EXAM_RTG',
      serviceName: 'Commercial Radio Operator Examination',
      serviceCategory: 'Exams',
      variantName: 'New',
    });

    expect(profile.canonicalDocumentType).toBe('Admission Slip');
    expect(profile.allowedDocumentTypes).toEqual(['Admission Slip']);
    expect(profile.isExamAdmission).toBe(true);
    expect(profile.showSecondaryNumber).toBe(false);
    expect(profile.showExpiryDate).toBe(false);
    expect(profile.defaultValidityYears).toBeNull();
    expect(profile.showCallSign).toBe(false);
    expect(profile.showStationClass).toBe(false);
    expect(profile.showFrequencyBand).toBe(false);
    expect(profile.primaryNumberLabel).toBe('Admission Slip / Form Number');
  });

  it('locks Radio Station License applications and enables License Number, Call Sign, Station Class, Frequency, and 3-yr Expiry', () => {
    const profile = resolveIssuanceProfile({
      serviceCode: 'NTC_FLM_LICENSES',
      serviceName: 'LICENSES FOR GOVERNMENT AND PRIVATE RADIO STATIONS IN THE FIXED AND LAND MOBILE SERVICE',
      serviceCategory: 'Licenses',
      variantName: 'New',
    });

    expect(profile.canonicalDocumentType).toBe('License');
    expect(profile.allowedDocumentTypes).toEqual(['License']);
    expect(profile.showSecondaryNumber).toBe(true);
    expect(profile.secondaryNumberLabel).toBe('License Number');
    expect(profile.showCallSign).toBe(true);
    expect(profile.showStationClass).toBe(true);
    expect(profile.showFrequencyBand).toBe(true);
    expect(profile.showExpiryDate).toBe(true);
    expect(profile.defaultValidityYears).toBe(3);
  });

  it('locks Accreditation applications and hides Call Sign, Station Class, and Frequency', () => {
    const profile = resolveIssuanceProfile({
      serviceCode: 'NTC_1_15',
      serviceName: 'Supplier Accreditation',
      serviceCategory: 'Accreditations',
    });

    expect(profile.canonicalDocumentType).toBe('Accreditation');
    expect(profile.allowedDocumentTypes).toEqual(['Accreditation']);
    expect(profile.showSecondaryNumber).toBe(true);
    expect(profile.secondaryNumberLabel).toBe('Accreditation Number');
    expect(profile.showCallSign).toBe(false);
    expect(profile.showStationClass).toBe(false);
    expect(profile.showFrequencyBand).toBe(false);
  });

  it('locks Dealer / Mobile Phone Permits and hides radio technical inputs', () => {
    const profile = resolveIssuanceProfile({
      serviceCode: 'NTC_MP_PERMITS',
      serviceName: 'Mobile Phone Retailer Permit',
      serviceCategory: 'Permits',
      variantName: 'Retailer',
    });

    expect(profile.canonicalDocumentType).toBe('Permit');
    expect(profile.allowedDocumentTypes).toEqual(['Permit']);
    expect(profile.secondaryNumberLabel).toBe('Permit Number');
    expect(profile.showCallSign).toBe(false);
    expect(profile.showStationClass).toBe(false);
    expect(profile.showFrequencyBand).toBe(false);
  });

  it('locks Radio Permits to Purchase/Possess with Station Class & Frequency enabled', () => {
    const profile = resolveIssuanceProfile({
      serviceCode: 'NTC_FLM_PERMITS',
      serviceName: 'Permits to Government and Private Radio Stations',
      serviceCategory: 'Permits',
      variantName: 'Permit to Purchase',
    });

    expect(profile.canonicalDocumentType).toBe('Permit');
    expect(profile.secondaryNumberLabel).toBe('Permit Number');
    expect(profile.showStationClass).toBe(true);
    expect(profile.showFrequencyBand).toBe(true);
    expect(profile.showCallSign).toBe(false);
  });

  it('locks Radio Operator Certificates with Operator Class and no Frequency Band', () => {
    const profile = resolveIssuanceProfile({
      serviceCode: 'NTC_1_02',
      serviceName: 'Radio Operator Certificate (ROC)',
      serviceCategory: 'Certificates',
      variantName: 'GROC',
    });

    expect(profile.canonicalDocumentType).toBe('Certificate');
    expect(profile.secondaryNumberLabel).toBe('Certificate Number');
    expect(profile.showStationClass).toBe(true);
    expect(profile.stationClassLabel).toBe('Operator Class / Category');
    expect(profile.showCallSign).toBe(false);
    expect(profile.showFrequencyBand).toBe(false);
    expect(profile.showExpiryDate).toBe(true);
  });

  it('hides expiry date for Certificate of Exemption and Lifetime Amateur Licenses', () => {
    const exemption = resolveIssuanceProfile({
      serviceName: 'Certificate of Exemption',
      serviceCategory: 'Certificates',
    });
    expect(exemption.canonicalDocumentType).toBe('Certificate');
    expect(exemption.showExpiryDate).toBe(false);
    expect(exemption.showCallSign).toBe(false);

    const lifetime = resolveIssuanceProfile({
      serviceCode: 'NTC_AMA_LICENSES',
      serviceName: 'Amateur Radio Station License',
      serviceCategory: 'Licenses',
      variantName: 'Lifetime',
    });
    expect(lifetime.canonicalDocumentType).toBe('License');
    expect(lifetime.showExpiryDate).toBe(false);
    expect(lifetime.showCallSign).toBe(true);
  });
});
