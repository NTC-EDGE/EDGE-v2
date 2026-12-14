import { describe, expect, it } from 'bun:test';
import {
  extractHumanReadableOptionOrObject,
  formatDisplayScalar,
  formatElementsDisplayValue,
  isInternalFormMetadataKey,
  isStrictPreviewFileObject,
  parseFormDisplayOptions,
  parseSectionInstancesSafe,
  resolveOptionLabel,
  unwrapJsonValue,
} from './formDisplayValue';

describe('formDisplayValue utilities', () => {
  it('unwraps single and double-encoded JSON strings safely', () => {
    expect(unwrapJsonValue('["Element II","Element III"]')).toEqual(['Element II', 'Element III']);
    expect(unwrapJsonValue('"{\\"label\\":\\"Class A\\",\\"value\\":\\"class_a\\"}"')).toEqual({
      label: 'Class A',
      value: 'class_a',
    });
    expect(unwrapJsonValue('plain text')).toBe('plain text');
  });

  it('strictly distinguishes real file objects from lookup/location objects with a name property', () => {
    expect(isStrictPreviewFileObject({ name: 'NCR', id: 'loc-1', code: '130000000' })).toBe(false);
    expect(isStrictPreviewFileObject({ name: 'Juan Dela Cruz', licenseNo: '12345' })).toBe(false);
    expect(isStrictPreviewFileObject({ name: 'permit.pdf', uri: 'https://cdn/permit.pdf' })).toBe(true);
    expect(isStrictPreviewFileObject({ name: 'certificate.png' })).toBe(true);
    expect(isStrictPreviewFileObject({ fileName: 'scan', storedFileId: 'abc-123' })).toBe(true);
  });

  it('extracts human-readable text from Form Builder option and element objects while keeping multi-column repeater rows intact', () => {
    expect(
      extractHumanReadableOptionOrObject({
        id: 'opt-1',
        label: 'Class A — Elements II, III & IV',
        value: 'class_a',
      })
    ).toBe('Class A — Elements II, III & IV');

    expect(
      extractHumanReadableOptionOrObject({
        id: 'el-2',
        code: 'EL2',
        description: 'Radio Laws & Regulations',
      })
    ).toBe('EL2 — Radio Laws & Regulations');

    expect(
      extractHumanReadableOptionOrObject({
        __sectionInstances: ['Element II', 'Element III'],
      })
    ).toBe('Element II, Element III');

    // Genuine multi-column equipment repeater row returns null so card/table layout renders all columns
    expect(
      extractHumanReadableOptionOrObject({
        _id: 'row-1',
        makeTypeModel: 'Icom IC-V86',
        frequency: '145.000 MHz',
        serialNumber: 'SN-12345',
      })
    ).toBeNull();
  });

  it('formats Elements from JSON objects, arrays, repeater rows, and rejects raw GUIDs or variant names', () => {
    expect(
      formatElementsDisplayValue('[{"id":"e1","code":"EL2","description":"Radio Laws"},{"id":"e2","code":"EL3","description":"Electronics"}]')
    ).toBe('EL2 — Radio Laws, EL3 — Electronics');

    expect(formatElementsDisplayValue('["Element II","Element III"]')).toBe(
      'Element II, Element III'
    );

    // Repeater row accidentally matched by "Station Class & Equipment" label -> extracts ONLY stationClass!
    expect(
      formatElementsDisplayValue(
        '[{"_id":"r1","classOfStation":"FX - Fixed Station","makeTypeModel":"Icom IC-F1000","frequency":"150.25 MHz"}]'
      )
    ).toBe('FX - Fixed Station');

    // Repeater row without any stationClass/element column -> returns null (never dumps JSON!)
    expect(
      formatElementsDisplayValue('[{"_id":"r1","makeTypeModel":"Icom","serialNumber":"SN-1"}]')
    ).toBeNull();

    // Rejects GUIDs, examinee types, and strict variant names
    expect(formatElementsDisplayValue('550e8400-e29b-41d4-a716-446655440000')).toBeNull();
    expect(formatElementsDisplayValue('New')).toBeNull();
    expect(formatElementsDisplayValue('Amateur', { variantName: 'Amateur' })).toBeNull();
  });

  it('resolves Form Builder option codes to human-readable labels for single and multi-select values', () => {
    const options = parseFormDisplayOptions(
      [
        { id: 'opt-1', label: 'First Taker', value: 'first_taker' },
        { id: 'opt-2', label: 'Element II — Radio Laws', value: 'el_2' },
        { id: 'opt-3', label: 'Element III — Fundamentals', value: 'el_3' },
      ],
      null
    );

    expect(resolveOptionLabel('first_taker', options)).toBe('First Taker');
    expect(resolveOptionLabel('el_2, el_3', options)).toBe(
      'Element II — Radio Laws, Element III — Fundamentals'
    );
    expect(resolveOptionLabel('["el_2","el_3"]', options)).toBe(
      'Element II — Radio Laws, Element III — Fundamentals'
    );
  });

  it('never produces [object Object] for nested objects or section instances', () => {
    const instances = parseSectionInstancesSafe({
      __sectionInstances: ['Plain', { makeTypeModel: 'Icom', frequency: '144 MHz' }],
    });
    expect(instances).toEqual(['Plain', '{"makeTypeModel":"Icom","frequency":"144 MHz"}']);

    expect(formatDisplayScalar({ label: 'Fixed Station', value: 'fx' })).toBe('Fixed Station');
    expect(formatDisplayScalar([1, 2, 3])).toBe('1, 2, 3');
    expect(formatDisplayScalar('[{"_id":"only-id"}]')).toBe('');
    expect(formatDisplayScalar('[object Object]')).toBe('');
  });

  it('identifies internal Form Builder metadata keys', () => {
    expect(isInternalFormMetadataKey('_id')).toBe(true);
    expect(isInternalFormMetadataKey('__sectionInstances')).toBe(true);
    expect(isInternalFormMetadataKey('fieldId')).toBe(true);
    expect(isInternalFormMetadataKey('storedFileId')).toBe(true);
    expect(isInternalFormMetadataKey('makeTypeModel')).toBe(false);
  });
});
