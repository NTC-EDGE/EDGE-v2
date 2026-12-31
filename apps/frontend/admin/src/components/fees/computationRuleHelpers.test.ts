// @ts-expect-error - bun test runtime module
import { describe, it, expect } from 'bun:test';
import {
  formatPredicateBadge,
  parseConditionsJson,
  parseFeeRatesJson,
  serializeConditionsJson,
  serializeFeeRatesJson,
} from './computationRuleHelpers';

describe('Conditional Computation Rule Helpers', () => {
  it('parses and serializes multi-predicate AND/OR condition JSON accurately', () => {
    const raw = JSON.stringify({
      combinator: 'AND',
      predicates: [
        { source: 'signal', key: 'stationClass', operator: 'in', values: ['FB', 'FX/FB'] },
        { source: 'signal', key: 'powerWatts', operator: 'between', min: 25.01, max: 100 },
        { source: 'field', fieldId: 'fd000000-0000-0000-0000-000000000345', key: 'Mod Scope', operator: 'equals', value: 'Administrative' },
      ],
    });

    const parsed = parseConditionsJson(raw);
    expect(parsed.combinator).toBe('AND');
    expect(parsed.predicates.length).toBe(3);
    expect(parsed.predicates[0]?.values).toEqual(['FB', 'FX/FB']);
    expect(parsed.predicates[1]?.min).toBe(25.01);
    expect(parsed.predicates[1]?.max).toBe(100);
    expect(parsed.predicates[2]?.source).toBe('field');

    const roundTrip = parseConditionsJson(serializeConditionsJson(parsed));
    expect(roundTrip.predicates.length).toBe(3);
    expect(roundTrip.predicates[0]?.values).toEqual(['FB', 'FX/FB']);
  });

  it('parses and serializes fee rate maps cleanly while dropping invalid entries', () => {
    const rows = parseFeeRatesJson('{"CPF":240,"LF":720,"IF":240,"DST":30}');
    expect(rows.length).toBe(4);
    const json = serializeFeeRatesJson([
      ...rows,
      { code: '', amount: '100' },
      { code: 'BAD', amount: '-5' },
    ]);
    expect(json).toBe('{"CPF":240,"LF":720,"IF":240,"DST":30}');
  });

  it('formats human-readable predicate badges for signals and connected form fields', () => {
    const labelMap = new Map<string, string>([['field-1', 'Modification Type / Scope']]);
    expect(
      formatPredicateBadge({ source: 'signal', key: 'stationClass', operator: 'equals', value: 'ML' })
    ).toBe('Station Class = ML');
    expect(
      formatPredicateBadge({ source: 'signal', key: 'powerWatts', operator: 'between', min: 25, max: 100 })
    ).toBe('Power Output (Watts) 25–100');
    expect(
      formatPredicateBadge(
        { source: 'field', fieldId: 'field-1', operator: 'equals', value: 'Administrative' },
        labelMap
      )
    ).toBe('Modification Type / Scope = Administrative');
    expect(
      formatPredicateBadge(
        { source: 'field', fieldId: 'field-1', columnKey: 'stationClass', operator: 'equals', value: 'ML' },
        new Map<string, string>([['field-1', 'Particulars']])
      )
    ).toBe('Particulars → stationClass = ML');
  });

  it('round-trips repeater columnKey predicates cleanly', () => {
    const raw = JSON.stringify({
      combinator: 'AND',
      predicates: [
        { source: 'field', fieldId: 'rep-1', columnKey: 'stationClass', key: 'Particulars', operator: 'equals', value: 'RT' },
      ],
    });
    const parsed = parseConditionsJson(raw);
    expect(parsed.predicates[0]?.columnKey).toBe('stationClass');
    const serialized = serializeConditionsJson(parsed);
    expect(serialized).toContain('"columnKey":"stationClass"');
  });
});

import {
  evaluateBranchCondition,
  pruneSimulatorValuesByVisibility,
} from '../form-builder/shared/clientFormRuntimeUtils';
import type { FormDto } from '@edge/api';

describe('Client-Parity Simulator Branching & Visibility', () => {
  it('shows active branch fields and prunes hidden branch values identically to Client', () => {
    const schema: FormDto = {
      formId: 'form-1',
      serviceId: 'svc-1',
      version: '1.0',
      sections: [
        {
          key: 'sec-main',
          title: 'Main',
          required: true,
          orderIndex: 1,
          fields: [
            { fieldId: 'parent-1', label: 'Type', type: 'select', isRequired: true, orderIndex: 1 },
            {
              fieldId: 'child-opt1',
              label: 'Option 1 Input',
              type: 'text',
              isRequired: false,
              orderIndex: 2,
              visibilityCondition: JSON.stringify({
                fieldDependencies: [{ fieldId: 'parent-1', operator: 'equals', value: 'Option 1' }],
              }),
            },
          ],
        },
        {
          key: 'sec-opt2',
          title: 'Section 2',
          required: false,
          orderIndex: 2,
          visibilityCondition: JSON.stringify({
            fieldDependencies: [{ fieldId: 'parent-1', operator: 'equals', value: 'Option 2' }],
          }),
          fields: [
            { fieldId: 'child-opt2', label: 'Option 2 Input', type: 'text', isRequired: false, orderIndex: 1 },
          ],
        },
      ],
    };

    const prunedOpt1 = pruneSimulatorValuesByVisibility(
      schema,
      { 'parent-1': 'Option 1', 'child-opt1': 'KeepMe', 'child-opt2': 'IgnoreMe' },
      'individual'
    );
    expect(prunedOpt1.visibleValues['child-opt1']).toBe('KeepMe');
    expect(prunedOpt1.visibleValues['child-opt2']).toBeUndefined();
    expect(prunedOpt1.hiddenLabels).toEqual(['Option 2 Input']);

    const condOk = evaluateBranchCondition(
      JSON.stringify({
        fieldDependencies: [
          { fieldId: 'parent-1', operator: 'equals', value: 'Option 1' },
          { fieldId: 'parent-1', operator: 'equals', value: 'Option 3' },
        ],
      }),
      { 'parent-1': 'Option 3' },
      'individual',
      new Map()
    );
    expect(condOk).toBe(true);
  });
});
