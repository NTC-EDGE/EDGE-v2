// @ts-expect-error - bun test runtime module
import { mock, describe, it, expect } from 'bun:test';

mock.module('react-native', () => ({
  View: () => null,
  Text: () => null,
  Image: () => null,
  TouchableOpacity: () => null,
  Pressable: () => null,
  ScrollView: () => null,
  StyleSheet: { create: (s: unknown) => s },
  Platform: { OS: 'web', select: (obj: Record<string, unknown>) => obj.web || obj.default },
  useWindowDimensions: () => ({ width: 1200, height: 800 }),
}));

mock.module('@edge/ui', () => ({
  Icon: () => null,
  COLORS: { brand: { 700: '#1D4ED8' }, neutral: { 800: '#1E293B', 500: '#64748B', white: '#FFF' } },
  TYPOGRAPHY: { fonts: { primary: 'System' } },
}));

const { buildDynamicSections, evaluateConditionForPreview } = await import('./buildDynamicSections');
const { resolveRepeaterSummaryEntries } = await import('../components/JsonTableSummaryRow');
import type { PreviewRepeaterColumnDef } from './formPreviewTypes';

describe('Internal Form Review & Edit Visibility Parity', () => {
  it('shows applicable evaluator_only sections (including Official Use titles) on Internal while hiding non-applicable variant fields', () => {
    const schema = {
      sections: [
        {
          id: 'sec-new-only',
          title: 'New Application Details',
          visibilityCondition: JSON.stringify({ variants: ['var-new'] }),
          fields: [{ fieldId: 'f-new', label: 'New Equipment Model' }],
        },
        {
          id: 'sec-renewal-only',
          title: 'Renewal Details',
          visibilityCondition: JSON.stringify({ variants: ['var-renewal'] }),
          fields: [{ fieldId: 'f-ren', label: 'Existing License No.' }],
        },
        {
          id: 'sec-official',
          title: 'For NTC Official Use Only',
          metadataJson: JSON.stringify({ accessPolicy: { mode: 'evaluator_only' } }),
          fields: [{ fieldId: 'f-callsign', label: 'Assigned Call Sign' }],
        },
      ],
    };

    const values = [
      { fieldId: 'f-new', fieldLabel: 'New Equipment Model', value: 'Kenwood TS-590SG' },
      { fieldId: 'f-ren', fieldLabel: 'Existing License No.', value: 'STALE-OLD-LIC' },
      { fieldId: 'f-phantom', fieldLabel: 'Phantom Non-Form Field', value: 'Should Not Leak' },
    ];

    const res = buildDynamicSections(schema, values, {
      actorRole: 'evaluator',
      selectedVariantId: 'var-new',
      selectedVariantName: 'New',
    });

    expect(res.dynamicSectionsToRender.map((s) => s.title)).toEqual([
      'New Application Details',
      'For NTC Official Use Only',
    ]);
    expect(res.dynamicSectionsToRender[1]?.fields).toEqual([
      { fieldId: 'f-callsign', label: 'Assigned Call Sign', value: 'Pending Evaluator Input' },
    ]);
    expect(res.remainingFields).toEqual([]);
  });

  it('evaluates live fieldDependencies with JSON-array checkboxes and in/not_in operators for EditFormValuesModal', () => {
    const condIn = JSON.stringify({
      fieldDependencies: [{ fieldId: 'f-scope', operator: 'in', values: ['SMS', 'MMS'] }],
    });
    const condNotIn = JSON.stringify({
      fieldDependencies: [{ fieldId: 'f-scope', operator: 'not_in', values: ['SMS'] }],
    });

    const mapWithSms = { 'f-scope': JSON.stringify(['Voice', 'SMS']) };
    expect(evaluateConditionForPreview(condIn, { formValuesMap: mapWithSms })).toBe(true);
    expect(evaluateConditionForPreview(condNotIn, { formValuesMap: mapWithSms })).toBe(false);

    const mapWithoutSms = { 'f-scope': JSON.stringify(['Voice']) };
    expect(evaluateConditionForPreview(condIn, { formValuesMap: mapWithoutSms })).toBe(false);
    expect(evaluateConditionForPreview(condNotIn, { formValuesMap: mapWithoutSms })).toBe(true);
  });

  it('filters hidden per-row conditional repeater columns on Internal preview', () => {
    const columns: PreviewRepeaterColumnDef[] = [
      { key: 'stationClass', label: 'Class of Station' },
      {
        key: 'repeaterFreq',
        label: 'Repeater Frequency',
        condition: { columnKey: 'stationClass', operator: 'equals', value: 'Repeater' },
      },
    ];

    const hiddenRow = {
      stationClass: 'Fixed',
      repeaterFreq: '146.940 MHz (stale)',
      extraDebug: 'ignored',
    };

    expect(resolveRepeaterSummaryEntries(hiddenRow, columns)).toEqual([
      { key: 'stationClass', label: 'Class of Station', value: 'Fixed' },
    ]);
  });
});
