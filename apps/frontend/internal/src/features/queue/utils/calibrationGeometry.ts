import {
  AccountableFormFieldCoordinate,
  AccountableFormTemplate,
  FieldCoordinateOverride,
  PAPER_DIMENSIONS,
  PageOrientation,
  PaperSize,
  PrinterCalibration,
} from '../types/documentPrintTypes';

export interface ResolvedAccountableField extends AccountableFormFieldCoordinate {
  /** Base template top coordinate before global tray offset (includes per-field override if set). */
  configuredTopMm: number;
  /** Base template left coordinate before global tray offset (includes per-field override if set). */
  configuredLeftMm: number;
  /** Final printable top coordinate including global tray offsetYmm. */
  effectiveTopMm: number;
  /** Final printable left coordinate including global tray offsetXmm. */
  effectiveLeftMm: number;
  /** Final printable width in mm. */
  effectiveWidthMm: number;
  /** Final printable height in mm. */
  effectiveHeightMm: number;
  /** Final printable font size in pt. */
  effectiveFontSizePt: number;
  /** Delta from template default topMm (excluding global tray offset). */
  deltaTopMm: number;
  /** Delta from template default leftMm (excluding global tray offset). */
  deltaLeftMm: number;
  /** Whether this field has any custom override relative to the template default. */
  isModified: boolean;
  /** Whether this field is hidden from printing. */
  hidden: boolean;
}

export interface SheetDimensionsMm {
  widthMm: number;
  heightMm: number;
}

export function roundMm(value: number): number {
  return Math.round(value * 10) / 10;
}

