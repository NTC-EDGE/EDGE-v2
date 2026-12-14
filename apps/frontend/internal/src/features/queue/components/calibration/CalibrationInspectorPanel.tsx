import React, { useMemo, useRef, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { COLORS, Icon as Lucide, RADIUS, SPACING, TYPOGRAPHY, useTheme } from '@edge/ui';
import {
  AccountableFormTemplate,
  DEFAULT_PRINTER_PROFILE_ID,
  FieldCoordinateOverride,
  NamedPrinterProfile,
  PaperSize,
  PrinterCalibration,
} from '../../types/documentPrintTypes';
import {
  ResolvedAccountableField,
  countModifiedFields,
  isCoreRequiredAccountableField,
  resolveTemplateFields,
  roundMm,
} from '../../utils/calibrationGeometry';

const AVAILABLE_PAPER_SIZES: PaperSize[] = ['letter', 'a4', 'folio', 'legal'];

export interface CalibrationInspectorPanelProps {
  template: AccountableFormTemplate;
  eligibleTemplates?: AccountableFormTemplate[];
  onSelectTemplate?: (templateId: string) => void;
  paperSize?: PaperSize;
  onChangePaperSize?: (size: PaperSize) => void;
  printerProfiles: NamedPrinterProfile[];
  activePrinterProfileId: string;
  onSelectPrinterProfile: (printerProfileId: string) => void;
  onCreatePrinterProfile: (name: string, duplicateCurrent: boolean) => void;
  onRenamePrinterProfile: (printerProfileId: string, newName: string) => void;
  onDeletePrinterProfile: (printerProfileId: string) => void;
  onExportPrinterProfile: () => void;
  onImportPrinterProfileJson: (jsonText: string) => void;
  calibration: PrinterCalibration;
  selectedFieldId: string | null;
  onSelectField: (fieldId: string | null) => void;
  onUpdateFieldOverride: (fieldId: string, patch: Partial<FieldCoordinateOverride>) => void;
  onNudgeField: (fieldId: string, deltaXmm: number, deltaYmm: number) => void;
  onResetField: (fieldId: string) => void;
  onChangeOffsetX: (nextValue: number) => void;
  onChangeOffsetY: (nextValue: number) => void;
  onChangeScalePercent: (nextValue: number) => void;
  onResetAll: () => void;
  onSavePreferences: () => void;
  nudgeStepMm: number;
  width?: number;
}

export function CalibrationInspectorPanel({
  template,
  eligibleTemplates,
  onSelectTemplate,
  paperSize,
  onChangePaperSize,
  printerProfiles,
  activePrinterProfileId,
  onSelectPrinterProfile,
  onCreatePrinterProfile,
  onRenamePrinterProfile,
  onDeletePrinterProfile,
  onExportPrinterProfile,
  onImportPrinterProfileJson,
  calibration,
  selectedFieldId,
  onSelectField,
  onUpdateFieldOverride,
  onNudgeField,
  onResetField,
  onChangeOffsetX,
  onChangeOffsetY,
  onChangeScalePercent,
  onResetAll,
  onSavePreferences,
  nudgeStepMm,
  width,
}: CalibrationInspectorPanelProps) {
  const { colors, isDark } = useTheme();
  const [isAddingPrinter, setIsAddingPrinter] = useState<boolean>(false);
  const [newPrinterName, setNewPrinterName] = useState<string>('');
  const [duplicateOnCreate, setDuplicateOnCreate] = useState<boolean>(true);
  const [isRenamingPrinter, setIsRenamingPrinter] = useState<boolean>(false);
  const [renameDraft, setRenameDraft] = useState<string>('');
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const resolvedFields = useMemo<ResolvedAccountableField[]>(
    () => resolveTemplateFields(template, calibration),
    [template, calibration]
  );

  const selectedField = useMemo<ResolvedAccountableField | null>(
    () => resolvedFields.find((f) => f.id === selectedFieldId) ?? null,
    [resolvedFields, selectedFieldId]
  );

  const modifiedFieldCount = useMemo<number>(
    () => countModifiedFields(template, calibration.fieldOverrides),
    [template, calibration.fieldOverrides]
  );

  const activePrinter = useMemo<NamedPrinterProfile | undefined>(
    () => printerProfiles.find((p) => p.id === activePrinterProfileId),
    [printerProfiles, activePrinterProfileId]
  );

  const handleConfirmAddPrinter = () => {
    const trimmed = newPrinterName.trim();
    if (trimmed === '') return;
    onCreatePrinterProfile(trimmed, duplicateOnCreate);
    setNewPrinterName('');
    setIsAddingPrinter(false);
  };

  const handleConfirmRename = () => {
    const trimmed = renameDraft.trim();
    if (trimmed === '') return;
    onRenamePrinterProfile(activePrinterProfileId, trimmed);
    setIsRenamingPrinter(false);
  };

  const handleImportFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file === undefined) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportPrinterProfileJson(reader.result);
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const applyNumericField = (
    fieldId: string,
    key: 'leftMm' | 'topMm' | 'widthMm' | 'heightMm' | 'fontSizePt',
    rawText: string
  ) => {
    const parsed = parseFloat(rawText);
    if (!Number.isFinite(parsed)) return;
    onUpdateFieldOverride(fieldId, { [key]: parsed });
  };

  return (
    <View
      style={[
        styles.panel,
        {
          backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
          borderColor: isDark ? colors.neutral[800] : colors.neutral[200],
        },
        width !== undefined && { width },
      ]}
    >
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {/* 1. Printer Profile Switcher */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionHeaderLeft}>
              <Lucide name="printer" size={13} color={colors.brand[600]} />
              <Text
                style={[
                  styles.sectionHeading,
                  { color: isDark ? colors.neutral[200] : colors.neutral[800] },
                ]}
              >
                PRINTER PROFILE
              </Text>
            </View>
            <View style={styles.inlineIconActions}>
              <TouchableOpacity
                onPress={() => {
                  setIsAddingPrinter((prev) => !prev);
                  setIsRenamingPrinter(false);
                }}
                style={[
                  styles.miniActionBtn,
                  {
                    backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
                    borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                  },
                ]}
                activeOpacity={0.7}
              >
                <Lucide name="plus" size={11} color={colors.brand[600]} />
                <Text style={[styles.miniActionText, { color: colors.brand[600] }]}>Add</Text>
              </TouchableOpacity>
              {Platform.OS === 'web' && (
                <>
                  {React.createElement('input', {
                    ref: importInputRef,
                    type: 'file',
                    accept: 'application/json,.json',
                    style: { display: 'none' },
                    onChange: handleImportFileChange,
                  })}
                  <TouchableOpacity
                    onPress={onExportPrinterProfile}
                    style={[
                      styles.miniActionBtn,
                      {
                        backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
                        borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                      },
                    ]}
                    activeOpacity={0.7}
                  >
                    <Lucide
                      name="download"
                      size={11}
                      color={isDark ? colors.neutral[300] : colors.neutral[700]}
                    />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => importInputRef.current?.click()}
                    style={[
                      styles.miniActionBtn,
                      {
                        backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
                        borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                      },
                    ]}
                    activeOpacity={0.7}
                  >
                    <Lucide
                      name="upload"
                      size={11}
                      color={isDark ? colors.neutral[300] : colors.neutral[700]}
                    />
                  </TouchableOpacity>
                </>
              )}
            </View>
          </View>

          <View style={styles.chipWrap}>
            {printerProfiles.map((profile) => {
              const active = profile.id === activePrinterProfileId;
              return (
                <TouchableOpacity
                  key={profile.id}
                  onPress={() => onSelectPrinterProfile(profile.id)}
                  style={[
                    styles.profileChip,
                    {
                      backgroundColor: active
                        ? isDark
                          ? colors.brand[900]
                          : colors.brand[50]
                        : isDark
                          ? colors.neutral[800]
                          : COLORS.neutral.white,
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
                      styles.profileChipText,
                      {
                        color: active
                          ? isDark
                            ? colors.brand[300]
                            : colors.brand[700]
                          : isDark
                            ? colors.neutral[300]
                            : colors.neutral[700],
                        fontWeight: active ? '700' : '500',
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {profile.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Rename / Delete Custom Printer Actions */}
          {activePrinter !== undefined &&
            activePrinter.id !== DEFAULT_PRINTER_PROFILE_ID &&
            !isRenamingPrinter && (
              <View style={styles.printerManageRow}>
                <TouchableOpacity
                  onPress={() => {
                    setRenameDraft(activePrinter.name);
                    setIsRenamingPrinter(true);
                    setIsAddingPrinter(false);
                  }}
                  style={styles.textLinkBtn}
                >
                  <Lucide name="edit-2" size={11} color={colors.brand[600]} />
                  <Text style={[styles.textLinkLabel, { color: colors.brand[600] }]}>Rename</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => onDeletePrinterProfile(activePrinter.id)}
                  style={styles.textLinkBtn}
                >
                  <Lucide name="trash-2" size={11} color="#DC2626" />
                  <Text style={[styles.textLinkLabel, { color: '#DC2626' }]}>Delete</Text>
                </TouchableOpacity>
              </View>
            )}

          {isRenamingPrinter && (
            <View style={styles.inlineFormBox}>
              <TextInput
                value={renameDraft}
                onChangeText={setRenameDraft}
                placeholder="Printer profile name"
                placeholderTextColor={colors.neutral[400]}
                style={[
                  styles.inlineInput,
                  {
                    backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
                    borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                    color: isDark ? colors.neutral[100] : colors.neutral[900],
                  },
                ]}
              />
              <View style={styles.inlineFormActions}>
                <TouchableOpacity
                  onPress={() => setIsRenamingPrinter(false)}
                  style={[styles.smallBtn, { borderColor: colors.neutral[300] }]}
                >
                  <Text style={styles.smallBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleConfirmRename}
                  style={[styles.smallPrimaryBtn, { backgroundColor: colors.brand[600] }]}
                >
                  <Text style={styles.smallPrimaryBtnText}>Save Name</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {isAddingPrinter && (
            <View
              style={[
                styles.inlineFormBox,
                {
                  backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
                  borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
                },
              ]}
            >
              <TextInput
                value={newPrinterName}
                onChangeText={setNewPrinterName}
                placeholder="e.g., Epson LQ-310 Counter 1"
                placeholderTextColor={colors.neutral[400]}
                style={[
                  styles.inlineInput,
                  {
                    backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                    borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                    color: isDark ? colors.neutral[100] : colors.neutral[900],
                  },
                ]}
              />
              <TouchableOpacity
                onPress={() => setDuplicateOnCreate((v) => !v)}
                style={styles.checkboxRow}
              >
                <View
                  style={[
                    styles.checkboxBox,
                    {
                      backgroundColor: duplicateOnCreate ? colors.brand[600] : 'transparent',
                      borderColor: duplicateOnCreate ? colors.brand[600] : colors.neutral[400],
                    },
                  ]}
                >
                  {duplicateOnCreate && <Lucide name="check" size={10} color="#FFFFFF" />}
                </View>
                <Text
                  style={[
                    styles.checkboxLabel,
                    { color: isDark ? colors.neutral[300] : colors.neutral[600] },
                  ]}
                >
                  Copy current printer calibration
                </Text>
              </TouchableOpacity>
              <View style={styles.inlineFormActions}>
                <TouchableOpacity
                  onPress={() => setIsAddingPrinter(false)}
                  style={[styles.smallBtn, { borderColor: colors.neutral[300] }]}
                >
                  <Text style={styles.smallBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleConfirmAddPrinter}
                  style={[styles.smallPrimaryBtn, { backgroundColor: colors.brand[600] }]}
                >
                  <Text style={styles.smallPrimaryBtnText}>Create Printer</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>

        {/* 2. Optional Template & Paper Size Selector */}
        {eligibleTemplates !== undefined &&
          eligibleTemplates.length > 1 &&
          onSelectTemplate !== undefined && (
            <View style={styles.sectionBlock}>
              <Text
                style={[
                  styles.sectionHeading,
                  { color: isDark ? colors.neutral[300] : colors.neutral[700] },
                ]}
              >
                FORM TEMPLATE
              </Text>
              <View style={styles.chipWrap}>
                {eligibleTemplates.map((tmpl) => {
                  const active = tmpl.id === template.id;
                  return (
                    <TouchableOpacity
                      key={tmpl.id}
                      onPress={() => onSelectTemplate(tmpl.id)}
                      style={[
                        styles.profileChip,
                        {
                          backgroundColor: active
                            ? isDark
                              ? 'rgba(217, 119, 6, 0.18)'
                              : '#FEF3C7'
                            : isDark
                              ? colors.neutral[800]
                              : COLORS.neutral.white,
                          borderColor: active
                            ? '#D97706'
                            : isDark
                              ? colors.neutral[700]
                              : colors.neutral[300],
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.profileChipText,
                          {
                            color: active
                              ? '#B45309'
                              : isDark
                                ? colors.neutral[300]
                                : colors.neutral[700],
                            fontWeight: active ? '700' : '500',
                          },
                        ]}
                      >
                        {tmpl.code}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

        {paperSize !== undefined && onChangePaperSize !== undefined && (
          <View style={styles.sectionBlock}>
            <Text
              style={[
                styles.sectionHeading,
                { color: isDark ? colors.neutral[300] : colors.neutral[700] },
              ]}
            >
              PAPER SIZE
            </Text>
            <View style={styles.chipWrap}>
              {AVAILABLE_PAPER_SIZES.map((sizeKey) => {
                const active = paperSize === sizeKey;
                return (
                  <TouchableOpacity
                    key={sizeKey}
                    onPress={() => onChangePaperSize(sizeKey)}
                    style={[
                      styles.profileChip,
                      {
                        backgroundColor: active
                          ? isDark
                            ? colors.brand[900]
                            : colors.brand[50]
                          : isDark
                            ? colors.neutral[800]
                            : COLORS.neutral.white,
                        borderColor: active
                          ? colors.brand[600]
                          : isDark
                            ? colors.neutral[700]
                            : colors.neutral[300],
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.profileChipText,
                        {
                          color: active
                            ? colors.brand[600]
                            : isDark
                              ? colors.neutral[300]
                              : colors.neutral[700],
                          fontWeight: active ? '700' : '500',
                        },
                      ]}
                    >
                      {sizeKey.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        {/* 3. Field Selector & Selected Field Inspector */}
        <View
          style={[
            styles.sectionCard,
            {
              backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
              borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
            },
          ]}
        >
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionHeaderLeft}>
              <Lucide name="map-pin" size={13} color="#DC2626" />
              <Text
                style={[
                  styles.sectionHeading,
                  { color: isDark ? colors.neutral[200] : colors.neutral[800] },
                ]}
              >
                FIELD POSITIONING ({resolvedFields.length})
              </Text>
            </View>
            {modifiedFieldCount > 0 && (
              <View style={styles.modifiedBadge}>
                <Text style={styles.modifiedBadgeText}>{modifiedFieldCount} adjusted</Text>
              </View>
            )}
          </View>

          {/* Compact Field List */}
          <ScrollView style={styles.fieldListScroll} nestedScrollEnabled>
            <View style={styles.fieldListWrap}>
              {resolvedFields.map((field) => {
                const active = field.id === selectedFieldId;
                return (
                  <TouchableOpacity
                    key={field.id}
                    onPress={() => onSelectField(active ? null : field.id)}
                    style={[
                      styles.fieldListRow,
                      {
                        backgroundColor: active
                          ? isDark
                            ? 'rgba(37, 99, 235, 0.25)'
                            : '#EFF6FF'
                          : 'transparent',
                        borderColor: active
                          ? '#2563EB'
                          : isDark
                            ? colors.neutral[700]
                            : colors.neutral[200],
                      },
                    ]}
                    activeOpacity={0.7}
                  >
                    <View style={styles.fieldListLeft}>
                      <View
                        style={[
                          styles.statusDot,
                          {
                            backgroundColor: field.hidden
                              ? '#94A3B8'
                              : field.isModified
                                ? '#D97706'
                                : '#DC2626',
                          },
                        ]}
                      />
                      <Text
                        style={[
                          styles.fieldListLabel,
                          {
                            color: isDark ? colors.neutral[200] : colors.neutral[800],
                            textDecorationLine: field.hidden ? 'line-through' : 'none',
                            fontWeight: active ? '700' : '500',
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {field.label}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.fieldListCoord,
                        { color: isDark ? colors.neutral[400] : colors.neutral[500] },
                      ]}
                    >
                      {field.effectiveLeftMm.toFixed(1)}, {field.effectiveTopMm.toFixed(1)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>

          {/* Selected Field Precision Controls + On-Screen D-Pad */}
          {selectedField !== null ? (
            <View
              style={[
                styles.selectedInspector,
                {
                  borderTopColor: isDark ? colors.neutral[700] : colors.neutral[200],
                },
              ]}
            >
              <View style={styles.sectionHeaderRow}>
                <Text
                  style={[
                    styles.selectedFieldTitle,
                    { color: isDark ? '#93C5FD' : '#1D4ED8' },
                  ]}
                  numberOfLines={1}
                >
                  {selectedField.label}
                </Text>
                <View style={styles.inlineIconActions}>
                  {isCoreRequiredAccountableField(selectedField.id) ? (
                    <View
                      style={[
                        styles.miniActionBtn,
                        {
                          backgroundColor: isDark ? colors.neutral[900] : '#EFF6FF',
                          borderColor: isDark ? colors.neutral[700] : '#BFDBFE',
                        },
                      ]}
                    >
                      <Lucide name="eye" size={11} color="#2563EB" />
                      <Text
                        style={[
                          styles.miniActionText,
                          { color: isDark ? '#93C5FD' : '#1D4ED8' },
                        ]}
                      >
                        Required
                      </Text>
                    </View>
                  ) : (
                    <TouchableOpacity
                      onPress={() =>
                        onUpdateFieldOverride(selectedField.id, {
                          hidden: !selectedField.hidden,
                        })
                      }
                      style={[
                        styles.miniActionBtn,
                        {
                          backgroundColor: isDark ? colors.neutral[900] : colors.neutral[100],
                          borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                        },
                      ]}
                    >
                      <Lucide
                        name={selectedField.hidden ? 'eye-off' : 'eye'}
                        size={11}
                        color={selectedField.hidden ? '#DC2626' : colors.neutral[600]}
                      />
                      <Text
                        style={[
                          styles.miniActionText,
                          { color: isDark ? colors.neutral[300] : colors.neutral[700] },
                        ]}
                      >
                        {selectedField.hidden ? 'Hidden' : 'Visible'}
                      </Text>
                    </TouchableOpacity>
                  )}

                  {selectedField.isModified && (
                    <TouchableOpacity
                      onPress={() => onResetField(selectedField.id)}
                      style={[
                        styles.miniActionBtn,
                        {
                          backgroundColor: isDark ? colors.neutral[900] : '#FEF2F2',
                          borderColor: '#FCA5A5',
                        },
                      ]}
                    >
                      <Text style={[styles.miniActionText, { color: '#DC2626' }]}>Reset</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              {/* On-Screen Directional D-Pad */}
              <View style={styles.dpadSection}>
                <View style={styles.dpadColumn}>
                  <TouchableOpacity
                    onPress={() => onNudgeField(selectedField.id, 0, -nudgeStepMm)}
                    style={[
                      styles.dpadBtn,
                      {
                        backgroundColor: isDark ? colors.neutral[900] : colors.neutral[100],
                        borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                      },
                    ]}
                  >
                    <Lucide
                      name="arrow-up"
                      size={14}
                      color={isDark ? colors.neutral[100] : colors.neutral[800]}
                    />
                  </TouchableOpacity>
                  <View style={styles.dpadMiddleRow}>
                    <TouchableOpacity
                      onPress={() => onNudgeField(selectedField.id, -nudgeStepMm, 0)}
                      style={[
                        styles.dpadBtn,
                        {
                          backgroundColor: isDark ? colors.neutral[900] : colors.neutral[100],
                          borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                        },
                      ]}
                    >
                      <Lucide
                        name="arrow-left"
                        size={14}
                        color={isDark ? colors.neutral[100] : colors.neutral[800]}
                      />
                    </TouchableOpacity>
                    <View
                      style={[
                        styles.dpadCenterBadge,
                        {
                          backgroundColor: isDark ? colors.brand[900] : colors.brand[50],
                          borderColor: colors.brand[400],
                        },
                      ]}
                    >
                      <Text style={[styles.dpadCenterText, { color: colors.brand[600] }]}>
                        {nudgeStepMm}mm
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => onNudgeField(selectedField.id, nudgeStepMm, 0)}
                      style={[
                        styles.dpadBtn,
                        {
                          backgroundColor: isDark ? colors.neutral[900] : colors.neutral[100],
                          borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                        },
                      ]}
                    >
                      <Lucide
                        name="arrow-right"
                        size={14}
                        color={isDark ? colors.neutral[100] : colors.neutral[800]}
                      />
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity
                    onPress={() => onNudgeField(selectedField.id, 0, nudgeStepMm)}
                    style={[
                      styles.dpadBtn,
                      {
                        backgroundColor: isDark ? colors.neutral[900] : colors.neutral[100],
                        borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                      },
                    ]}
                  >
                    <Lucide
                      name="arrow-down"
                      size={14}
                      color={isDark ? colors.neutral[100] : colors.neutral[800]}
                    />
                  </TouchableOpacity>
                </View>

                {/* Direct Numeric Coordinates */}
                <View style={styles.numericGrid}>
                  <View style={styles.numFieldWrap}>
                    <Text style={styles.numFieldLabel}>Left X (mm)</Text>
                    <TextInput
                      key={`x-${selectedField.id}-${selectedField.configuredLeftMm}`}
                      defaultValue={String(selectedField.configuredLeftMm)}
                      onEndEditing={(e) =>
                        applyNumericField(selectedField.id, 'leftMm', e.nativeEvent.text)
                      }
                      keyboardType="numeric"
                      style={[
                        styles.numInput,
                        {
                          backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                          borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                          color: isDark ? colors.neutral[100] : colors.neutral[900],
                        },
                      ]}
                    />
                  </View>
                  <View style={styles.numFieldWrap}>
                    <Text style={styles.numFieldLabel}>Top Y (mm)</Text>
                    <TextInput
                      key={`y-${selectedField.id}-${selectedField.configuredTopMm}`}
                      defaultValue={String(selectedField.configuredTopMm)}
                      onEndEditing={(e) =>
                        applyNumericField(selectedField.id, 'topMm', e.nativeEvent.text)
                      }
                      keyboardType="numeric"
                      style={[
                        styles.numInput,
                        {
                          backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                          borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                          color: isDark ? colors.neutral[100] : colors.neutral[900],
                        },
                      ]}
                    />
                  </View>
                  <View style={styles.numFieldWrap}>
                    <Text style={styles.numFieldLabel}>Width (mm)</Text>
                    <TextInput
                      key={`w-${selectedField.id}-${selectedField.effectiveWidthMm}`}
                      defaultValue={String(selectedField.effectiveWidthMm)}
                      onEndEditing={(e) =>
                        applyNumericField(selectedField.id, 'widthMm', e.nativeEvent.text)
                      }
                      keyboardType="numeric"
                      style={[
                        styles.numInput,
                        {
                          backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                          borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                          color: isDark ? colors.neutral[100] : colors.neutral[900],
                        },
                      ]}
                    />
                  </View>
                  <View style={styles.numFieldWrap}>
                    <Text style={styles.numFieldLabel}>Font (pt)</Text>
                    <TextInput
                      key={`f-${selectedField.id}-${selectedField.effectiveFontSizePt}`}
                      defaultValue={String(selectedField.effectiveFontSizePt)}
                      onEndEditing={(e) =>
                        applyNumericField(selectedField.id, 'fontSizePt', e.nativeEvent.text)
                      }
                      keyboardType="numeric"
                      style={[
                        styles.numInput,
                        {
                          backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                          borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                          color: isDark ? colors.neutral[100] : colors.neutral[900],
                        },
                      ]}
                    />
                  </View>
                </View>
              </View>
            </View>
          ) : (
            <Text
              style={[
                styles.selectHintText,
                { color: isDark ? colors.neutral[400] : colors.neutral[500] },
              ]}
            >
              Click a field above or on the red-bordered preview to adjust its exact X/Y coordinates with arrow keys.
            </Text>
          )}
        </View>

        {/* 4. Global Hardware Tray Calibration (Shifts Entire Sheet) */}
        <View
          style={[
            styles.sectionCard,
            {
              backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
              borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
            },
          ]}
        >
          <View style={styles.sectionHeaderLeft}>
            <Lucide name="sliders" size={13} color="#059669" />
            <Text
              style={[
                styles.sectionHeading,
                { color: isDark ? colors.neutral[200] : colors.neutral[800] },
              ]}
            >
              GLOBAL TRAY SHIFT (ALL FIELDS)
            </Text>
          </View>

          <View style={styles.nudgeControlRow}>
            <Text style={[styles.nudgeLabel, { color: isDark ? colors.neutral[300] : colors.neutral[700] }]}>
              Tray X
            </Text>
            <View style={styles.nudgeBtnGroup}>
              <TouchableOpacity
                onPress={() => onChangeOffsetX(roundMm(calibration.offsetXmm - 5))}
                style={styles.nudgeBtn}
              >
                <Text style={styles.nudgeBtnText}>-5</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => onChangeOffsetX(roundMm(calibration.offsetXmm - 0.5))}
                style={styles.nudgeBtn}
              >
                <Text style={styles.nudgeBtnText}>-0.5</Text>
              </TouchableOpacity>
              <View style={styles.nudgeValueDisplay}>
                <Text
                  style={[
                    styles.nudgeValueText,
                    { color: calibration.offsetXmm !== 0 ? colors.brand[600] : '#334155' },
                  ]}
                >
                  {calibration.offsetXmm > 0 ? `+${calibration.offsetXmm}` : calibration.offsetXmm}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => onChangeOffsetX(roundMm(calibration.offsetXmm + 0.5))}
                style={styles.nudgeBtn}
              >
                <Text style={styles.nudgeBtnText}>+0.5</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => onChangeOffsetX(roundMm(calibration.offsetXmm + 5))}
                style={styles.nudgeBtn}
              >
                <Text style={styles.nudgeBtnText}>+5</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.nudgeControlRow}>
            <Text style={[styles.nudgeLabel, { color: isDark ? colors.neutral[300] : colors.neutral[700] }]}>
              Tray Y
            </Text>
            <View style={styles.nudgeBtnGroup}>
              <TouchableOpacity
                onPress={() => onChangeOffsetY(roundMm(calibration.offsetYmm - 5))}
                style={styles.nudgeBtn}
              >
                <Text style={styles.nudgeBtnText}>-5</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => onChangeOffsetY(roundMm(calibration.offsetYmm - 0.5))}
                style={styles.nudgeBtn}
              >
                <Text style={styles.nudgeBtnText}>-0.5</Text>
              </TouchableOpacity>
              <View style={styles.nudgeValueDisplay}>
                <Text
                  style={[
                    styles.nudgeValueText,
                    { color: calibration.offsetYmm !== 0 ? colors.brand[600] : '#334155' },
                  ]}
                >
                  {calibration.offsetYmm > 0 ? `+${calibration.offsetYmm}` : calibration.offsetYmm}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => onChangeOffsetY(roundMm(calibration.offsetYmm + 0.5))}
                style={styles.nudgeBtn}
              >
                <Text style={styles.nudgeBtnText}>+0.5</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => onChangeOffsetY(roundMm(calibration.offsetYmm + 5))}
                style={styles.nudgeBtn}
              >
                <Text style={styles.nudgeBtnText}>+5</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.nudgeControlRow}>
            <Text style={[styles.nudgeLabel, { color: isDark ? colors.neutral[300] : colors.neutral[700] }]}>
              Scale %
            </Text>
            <View style={styles.nudgeBtnGroup}>
              <TouchableOpacity
                onPress={() =>
                  onChangeScalePercent(Math.max(85, roundMm((calibration.scalePercent || 100) - 1)))
                }
                style={styles.nudgeBtn}
              >
                <Text style={styles.nudgeBtnText}>-1%</Text>
              </TouchableOpacity>
              <View style={styles.nudgeValueDisplay}>
                <Text
                  style={[
                    styles.nudgeValueText,
                    { color: calibration.scalePercent !== 100 ? colors.brand[600] : '#334155' },
                  ]}
                >
                  {calibration.scalePercent || 100}%
                </Text>
              </View>
              <TouchableOpacity
                onPress={() =>
                  onChangeScalePercent(Math.min(115, roundMm((calibration.scalePercent || 100) + 1)))
                }
                style={styles.nudgeBtn}
              >
                <Text style={styles.nudgeBtnText}>+1%</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* 5. Footer Actions */}
        <View style={styles.actionRow}>
          <TouchableOpacity
            onPress={onResetAll}
            style={[
              styles.resetBtn,
              {
                backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
                borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
              },
            ]}
            activeOpacity={0.7}
          >
            <Text
              style={[
                styles.resetBtnText,
                { color: isDark ? colors.neutral[300] : colors.neutral[700] },
              ]}
            >
              Reset All
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={onSavePreferences}
            style={[styles.saveBtn, { backgroundColor: colors.brand[600] }]}
            activeOpacity={0.8}
          >
            <Lucide name="save" size={13} color={COLORS.neutral.white} />
            <Text style={styles.saveBtnText}>Save Calibration</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    borderRadius: RADIUS.card,
    borderWidth: 1,
    overflow: 'hidden',
    maxHeight: 680,
  },
  scrollContent: {
    padding: SPACING[12],
    gap: SPACING[12],
  },
  sectionBlock: {
    gap: 6,
  },
  sectionCard: {
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    padding: SPACING[10],
    gap: SPACING[8],
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  sectionHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionHeading: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  inlineIconActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  miniActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 4,
    borderWidth: 1,
  },
  miniActionText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: '600',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  profileChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    maxWidth: 180,
  },
  profileChipText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
  },
  printerManageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 2,
  },
  textLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  textLinkLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '600',
  },
  inlineFormBox: {
    padding: 8,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    gap: 6,
    marginTop: 4,
  },
  inlineInput: {
    borderWidth: 1,
    borderRadius: 5,
    paddingHorizontal: 8,
    paddingVertical: 5,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  checkboxBox: {
    width: 14,
    height: 14,
    borderRadius: 3,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
  },
  inlineFormActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 6,
  },
  smallBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    borderWidth: 1,
  },
  smallBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: '#64748B',
    fontWeight: '600',
  },
  smallPrimaryBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 4,
  },
  smallPrimaryBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  modifiedBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
  },
  modifiedBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: '700',
    color: '#B45309',
  },
  fieldListScroll: {
    maxHeight: 145,
  },
  fieldListWrap: {
    gap: 4,
  },
  fieldListRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 5,
    borderWidth: 1,
    gap: 6,
  },
  fieldListLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  fieldListLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    flex: 1,
  },
  fieldListCoord: {
    fontFamily: 'monospace',
    fontSize: 10,
  },
  selectedInspector: {
    borderTopWidth: 1,
    paddingTop: 8,
    gap: 8,
  },
  selectedFieldTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  dpadSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dpadColumn: {
    alignItems: 'center',
    gap: 3,
  },
  dpadMiddleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  dpadBtn: {
    width: 28,
    height: 28,
    borderRadius: 5,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dpadCenterBadge: {
    minWidth: 36,
    height: 24,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  dpadCenterText: {
    fontFamily: 'monospace',
    fontSize: 9.5,
    fontWeight: '700',
  },
  numericGrid: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  numFieldWrap: {
    width: '47%',
    gap: 2,
  },
  numFieldLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 9.5,
    fontWeight: '600',
    color: '#64748B',
  },
  numInput: {
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 3,
    fontFamily: 'monospace',
    fontSize: 11.5,
    fontWeight: '700',
  },
  selectHintText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    lineHeight: 15,
  },
  nudgeControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  nudgeLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: '600',
  },
  nudgeBtnGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  nudgeBtn: {
    backgroundColor: '#E2E8F0',
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderRadius: 4,
  },
  nudgeBtnText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#334155',
  },
  nudgeValueDisplay: {
    minWidth: 46,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 4,
    paddingVertical: 3,
    paddingHorizontal: 4,
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
  },
  nudgeValueText: {
    fontFamily: 'monospace',
    fontSize: 11,
    fontWeight: '700',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 2,
  },
  resetBtn: {
    flex: 1,
    paddingVertical: SPACING[8],
    borderRadius: RADIUS.button,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  saveBtn: {
    flex: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: SPACING[8],
    borderRadius: RADIUS.button,
  },
  saveBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.neutral.white,
  },
});
