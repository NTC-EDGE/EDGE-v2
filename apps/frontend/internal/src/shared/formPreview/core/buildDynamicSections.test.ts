// @ts-expect-error - bun test runtime module
import { describe, it, expect } from 'bun:test';
import { buildDynamicSections } from './buildDynamicSections';

describe('Internal buildDynamicSections — Combination & Evaluator NTC-Assigned Fields', () => {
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
            fieldId: 'f-ntc-assigned',
            label: 'NTC Assigned Frequency',
            validationRules: JSON.stringify({
              accessPolicy: { mode: 'evaluator_only' },
            }),
          },
        ],
      },
    ],
  };

  it('shows Modification client-filled fields and pending NTC-assigned fields on Internal Evaluator review', () => {
    const result = buildDynamicSections(
      sampleSchema,
      [
        { fieldId: 'f-license-no', fieldLabel: 'Existing License No.', value: 'LIC-2024-001' },
        { fieldId: 'f-mod-change', fieldLabel: 'Requested Modification Details', value: 'Relocate station' },
      ],
      {
        actorRole: 'evaluator',
        selectedVariantName: 'Renewal',
        secondaryVariantId: 'var-mod-1',
        secondaryVariantName: 'Modification',
        includeModification: true,
      }
    );

    const modSection = result.dynamicSectionsToRender.find((s) => s.id === 'sec-mod');
    expect(modSection).toBeDefined();
    expect(modSection?.fields).toEqual([
      { fieldId: 'f-mod-change', label: 'Requested Modification Details', value: 'Relocate station' },
      { fieldId: 'f-ntc-assigned', label: 'NTC Assigned Frequency', value: 'Pending Evaluator Input' },
    ]);
  });

  it('preserves fallback combination fields (Circumstances of Loss) for Internal reviewers', () => {
    const result = buildDynamicSections(
      sampleSchema,
      [
        { fieldId: 'f-license-no', fieldLabel: 'Existing License No.', value: 'LIC-2024-001' },
        { fieldId: 'fd000000-0000-0000-0000-000000000037', fieldLabel: 'Circumstances of Loss or Mutilation', value: 'Water damage' },
      ],
      {
        actorRole: 'evaluator',
        selectedVariantName: 'Renewal',
        includeDuplicate: true,
      }
    );

    const fallbackSec = result.dynamicSectionsToRender.find((s) => s.id === 'combined-application-particulars');
    expect(fallbackSec?.fields).toEqual([
      {
        fieldId: 'fd000000-0000-0000-0000-000000000037',
        label: 'Circumstances of Loss or Mutilation',
        value: 'Water damage',
      },
    ]);
  });
});
