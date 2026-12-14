import {
  formatCompositeAddress,
  sanitizeAddressSegment,
  extractSerialNumbers,
  normalizeRepeaterRowEntries,
  resolvePreviewVariant,
  resolvePreviewApplicationType,
  resolvePreviewElements,
} from './formPreviewHelpers';

describe('Address formatting helpers', () => {
  describe('sanitizeAddressSegment', () => {
    it('returns null for null, undefined, empty, or whitespace', () => {
      expect(sanitizeAddressSegment(null)).toBeNull();
      expect(sanitizeAddressSegment(undefined)).toBeNull();
      expect(sanitizeAddressSegment('')).toBeNull();
      expect(sanitizeAddressSegment('   ')).toBeNull();
    });

    it('returns null for placeholder strings like N/A, NA, -, [], {}', () => {
      expect(sanitizeAddressSegment('N/A')).toBeNull();
      expect(sanitizeAddressSegment('n/a')).toBeNull();
      expect(sanitizeAddressSegment('NA')).toBeNull();
      expect(sanitizeAddressSegment('-')).toBeNull();
      expect(sanitizeAddressSegment('[]')).toBeNull();
      expect(sanitizeAddressSegment('{}')).toBeNull();
    });

    it('returns trimmed valid strings', () => {
      expect(sanitizeAddressSegment('  123 Main Street  ')).toBe('123 Main Street');
      expect(sanitizeAddressSegment('Barangay San Antonio')).toBe('Barangay San Antonio');
    });
  });

  describe('formatCompositeAddress', () => {
    it('returns null for empty or all-null input', () => {
      expect(formatCompositeAddress()).toBeNull();
      expect(formatCompositeAddress(null)).toBeNull();
      expect(formatCompositeAddress({})).toBeNull();
      expect(
        formatCompositeAddress({
          street: 'N/A',
          barangay: '-',
          city: '',
          province: 'NA',
          region: '[]',
          zipCode: '{}',
        })
      ).toBeNull();
    });

    it('formats a full Philippine composite address correctly', () => {
      const result = formatCompositeAddress({
        street: '123 Rizal Ave',
        barangay: 'San Antonio',
        city: 'Pasig City',
        province: 'Metro Manila',
        region: 'NCR',
        zipCode: '1600',
      });
      expect(result).toBe('123 Rizal Ave, Brgy. San Antonio, Pasig City, Metro Manila, (NCR), ZIP 1600');
    });

    it('gracefully handles missing optional barangay without extra commas', () => {
      const result = formatCompositeAddress({
        streetAddress: 'Unit 402, Sunset Bldg',
        cityMunicipality: 'Cebu City',
        province: 'Cebu',
        region: 'Region VII',
        zipCode: '6000',
      });
      expect(result).toBe('Unit 402, Sunset Bldg, Cebu City, Cebu, (Region VII), ZIP 6000');
      expect(result).not.toContain(', ,');
    });

    it('gracefully handles missing optional region without layout shifts or extra commas', () => {
      const result = formatCompositeAddress({
        street: '456 Acacia Lane',
        barangay: 'Poblacion',
        city: 'Davao City',
        province: 'Davao del Sur',
        zipCode: '8000',
      });
      expect(result).toBe('456 Acacia Lane, Brgy. Poblacion, Davao City, Davao del Sur, ZIP 8000');
      expect(result).not.toContain(', ,');
    });

    it('gracefully handles missing both barangay and region', () => {
      const result = formatCompositeAddress({
        streetAddress: '789 Quezon Blvd',
        cityMunicipality: 'Iloilo City',
        province: 'Iloilo',
        zipCode: '5000',
      });
      expect(result).toBe('789 Quezon Blvd, Iloilo City, Iloilo, ZIP 5000');
      expect(result).not.toContain(', ,');
    });

    it('gracefully handles missing zipCode', () => {
      const result = formatCompositeAddress({
        street: 'Block 5 Lot 12',
        barangay: 'Brgy. Central',
        city: 'Quezon City',
        province: 'Metro Manila',
        region: 'NCR',
      });
      expect(result).toBe('Block 5 Lot 12, Brgy. Central, Quezon City, Metro Manila, (NCR)');
      expect(result).not.toMatch(/,\s*$/);
    });

    it('does not duplicate "Brgy." if barangay name already starts with Brgy or Barangay', () => {
      const resultWithBrgy = formatCompositeAddress({
        barangay: 'Brgy. San Roque',
        city: 'Marikina',
      });
      expect(resultWithBrgy).toBe('Brgy. San Roque, Marikina');

      const resultWithBarangay = formatCompositeAddress({
        barangay: 'Barangay 1',
        city: 'Caloocan',
      });
      expect(resultWithBarangay).toBe('Barangay 1, Caloocan');
    });

    it('uses street when provided and does not concatenate conflicting address fallback', () => {
      const result = formatCompositeAddress({
        street: '123 Mabini Street',
        address: '456 Agham Road, Quezon City',
        city: 'Manila',
      });
      expect(result).toBe('123 Mabini Street, Manila');
    });

    it('falls back to address when street is not provided', () => {
      const result = formatCompositeAddress({
        address: '123 Mabini Street, Malate',
        city: 'Manila',
      });
      expect(result).toBe('123 Mabini Street, Malate, Manila');
    });

    it('avoids duplicating province if province is identical to city name', () => {
      const result = formatCompositeAddress({
        street: '10 Main Road',
        city: 'Iloilo',
        province: 'Iloilo',
      });
      expect(result).toBe('10 Main Road, Iloilo');
    });

    it('strips duplicate barangay, city, province, region, and zip when address or street already contains the full composite address', () => {
      const result = formatCompositeAddress({
        street: 'Zone 2',
        address: 'Zone 2, Santo Niño, Manolo Fortich, Bukidnon, Region X (Northern Mindanao), 8703',
        barangay: 'Santo Niño',
        city: 'Manolo Fortich',
        province: 'Bukidnon',
        region: 'Region X (Northern Mindanao)',
        zipCode: '8703',
      });
      expect(result).toBe(
        'Zone 2, Brgy. Santo Niño, Manolo Fortich, Bukidnon, (Region X (Northern Mindanao)), ZIP 8703'
      );
    });
  });
});

