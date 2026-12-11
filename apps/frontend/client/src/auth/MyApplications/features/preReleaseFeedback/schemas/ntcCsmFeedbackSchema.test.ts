import {
  buildNtcCsmFeedbackPayload,
  createDefaultNtcCsmFormValues,
  ntcCsmFeedbackSchema,
  NtcCsmFeedbackFormValues,
} from './ntcCsmFeedbackSchema';

describe('ntcCsmFeedbackSchema (Official NTC / ARTA CSM)', () => {
  it('validates default ARTA CSM values and builds a linked PreRelease payload', () => {
    const defaults = createDefaultNtcCsmFormValues({
      clientType: 'Citizen',
      regionOfResidence: 'NCR',
    });
    const parsed = ntcCsmFeedbackSchema.safeParse(defaults);
    expect(parsed.success).toBe(true);

    if (parsed.success) {
      const payload = buildNtcCsmFeedbackPayload(parsed.data, {
        applicationId: '11111111-1111-1111-1111-111111111111',
        tenantId: '22222222-2222-2222-2222-222222222222',
        referenceNumber: 'NTC-2026-0001',
        serviceName: 'Amateur Radio Operator Certificate',
        senderName: 'Juan Dela Cruz',
        senderEmail: 'juan@example.com',
        channel: 'Online',
      });

      expect(payload.feedbackContext).toBe('PreRelease');
      expect(payload.applicationId).toBe('11111111-1111-1111-1111-111111111111');
      expect(payload.rating).toBe(5);
      expect(typeof payload.surveyRatingsJson).toBe('string');
    }
  });

  it('requires CC2=5 (N/A) and CC3=4 (N/A) when CC1=4 (not aware of Citizen Charter)', () => {
    const invalid = {
      ...createDefaultNtcCsmFormValues(),
      cc1: 4,
      cc2: 1,
      cc3: 1,
    };
    const invalidResult = ntcCsmFeedbackSchema.safeParse(invalid);
    expect(invalidResult.success).toBe(false);

    const valid = {
      ...createDefaultNtcCsmFormValues(),
      cc1: 4,
      cc2: 5,
      cc3: 4,
    };
    const validResult = ntcCsmFeedbackSchema.safeParse(valid);
    expect(validResult.success).toBe(true);
  });

  it('allows N/A for SQD1-SQD8 while requiring numeric 1-5 for SQD0', () => {
    const validWithNa = {
      ...createDefaultNtcCsmFormValues(),
      sqd0: 4,
      sqd5: 'NA',
    };
    expect(ntcCsmFeedbackSchema.safeParse(validWithNa).success).toBe(true);

    const invalidSqd0 = {
      ...createDefaultNtcCsmFormValues(),
      sqd0: 'NA',
    };
    expect(ntcCsmFeedbackSchema.safeParse(invalidSqd0).success).toBe(false);
  });

  it('omits sender identity when submitting anonymously while keeping applicationId', () => {
    const anonValues: NtcCsmFeedbackFormValues = {
      ...createDefaultNtcCsmFormValues(),
      isAnonymous: true,
      sqd0: 4,
    };
    const payload = buildNtcCsmFeedbackPayload(anonValues, {
      applicationId: '11111111-1111-1111-1111-111111111111',
      senderName: 'Maria Santos',
      senderEmail: 'maria@example.com',
      channel: 'Online',
    });

    expect(payload.isAnonymous).toBe(true);
    expect(payload.senderName).toBe('');
    expect(payload.senderEmail).toBe('');
    expect(payload.applicationId).toBe('11111111-1111-1111-1111-111111111111');
  });
});
