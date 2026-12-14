import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { toast } from '@edge/ui';
import {
  AccountableFormTemplate,
  DEFAULT_PRINTER_PROFILE_ID,
  FieldCoordinateOverride,
  NamedPrinterProfile,
  PageOrientation,
  PaperSize,
  PrintOutputMode,
  PrinterCalibration,
  createNamedPrinterProfile,
  deleteNamedPrinterProfile,
  exportPrinterProfileBundle,
  getActivePrinterProfileId,
  importPrinterProfileBundle,
  listNamedPrinterProfiles,
  loadUserReportPrintConfig,
  renameNamedPrinterProfile,
  saveUserReportPrintConfig,
  setActivePrinterProfileId,
} from '../types/documentPrintTypes';
import {
  computeSheetDimensionsMm,
  nudgeFieldOverrideMap,
  resetSingleFieldOverrideMap,
  roundMm,
  updateFieldOverrideMap,
} from '../utils/calibrationGeometry';

interface CalibrationSnapshot {
  offsetXmm: number;
  offsetYmm: number;
  scalePercent: number;
  fieldOverrides: Record<string, FieldCoordinateOverride>;
}

export interface UsePrinterCalibrationParams {
  profileId: string;
  template: AccountableFormTemplate | undefined;
  userId: string | null;
  paperSize: PaperSize;
  orientation: PageOrientation;
  customWidthMm?: number;
  customHeightMm?: number;
  enabled?: boolean;
  onHydratePaperOptions?: (loaded: {
    paperSize?: PaperSize;
    outputMode?: PrintOutputMode;
    orientation?: PageOrientation;
    customWidthMm?: number;
    customHeightMm?: number;
  } | null) => void;
}

const MAX_UNDO_HISTORY = 30;