export function clampNumber(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function computeSheetDimensionsMm(
  paperSize: PaperSize,
  orientation: PageOrientation,
  customWidthMm?: number,
  customHeightMm?: number
): SheetDimensionsMm {
  const base = PAPER_DIMENSIONS[paperSize] ?? PAPER_DIMENSIONS.letter;
  const rawW =
    paperSize === 'custom' && typeof customWidthMm === 'number' && customWidthMm > 0
      ? customWidthMm
      : base.widthMm;
  const rawH =
    paperSize === 'custom' && typeof customHeightMm === 'number' && customHeightMm > 0
      ? customHeightMm
      : base.heightMm;

  if (orientation === 'landscape') {
    return {
      widthMm: Math.max(rawW, rawH),
      heightMm: Math.min(rawW, rawH),
    };
  }
  return {
    widthMm: Math.min(rawW, rawH),
    heightMm: Math.max(rawW, rawH),
  };
}

const CORE_REQUIRED_ACCOUNTABLE_FIELD_IDS = new Set<string>([
  'formNumber',
  'licenseNumber',
  'applicantName',
  'address',
  'callSign',
  'stationClass',
  'serviceCategory',
  'serviceName',
  'frequencyBand',
  'equipmentDetails',
  'issueDate',
  'expiryDate',
  'orNumber',
  'signatoryName',
  'examFor',
  'examVenue',
  'examDate',
  'examTime',
  'totalAmount',
  'amountInWords',
  'monthOf',
  'licenseFee',
  'filingFee',
  'inspectionFee',
  'sufFee',
  'dstFee',
]);

/**
 * Core accountable fields (service name, location/address, frequencies, applicant name,
 * control numbers, dates, fees, signatory) must never be silently hidden on official forms.
 */
export function isCoreRequiredAccountableField(fieldId: string): boolean {
  return CORE_REQUIRED_ACCOUNTABLE_FIELD_IDS.has(fieldId);
}

export function getDefaultFieldDimensionsMm(field: AccountableFormFieldCoordinate): {
  widthMm: number;
  heightMm: number;
} {
  const widthMm = typeof field.widthMm === 'number' && field.widthMm > 0 ? field.widthMm : 45;
  const defaultHeight =
    field.id === 'applicantPhoto' || field.id === 'photo' || field.id === 'qrCode'
      ? 26
      : Math.max(7, roundMm(((field.fontSizePt ?? 10) * 0.3528) * 1.9));
  const heightMm =
    typeof field.heightMm === 'number' && field.heightMm > 0 ? field.heightMm : defaultHeight;
  return { widthMm, heightMm };
}

export function resolveTemplateFields(
  template: AccountableFormTemplate,
  calibration?: PrinterCalibration | null
): ResolvedAccountableField[] {
  const offsetX = calibration?.offsetXmm ?? 0;
  const offsetY = calibration?.offsetYmm ?? 0;
  const overrides = calibration?.fieldOverrides;

  return template.fields.map((field) => {
    const override = overrides !== undefined ? overrides[field.id] : undefined;
    const defaults = getDefaultFieldDimensionsMm(field);

    const configuredTopMm = roundMm(
      typeof override?.topMm === 'number' ? override.topMm : field.topMm
    );
    const configuredLeftMm = roundMm(
      typeof override?.leftMm === 'number' ? override.leftMm : field.leftMm
    );
    const effectiveTopMm = roundMm(configuredTopMm + offsetY);
    const effectiveLeftMm = roundMm(configuredLeftMm + offsetX);
    const effectiveWidthMm = roundMm(
      typeof override?.widthMm === 'number' && override.widthMm > 0
        ? override.widthMm
        : defaults.widthMm
    );
    const effectiveHeightMm = roundMm(
      typeof override?.heightMm === 'number' && override.heightMm > 0
        ? override.heightMm
        : defaults.heightMm
    );
    const effectiveFontSizePt = roundMm(
      typeof override?.fontSizePt === 'number' && override.fontSizePt > 0
        ? override.fontSizePt
        : (field.fontSizePt ?? 10)
    );
    const hidden = !isCoreRequiredAccountableField(field.id) && override?.hidden === true;

    const deltaTopMm = roundMm(configuredTopMm - field.topMm);
    const deltaLeftMm = roundMm(configuredLeftMm - field.leftMm);
    const isModified =
      deltaTopMm !== 0 ||
      deltaLeftMm !== 0 ||
      effectiveWidthMm !== roundMm(defaults.widthMm) ||
      effectiveHeightMm !== roundMm(defaults.heightMm) ||
      effectiveFontSizePt !== roundMm(field.fontSizePt ?? 10) ||
      hidden;

    return {
      ...field,
      configuredTopMm,
      configuredLeftMm,
      effectiveTopMm,
      effectiveLeftMm,
      effectiveWidthMm,
      effectiveHeightMm,
      effectiveFontSizePt,
      deltaTopMm,
      deltaLeftMm,
      isModified,
      hidden,
    };
  });
}

function pruneRedundantOverride(
  field: AccountableFormFieldCoordinate,
  candidate: FieldCoordinateOverride
): FieldCoordinateOverride | null {
  const defaults = getDefaultFieldDimensionsMm(field);
  const cleaned: FieldCoordinateOverride = {};
  let hasAny = false;

  if (typeof candidate.topMm === 'number' && roundMm(candidate.topMm) !== roundMm(field.topMm)) {
    cleaned.topMm = roundMm(candidate.topMm);
    hasAny = true;
  }
  if (typeof candidate.leftMm === 'number' && roundMm(candidate.leftMm) !== roundMm(field.leftMm)) {
    cleaned.leftMm = roundMm(candidate.leftMm);
    hasAny = true;
  }
  if (
    typeof candidate.widthMm === 'number' &&
    candidate.widthMm > 0 &&
    roundMm(candidate.widthMm) !== roundMm(defaults.widthMm)
  ) {
    cleaned.widthMm = roundMm(candidate.widthMm);
    hasAny = true;
  }
  if (
    typeof candidate.heightMm === 'number' &&
    candidate.heightMm > 0 &&
    roundMm(candidate.heightMm) !== roundMm(defaults.heightMm)
  ) {
    cleaned.heightMm = roundMm(candidate.heightMm);
    hasAny = true;
  }
  if (
    typeof candidate.fontSizePt === 'number' &&
    candidate.fontSizePt > 0 &&
    roundMm(candidate.fontSizePt) !== roundMm(field.fontSizePt ?? 10)
  ) {
    cleaned.fontSizePt = roundMm(candidate.fontSizePt);
    hasAny = true;
  }
  if (candidate.hidden === true) {
    cleaned.hidden = true;
    hasAny = true;
  }

  return hasAny ? cleaned : null;
}

export function updateFieldOverrideMap(
  template: AccountableFormTemplate,
  currentOverrides: Record<string, FieldCoordinateOverride>,
  fieldId: string,
  patch: Partial<FieldCoordinateOverride>,
  sheetBounds?: SheetDimensionsMm
): Record<string, FieldCoordinateOverride> {
  const baseField = template.fields.find((f) => f.id === fieldId);
  if (baseField === undefined) return currentOverrides;

  const existing = currentOverrides[fieldId] ?? {};
  const merged: FieldCoordinateOverride = {
    ...existing,
    ...patch,
  };

  if (sheetBounds !== undefined) {
    const defaults = getDefaultFieldDimensionsMm(baseField);
    const nextWidth = clampNumber(
      typeof merged.widthMm === 'number' ? merged.widthMm : defaults.widthMm,
      6,
      sheetBounds.widthMm
    );
    const nextHeight = clampNumber(
      typeof merged.heightMm === 'number' ? merged.heightMm : defaults.heightMm,
      4,
      sheetBounds.heightMm
    );

    if (typeof merged.widthMm === 'number') {
      merged.widthMm = roundMm(nextWidth);
    }
    if (typeof merged.heightMm === 'number') {
      merged.heightMm = roundMm(nextHeight);
    }
    if (typeof merged.leftMm === 'number') {
      merged.leftMm = roundMm(
        clampNumber(merged.leftMm, -20, Math.max(0, sheetBounds.widthMm - 4))
      );
    }
    if (typeof merged.topMm === 'number') {
      merged.topMm = roundMm(
        clampNumber(merged.topMm, -20, Math.max(0, sheetBounds.heightMm - 4))
      );
    }
  }

  if (typeof merged.fontSizePt === 'number') {
    merged.fontSizePt = roundMm(clampNumber(merged.fontSizePt, 5, 28));
  }

  const pruned = pruneRedundantOverride(baseField, merged);
  const next: Record<string, FieldCoordinateOverride> = { ...currentOverrides };
  if (pruned === null) {
    delete next[fieldId];
  } else {
    next[fieldId] = pruned;
  }
  return next;
}

export function nudgeFieldOverrideMap(
  template: AccountableFormTemplate,
  currentOverrides: Record<string, FieldCoordinateOverride>,
  fieldId: string,
  deltaXmm: number,
  deltaYmm: number,
  sheetBounds?: SheetDimensionsMm
): Record<string, FieldCoordinateOverride> {
  const baseField = template.fields.find((f) => f.id === fieldId);
  if (baseField === undefined) return currentOverrides;

  const existing = currentOverrides[fieldId];
  const currentLeft = typeof existing?.leftMm === 'number' ? existing.leftMm : baseField.leftMm;
  const currentTop = typeof existing?.topMm === 'number' ? existing.topMm : baseField.topMm;

  return updateFieldOverrideMap(
    template,
    currentOverrides,
    fieldId,
    {
      leftMm: roundMm(currentLeft + deltaXmm),
      topMm: roundMm(currentTop + deltaYmm),
    },
    sheetBounds
  );
}

export function resetSingleFieldOverrideMap(
  currentOverrides: Record<string, FieldCoordinateOverride>,
  fieldId: string
): Record<string, FieldCoordinateOverride> {
  if (!(fieldId in currentOverrides)) return currentOverrides;
  const next: Record<string, FieldCoordinateOverride> = { ...currentOverrides };
  delete next[fieldId];
  return next;
}

export function countModifiedFields(
  template: AccountableFormTemplate,
  overrides?: Record<string, FieldCoordinateOverride>
): number {
  if (overrides === undefined) return 0;
  let count = 0;
  for (const field of template.fields) {
    const existing = overrides[field.id];
    if (existing !== undefined && pruneRedundantOverride(field, existing) !== null) {
      count += 1;
    }
  }
  return count;
}