describe('extractSerialNumbers helper', () => {
  it('returns null for null, undefined, or empty values', () => {
    expect(extractSerialNumbers(null)).toBeNull();
    expect(extractSerialNumbers(undefined)).toBeNull();
    expect(extractSerialNumbers('')).toBeNull();
    expect(extractSerialNumbers('-')).toBeNull();
    expect(extractSerialNumbers('N/A')).toBeNull();
  });

  it('extracts and deduplicates serials from JSON string of objects', () => {
    const json = JSON.stringify([
      { id: 'serial-1', serialNumber: 'SN-001' },
      { id: 'serial-2', serialNumber: 'SN-002' },
      { id: 'serial-3', serialNumber: 'SN-001' }, // duplicate
    ]);
    expect(extractSerialNumbers(json)).toEqual(['SN-001', 'SN-002']);
  });

  it('extracts and deduplicates serials from comma-separated string', () => {
    expect(extractSerialNumbers('SN-A1, SN-B2, SN-A1')).toEqual(['SN-A1', 'SN-B2']);
  });

  it('filters out internal keys (id, _id, key)', () => {
    const raw = [{ id: 'serial-12345', value: 'SN-999' }];
    expect(extractSerialNumbers(raw)).toEqual(['SN-999']);
  });
});

describe('normalizeRepeaterRowEntries helper', () => {
  it('deduplicates deviceType and typeOfEquipmentDevice into a single entry', () => {
    const row = {
      _id: '1234',
      deviceType: 'Wireless Data Network (WDN) - Indoor',
      typeOfEquipmentDevice: 'Wireless Data Network (WDN) - Indoor',
    };
    const entries = normalizeRepeaterRowEntries(row);
    expect(entries).toEqual([
      ['deviceType', 'Wireless Data Network (WDN) - Indoor'],
    ]);
  });

  it('deduplicates makeTypeModel, nameTypeModel, and fallback make/typeModel', () => {
    const row = {
      _id: '1234',
      makeTypeModel: 'Cisco Catalyst 9120AX',
      nameTypeModel: 'Cisco Catalyst 9120AX',
      make: 'Cisco Catalyst 9120AX',
      typeModel: 'Cisco Catalyst 9120AX',
    };
    const entries = normalizeRepeaterRowEntries(row);
    expect(entries).toEqual([
      ['makeTypeModel', 'Cisco Catalyst 9120AX'],
    ]);
  });

  it('consolidates multiple serial alias keys into a single equipmentSerials entry with unique serials', () => {
    const row = {
      _id: '1234',
      deviceType: 'Wireless Data Network (WDN) - Indoor',
      typeOfEquipmentDevice: 'Wireless Data Network (WDN) - Indoor',
      makeTypeModel: 'Cisco Catalyst 9120AX',
      nameTypeModel: 'Cisco Catalyst 9120AX',
      equipmentSerials: JSON.stringify([
        { id: 'serial-1', serialNumber: 'SN-001' },
        { id: 'serial-2', serialNumber: 'SN-002' },
      ]),
      serialNumbers: JSON.stringify([
        { id: 'serial-1', serialNumber: 'SN-001' },
        { id: 'serial-2', serialNumber: 'SN-002' },
      ]),
      serialNumber: 'SN-001, SN-002',
    };

    const entries = normalizeRepeaterRowEntries(row);
    expect(entries).toHaveLength(3);
    expect(entries[0]).toEqual(['deviceType', 'Wireless Data Network (WDN) - Indoor']);
    expect(entries[1]).toEqual(['makeTypeModel', 'Cisco Catalyst 9120AX']);
    expect(entries[2]).toEqual(['equipmentSerials', ['SN-001', 'SN-002']]);
  });

  it('preserves single serialNumber when it is the only serial key (e.g. TVRO)', () => {
    const row = {
      type: 'Receivers',
      makeTypeModel: 'Harmonic ProView 7100',
      serialNumber: 'SN-8920194',
      frequencyRange: '3.7 - 4.2 GHz',
    };

    const entries = normalizeRepeaterRowEntries(row);
    expect(entries).toEqual([
      ['makeTypeModel', 'Harmonic ProView 7100'],
      ['serialNumber', ['SN-8920194']],
      ['type', 'Receivers'],
      ['frequencyRange', '3.7 - 4.2 GHz'],
    ]);
  });
});

