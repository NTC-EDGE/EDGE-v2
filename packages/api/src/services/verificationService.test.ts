import { describe, expect, test } from 'bun:test';
import {
  buildDocumentVerificationUrl,
  extractVerificationCodeFromPayload,
} from './verificationService';

describe('verificationService URL & payload helpers', () => {
  test('buildDocumentVerificationUrl produces clickable /verify?code= URL when base URL is provided', () => {
    expect(
      buildDocumentVerificationUrl('NTC-VERIFY-AABBCC112233', 'https://edge.ntc.gov.ph/')
    ).toBe('https://edge.ntc.gov.ph/verify?code=NTC-VERIFY-AABBCC112233');

    expect(buildDocumentVerificationUrl('NTC-OR-0001234', '')).toBe('NTC-OR-0001234');
  });

  test('extractVerificationCodeFromPayload extracts code from raw, query URL, and path URL', () => {
    expect(extractVerificationCodeFromPayload('NTC-VERIFY-AABBCC112233')).toBe(
      'NTC-VERIFY-AABBCC112233'
    );
    expect(
      extractVerificationCodeFromPayload(
        'https://edge.ntc.gov.ph/verify?code=NTC-VERIFY-AABBCC112233'
      )
    ).toBe('NTC-VERIFY-AABBCC112233');
    expect(
      extractVerificationCodeFromPayload(
        'https://edge.ntc.gov.ph/verify/NTC-VERIFY-AABBCC112233'
      )
    ).toBe('NTC-VERIFY-AABBCC112233');
  });
});
