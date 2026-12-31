import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { COLORS, Icon as Lucide, RADIUS, SPACING, TYPOGRAPHY, useTheme } from '@edge/ui';
import {
  AccountableFormTemplate,
  FieldCoordinateOverride,
  PageOrientation,
  PaperSize,
  PrinterCalibration,
} from '../../types/documentPrintTypes';
import {
  ResolvedAccountableField,
  SheetDimensionsMm,
  clampNumber,
  computeSheetDimensionsMm,
  resolveTemplateFields,
  roundMm,
} from '../../utils/calibrationGeometry';

export const CALIBRATION_STEP_OPTIONS = [0.1, 0.5, 1, 2] as const;

interface ActiveDragState {
  fieldId: string;
  mode: 'move' | 'resize';
  startClientX: number;
  startClientY: number;
  initialConfiguredLeftMm: number;
  initialConfiguredTopMm: number;
  initialWidthMm: number;
  initialHeightMm: number;
  pxPerMm: number;
}

export interface AccountableFormCalibrationCanvasProps {
  template: AccountableFormTemplate;
  paperSize: PaperSize;
  orientation: PageOrientation;
  customWidthMm?: number;
  customHeightMm?: number;
  calibration: PrinterCalibration;
  selectedFieldId: string | null;
  onSelectField: (fieldId: string | null) => void;
  onUpdateFieldOverride: (fieldId: string, patch: Partial<FieldCoordinateOverride>) => void;
  onNudgeField: (fieldId: string, deltaXmm: number, deltaYmm: number) => void;
  onNudgeGlobalTray: (deltaXmm: number, deltaYmm: number) => void;
  onUndo?: () => void;
  canUndo?: boolean;
  nudgeStepMm: number;
  onChangeNudgeStepMm: (step: number) => void;
  sampleValues?: Record<string, string>;
  keyboardActive?: boolean;
  minCanvasHeight?: number;
}

function getZoomLabel(zoom: number | 'fit'): string {
  if (zoom === 'fit') return 'Fit';
  return `${Math.round(zoom * 100)}%`;
}

