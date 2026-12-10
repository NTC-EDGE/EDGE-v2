import {
  buildDynamicSections,
  isFieldConditionVisibleForPreview,
  isSectionConditionVisibleForPreview,
  PreviewRawSection,
} from './buildDynamicSections';
import { BuildDynamicSectionsOptions } from './formPreviewTypes';

describe('Internal Evaluator Form Preview & Edit Filtering - Multi-Option Dropdown Branching', () => {
  const dropdownId = '11111111-1111-1111-1111-111111111111';
  const textInput1Id = '22222222-2222-2222-2222-222222222222';
  const sec1FieldId = '33333333-3333-3333-3333-333333333333';
  const sec2FieldId = '44444444-4444-4444-4444-444444444444';

  // Option 1 -> Form Section 1 & Text Input 1
  // Option 2 -> Form Section 2
  // Option 3 -> Form Section 1 & Form Section 2
  // Option 4 -> Text Input 1
  const sec1Cond = JSON.stringify({
    combinator: 'OR',
    fieldDependencies: [
      { fieldId: dropdownId, operator: 'equals', value: 'Option 1' },
      { fieldId: dropdownId, operator: 'equals', value: 'Option 3' },
    ],
  });
  const sec2Cond = JSON.stringify({
    combinator: 'OR',
    fieldDependencies: [
      { fieldId: dropdownId, operator: 'equals', value: 'Option 2' },
      { fieldId: dropdownId, operator: 'equals', value: 'Option 3' },
    ],
  });
  // Also test legacy saved condition without explicit combinator (same-field equals implicit OR)
  const input1CondLegacyNoCombinator = JSON.stringify({
    fieldDependencies: [
      { fieldId: dropdownId, operator: 'equals', value: 'Option 1' },
      { fieldId: dropdownId, operator: 'equals', value: 'Option 4' },
    ],
  });

  const sections: PreviewRawSection[] = [
    {
      id: 'main',
      key: 'main',
      title: 'Main Section',
      fields: [
        { fieldId: dropdownId, label: 'Parent Dropdown' },
        {
          fieldId: textInput1Id,
          label: 'Text Input 1',
          validationRules: JSON.stringify({ condition: JSON.parse(input1CondLegacyNoCombinator) }),
        },
      ],
    },
    {
      id: 'sec-1',
      key: 'sec-1',
      title: 'Form Section 1',
      metadataJson: JSON.stringify({ visibilityCondition: sec1Cond }),
      fields: [{ fieldId: sec1FieldId, label: 'Section 1 Field' }],
    },
    {
      id: 'sec-2',
      key: 'sec-2',
      title: 'Form Section 2',
      visibilityCondition: sec2Cond,
      fields: [{ fieldId: sec2FieldId, label: 'Section 2 Field' }],
    },
  ];

  const cases: Array<{ selected: string; sec1: boolean; sec2: boolean; input1: boolean }> = [
    { selected: '', sec1: false, sec2: false, input1: false },
    { selected: 'Option 1', sec1: true, sec2: false, input1: true },
    { selected: 'Option 2', sec1: false, sec2: true, input1: false },
    { selected: 'Option 3', sec1: true, sec2: true, input1: false },
    { selected: 'Option 4', sec1: false, sec2: false, input1: true },
  ];

  it('filters sections and fields identically in Evaluator review (buildDynamicSections) and EditFormValuesModal helpers', () => {
    for (const c of cases) {
      const formValuesMap: Record<string, string> = c.selected ? { [dropdownId]: c.selected } : {};
      const evalOptions: BuildDynamicSectionsOptions = { actorRole: 'evaluator', formValuesMap };

      // 1. Direct helpers used by EditFormValuesModal
      expect(isSectionConditionVisibleForPreview(sections[1], evalOptions)).toBe(c.sec1);
      expect(isSectionConditionVisibleForPreview(sections[2], evalOptions)).toBe(c.sec2);
      const inputField = sections[0]?.fields?.[1];
      expect(inputField).toBeDefined();
      if (inputField) {
        expect(isFieldConditionVisibleForPreview(inputField, evalOptions)).toBe(c.input1);
      }

      // 2. Evaluator review section builder
      const built = buildDynamicSections(
        { sections },
        [
          { fieldId: dropdownId, fieldLabel: 'Parent Dropdown', value: c.selected },
          { fieldId: textInput1Id, fieldLabel: 'Text Input 1', value: 'Val 1' },
          { fieldId: sec1FieldId, fieldLabel: 'Section 1 Field', value: 'Sec 1 Val' },
          { fieldId: sec2FieldId, fieldLabel: 'Section 2 Field', value: 'Sec 2 Val' },
        ],
        { actorRole: 'evaluator' }
      );
      const titles = built.dynamicSectionsToRender.map((s) => s.title);
      const fieldIds = built.dynamicSectionsToRender.flatMap((s) => s.fields.map((f) => f.fieldId));

      expect(titles.includes('Form Section 1')).toBe(c.sec1);
      expect(titles.includes('Form Section 2')).toBe(c.sec2);
      expect(fieldIds.includes(textInput1Id)).toBe(c.input1);
    }
  });
});
