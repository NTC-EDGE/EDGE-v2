import {
  ACCOUNTABLE_FORM_TEMPLATES,
  DEFAULT_PRINTER_PROFILE_ID,
  REPORT_PRINT_PROFILES,
  createNamedPrinterProfile,
  deleteNamedPrinterProfile,
  exportPrinterProfileBundle,
  getReportProfileStorageKey,
  importPrinterProfileBundle,
  listNamedPrinterProfiles,
  loadUserReportPrintConfig,
  parseStoredPrintConfig,
  renameNamedPrinterProfile,
  saveUserReportPrintConfig,
} from '../types/documentPrintTypes';
import {
  computeSheetDimensionsMm,
  countModifiedFields,
  nudgeFieldOverrideMap,
  resetSingleFieldOverrideMap,
  resolveTemplateFields,
  updateFieldOverrideMap,
} from './calibrationGeometry';

class MemoryStorage implements Storage {
  private store = new Map<string, string>();

  get length(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }

  getItem(key: string): string | null {
    return this.store.has(key) ? (this.store.get(key) ?? null) : null;
  }

  key(index: number): string | null {
    const keys = Array.from(this.store.keys());
    return keys[index] ?? null;
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
}

describe('calibrationGeometry & printer profile persistence', () => {
  const admissionTemplate = ACCOUNTABLE_FORM_TEMPLATES[0];

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: new MemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  it('resolves template fields combining default coordinates, per-field overrides, and global tray offsets', () => {
    const resolved = resolveTemplateFields(admissionTemplate, {
      offsetXmm: 2.5,
      offsetYmm: -1.5,
      scalePercent: 100,
      fieldOverrides: {
        applicantName: {
          leftMm: 31,
          topMm: 60,
          widthMm: 130,
          fontSizePt: 13,
        },
        signatoryTitle: {
          hidden: true,
        },
        examTime: {
          hidden: true,
        },
      },
    });

    const nameField = resolved.find((f) => f.id === 'applicantName');
    expect(nameField).toBeDefined();
    expect(nameField?.configuredLeftMm).toBe(31);
    expect(nameField?.configuredTopMm).toBe(60);
    expect(nameField?.effectiveLeftMm).toBe(33.5);
    expect(nameField?.effectiveTopMm).toBe(58.5);
    expect(nameField?.effectiveWidthMm).toBe(130);
    expect(nameField?.effectiveFontSizePt).toBe(13);
    expect(nameField?.deltaLeftMm).toBe(3);
    expect(nameField?.deltaTopMm).toBe(2);
    expect(nameField?.isModified).toBe(true);

    // Optional field can be hidden
    const sigTitleField = resolved.find((f) => f.id === 'signatoryTitle');
    expect(sigTitleField?.hidden).toBe(true);
    expect(sigTitleField?.isModified).toBe(true);

    // Core required field cannot be hidden
    const timeField = resolved.find((f) => f.id === 'examTime');
    expect(timeField?.hidden).toBe(false);
  });

  it('nudges a field with arrow-key increments and prunes override when moved back to default', () => {
    const bounds = computeSheetDimensionsMm('letter', 'portrait');
    const step1 = nudgeFieldOverrideMap(admissionTemplate, {}, 'applicantName', 0.5, -1.0, bounds);
    expect(step1.applicantName?.leftMm).toBe(28.5);
    expect(step1.applicantName?.topMm).toBe(57);
    expect(countModifiedFields(admissionTemplate, step1)).toBe(1);

    const step2 = nudgeFieldOverrideMap(admissionTemplate, step1, 'applicantName', -0.5, 1.0, bounds);
    expect(step2.applicantName).toBeUndefined();
    expect(countModifiedFields(admissionTemplate, step2)).toBe(0);
  });

  it('clamps field updates within sheet bounds and supports single-field reset', () => {
    const bounds = computeSheetDimensionsMm('letter', 'portrait');
    const updated = updateFieldOverrideMap(
      admissionTemplate,
      {},
      'applicantName',
      { leftMm: 500, topMm: -100, fontSizePt: 40 },
      bounds
    );
    expect(updated.applicantName?.leftMm).toBeLessThanOrEqual(bounds.widthMm);
    expect(updated.applicantName?.topMm).toBe(-20);
    expect(updated.applicantName?.fontSizePt).toBe(28);

    const reset = resetSingleFieldOverrideMap(updated, 'applicantName');
    expect(reset.applicantName).toBeUndefined();
  });

  it('migrates legacy flat saved offset config into normalized calibration object', () => {
    const parsed = parseStoredPrintConfig({
      paperSize: 'folio',
      outputMode: 'accountable_form',
      orientation: 'portrait',
      offsetXmm: 3.5,
      offsetYmm: -2.0,
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.paperSize).toBe('folio');
    expect(parsed?.calibration.offsetXmm).toBe(3.5);
    expect(parsed?.calibration.offsetYmm).toBe(-2.0);
    expect(parsed?.calibration.scalePercent).toBe(100);
  });

  it('persists and reloads per-user, per-printer calibration including fieldOverrides', () => {
    const userId = 'officer-001';
    saveUserReportPrintConfig(
      'NTC-FORM-ADMISSION',
      {
        paperSize: 'letter',
        outputMode: 'accountable_form',
        orientation: 'portrait',
        offsetXmm: 1.5,
        offsetYmm: -0.5,
        scalePercent: 99,
        fieldOverrides: {
          applicantName: { leftMm: 30, topMm: 59 },
        },
      },
      userId,
      DEFAULT_PRINTER_PROFILE_ID
    );

    const reloaded = loadUserReportPrintConfig(
      'NTC-FORM-ADMISSION',
      userId,
      DEFAULT_PRINTER_PROFILE_ID
    );
    expect(reloaded).not.toBeNull();
    expect(reloaded?.calibration.offsetXmm).toBe(1.5);
    expect(reloaded?.calibration.offsetYmm).toBe(-0.5);
    expect(reloaded?.calibration.scalePercent).toBe(99);
    expect(reloaded?.calibration.fieldOverrides?.applicantName).toEqual({
      leftMm: 30,
      topMm: 59,
    });
  });

  it('supports named printer profile creation (with duplication), renaming, export/import, and deletion', () => {
    const userId = 'officer-002';
    saveUserReportPrintConfig(
      'NTC-FORM-101',
      {
        paperSize: 'folio',
        outputMode: 'accountable_form',
        orientation: 'portrait',
        offsetXmm: 4.0,
        offsetYmm: 2.0,
        scalePercent: 101,
        fieldOverrides: { callSign: { leftMm: 34, topMm: 95 } },
      },
      userId,
      DEFAULT_PRINTER_PROFILE_ID
    );

    const epson = createNamedPrinterProfile('Epson LQ-310', userId, DEFAULT_PRINTER_PROFILE_ID);
    expect(listNamedPrinterProfiles(userId).some((p) => p.id === epson.id)).toBe(true);

    const duplicatedConfig = loadUserReportPrintConfig('NTC-FORM-101', userId, epson.id);
    expect(duplicatedConfig?.calibration.offsetXmm).toBe(4.0);
    expect(duplicatedConfig?.calibration.fieldOverrides?.callSign).toEqual({
      leftMm: 34,
      topMm: 95,
    });

    const renamed = renameNamedPrinterProfile(epson.id, 'Epson LQ-310 Desk 1', userId);
    expect(renamed.find((p) => p.id === epson.id)?.name).toBe('Epson LQ-310 Desk 1');

    const bundleJson = exportPrinterProfileBundle(epson.id, userId);
    const importResult = importPrinterProfileBundle(bundleJson, 'officer-003');
    expect(importResult.ok).toBe(true);
    if (importResult.ok) {
      expect(importResult.importedCount).toBeGreaterThanOrEqual(1);
      const importedConfig = loadUserReportPrintConfig(
        'NTC-FORM-101',
        'officer-003',
        importResult.profile.id
      );
      expect(importedConfig?.calibration.fieldOverrides?.callSign).toEqual({
        leftMm: 34,
        topMm: 95,
      });
    }

    const afterDelete = deleteNamedPrinterProfile(epson.id, userId);
    expect(afterDelete.some((p) => p.id === epson.id)).toBe(false);
    expect(loadUserReportPrintConfig('NTC-FORM-101', userId, epson.id)).toBeNull();
  });

  it('persists calibration by device across different users and allows subsequent users to edit it', () => {
    saveUserReportPrintConfig(
      'AF-51',
      {
        paperSize: 'letter',
        outputMode: 'accountable_form',
        orientation: 'landscape',
        orTemplate: 'landscape',
        offsetXmm: 2.5,
        offsetYmm: -1.5,
        scalePercent: 98,
        updatedByName: 'Cashier Alice',
      },
      'cashier-alice',
      DEFAULT_PRINTER_PROFILE_ID
    );

    // Storage key does not include userId
    expect(getReportProfileStorageKey('AF-51', 'cashier-alice')).toBe(
      getReportProfileStorageKey('AF-51', 'cashier-bob')
    );

    // Different user (or null userId) on the same device sees the exact saved calibration
    const loadedByBob = loadUserReportPrintConfig('AF-51', 'cashier-bob', DEFAULT_PRINTER_PROFILE_ID);
    expect(loadedByBob?.calibration.offsetXmm).toBe(2.5);
    expect(loadedByBob?.calibration.offsetYmm).toBe(-1.5);
    expect(loadedByBob?.calibration.scalePercent).toBe(98);
    expect(loadedByBob?.orTemplate).toBe('landscape');

    const loadedWithNullUser = loadUserReportPrintConfig('AF-51', null, DEFAULT_PRINTER_PROFILE_ID);
    expect(loadedWithNullUser?.calibration.offsetXmm).toBe(2.5);

    // Bob can update the device calibration when needed
    saveUserReportPrintConfig(
      'AF-51',
      {
        paperSize: 'letter',
        outputMode: 'accountable_form',
        orientation: 'portrait',
        orTemplate: 'portrait',
        offsetXmm: 3.0,
        offsetYmm: 0.5,
        scalePercent: 100,
        updatedByName: 'Cashier Bob',
      },
      'cashier-bob',
      DEFAULT_PRINTER_PROFILE_ID
    );

    const updatedForAlice = loadUserReportPrintConfig('AF-51', 'cashier-alice', DEFAULT_PRINTER_PROFILE_ID);
    expect(updatedForAlice?.calibration.offsetXmm).toBe(3.0);
    expect(updatedForAlice?.calibration.offsetYmm).toBe(0.5);
    expect(updatedForAlice?.orTemplate).toBe('portrait');
  });

  it('migrates legacy per-user localStorage calibration into device storage on first read', () => {
    localStorage.setItem(
      'ntc_edge_printer_profile_legacy-user-1_NTC-FORM-102',
      JSON.stringify({
        paperSize: 'letter',
        outputMode: 'accountable_form',
        orientation: 'portrait',
        offsetXmm: -2.0,
        offsetYmm: 1.5,
        scalePercent: 102,
      })
    );

    const migrated = loadUserReportPrintConfig('NTC-FORM-102', 'legacy-user-1', DEFAULT_PRINTER_PROFILE_ID);
    expect(migrated?.calibration.offsetXmm).toBe(-2.0);
    expect(migrated?.calibration.offsetYmm).toBe(1.5);
    expect(migrated?.calibration.scalePercent).toBe(102);

    // Subsequent different user on the same device now gets the migrated device config
    const loadedByAnotherUser = loadUserReportPrintConfig('NTC-FORM-102', 'other-officer', DEFAULT_PRINTER_PROFILE_ID);
    expect(loadedByAnotherUser?.calibration.offsetXmm).toBe(-2.0);
    expect(loadedByAnotherUser?.calibration.offsetYmm).toBe(1.5);
  });

  it('exposes only active physical accountable forms in REPORT_PRINT_PROFILES (no dead soa/op/general_statutory entries)', () => {
    const ids = REPORT_PRINT_PROFILES.map((p) => p.id);
    expect(ids).toEqual([
      'AF-51',
      'NTC-FORM-101',
      'NTC-FORM-102',
      'NTC-FORM-301',
      'NTC-FORM-ADMISSION',
    ]);
    expect(ids).not.toContain('soa');
    expect(ids).not.toContain('op');
    expect(ids).not.toContain('general_statutory');
  });
});