describe('resolvePreviewElements', () => {
  it('returns elements string when provided directly', () => {
    expect(resolvePreviewElements({ elements: 'Class C — Elements 2, 3 & 4' })).toBe(
      'Class C — Elements 2, 3 & 4'
    );
  });

  it('preserves elements even when description includes amateur keyword', () => {
    expect(
      resolvePreviewElements({
        element: 'Class C Amateur Radio Operator',
        variantName: 'Amateur (Firsttaker)',
      })
    ).toBe('Class C Amateur Radio Operator');
  });

  it('rejects exact variant name when masquerading as element', () => {
    expect(
      resolvePreviewElements({
        element: 'Amateur (Firsttaker)',
        variantName: 'Amateur (Firsttaker)',
      })
    ).toBeNull();

    expect(
      resolvePreviewElements({
        element: 'Amateur',
        variantName: 'Amateur',
      })
    ).toBeNull();
  });

  it('rejects filing mode / examinee type strings like new, renewal, upgrading', () => {
    expect(resolvePreviewElements({ element: 'New' })).toBeNull();
    expect(resolvePreviewElements({ element: 'Renewal' })).toBeNull();
    expect(resolvePreviewElements({ element: 'Modification' })).toBeNull();
  });

  it('rejects raw UUID string values', () => {
    expect(
      resolvePreviewElements({
        element: 'fd000000-0000-0000-0000-000000000009',
      })
    ).toBeNull();
  });

  it('resolves element from formFieldValues for station class or element fields', () => {
    expect(
      resolvePreviewElements({
        formFieldValues: [
          {
            fieldId: 'fd000000-0000-0000-0000-000000000009',
            fieldLabel: 'Selected Exam Elements',
            value: 'Class C — Elements 2, 3 & 4',
          },
        ],
      })
    ).toBe('Class C — Elements 2, 3 & 4');

    expect(
      resolvePreviewElements({
        formFieldValues: [
          {
            fieldId: 'fd000000-0000-0000-0000-000000000101',
            fieldLabel: 'Service Variant & Station Class*',
            value: 'Elements 1, 2, 3 & 4',
          },
        ],
      })
    ).toBe('Elements 1, 2, 3 & 4');
  });

  it('unwraps raw Form Builder JSON element objects, arrays, and repeater rows into clean labels', () => {
    expect(
      resolvePreviewElements({
        element: '{"id":"opt-1","code":"Element 1","description":"Radio Laws and Regulations"}',
      })
    ).toBe('Element 1 — Radio Laws and Regulations');

    expect(
      resolvePreviewElements({
        element: '[{"label":"Element 2","value":"el-2"},{"label":"Element 3","value":"el-3"}]',
      })
    ).toBe('Element 2, Element 3');

    expect(
      resolvePreviewElements({
        formFieldValues: [
          {
            fieldId: 'field-station-repeater',
            fieldLabel: 'Station Class & Equipment',
            value: '[{"_id":"row-1","classOfStation":"FX - Fixed Station","makeTypeModel":"Motorola GP328"}]',
          },
        ],
      })
    ).toBe('FX - Fixed Station');

    expect(
      resolvePreviewElements({
        formFieldValues: [
          {
            fieldId: 'field-equipment-only',
            fieldLabel: 'Station Class & Equipment',
            value: '[{"_id":"row-1","makeTypeModel":"Motorola GP328","serialNumber":"SN-100"}]',
          },
        ],
      })
    ).toBeNull();
  });
});

describe('resolvePreviewVariant and resolvePreviewApplicationType', () => {
  it('resolves variant from candidate props or formFieldValues', () => {
    expect(
      resolvePreviewVariant({
        serviceVariantName: 'Commercial Radio Operator Certificate',
      })
    ).toBe('Commercial Radio Operator Certificate');

    expect(
      resolvePreviewVariant({
        formFieldValues: [
          {
            fieldId: 'fd000000-0000-0000-0000-000000000014',
            fieldLabel: 'Type of Certificate',
            value: 'Restricted Radiotelephone Operator Certificate',
          },
        ],
      })
    ).toBe('Restricted Radiotelephone Operator Certificate');
  });

  it('resolves and formats applicationType from props or formFieldValues', () => {
    expect(resolvePreviewApplicationType({ applicationType: 'FirstTaker' })).toBe('First Taker');
    expect(resolvePreviewApplicationType({ applicationType: 'Renewal' })).toBe('Renewal');
    expect(resolvePreviewApplicationType({ applicationType: 'NA' })).toBeNull();
    expect(
      resolvePreviewApplicationType({
        formFieldValues: [
          {
            fieldId: 'fd000000-0000-0000-0000-000000000008',
            fieldLabel: 'Examinee Type',
            value: 'Retaker',
          },
        ],
      })
    ).toBe('Retaker');
  });
});