export function usePrinterCalibration({
  profileId,
  template,
  userId,
  paperSize,
  orientation,
  customWidthMm,
  customHeightMm,
  enabled = true,
  onHydratePaperOptions,
}: UsePrinterCalibrationParams) {
  const [printerProfiles, setPrinterProfiles] = useState<NamedPrinterProfile[]>(() =>
    listNamedPrinterProfiles(userId)
  );
  const [activePrinterProfileId, setActivePrinterProfileIdState] = useState<string>(() =>
    getActivePrinterProfileId(userId)
  );
  const [offsetXmm, setOffsetXmm] = useState<number>(0);
  const [offsetYmm, setOffsetYmm] = useState<number>(0);
  const [scalePercent, setScalePercent] = useState<number>(100);
  const [fieldOverrides, setFieldOverrides] = useState<Record<string, FieldCoordinateOverride>>({});
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [nudgeStepMm, setNudgeStepMm] = useState<number>(0.5);
  const [undoStack, setUndoStack] = useState<CalibrationSnapshot[]>([]);
  const hydrateCallbackRef = useRef(onHydratePaperOptions);
  hydrateCallbackRef.current = onHydratePaperOptions;

  // Refresh printer list when user changes or modal opens
  useEffect(() => {
    if (!enabled) return;
    const profiles = listNamedPrinterProfiles(userId);
    setPrinterProfiles(profiles);
    const activeId = getActivePrinterProfileId(userId);
    setActivePrinterProfileIdState(activeId);
  }, [enabled, userId]);

  // Load saved calibration for (profileId, userId, activePrinterProfileId)
  useEffect(() => {
    if (!enabled) return;
    const saved = loadUserReportPrintConfig(profileId, userId, activePrinterProfileId);
    if (saved !== null) {
      setOffsetXmm(saved.calibration.offsetXmm);
      setOffsetYmm(saved.calibration.offsetYmm);
      setScalePercent(saved.calibration.scalePercent);
      setFieldOverrides(saved.calibration.fieldOverrides ?? {});
      if (hydrateCallbackRef.current !== undefined) {
        hydrateCallbackRef.current({
          paperSize: saved.paperSize,
          outputMode: saved.outputMode,
          orientation: saved.orientation,
          customWidthMm: saved.customWidthMm,
          customHeightMm: saved.customHeightMm,
        });
      }
    } else {
      setOffsetXmm(0);
      setOffsetYmm(0);
      setScalePercent(100);
      setFieldOverrides({});
      if (hydrateCallbackRef.current !== undefined) {
        hydrateCallbackRef.current(null);
      }
    }
    setUndoStack([]);
    setSelectedFieldId(null);
  }, [enabled, profileId, userId, activePrinterProfileId]);

  const sheetBounds = useMemo(
    () => computeSheetDimensionsMm(paperSize, orientation, customWidthMm, customHeightMm),
    [paperSize, orientation, customWidthMm, customHeightMm]
  );

  const pushUndoSnapshot = useCallback(
    (snapshot: CalibrationSnapshot) => {
      setUndoStack((prev) => {
        const next = [...prev, snapshot];
        return next.length > MAX_UNDO_HISTORY ? next.slice(next.length - MAX_UNDO_HISTORY) : next;
      });
    },
    []
  );

  const calibration = useMemo<PrinterCalibration>(
    () => ({
      offsetXmm,
      offsetYmm,
      scalePercent,
      fieldOverrides,
    }),
    [offsetXmm, offsetYmm, scalePercent, fieldOverrides]
  );

  const handleUpdateFieldOverride = useCallback(
    (fieldId: string, patch: Partial<FieldCoordinateOverride>) => {
      if (template === undefined) return;
      pushUndoSnapshot({ offsetXmm, offsetYmm, scalePercent, fieldOverrides });
      setFieldOverrides((prev) =>
        updateFieldOverrideMap(template, prev, fieldId, patch, sheetBounds)
      );
    },
    [template, sheetBounds, pushUndoSnapshot, offsetXmm, offsetYmm, scalePercent, fieldOverrides]
  );

  const handleNudgeField = useCallback(
    (fieldId: string, deltaXmm: number, deltaYmm: number) => {
      if (template === undefined) return;
      pushUndoSnapshot({ offsetXmm, offsetYmm, scalePercent, fieldOverrides });
      setFieldOverrides((prev) =>
        nudgeFieldOverrideMap(template, prev, fieldId, deltaXmm, deltaYmm, sheetBounds)
      );
    },
    [template, sheetBounds, pushUndoSnapshot, offsetXmm, offsetYmm, scalePercent, fieldOverrides]
  );

  const handleResetField = useCallback(
    (fieldId: string) => {
      pushUndoSnapshot({ offsetXmm, offsetYmm, scalePercent, fieldOverrides });
      setFieldOverrides((prev) => resetSingleFieldOverrideMap(prev, fieldId));
      toast.info('Field coordinates reset to template default.');
    },
    [pushUndoSnapshot, offsetXmm, offsetYmm, scalePercent, fieldOverrides]
  );

  const handleNudgeGlobalTray = useCallback(
    (deltaXmm: number, deltaYmm: number) => {
      pushUndoSnapshot({ offsetXmm, offsetYmm, scalePercent, fieldOverrides });
      setOffsetXmm((prev) => roundMm(prev + deltaXmm));
      setOffsetYmm((prev) => roundMm(prev + deltaYmm));
    },
    [pushUndoSnapshot, offsetXmm, offsetYmm, scalePercent, fieldOverrides]
  );

  const handleChangeOffsetX = useCallback(
    (nextX: number) => {
      pushUndoSnapshot({ offsetXmm, offsetYmm, scalePercent, fieldOverrides });
      setOffsetXmm(roundMm(nextX));
    },
    [pushUndoSnapshot, offsetXmm, offsetYmm, scalePercent, fieldOverrides]
  );

  const handleChangeOffsetY = useCallback(
    (nextY: number) => {
      pushUndoSnapshot({ offsetXmm, offsetYmm, scalePercent, fieldOverrides });
      setOffsetYmm(roundMm(nextY));
    },
    [pushUndoSnapshot, offsetXmm, offsetYmm, scalePercent, fieldOverrides]
  );

  const handleChangeScalePercent = useCallback(
    (nextScale: number) => {
      pushUndoSnapshot({ offsetXmm, offsetYmm, scalePercent, fieldOverrides });
      setScalePercent(Math.min(120, Math.max(80, roundMm(nextScale))));
    },
    [pushUndoSnapshot, offsetXmm, offsetYmm, scalePercent, fieldOverrides]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      if (last !== undefined) {
        setOffsetXmm(last.offsetXmm);
        setOffsetYmm(last.offsetYmm);
        setScalePercent(last.scalePercent);
        setFieldOverrides(last.fieldOverrides);
      }
      return prev.slice(0, prev.length - 1);
    });
  }, []);

  const handleResetAll = useCallback(() => {
    pushUndoSnapshot({ offsetXmm, offsetYmm, scalePercent, fieldOverrides });
    setOffsetXmm(0);
    setOffsetYmm(0);
    setScalePercent(100);
    setFieldOverrides({});
    toast.info('All tray offsets and field positions reset to default.');
  }, [pushUndoSnapshot, offsetXmm, offsetYmm, scalePercent, fieldOverrides]);

  const handleSelectPrinterProfile = useCallback(
    (nextPrinterId: string) => {
      setActivePrinterProfileId(nextPrinterId, userId);
      setActivePrinterProfileIdState(nextPrinterId);
    },
    [userId]
  );

  const handleCreatePrinterProfile = useCallback(
    (name: string, duplicateCurrent: boolean) => {
      const created = createNamedPrinterProfile(
        name,
        userId,
        duplicateCurrent ? activePrinterProfileId : null
      );
      setPrinterProfiles(listNamedPrinterProfiles(userId));
      setActivePrinterProfileId(created.id, userId);
      setActivePrinterProfileIdState(created.id);
      toast.success(`Created printer profile "${created.name}".`);
    },
    [userId, activePrinterProfileId]
  );

  const handleRenamePrinterProfile = useCallback(
    (targetPrinterId: string, newName: string) => {
      const updated = renameNamedPrinterProfile(targetPrinterId, newName, userId);
      setPrinterProfiles(updated);
      toast.success(`Renamed printer profile to "${newName.trim()}".`);
    },
    [userId]
  );

  const handleDeletePrinterProfile = useCallback(
    (targetPrinterId: string) => {
      if (targetPrinterId === DEFAULT_PRINTER_PROFILE_ID) return;
      const updated = deleteNamedPrinterProfile(targetPrinterId, userId);
      setPrinterProfiles(updated);
      setActivePrinterProfileIdState(DEFAULT_PRINTER_PROFILE_ID);
      toast.info('Printer profile removed.');
    },
    [userId]
  );

  const handleExportPrinterProfile = useCallback(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof document === 'undefined') {
      toast.info('Exporting calibration JSON is available on web.');
      return;
    }
    const json = exportPrinterProfileBundle(activePrinterProfileId, userId);
    const activePrinter = printerProfiles.find((p) => p.id === activePrinterProfileId);
    const safeFileName = (activePrinter?.name ?? 'default_printer')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_');
    const blob = new Blob([json], { type: 'application/json' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ntc_edge_printer_calibration_${safeFileName}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => window.URL.revokeObjectURL(url), 5000);
    toast.success('Printer calibration JSON exported.');
  }, [activePrinterProfileId, userId, printerProfiles]);

  const handleImportPrinterProfileJson = useCallback(
    (jsonText: string) => {
      const result = importPrinterProfileBundle(jsonText, userId);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setPrinterProfiles(listNamedPrinterProfiles(userId));
      setActivePrinterProfileId(result.profile.id, userId);
      setActivePrinterProfileIdState(result.profile.id);
      toast.success(
        `Imported "${result.profile.name}" (${result.importedCount} template calibration${result.importedCount === 1 ? '' : 's'}).`
      );
    },
    [userId]
  );

  const saveCurrentCalibration = useCallback(
    (saveOpts: {
      paperSize: PaperSize;
      outputMode: PrintOutputMode;
      orientation: PageOrientation;
      orTemplate?: 'landscape' | 'portrait';
      customWidthMm?: number;
      customHeightMm?: number;
      displayLabel: string;
      updatedByName?: string;
    }) => {
      saveUserReportPrintConfig(
        profileId,
        {
          paperSize: saveOpts.paperSize,
          outputMode: saveOpts.outputMode,
          orientation: saveOpts.orientation,
          orTemplate: saveOpts.orTemplate,
          customWidthMm: saveOpts.customWidthMm,
          customHeightMm: saveOpts.customHeightMm,
          offsetXmm,
          offsetYmm,
          scalePercent,
          fieldOverrides,
          updatedByName: saveOpts.updatedByName,
        },
        userId,
        activePrinterProfileId
      );
      const activePrinterName =
        printerProfiles.find((p) => p.id === activePrinterProfileId)?.name ?? 'Default Printer';
      toast.success(`Saved on this device for ${saveOpts.displayLabel} (${activePrinterName}).`);
    },
    [
      profileId,
      offsetXmm,
      offsetYmm,
      scalePercent,
      fieldOverrides,
      userId,
      activePrinterProfileId,
      printerProfiles,
    ]
  );

  const activePrinterName = useMemo<string>(
    () => printerProfiles.find((p) => p.id === activePrinterProfileId)?.name ?? 'Default Printer',
    [printerProfiles, activePrinterProfileId]
  );

  return {
    printerProfiles,
    activePrinterProfileId,
    activePrinterName,
    calibration,
    offsetXmm,
    offsetYmm,
    scalePercent,
    fieldOverrides,
    selectedFieldId,
    setSelectedFieldId,
    nudgeStepMm,
    setNudgeStepMm,
    canUndo: undoStack.length > 0,
    handleUpdateFieldOverride,
    handleNudgeField,
    handleResetField,
    handleNudgeGlobalTray,
    handleChangeOffsetX,
    handleChangeOffsetY,
    handleChangeScalePercent,
    handleUndo,
    handleResetAll,
    handleSelectPrinterProfile,
    handleCreatePrinterProfile,
    handleRenamePrinterProfile,
    handleDeletePrinterProfile,
    handleExportPrinterProfile,
    handleImportPrinterProfileJson,
    saveCurrentCalibration,
  };
}