export function AccountableFormCalibrationCanvas({
  template,
  paperSize,
  orientation,
  customWidthMm,
  customHeightMm,
  calibration,
  selectedFieldId,
  onSelectField,
  onUpdateFieldOverride,
  onNudgeField,
  onNudgeGlobalTray,
  onUndo,
  canUndo = false,
  nudgeStepMm,
  onChangeNudgeStepMm,
  sampleValues,
  keyboardActive = true,
  minCanvasHeight = 580,
}: AccountableFormCalibrationCanvasProps) {
  const { colors, isDark } = useTheme();
  const { width: windowWidth } = useWindowDimensions();

  const [containerWidth, setContainerWidth] = useState<number>(680);
  const [zoomMode, setZoomMode] = useState<number | 'fit'>('fit');
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showLiveValues, setShowLiveValues] = useState<boolean>(true);
  const [snapToHalfMm, setSnapToHalfMm] = useState<boolean>(false);
  const [backdropDataUrl, setBackdropDataUrl] = useState<string | null>(null);
  const [backdropOpacity, setBackdropOpacity] = useState<number>(0.45);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const dragRef = useRef<ActiveDragState | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const sheetDims = useMemo<SheetDimensionsMm>(
    () => computeSheetDimensionsMm(paperSize, orientation, customWidthMm, customHeightMm),
    [paperSize, orientation, customWidthMm, customHeightMm]
  );

  const resolvedFields = useMemo<ResolvedAccountableField[]>(
    () => resolveTemplateFields(template, calibration),
    [template, calibration]
  );

  const visibleFields = useMemo<ResolvedAccountableField[]>(
    () => resolvedFields.filter((f) => !f.hidden),
    [resolvedFields]
  );

  const selectedField = useMemo<ResolvedAccountableField | null>(
    () => resolvedFields.find((f) => f.id === selectedFieldId) ?? null,
    [resolvedFields, selectedFieldId]
  );

  const scaleFactor = (calibration.scalePercent || 100) / 100;

  // Compute CSS pixel-per-mm ratio so the whole sheet fits crisply inside the preview viewport
  const pxPerMm = useMemo<number>(() => {
    const usableW = Math.max(260, containerWidth - 52);
    const fitPxPerMm = usableW / sheetDims.widthMm;
    if (zoomMode === 'fit') {
      return clampNumber(fitPxPerMm, 1.4, 4.2);
    }
    return clampNumber(3.0 * zoomMode, 1.4, 6.0);
  }, [containerWidth, sheetDims.widthMm, zoomMode]);

  const sheetWidthPx = Math.round(sheetDims.widthMm * pxPerMm);
  const sheetHeightPx = Math.round(sheetDims.heightMm * pxPerMm);

  // Subtle alignment guides when selected field lines up with another visible field
  const alignmentGuides = useMemo<{ xMm: number | null; yMm: number | null }>(() => {
    if (selectedField === null || selectedField.hidden) {
      return { xMm: null, yMm: null };
    }
    let matchedX: number | null = null;
    let matchedY: number | null = null;
    for (const other of visibleFields) {
      if (other.id === selectedField.id) continue;
      if (matchedX === null && Math.abs(other.effectiveLeftMm - selectedField.effectiveLeftMm) <= 0.3) {
        matchedX = other.effectiveLeftMm;
      }
      if (matchedY === null && Math.abs(other.effectiveTopMm - selectedField.effectiveTopMm) <= 0.3) {
        matchedY = other.effectiveTopMm;
      }
      if (matchedX !== null && matchedY !== null) break;
    }
    return { xMm: matchedX, yMm: matchedY };
  }, [selectedField, visibleFields]);

  // Keyboard arrow-key movement & shortcuts on web
  useEffect(() => {
    if (Platform.OS !== 'web' || !keyboardActive || typeof window === 'undefined') return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName.toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return;
        }
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        if (onUndo !== undefined && canUndo) {
          event.preventDefault();
          onUndo();
        }
        return;
      }

      if (event.key === 'Escape') {
        if (selectedFieldId !== null) {
          event.preventDefault();
          onSelectField(null);
        }
        return;
      }

      if (event.key === 'Tab' && visibleFields.length > 0 && selectedFieldId !== null) {
        event.preventDefault();
        const currentIdx = visibleFields.findIndex((f) => f.id === selectedFieldId);
        const nextIdx = event.shiftKey
          ? (currentIdx - 1 + visibleFields.length) % visibleFields.length
          : (currentIdx + 1) % visibleFields.length;
        const nextField = visibleFields[nextIdx];
        if (nextField !== undefined) {
          onSelectField(nextField.id);
        }
        return;
      }

      let dx = 0;
      let dy = 0;
      if (event.key === 'ArrowLeft') dx = -1;
      else if (event.key === 'ArrowRight') dx = 1;
      else if (event.key === 'ArrowUp') dy = -1;
      else if (event.key === 'ArrowDown') dy = 1;
      else return;

      event.preventDefault();
      const step = event.shiftKey ? 5 : event.altKey ? 0.1 : nudgeStepMm;
      const moveX = roundMm(dx * step);
      const moveY = roundMm(dy * step);

      if (selectedFieldId !== null) {
        onNudgeField(selectedFieldId, moveX, moveY);
      } else {
        onNudgeGlobalTray(moveX, moveY);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    keyboardActive,
    selectedFieldId,
    visibleFields,
    nudgeStepMm,
    onSelectField,
    onNudgeField,
    onNudgeGlobalTray,
    onUndo,
    canUndo,
  ]);

  // Global mouse move / up listeners for smooth field dragging & resizing on web
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;

    const snapValue = (mm: number): number => {
      if (snapToHalfMm) {
        return Math.round(mm * 2) / 2;
      }
      return roundMm(mm);
    };

    const handleMouseMove = (event: MouseEvent) => {
      const drag = dragRef.current;
      if (drag === null) return;
      event.preventDefault();

      const deltaPxX = event.clientX - drag.startClientX;
      const deltaPxY = event.clientY - drag.startClientY;
      const deltaMmX = deltaPxX / (drag.pxPerMm * scaleFactor);
      const deltaMmY = deltaPxY / (drag.pxPerMm * scaleFactor);

      if (drag.mode === 'move') {
        onUpdateFieldOverride(drag.fieldId, {
          leftMm: snapValue(drag.initialConfiguredLeftMm + deltaMmX),
          topMm: snapValue(drag.initialConfiguredTopMm + deltaMmY),
        });
      } else {
        onUpdateFieldOverride(drag.fieldId, {
          widthMm: snapValue(Math.max(8, drag.initialWidthMm + deltaMmX)),
          heightMm: snapValue(Math.max(5, drag.initialHeightMm + deltaMmY)),
        });
      }
    };

    const handleMouseUp = () => {
      if (dragRef.current !== null) {
        dragRef.current = null;
        setIsDragging(false);
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [onUpdateFieldOverride, scaleFactor, snapToHalfMm]);

  const handleBackdropFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file === undefined) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setBackdropDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
    event.target.value = '';
  };

  const handleStartFieldDrag = (
    event: React.MouseEvent<HTMLDivElement>,
    field: ResolvedAccountableField,
    mode: 'move' | 'resize'
  ) => {
    event.stopPropagation();
    event.preventDefault();
    onSelectField(field.id);
    dragRef.current = {
      fieldId: field.id,
      mode,
      startClientX: event.clientX,
      startClientY: event.clientY,
      initialConfiguredLeftMm: field.configuredLeftMm,
      initialConfiguredTopMm: field.configuredTopMm,
      initialWidthMm: field.effectiveWidthMm,
      initialHeightMm: field.effectiveHeightMm,
      pxPerMm,
    };
    setIsDragging(true);
  };

  const cycleZoom = (direction: 'in' | 'out') => {
    const steps: Array<number | 'fit'> = [0.75, 'fit', 1.0, 1.25, 1.5];
    const currentIndex = steps.indexOf(zoomMode);
    if (currentIndex < 0) {
      setZoomMode('fit');
      return;
    }
    const nextIdx =
      direction === 'in'
        ? Math.min(steps.length - 1, currentIndex + 1)
        : Math.max(0, currentIndex - 1);
    const nextZoom = steps[nextIdx];
    if (nextZoom !== undefined) {
      setZoomMode(nextZoom);
    }
  };

  // Ruler marks every 10mm
  const xRulerTicks = useMemo<number[]>(() => {
    const ticks: number[] = [];
    for (let mm = 0; mm <= sheetDims.widthMm; mm += 10) {
      ticks.push(mm);
    }
    return ticks;
  }, [sheetDims.widthMm]);

  const yRulerTicks = useMemo<number[]>(() => {
    const ticks: number[] = [];
    for (let mm = 0; mm <= sheetDims.heightMm; mm += 10) {
      ticks.push(mm);
    }
    return ticks;
  }, [sheetDims.heightMm]);

  const isCompactToolbar = windowWidth < 900;

  return (
    <View
      style={[
        styles.wrapper,
        {
          minHeight: minCanvasHeight,
          backgroundColor: isDark ? colors.neutral[900] : '#F1F5F9',
          borderColor: isDark ? colors.neutral[800] : colors.neutral[200],
        },
      ]}
      onLayout={(evt) => {
        const nextWidth = evt.nativeEvent.layout.width;
        if (nextWidth > 0 && Math.abs(nextWidth - containerWidth) > 4) {
          setContainerWidth(nextWidth);
        }
      }}
    >
      {/* Top Interactive Calibration Toolbar */}
      <View
        style={[
          styles.toolbar,
          {
            backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
            borderBottomColor: isDark ? colors.neutral[700] : colors.neutral[200],
          },
        ]}
      >
        {/* Step Size Selector */}
        <View style={styles.toolbarGroup}>
          <Text
            style={[
              styles.toolbarLabel,
              { color: isDark ? colors.neutral[400] : colors.neutral[500] },
            ]}
          >
            STEP:
          </Text>
          {CALIBRATION_STEP_OPTIONS.map((step) => {
            const active = nudgeStepMm === step;
            return (
              <TouchableOpacity
                key={step}
                onPress={() => onChangeNudgeStepMm(step)}
                style={[
                  styles.toolPill,
                  {
                    backgroundColor: active
                      ? colors.brand[600]
                      : isDark
                        ? colors.neutral[900]
                        : colors.neutral[100],
                    borderColor: active
                      ? colors.brand[600]
                      : isDark
                        ? colors.neutral[700]
                        : colors.neutral[300],
                  },
                ]}
                activeOpacity={0.7}
              >
                <Text
                  style={[
                    styles.toolPillText,
                    {
                      color: active
                        ? COLORS.neutral.white
                        : isDark
                          ? colors.neutral[300]
                          : colors.neutral[700],
                      fontWeight: active ? '700' : '500',
                    },
                  ]}
                >
                  {step}mm
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Visual Toggles */}
        <View style={styles.toolbarGroup}>
          <TouchableOpacity
            onPress={() => setShowGrid((v) => !v)}
            style={[
              styles.toolPill,
              {
                backgroundColor: showGrid
                  ? isDark
                    ? colors.brand[900]
                    : colors.brand[50]
                  : isDark
                    ? colors.neutral[900]
                    : colors.neutral[100],
                borderColor: showGrid
                  ? colors.brand[500]
                  : isDark
                    ? colors.neutral[700]
                    : colors.neutral[300],
              },
            ]}
            activeOpacity={0.7}
          >
            <Lucide
              name="grid"
              size={12}
              color={showGrid ? colors.brand[600] : colors.neutral[500]}
            />
            <Text
              style={[
                styles.toolPillText,
                {
                  color: showGrid
                    ? colors.brand[600]
                    : isDark
                      ? colors.neutral[300]
                      : colors.neutral[700],
                },
              ]}
            >
              Grid
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setShowLiveValues((v) => !v)}
            style={[
              styles.toolPill,
              {
                backgroundColor: showLiveValues
                  ? isDark
                    ? colors.brand[900]
                    : colors.brand[50]
                  : isDark
                    ? colors.neutral[900]
                    : colors.neutral[100],
                borderColor: showLiveValues
                  ? colors.brand[500]
                  : isDark
                    ? colors.neutral[700]
                    : colors.neutral[300],
              },
            ]}
            activeOpacity={0.7}
          >
            <Lucide
              name="file-text"
              size={12}
              color={showLiveValues ? colors.brand[600] : colors.neutral[500]}
            />
            <Text
              style={[
                styles.toolPillText,
                {
                  color: showLiveValues
                    ? colors.brand[600]
                    : isDark
                      ? colors.neutral[300]
                      : colors.neutral[700],
                },
              ]}
            >
              {showLiveValues ? 'Live Text' : 'Labels'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setSnapToHalfMm((v) => !v)}
            style={[
              styles.toolPill,
              {
                backgroundColor: snapToHalfMm
                  ? isDark
                    ? colors.brand[900]
                    : colors.brand[50]
                  : isDark
                    ? colors.neutral[900]
                    : colors.neutral[100],
                borderColor: snapToHalfMm
                  ? colors.brand[500]
                  : isDark
                    ? colors.neutral[700]
                    : colors.neutral[300],
              },
            ]}
            activeOpacity={0.7}
          >
            <Text
              style={[
                styles.toolPillText,
                {
                  color: snapToHalfMm
                    ? colors.brand[600]
                    : isDark
                      ? colors.neutral[300]
                      : colors.neutral[700],
                },
              ]}
            >
              Snap 0.5mm
            </Text>
          </TouchableOpacity>

          {/* Optional Blank Form Scan Backdrop (Web) */}
          {Platform.OS === 'web' && (
            <>
              {React.createElement('input', {
                ref: fileInputRef,
                type: 'file',
                accept: 'image/*',
                style: { display: 'none' },
                onChange: handleBackdropFileChange,
              })}
              <TouchableOpacity
                onPress={() => fileInputRef.current?.click()}
                style={[
                  styles.toolPill,
                  {
                    backgroundColor:
                      backdropDataUrl !== null
                        ? isDark
                          ? 'rgba(16, 185, 129, 0.18)'
                          : '#ECFDF5'
                        : isDark
                          ? colors.neutral[900]
                          : colors.neutral[100],
                    borderColor:
                      backdropDataUrl !== null
                        ? '#10B981'
                        : isDark
                          ? colors.neutral[700]
                          : colors.neutral[300],
                  },
                ]}
                activeOpacity={0.7}
              >
                <Lucide
                  name="image"
                  size={12}
                  color={backdropDataUrl !== null ? '#059669' : colors.neutral[500]}
                />
                <Text
                  style={[
                    styles.toolPillText,
                    {
                      color:
                        backdropDataUrl !== null
                          ? '#059669'
                          : isDark
                            ? colors.neutral[300]
                            : colors.neutral[700],
                    },
                  ]}
                >
                  {backdropDataUrl !== null ? 'Change Scan' : 'Upload Scan'}
                </Text>
              </TouchableOpacity>

              {backdropDataUrl !== null && (
                <>
                  <TouchableOpacity
                    onPress={() =>
                      setBackdropOpacity((prev) =>
                        prev >= 0.7 ? 0.2 : roundMm(prev + 0.15)
                      )
                    }
                    style={[
                      styles.toolPill,
                      {
                        backgroundColor: isDark ? colors.neutral[900] : colors.neutral[100],
                        borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.toolPillText,
                        { color: isDark ? colors.neutral[300] : colors.neutral[700] },
                      ]}
                    >
                      Scan {Math.round(backdropOpacity * 100)}%
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setBackdropDataUrl(null)}
                    style={[
                      styles.toolPill,
                      {
                        backgroundColor: isDark ? colors.neutral[900] : '#FEF2F2',
                        borderColor: '#FCA5A5',
                      },
                    ]}
                  >
                    <Lucide name="x" size={12} color="#DC2626" />
                  </TouchableOpacity>
                </>
              )}
            </>
          )}
        </View>

        {/* Zoom & Undo Controls */}
        <View style={styles.toolbarGroup}>
          {onUndo !== undefined && (
            <TouchableOpacity
              onPress={onUndo}
              disabled={!canUndo}
              style={[
                styles.toolPill,
                {
                  opacity: canUndo ? 1 : 0.45,
                  backgroundColor: isDark ? colors.neutral[900] : colors.neutral[100],
                  borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                },
              ]}
              activeOpacity={0.7}
            >
              <Lucide
                name="rotate-ccw"
                size={12}
                color={isDark ? colors.neutral[300] : colors.neutral[700]}
              />
              <Text
                style={[
                  styles.toolPillText,
                  { color: isDark ? colors.neutral[300] : colors.neutral[700] },
                ]}
              >
                Undo
              </Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            onPress={() => cycleZoom('out')}
            style={[
              styles.toolPill,
              {
                backgroundColor: isDark ? colors.neutral[900] : colors.neutral[100],
                borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
              },
            ]}
          >
            <Lucide
              name="zoom-out"
              size={12}
              color={isDark ? colors.neutral[300] : colors.neutral[700]}
            />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setZoomMode('fit')}
            style={[
              styles.toolPill,
              {
                backgroundColor: isDark ? colors.neutral[900] : colors.neutral[100],
                borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
              },
            ]}
          >
            <Text
              style={[
                styles.toolPillText,
                {
                  color: isDark ? colors.neutral[200] : colors.neutral[700],
                  fontFamily: 'monospace',
                },
              ]}
            >
              {getZoomLabel(zoomMode)}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => cycleZoom('in')}
            style={[
              styles.toolPill,
              {
                backgroundColor: isDark ? colors.neutral[900] : colors.neutral[100],
                borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
              },
            ]}
          >
            <Lucide
              name="zoom-in"
              size={12}
              color={isDark ? colors.neutral[300] : colors.neutral[700]}
            />
          </TouchableOpacity>
        </View>
      </View>

      {/* Interactive Keyboard Status Strip */}
      <View
        style={[
          styles.statusStrip,
          {
            backgroundColor: isDark ? 'rgba(30, 58, 138, 0.25)' : '#EFF6FF',
            borderBottomColor: isDark ? colors.neutral[800] : '#DBEAFE',
          },
        ]}
      >
        <Lucide name="move" size={13} color={isDark ? '#93C5FD' : '#2563EB'} />
        <Text
          style={[
            styles.statusStripText,
            { color: isDark ? '#BFDBFE' : '#1E40AF' },
          ]}
          numberOfLines={isCompactToolbar ? 2 : 1}
        >
          {selectedField !== null
            ? `Selected: ${selectedField.label} • X: ${selectedField.effectiveLeftMm.toFixed(1)}mm, Y: ${selectedField.effectiveTopMm.toFixed(1)}mm — Use Arrow Keys (Shift=5mm, Alt=0.1mm) or drag box`
            : 'Click any red-bordered field box to move it with Arrow Keys or mouse drag • Arrow keys without selection nudge the whole page tray'}
        </Text>
      </View>

      {/* Scrollable Millimeter Sheet Viewport */}
      <ScrollView
        style={styles.viewportScroll}
        contentContainerStyle={styles.viewportContent}
        showsVerticalScrollIndicator
        showsHorizontalScrollIndicator
      >
        {Platform.OS === 'web' ? (
          React.createElement(
            'div',
            {
              style: {
                position: 'relative',
                paddingTop: '20px',
                paddingLeft: '26px',
                userSelect: 'none',
                cursor: isDragging ? 'grabbing' : 'default',
              },
            },
            // Top Millimeter Ruler
            React.createElement(
              'div',
              {
                style: {
                  position: 'absolute',
                  top: 0,
                  left: '26px',
                  width: `${sheetWidthPx}px`,
                  height: '18px',
                  borderBottom: '1px solid #94A3B8',
                  backgroundColor: isDark ? '#1E293B' : '#E2E8F0',
                  overflow: 'hidden',
                },
              },
              xRulerTicks.map((mm) =>
                React.createElement(
                  'div',
                  {
                    key: `rx-${mm}`,
                    style: {
                      position: 'absolute',
                      left: `${mm * pxPerMm}px`,
                      top: 0,
                      bottom: 0,
                      borderLeft: '1px solid #94A3B8',
                      paddingLeft: '2px',
                      fontSize: '8px',
                      fontFamily: 'monospace',
                      color: isDark ? '#CBD5E1' : '#475569',
                      lineHeight: '16px',
                    },
                  },
                  mm % 20 === 0 ? `${mm}` : ''
                )
              )
            ),
            // Left Millimeter Ruler
            React.createElement(
              'div',
              {
                style: {
                  position: 'absolute',
                  top: '20px',
                  left: 0,
                  width: '24px',
                  height: `${sheetHeightPx}px`,
                  borderRight: '1px solid #94A3B8',
                  backgroundColor: isDark ? '#1E293B' : '#E2E8F0',
                  overflow: 'hidden',
                },
              },
              yRulerTicks.map((mm) =>
                React.createElement(
                  'div',
                  {
                    key: `ry-${mm}`,
                    style: {
                      position: 'absolute',
                      top: `${mm * pxPerMm}px`,
                      left: 0,
                      right: 0,
                      borderTop: '1px solid #94A3B8',
                      fontSize: '8px',
                      fontFamily: 'monospace',
                      color: isDark ? '#CBD5E1' : '#475569',
                      textAlign: 'right',
                      paddingRight: '2px',
                      lineHeight: '10px',
                    },
                  },
                  mm % 20 === 0 ? `${mm}` : ''
                )
              )
            ),
            // Printable Paper Sheet Surface
            React.createElement(
              'div',
              {
                onClick: () => onSelectField(null),
                style: {
                  position: 'relative',
                  width: `${sheetWidthPx}px`,
                  height: `${sheetHeightPx}px`,
                  backgroundColor: '#FFFFFF',
                  boxShadow: '0 8px 28px rgba(15, 23, 42, 0.22)',
                  border: '1px solid #CBD5E1',
                  overflow: 'hidden',
                  backgroundImage: showGrid
                    ? 'linear-gradient(to right, rgba(148, 163, 184, 0.24) 1px, transparent 1px), linear-gradient(to bottom, rgba(148, 163, 184, 0.24) 1px, transparent 1px)'
                    : 'none',
                  backgroundSize: `${10 * pxPerMm}px ${10 * pxPerMm}px`,
                },
              },
              // Optional Blank Form Reference Backdrop (Local visual aid only — never printed)
              backdropDataUrl !== null
                ? React.createElement('img', {
                    src: backdropDataUrl,
                    alt: 'Blank Accountable Form Reference Scan',
                    draggable: false,
                    style: {
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      objectFit: 'fill',
                      opacity: backdropOpacity,
                      pointerEvents: 'none',
                    },
                  })
                : null,
              // Subtle Ghost Header Guide
              React.createElement(
                'div',
                {
                  style: {
                    position: 'absolute',
                    top: `${(14 + calibration.offsetYmm) * pxPerMm * scaleFactor}px`,
                    left: `${(48 + calibration.offsetXmm) * pxPerMm * scaleFactor}px`,
                    width: `${118 * pxPerMm * scaleFactor}px`,
                    textAlign: 'center',
                    fontFamily: 'Arial, sans-serif',
                    opacity: 0.24,
                    pointerEvents: 'none',
                  },
                },
                React.createElement(
                  'div',
                  {
                    style: {
                      fontSize: `${Math.max(7, 7.5 * pxPerMm * 0.35)}px`,
                      fontWeight: 700,
                      color: '#334155',
                      textTransform: 'uppercase',
                    },
                  },
                  'Republic of the Philippines'
                ),
                React.createElement(
                  'div',
                  {
                    style: {
                      fontSize: `${Math.max(8, 9.5 * pxPerMm * 0.35)}px`,
                      fontWeight: 700,
                      color: '#1E3A8A',
                      textTransform: 'uppercase',
                    },
                  },
                  'National Telecommunications Commission'
                ),
                React.createElement(
                  'div',
                  {
                    style: {
                      fontSize: `${Math.max(8.5, 10.5 * pxPerMm * 0.35)}px`,
                      fontWeight: 700,
                      color: '#0F172A',
                      textTransform: 'uppercase',
                    },
                  },
                  template.code
                )
              ),
              // Alignment Crosshair Guides
              alignmentGuides.xMm !== null
                ? React.createElement('div', {
                    style: {
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      left: `${alignmentGuides.xMm * pxPerMm * scaleFactor}px`,
                      borderLeft: '1px dashed #2563EB',
                      pointerEvents: 'none',
                      zIndex: 15,
                    },
                  })
                : null,
              alignmentGuides.yMm !== null
                ? React.createElement('div', {
                    style: {
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      top: `${alignmentGuides.yMm * pxPerMm * scaleFactor}px`,
                      borderTop: '1px dashed #2563EB',
                      pointerEvents: 'none',
                      zIndex: 15,
                    },
                  })
                : null,
              // Interactive Red Continuous Border Field Boxes
              visibleFields.map((field) => {
                const isSelected = field.id === selectedFieldId;
                const boxLeftPx = field.effectiveLeftMm * pxPerMm * scaleFactor;
                const boxTopPx = field.effectiveTopMm * pxPerMm * scaleFactor;
                const boxWidthPx = Math.max(20, field.effectiveWidthMm * pxPerMm * scaleFactor);
                const boxHeightPx = Math.max(14, field.effectiveHeightMm * pxPerMm * scaleFactor);
                const scaledFontPx = Math.max(
                  8,
                  Math.round(field.effectiveFontSizePt * 0.3528 * pxPerMm * scaleFactor)
                );

                const rawSample = sampleValues?.[field.id] ?? '';
                const sampleText =
                  showLiveValues && rawSample.trim().length > 0
                    ? field.uppercase
                      ? rawSample.toUpperCase()
                      : rawSample
                    : field.label;

                const isPhotoField = field.id === 'applicantPhoto' || field.id === 'photo';
                const isQrField = field.id === 'qrCode';

                return React.createElement(
                  'div',
                  {
                    key: field.id,
                    onMouseDown: (e: React.MouseEvent<HTMLDivElement>) =>
                      handleStartFieldDrag(e, field, 'move'),
                    onClick: (e: React.MouseEvent<HTMLDivElement>) => {
                      e.stopPropagation();
                      onSelectField(field.id);
                    },
                    title: `${field.label} (X: ${field.effectiveLeftMm.toFixed(1)}mm, Y: ${field.effectiveTopMm.toFixed(1)}mm) — Click & use Arrow Keys or drag`,
                    style: {
                      position: 'absolute',
                      left: `${boxLeftPx}px`,
                      top: `${boxTopPx}px`,
                      width: `${boxWidthPx}px`,
                      height: `${boxHeightPx}px`,
                      border: isSelected
                        ? '2px solid #2563EB'
                        : '1.5px solid #DC2626',
                      backgroundColor: isSelected
                        ? 'rgba(37, 99, 235, 0.14)'
                        : field.isModified
                          ? 'rgba(220, 38, 38, 0.12)'
                          : 'rgba(239, 68, 68, 0.06)',
                      boxShadow: isSelected
                        ? '0 0 0 2px rgba(37, 99, 235, 0.25)'
                        : 'none',
                      cursor: isDragging && isSelected ? 'grabbing' : 'grab',
                      boxSizing: 'border-box',
                      padding: '1px 3px',
                      overflow: 'visible',
                      zIndex: isSelected ? 30 : 10,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'center',
                    },
                  },
                  // Floating Coordinate HUD Badge above selected box
                  isSelected
                    ? React.createElement(
                        'div',
                        {
                          style: {
                            position: 'absolute',
                            top: '-20px',
                            left: '-1px',
                            backgroundColor: '#1D4ED8',
                            color: '#FFFFFF',
                            fontSize: '9px',
                            fontFamily: 'monospace',
                            fontWeight: 700,
                            padding: '2px 5px',
                            borderRadius: '3px',
                            whiteSpace: 'nowrap',
                            pointerEvents: 'none',
                            zIndex: 40,
                          },
                        },
                        `${field.label} • X:${field.effectiveLeftMm.toFixed(1)} Y:${field.effectiveTopMm.toFixed(1)}mm`
                      )
                    : null,
                  // Small field ID corner pill on unselected boxes
                  !isSelected
                    ? React.createElement(
                        'div',
                        {
                          style: {
                            position: 'absolute',
                            top: '-10px',
                            left: '0px',
                            backgroundColor: field.isModified ? '#B91C1C' : '#DC2626',
                            color: '#FFFFFF',
                            fontSize: '7.5px',
                            fontFamily: 'monospace',
                            padding: '0px 3px',
                            borderRadius: '2px',
                            whiteSpace: 'nowrap',
                            pointerEvents: 'none',
                            opacity: 0.9,
                          },
                        },
                        field.isModified ? `${field.id}*` : field.id
                      )
                    : null,
                  // Inner Preview Content
                  isPhotoField && showLiveValues && rawSample.trim().length > 0
                    ? React.createElement('img', {
                        src: rawSample,
                        alt: '1x1 Photo Preview',
                        draggable: false,
                        style: {
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover',
                          pointerEvents: 'none',
                        },
                      })
                    : React.createElement(
                        'div',
                        {
                          style: {
                            width: '100%',
                            overflow: 'visible',
                            whiteSpace: 'normal',
                            wordBreak: 'break-word',
                            overflowWrap: 'anywhere',
                            textAlign: isPhotoField || isQrField ? 'center' : (field.textAlign ?? 'left'),
                            fontFamily: field.isMonospace
                              ? '"Courier New", Courier, monospace'
                              : 'Arial, Helvetica, sans-serif',
                            fontSize: `${scaledFontPx}px`,
                            fontWeight: field.fontWeight ?? 'normal',
                            color: showLiveValues ? '#0F172A' : '#991B1B',
                            lineHeight: 1.18,
                            pointerEvents: 'none',
                          },
                        },
                        isPhotoField
                          ? '1" × 1" PHOTO'
                          : isQrField
                            ? 'QR SEAL'
                            : sampleText
                      ),
                  // Bottom-right Resize Handle when selected
                  isSelected
                    ? React.createElement('div', {
                        onMouseDown: (e: React.MouseEvent<HTMLDivElement>) =>
                          handleStartFieldDrag(e, field, 'resize'),
                        title: 'Drag corner to resize box width/height',
                        style: {
                          position: 'absolute',
                          right: '-5px',
                          bottom: '-5px',
                          width: '10px',
                          height: '10px',
                          backgroundColor: '#2563EB',
                          border: '1.5px solid #FFFFFF',
                          borderRadius: '2px',
                          cursor: 'nwse-resize',
                          zIndex: 45,
                        },
                      })
                    : null
                );
              })
            )
          )
        ) : (
          /* Native Mobile / Tablet Interactive Tap Preview */
          <View
            style={[
              styles.nativeSheet,
              {
                width: sheetWidthPx,
                height: sheetHeightPx,
              },
            ]}
          >
            {visibleFields.map((field) => {
              const isSelected = field.id === selectedFieldId;
              return (
                <TouchableOpacity
                  key={field.id}
                  onPress={() => onSelectField(field.id)}
                  style={[
                    styles.nativeFieldBox,
                    {
                      left: field.effectiveLeftMm * pxPerMm * scaleFactor,
                      top: field.effectiveTopMm * pxPerMm * scaleFactor,
                      width: Math.max(24, field.effectiveWidthMm * pxPerMm * scaleFactor),
                      height: Math.max(16, field.effectiveHeightMm * pxPerMm * scaleFactor),
                      borderColor: isSelected ? '#2563EB' : '#DC2626',
                      borderWidth: isSelected ? 2 : 1.5,
                      backgroundColor: isSelected
                        ? 'rgba(37, 99, 235, 0.14)'
                        : 'rgba(239, 68, 68, 0.08)',
                    },
                  ]}
                  activeOpacity={0.75}
                >
                  <Text style={styles.nativeFieldText} numberOfLines={1}>
                    {field.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    flex: 1,
    borderRadius: RADIUS.card,
    borderWidth: 1,
    overflow: 'hidden',
    flexDirection: 'column',
  },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[8],
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[8],
    borderBottomWidth: 1,
  },
  toolbarGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 5,
  },
  toolbarLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.4,
    marginRight: 2,
  },
  toolPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  toolPillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
  },
  statusStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING[12],
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  statusStripText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '600',
    flex: 1,
  },
  viewportScroll: {
    flex: 1,
  },
  viewportContent: {
    padding: SPACING[16],
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  nativeSheet: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    position: 'relative',
    overflow: 'hidden',
  },
  nativeFieldBox: {
    position: 'absolute',
    paddingHorizontal: 3,
    justifyContent: 'center',
  },
  nativeFieldText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 8.5,
    color: '#991B1B',
    fontWeight: '600',
  },
});
