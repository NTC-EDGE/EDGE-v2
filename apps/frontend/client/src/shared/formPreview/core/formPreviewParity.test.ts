// @ts-expect-error - bun test runtime module
import { mock, describe, it, expect } from 'bun:test';

mock.module('react-native', () => ({
  View: () => null,
  Text: () => null,
  Image: () => null,
  ActivityIndicator: () => null,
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

mock.module('@edge/api', () => ({
  extractOrNumbers: () => [],
  formatOrDisplay: (v: string) => v,
}));

const { buildDynamicSections } = await import('./buildDynamicSections');
const { resolveRepeaterSummaryEntries } = await import('../components/JsonTableSummaryRow');
const { serializeCertificateApplicant } = await import(
  '../../../auth/Services/certificates/helpers/payloadSerializer'
);
const { initialGeneralApplicant } = await import(
  '../../../auth/Services/shared/types/generalApplicantTypes'
);
const { getEffectiveLineItems, getEffectiveTotalAmount } = await import(
  '../../../auth/MyApplications/utils/clientSoaReportGenerator'
);
import type { PreviewRepeaterColumnDef } from './formPreviewTypes';
import type { SingleApplication } from '../../../auth/MyApplications/data/applicationsData';

describe('Client Form & Review Strict Parity', () => {
  it('excludes evaluator_only sections/fields and non-schema remainingFields on Client preview', () => {
    const schema = {
      sections: [
        {
          id: 'sec-tech',
          title: 'Equipment Specifications',
          fields: [
            {
              fieldId: 'f-make',
              label: 'Equipment Make',
              validationRules: JSON.stringify({ accessPolicy: { mode: 'client_editable' } }),
            },
            {
              fieldId: 'f-internal-note',
              label: 'Evaluator Inspection Code',
              validationRules: JSON.stringify({ accessPolicy: { mode: 'evaluator_only' } }),
            },
          ],
        },
        {
          id: 'sec-eval-only',
          title: 'Official Review Notes',
          metadataJson: JSON.stringify({ accessPolicy: { mode: 'evaluator_only' } }),
          fields: [
            { fieldId: 'f-eval-secret', label: 'Internal Clearance Code' },
          ],
        },
      ],
    };

    const submittedValues = [
      { fieldId: 'f-make', fieldLabel: 'Equipment Make', value: 'Icom IC-7300' },
      { fieldId: 'f-internal-note', fieldLabel: 'Evaluator Inspection Code', value: 'EVAL-99' },
      { fieldId: 'f-eval-secret', fieldLabel: 'Internal Clearance Code', value: 'SECRET-42' },
      { fieldId: 'f-unmapped-legacy', fieldLabel: 'Legacy Phantom Field', value: 'Should Not Leak' },
    ];

    const res = buildDynamicSections(schema, submittedValues, { actorRole: 'client' });

    expect(res.dynamicSectionsToRender.length).toBe(1);
    expect(res.dynamicSectionsToRender[0]?.title).toBe('Equipment Specifications');
    expect(res.dynamicSectionsToRender[0]?.fields.map((f) => f.fieldId)).toEqual(['f-make']);
    expect(res.remainingFields).toEqual([]);
  });

  it('evaluates repeatable section __sectionInstances fieldDependencies independently per instance', () => {
    const schema = {
      sections: [
        {
          id: 'sec-station',
          title: 'Station Entry',
          fields: [
            { fieldId: 'f-type', label: 'Station Mode' },
            {
              fieldId: 'f-fixed-loc',
              label: 'Fixed Tower Coordinates',
              visibilityCondition: JSON.stringify({
                fieldDependencies: [{ fieldId: 'f-type', operator: 'equals', value: 'Fixed' }],
              }),
            },
            {
              fieldId: 'f-mobile-plate',
              label: 'Vehicle Plate No.',
              visibilityCondition: JSON.stringify({
                fieldDependencies: [{ fieldId: 'f-type', operator: 'equals', value: 'Mobile' }],
              }),
            },
          ],
        },
      ],
    };

    const submittedValues = [
      {
        fieldId: 'f-type',
        fieldLabel: 'Station Mode',
        value: JSON.stringify({ __sectionInstances: ['Fixed', 'Mobile'] }),
      },
      {
        fieldId: 'f-fixed-loc',
        fieldLabel: 'Fixed Tower Coordinates',
        value: JSON.stringify({ __sectionInstances: ['14.5995 N, 120.9842 E', 'STALE-COORDS'] }),
      },
      {
        fieldId: 'f-mobile-plate',
        fieldLabel: 'Vehicle Plate No.',
        value: JSON.stringify({ __sectionInstances: ['STALE-PLATE', 'ABC-1234'] }),
      },
    ];

    const res = buildDynamicSections(schema, submittedValues, { actorRole: 'client' });
    expect(res.dynamicSectionsToRender.length).toBe(2);
    expect(res.dynamicSectionsToRender[0]?.fields.map((f) => f.label)).toEqual([
      'Station Mode',
      'Fixed Tower Coordinates',
    ]);
    expect(res.dynamicSectionsToRender[1]?.fields.map((f) => f.label)).toEqual([
      'Station Mode',
      'Vehicle Plate No.',
    ]);
  });

  it('filters hidden per-row conditional repeater columns and uses schema labels in JsonTableSummaryRow', () => {
    const columns: PreviewRepeaterColumnDef[] = [
      { key: 'mode', label: 'Operating Mode' },
      {
        key: 'vesselName',
        label: 'Vessel Name',
        condition: { columnKey: 'mode', operator: 'equals', value: 'Maritime' },
      },
      {
        key: 'aircraftTail',
        label: 'Aircraft Tail No.',
        condition: { columnKey: 'mode', operator: 'equals', value: 'Aeronautical' },
      },
    ];

    const row = {
      _id: 'row-1',
      mode: 'Maritime',
      vesselName: 'MV Pacific Star',
      aircraftTail: 'STALE-RP-C1234',
      unrelatedPhantomKey: 'SHOULD NOT SHOW',
    };

    const entries = resolveRepeaterSummaryEntries(row, columns);
    expect(entries).toEqual([
      { key: 'mode', label: 'Operating Mode', value: 'Maritime' },
      { key: 'vesselName', label: 'Vessel Name', value: 'MV Pacific Star' },
    ]);
  });

  it('does not persist non-schema exam/legacy fields and prunes hidden conditional repeater columns on serialize', () => {
    const applicant = {
      ...initialGeneralApplicant(1),
      firstName: 'Juan',
      lastName: 'Dela Cruz',
      email: 'juan@example.com',
      contactNo: '09171234567',
      schoolName: 'UP Diliman',
      courseDegree: 'BS ECE',
      yearGraduated: '2024',
      selectedElementTitle: 'Class A',
      formFieldValues: [
        {
          fieldId: 'f-units',
          fieldLabel: 'Units',
          value: JSON.stringify([
            {
              _id: 'r1',
              mode: 'Maritime',
              vesselName: 'MV Star',
              aircraftTail: 'STALE-TAIL',
            },
          ]),
        },
        {
          fieldId: 'f-hidden-branch',
          fieldLabel: 'Hidden Branch Field',
          value: 'Stale Value',
        },
      ],
    };

    const visibleSchemaFields = [
      {
        fieldId: 'f-units',
        label: 'Units',
        validationRules: JSON.stringify({
          repeaterColumns: [
            { key: 'mode', label: 'Mode' },
            {
              key: 'vesselName',
              label: 'Vessel Name',
              condition: { columnKey: 'mode', operator: 'equals', value: 'Maritime' },
            },
            {
              key: 'aircraftTail',
              label: 'Aircraft Tail',
              condition: { columnKey: 'mode', operator: 'equals', value: 'Aeronautical' },
            },
          ],
        }),
      },
    ];

    const serialized = serializeCertificateApplicant(
      applicant,
      { id: 'svc-1', title: 'Permit to Possess', category: 'Permits', description: '', requirements: [], fee: '', time: '' },
      visibleSchemaFields
    );

    const savedIds = serialized.formFieldValues.map((f) => f.fieldId);
    expect(savedIds).toContain('f-units');
    expect(savedIds).not.toContain('f-hidden-branch');
    expect(savedIds).not.toContain('fd000000-0000-0000-0000-000000000061');
    expect(savedIds).not.toContain('fd000000-0000-0000-0000-000000000062');
    expect(savedIds).not.toContain('fd000000-0000-0000-0000-000000000063');
    expect(savedIds).not.toContain('fd000000-0000-0000-0000-000000000009');

    const unitsField = serialized.formFieldValues.find((f) => f.fieldId === 'f-units');
    const parsedUnits: unknown = unitsField ? JSON.parse(unitsField.value) : [];
    expect(parsedUnits).toEqual([
      { _id: 'r1', mode: 'Maritime', vesselName: 'MV Star' },
    ]);
  });

  it('never fabricates client-side fallback SOA line items or totals in My Applications', () => {
    const freshApp: SingleApplication = {
      id: 'app-1',
      referenceNumber: 'REF-001',
      mode: 'SINGLE',
      serviceName: 'Amateur Radio Station License',
      serviceCategory: 'Licenses',
      status: 'PENDING',
      submittedAt: new Date().toISOString(),
      applicantName: 'Juan Dela Cruz',
      sex: 'Male',
      nationality: 'Filipino',
      streetAddress: '123 Main St',
      cityMunicipality: 'Quezon City',
      province: 'Metro Manila',
      region: 'NCR',
      mobileNumber: '09171234567',
      email: 'juan@example.com',
      examineeType: 'New',
      element: '',
      schedule: { date: '', time: '', venue: '' },
    };

    expect(getEffectiveLineItems(freshApp)).toEqual([]);
    expect(getEffectiveTotalAmount(freshApp)).toBe(0);
  });
});
