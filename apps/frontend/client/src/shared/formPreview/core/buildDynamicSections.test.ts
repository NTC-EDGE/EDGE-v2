// @ts-expect-error - bun test runtime module
import { describe, it, expect } from 'bun:test';
import { buildDynamicSections, evaluateConditionForPreview } from './buildDynamicSections';

describe('Client buildDynamicSections — Combination & NTC-Assigned Fields', () => {
  const sampleSchema = {
    sections: [
      {
        id: 'sec-renewal',
        key: 'renewalDetails',
        title: 'Renewal Particulars',
        visibilityCondition: JSON.stringify({ variants: ['Renewal'] }),
        fields: [
          {
            fieldId: 'f-license-no',
            label: 'Existing License No.',
          },
          {
            fieldId: 'f-callsign-ntc',
            label: 'Assigned Call Sign',
            validationRules: JSON.stringify({
              accessPolicy: { mode: 'client_readonly' },
            }),
          },
          {
            fieldId: 'f-internal-eval',
            label: 'Internal Evaluator Notes',
            validationRules: JSON.stringify({
              accessPolicy: { mode: 'evaluator_only' },
            }),
          },
        ],
      },
      {
        id: 'sec-mod',
        key: 'modificationDetails',
        title: 'Modification Particulars',
        visibilityCondition: JSON.stringify({ variants: ['Modification'] }),
        fields: [
          {
            fieldId: 'f-mod-change',
            label: 'Requested Modification Details',
          },
          {
            fieldId: 'f-mod-ntc-freq',
            label: 'Assigned Frequency (MHz)',
            validationRules: JSON.stringify({
              accessPolicy: { mode: 'client_readonly' },
            }),
          },
        ],
      },
      {
        id: 'sec-new-only',
        key: 'newOnly',
        title: 'New Application Only',
        visibilityCondition: JSON.stringify({ variants: ['New'] }),
        fields: [
          {
            fieldId: 'f-new-exam',
            label: 'Initial Exam Rating',
          },
        ],
      },
    ],
  };

  it('unlocks Modification sections and fields on combined Renewal + Modification preview', () => {
    const result = buildDynamicSections(
      sampleSchema,
      [
        { fieldId: 'f-license-no', fieldLabel: 'Existing License No.', value: 'LIC-2024-001' },
        { fieldId: 'f-mod-change', fieldLabel: 'Requested Modification Details', value: 'Upgrade transceiver model' },
        { fieldId: 'f-new-exam', fieldLabel: 'Initial Exam Rating', value: '95%' },
      ],
      {
        actorRole: 'client',
        selectedVariantName: 'Renewal',
        selectedVariantId: 'var-ren-1',
        secondaryVariantId: 'var-mod-1',
        secondaryVariantName: 'Modification',
        includeModification: true,
      }
    );

    const titles = result.dynamicSectionsToRender.map((s) => s.title);
    expect(titles).toContain('Renewal Particulars');
    expect(titles).toContain('Modification Particulars');
    expect(titles).not.toContain('New Application Only');

    const renewalSection = result.dynamicSectionsToRender.find((s) => s.id === 'sec-renewal');
    const modSection = result.dynamicSectionsToRender.find((s) => s.id === 'sec-mod');

    expect(renewalSection?.fields).toEqual([
      { fieldId: 'f-license-no', label: 'Existing License No.', value: 'LIC-2024-001' },
      { fieldId: 'f-callsign-ntc', label: 'Assigned Call Sign', value: 'To be assigned by NTC' },
    ]);
    expect(modSection?.fields).toEqual([
      { fieldId: 'f-mod-change', label: 'Requested Modification Details', value: 'Upgrade transceiver model' },
      { fieldId: 'f-mod-ntc-freq', label: 'Assigned Frequency (MHz)', value: 'To be assigned by NTC' },
    ]);
  });

  it('shows actual NTC-assigned values once populated by Evaluator on client preview', () => {
    const result = buildDynamicSections(
      sampleSchema,
      [
        { fieldId: 'f-license-no', fieldLabel: 'Existing License No.', value: 'LIC-2024-001' },
        { fieldId: 'f-callsign-ntc', fieldLabel: 'Assigned Call Sign', value: 'DU7XYZ' },
      ],
      {
        actorRole: 'client',
        selectedVariantName: 'Renewal',
      }
    );

    const renewalSection = result.dynamicSectionsToRender.find((s) => s.id === 'sec-renewal');
    expect(renewalSection?.fields.find((f) => f.fieldId === 'f-callsign-ntc')?.value).toBe('DU7XYZ');
  });

  it('preserves fallback combination fields (Modification Due To & Circumstances of Loss) even when schema has no matching fields', () => {
    const result = buildDynamicSections(
      sampleSchema,
      [
        { fieldId: 'f-license-no', fieldLabel: 'Existing License No.', value: 'LIC-2024-001' },
        { fieldId: 'fd000000-0000-0000-0000-000000000204', fieldLabel: 'Modification Due To', value: 'Change of address' },
        { fieldId: 'fd000000-0000-0000-0000-000000000037', fieldLabel: 'Circumstances of Loss or Mutilation', value: 'Lost during typhoon' },
      ],
      {
        actorRole: 'client',
        selectedVariantName: 'Renewal',
        includeModification: true,
        includeDuplicate: true,
      }
    );

    const fallbackSec = result.dynamicSectionsToRender.find((s) => s.id === 'combined-application-particulars');
    expect(fallbackSec).toBeDefined();
    expect(fallbackSec?.fields.length).toBe(2);
    expect(fallbackSec?.fields[0]?.value).toBe('Change of address');
    expect(fallbackSec?.fields[1]?.value).toBe('Lost during typhoon');
  });

  it('keeps excludedVariants hidden only when every active variant context is excluded', () => {
    const cond = JSON.stringify({ excludedVariants: ['Renewal'] });
    expect(
      evaluateConditionForPreview(cond, {
        selectedVariantName: 'Renewal',
      })
    ).toBe(false);
    expect(
      evaluateConditionForPreview(cond, {
        selectedVariantName: 'Renewal',
        includeModification: true,
      })
    ).toBe(true);
  });
});
