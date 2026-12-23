import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { Controller, UseFormReturn } from 'react-hook-form';
import type { LegacyImportServiceSchemaDto } from '@edge/api';
import {
  COLORS,
  Icon as Lucide,
  RADIUS,
  SHADOWS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
} from '@edge/ui';
import {
  LEGACY_SOURCE_PRESETS,
  LegacyImportConfigValues,
} from '../schemas/legacyImportSchema';
import type { LegacyImportServiceOption } from '../hooks/useLegacyImport';

export interface LegacyImportUploadFormProps {
  form: UseFormReturn<LegacyImportConfigValues>;
  serviceOptions: readonly LegacyImportServiceOption[];
  templateSchema: LegacyImportServiceSchemaDto | null;
  isLoadingSchema: boolean;
  schemaError: string | null;
  isBusy: boolean;
  uploadedFileName: string | null;
  onSelectService: (serviceId: string) => void;
  onSelectVariant: (variantId: string) => void;
  onDownloadTemplate: () => void;
  onPickFile: () => void;
  onDropWebFile: (file: File) => void;
}

export function LegacyImportUploadForm({
  form,
  serviceOptions,
  templateSchema,
  isLoadingSchema,
  schemaError,
  isBusy,
  uploadedFileName,
  onSelectService,
  onSelectVariant,
  onDownloadTemplate,
  onPickFile,
  onDropWebFile,
}: LegacyImportUploadFormProps) {
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isCompact = width < 768;

  const [servicePickerOpen, setServicePickerOpen] = useState(false);
  const [serviceSearch, setServiceSearch] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const dropZoneRef = useRef<View | null>(null);

  const selectedServiceId = form.watch('serviceId');
  const selectedVariantId = form.watch('serviceVariantId');
  const sourceSystem = form.watch('sourceSystem');
  const sourceError = form.formState.errors.sourceSystem?.message;
  const serviceError = form.formState.errors.serviceId?.message;

  const selectedServiceOption = serviceOptions.find((o) => o.id === selectedServiceId) ?? null;
  const filteredServices = serviceOptions.filter((opt) => {
    const q = serviceSearch.trim().toLowerCase();
    return q.length === 0 || opt.label.toLowerCase().includes(q);
  });

  const isUploadLocked = templateSchema === null || isLoadingSchema || isBusy;

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node: unknown = dropZoneRef.current;
    if (!(node instanceof HTMLElement)) return;

    const handleDragOver = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!isUploadLocked) {
        setIsDragging(true);
      }
    };
    const handleDragLeave = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
    };
    const handleDrop = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      if (isUploadLocked) return;
      const file = e.dataTransfer?.files?.[0];
      if (file !== undefined) {
        onDropWebFile(file);
      }
    };

    node.addEventListener('dragover', handleDragOver);
    node.addEventListener('dragleave', handleDragLeave);
    node.addEventListener('drop', handleDrop);
    return () => {
      node.removeEventListener('dragover', handleDragOver);
      node.removeEventListener('dragleave', handleDragLeave);
      node.removeEventListener('drop', handleDrop);
    };
  }, [onDropWebFile, isUploadLocked]);

  const surfaceBg = isDark ? colors.neutral[900] : COLORS.neutral.white;
  const subtleBg = isDark ? colors.neutral[800] : '#F8FAFC';
  const primaryBg = isDark ? colors.brand[600] : colors.brand.primary;

  const requiredScalarCount = templateSchema?.scalarFields.filter((f) => f.isRequired).length ?? 0;

  return (
    <View style={[styles.grid, !isCompact && styles.gridDesktop]}>
      {/* Step 1: Select Service & Download Template */}
      <View
        style={[
          styles.card,
          { backgroundColor: surfaceBg, borderColor: colors.border },
          !isCompact && styles.cardHalf,
        ]}
      >
        <View style={styles.stepHeader}>
          <View style={[styles.stepBadge, { backgroundColor: isDark ? colors.neutral[800] : colors.brand.light }]}>
            <Text style={[styles.stepBadgeText, { color: isDark ? colors.brand[400] : colors.brand.primary }]}>
              1
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>Select Service &amp; Template</Text>
            <Text style={[styles.cardSub, { color: colors.textMuted }]}>
              Generates a Form Builder-matched multi-sheet Excel workbook.
            </Text>
          </View>
        </View>

        {/* Required Service Selector */}
        <View style={[styles.fieldGroup, { zIndex: 40 }]}>
          <Text style={[styles.label, { color: colors.text }]}>Service *</Text>
          <Pressable
            onPress={() => setServicePickerOpen((prev) => !prev)}
            style={[
              styles.dropdownTrigger,
              {
                backgroundColor: subtleBg,
                borderColor:
                  typeof serviceError === 'string' && serviceError.length > 0
                    ? COLORS.semantic.error
                    : colors.border,
              },
              Platform.select({ web: { cursor: 'pointer' } }),
            ]}
          >
            <Text
              style={[
                styles.dropdownText,
                { color: selectedServiceOption !== null ? colors.text : colors.textMuted },
              ]}
              numberOfLines={1}
            >
              {selectedServiceOption !== null ? selectedServiceOption.label : 'Select a service...'}
            </Text>
            <Lucide
              name={servicePickerOpen ? 'chevron-up' : 'chevron-down'}
              size={15}
              color={colors.textMuted}
            />
          </Pressable>

          {servicePickerOpen && (
            <View
              style={[
                styles.dropdownMenu,
                { backgroundColor: surfaceBg, borderColor: colors.border },
              ]}
            >
              <View style={[styles.dropdownSearchShell, { borderBottomColor: colors.border }]}>
                <Lucide name="search" size={13} color={colors.textMuted} />
                <TextInput
                  value={serviceSearch}
                  onChangeText={setServiceSearch}
                  placeholder="Search service code or name..."
                  placeholderTextColor={colors.textMuted}
                  style={[
                    styles.dropdownSearchInput,
                    { color: colors.text },
                    Platform.OS === 'web' ? styles.inputWeb : undefined,
                  ]}
                />
              </View>
              <ScrollView style={styles.dropdownScroll} nestedScrollEnabled>
                {filteredServices.length === 0 ? (
                  <View style={styles.dropdownEmpty}>
                    <Text style={[styles.dropdownOptionText, { color: colors.textMuted }]}>
                      No matching services
                    </Text>
                  </View>
                ) : (
                  filteredServices.map((opt) => {
                    const active = opt.id === selectedServiceId;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => {
                          onSelectService(opt.id);
                          setServicePickerOpen(false);
                          setServiceSearch('');
                        }}
                        style={[
                          styles.dropdownOption,
                          active && {
                            backgroundColor: isDark ? colors.neutral[800] : colors.brand.light,
                          },
                          Platform.select({ web: { cursor: 'pointer' } }),
                        ]}
                      >
                        <Text
                          style={[
                            styles.dropdownOptionText,
                            {
                              color: active
                                ? isDark
                                  ? colors.brand[400]
                                  : colors.brand.primary
                                : colors.text,
                              fontWeight: active ? '700' : '400',
                            },
                          ]}
                          numberOfLines={1}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })
                )}
              </ScrollView>
            </View>
          )}
          {typeof serviceError === 'string' && serviceError.length > 0 && (
            <Text style={styles.errorText}>{serviceError}</Text>
          )}
        </View>

        {/* Transaction Type / Variant Selector (when service has variants) */}
        {templateSchema !== null && templateSchema.variants.length > 0 && (
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: colors.text }]}>Transaction Type</Text>
            <View style={styles.presetRow}>
              {templateSchema.variants.map((variant) => {
                const active =
                  selectedVariantId === variant.id ||
                  (selectedVariantId.length === 0 && templateSchema.selectedVariantId === variant.id);
                return (
                  <Pressable
                    key={variant.id}
                    onPress={() => onSelectVariant(variant.id)}
                    style={[
                      styles.presetChip,
                      {
                        backgroundColor: active
                          ? isDark
                            ? colors.neutral[700]
                            : colors.brand.light
                          : 'transparent',
                        borderColor: active ? primaryBg : colors.border,
                      },
                      Platform.select({ web: { cursor: 'pointer' } }),
                    ]}
                  >
                    <Text
                      style={[
                        styles.presetChipText,
                        {
                          color: active
                            ? isDark
                              ? colors.brand[400]
                              : colors.brand.primary
                            : colors.textMuted,
                        },
                      ]}
                    >
                      {variant.displayName}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}

        {/* Live Form Builder Schema Summary */}
        {isLoadingSchema && (
          <View style={[styles.schemaLoadingBox, { backgroundColor: subtleBg, borderColor: colors.border }]}>
            <ActivityIndicator size="small" color={primaryBg} />
            <Text style={[styles.schemaInfoText, { color: colors.textMuted }]}>
              Loading Form Builder fields...
            </Text>
          </View>
        )}

        {schemaError !== null && !isLoadingSchema && (
          <Text style={styles.errorText}>{schemaError}</Text>
        )}

        {templateSchema !== null && !isLoadingSchema && (
          <View style={[styles.schemaSummaryBox, { backgroundColor: subtleBg, borderColor: colors.border }]}>
            <View style={styles.schemaPillRow}>
              <View style={[styles.schemaPill, { backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral.white, borderColor: colors.border }]}>
                <Lucide name="file-text" size={12} color={isDark ? colors.brand[400] : colors.brand.primary} />
                <Text style={[styles.schemaPillText, { color: colors.text }]}>
                  {templateSchema.scalarFields.length > 0
                    ? `${templateSchema.scalarFields.length} Form Fields${requiredScalarCount > 0 ? ` (${requiredScalarCount} req.)` : ''}`
                    : 'Core Issuance Fields'}
                </Text>
              </View>

              {templateSchema.tabularFields.map((tab) => (
                <View
                  key={tab.fieldId}
                  style={[
                    styles.schemaPill,
                    {
                      backgroundColor: isDark ? 'rgba(59, 130, 246, 0.14)' : '#EFF6FF',
                      borderColor: isDark ? 'rgba(59, 130, 246, 0.35)' : '#BFDBFE',
                    },
                  ]}
                >
                  <Lucide name="layers" size={12} color={isDark ? '#93C5FD' : '#1D4ED8'} />
                  <Text style={[styles.schemaPillText, { color: isDark ? '#93C5FD' : '#1E40AF' }]}>
                    Sheet: {tab.sheetName} ({tab.columns.length} cols)
                  </Text>
                </View>
              ))}
            </View>
            {templateSchema.tabularFields.length > 0 && (
              <Text style={[styles.schemaHintText, { color: colors.textMuted }]}>
                Link multiple equipment or frequency rows to a license using the same Record Key.
              </Text>
            )}
          </View>
        )}

        {/* Source System */}
        <View style={styles.fieldGroup}>
          <Text style={[styles.label, { color: colors.text }]}>Source System</Text>
          <View
            style={[
              styles.inputShell,
              {
                backgroundColor: subtleBg,
                borderColor:
                  typeof sourceError === 'string' && sourceError.length > 0
                    ? COLORS.semantic.error
                    : colors.border,
              },
            ]}
          >
            <Lucide name="database" size={14} color={colors.textMuted} />
            <Controller
              control={form.control}
              name="sourceSystem"
              render={({ field: { onChange, onBlur, value } }) => (
                <TextInput
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  placeholder="e.g., MS Access, Regional Excel"
                  placeholderTextColor={colors.textMuted}
                  style={[
                    styles.input,
                    { color: colors.text },
                    Platform.OS === 'web' ? styles.inputWeb : undefined,
                  ]}
                />
              )}
            />
          </View>
          <View style={styles.presetRow}>
            {LEGACY_SOURCE_PRESETS.map((preset) => {
              const active = sourceSystem.trim().toLowerCase() === preset.toLowerCase();
              return (
                <Pressable
                  key={preset}
                  onPress={() => form.setValue('sourceSystem', preset, { shouldValidate: true })}
                  style={[
                    styles.presetChip,
                    {
                      backgroundColor: active
                        ? isDark
                          ? colors.neutral[700]
                          : colors.brand.light
                        : 'transparent',
                      borderColor: active ? primaryBg : colors.border,
                    },
                    Platform.select({ web: { cursor: 'pointer' } }),
                  ]}
                >
                  <Text
                    style={[
                      styles.presetChipText,
                      {
                        color: active
                          ? isDark
                            ? colors.brand[400]
                            : colors.brand.primary
                          : colors.textMuted,
                      },
                    ]}
                  >
                    {preset}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {typeof sourceError === 'string' && sourceError.length > 0 && (
            <Text style={styles.errorText}>{sourceError}</Text>
          )}
        </View>

        <Pressable
          onPress={onDownloadTemplate}
          disabled={isUploadLocked}
          style={({ pressed }) => [
            styles.downloadBtn,
            {
              backgroundColor: subtleBg,
              borderColor: isUploadLocked ? colors.border : primaryBg,
              opacity: isUploadLocked ? 0.5 : pressed ? 0.85 : 1,
            },
            Platform.select({ web: { cursor: isUploadLocked ? 'auto' : 'pointer' } }),
          ]}
        >
          <Lucide
            name="download"
            size={15}
            color={isUploadLocked ? colors.textMuted : isDark ? colors.brand[400] : colors.brand.primary}
          />
          <Text
            style={[
              styles.downloadBtnText,
              {
                color: isUploadLocked
                  ? colors.textMuted
                  : isDark
                    ? colors.brand[400]
                    : colors.brand.primary,
              },
            ]}
          >
            Download Excel Template (.xlsx)
          </Text>
        </Pressable>
      </View>

      {/* Step 2: Upload Completed File */}
      <View
        style={[
          styles.card,
          { backgroundColor: surfaceBg, borderColor: colors.border },
          !isCompact && styles.cardHalf,
        ]}
      >
        <View style={styles.stepHeader}>
          <View style={[styles.stepBadge, { backgroundColor: isDark ? colors.neutral[800] : colors.brand.light }]}>
            <Text style={[styles.stepBadgeText, { color: isDark ? colors.brand[400] : colors.brand.primary }]}>
              2
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>Upload Completed File</Text>
            <Text style={[styles.cardSub, { color: colors.textMuted }]}>
              Validates service fields, equipment sheets, and duplicates before import.
            </Text>
          </View>
        </View>

        <View
          ref={dropZoneRef}
          style={[
            styles.dropZone,
            {
              backgroundColor: isDragging
                ? isDark
                  ? 'rgba(59, 130, 246, 0.16)'
                  : '#EFF6FF'
                : subtleBg,
              borderColor: isDragging ? primaryBg : colors.border,
              opacity: templateSchema === null ? 0.65 : 1,
            },
          ]}
        >
          <View
            style={[
              styles.uploadIconCircle,
              { backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral.white },
            ]}
          >
            <Lucide
              name={templateSchema === null ? 'lock' : 'upload-cloud'}
              size={24}
              color={
                templateSchema === null
                  ? colors.textMuted
                  : isDark
                    ? colors.brand[400]
                    : colors.brand.primary
              }
            />
          </View>

          <Text style={[styles.dropTitle, { color: colors.text }]}>
            {templateSchema === null
              ? 'Select a service in Step 1 first'
              : uploadedFileName !== null
                ? uploadedFileName
                : 'Drag & drop completed .xlsx or .csv here'}
          </Text>
          <Text style={[styles.dropSub, { color: colors.textMuted }]}>
            {templateSchema === null
              ? 'Upload unlocks once the service Form Builder schema is loaded.'
              : templateSchema.tabularFields.length > 0
                ? `Reads Transactions + ${templateSchema.tabularFields.length} linked sheet(s) automatically.`
                : 'Supports .xlsx workbooks and .csv exports.'}
          </Text>

          <Pressable
            onPress={onPickFile}
            disabled={isUploadLocked}
            style={({ pressed }) => [
              styles.pickBtn,
              {
                backgroundColor: isUploadLocked ? colors.neutral[400] : primaryBg,
                opacity: isUploadLocked ? 0.6 : pressed ? 0.85 : 1,
              },
              Platform.select({ web: { cursor: isUploadLocked ? 'auto' : 'pointer' } }),
            ]}
          >
            <Lucide name="file-plus" size={14} color={COLORS.neutral.white} />
            <Text style={styles.pickBtnText}>
              {uploadedFileName !== null ? 'Choose Different File' : 'Select Excel / CSV File'}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    width: '100%',
    flexDirection: 'column',
    gap: SPACING[16],
    zIndex: 20,
  },
  gridDesktop: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  card: {
    borderRadius: RADIUS.card,
    borderWidth: 1,
    padding: SPACING[16],
    gap: SPACING[12],
    ...SHADOWS.card,
  },
  cardHalf: {
    flex: 1,
    minWidth: 0,
  },
  stepHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[10],
  },
  stepBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  cardTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  cardSub: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
  },
  fieldGroup: {
    gap: 6,
    position: 'relative',
  },
  label: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  inputShell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: SPACING[12],
    height: 40,
  },
  input: {
    flex: 1,
    minWidth: 0,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    borderWidth: 0,
    paddingVertical: 0,
  },
  inputWeb: {
    outlineWidth: 0,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  presetChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.circle,
    borderWidth: 1,
  },
  presetChipText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: '600',
  },
  errorText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: COLORS.semantic.error,
  },
  dropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: SPACING[12],
    height: 40,
  },
  dropdownText: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: '500',
  },
  dropdownMenu: {
    position: 'absolute',
    top: 66,
    left: 0,
    right: 0,
    borderWidth: 1,
    borderRadius: RADIUS.card,
    zIndex: 80,
    elevation: 10,
    overflow: 'hidden',
  },
  dropdownSearchShell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: SPACING[10],
    height: 36,
    borderBottomWidth: 1,
  },
  dropdownSearchInput: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    borderWidth: 0,
  },
  dropdownScroll: {
    maxHeight: 220,
  },
  dropdownEmpty: {
    padding: SPACING[12],
    alignItems: 'center',
  },
  dropdownOption: {
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[8],
  },
  dropdownOptionText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
  },
  schemaLoadingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[8],
  },
  schemaInfoText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '500',
  },
  schemaSummaryBox: {
    borderWidth: 1,
    borderRadius: RADIUS.input,
    padding: SPACING[10],
    gap: 6,
  },
  schemaPillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  schemaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADIUS.circle,
    borderWidth: 1,
  },
  schemaPillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: '600',
  },
  schemaHintText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
  },
  downloadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 42,
    borderRadius: RADIUS.button,
    borderWidth: 1.5,
    marginTop: 'auto',
  },
  downloadBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  dropZone: {
    flex: 1,
    minHeight: 220,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: RADIUS.card,
    padding: SPACING[20],
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING[8],
  },
  uploadIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dropTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  dropSub: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    textAlign: 'center',
  },
  pickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: SPACING[16],
    height: 40,
    borderRadius: RADIUS.button,
    marginTop: 4,
  },
  pickBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.neutral.white,
  },
});
