import React, { useState } from 'react';
import {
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
import { COLORS, Icon as Lucide, RADIUS, SPACING, TYPOGRAPHY, useTheme } from '@edge/ui';
import type { InternalVerificationStatusFilter, RegionOption } from '@edge/api';
import {
  DOCUMENT_TYPE_FILTERS,
  DocumentTypeFilter,
  LicenseVerificationSearchValues,
  VERIFICATION_STATUS_FILTERS,
} from '../schemas/licenseVerificationSchema';

export interface LicenseVerificationSearchFormProps {
  form: UseFormReturn<LicenseVerificationSearchValues>;
  isSearching: boolean;
  isCameraActive: boolean;
  isStartingCamera: boolean;
  isScanningImage: boolean;
  hasSearched: boolean;
  regionOptions: readonly RegionOption[];
  onSubmit: () => void;
  onToggleCamera: () => void;
  onUploadQrImage: () => void;
  onSelectDocumentType: (docType: DocumentTypeFilter) => void;
  onSelectStatus: (status: InternalVerificationStatusFilter) => void;
  onSelectRegionId: (regionId: string) => void;
  onClear: () => void;
}

export function LicenseVerificationSearchForm({
  form,
  isSearching,
  isCameraActive,
  isStartingCamera,
  isScanningImage,
  hasSearched,
  regionOptions,
  onSubmit,
  onToggleCamera,
  onUploadQrImage,
  onSelectDocumentType,
  onSelectStatus,
  onSelectRegionId,
  onClear,
}: LicenseVerificationSearchFormProps) {
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isCompact = width < 720;

  const [regionPickerOpen, setRegionPickerOpen] = useState(false);

  const selectedDocType = form.watch('documentType');
  const selectedStatus = form.watch('status');
  const selectedRegionId = form.watch('regionId');
  const queryValue = form.watch('query');
  const queryError = form.formState.errors.query?.message;

  const selectedRegionLabel =
    selectedRegionId.length > 0
      ? regionOptions.find((r) => r.id === selectedRegionId)?.label ?? 'Selected Region'
      : 'All Regions';

  const primaryBg = isDark ? colors.brand[600] : colors.brand.primary;
  const surfaceBg = isDark ? colors.neutral[900] : COLORS.neutral.white;
  const subtleBg = isDark ? colors.neutral[800] : colors.neutral[50];

  return (
    <View style={styles.wrapper}>
      {/* Search Input Row */}
      <View style={[styles.searchRow, isCompact && styles.searchRowCompact]}>
        <View
          style={[
            styles.inputShell,
            {
              backgroundColor: surfaceBg,
              borderColor:
                typeof queryError === 'string' && queryError.length > 0
                  ? COLORS.semantic.error
                  : colors.border,
            },
          ]}
        >
          <Lucide name="search" size={16} color={colors.textMuted} />
          <Controller
            control={form.control}
            name="query"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                onSubmitEditing={onSubmit}
                returnKeyType="search"
                placeholder="License, permit, certificate, accreditation no., call sign, QR code, or name..."
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={[
                  styles.textInput,
                  { color: colors.text },
                  Platform.OS === 'web' ? styles.textInputWeb : undefined,
                ]}
              />
            )}
          />
          {queryValue.length > 0 && (
            <Pressable
              onPress={onClear}
              accessibilityLabel="Clear search"
              style={({ pressed }) => [
                styles.clearIconBtn,
                pressed && { opacity: 0.7 },
                Platform.select({ web: { cursor: 'pointer' } }),
              ]}
            >
              <Lucide name="x" size={14} color={colors.textMuted} />
            </Pressable>
          )}
        </View>

        <View style={[styles.actionsRow, isCompact && styles.actionsRowCompact]}>
          <Pressable
            onPress={onSubmit}
            disabled={isSearching}
            style={({ pressed }) => [
              styles.primaryBtn,
              { backgroundColor: primaryBg, opacity: isSearching ? 0.65 : pressed ? 0.85 : 1 },
              Platform.select({ web: { cursor: isSearching ? 'auto' : 'pointer' } }),
            ]}
          >
            <Lucide name="search" size={14} color={COLORS.neutral.white} />
            <Text style={styles.primaryBtnText}>{isSearching ? 'Checking...' : 'Verify'}</Text>
          </Pressable>

          {Platform.OS === 'web' && (
            <>
              <Pressable
                onPress={onToggleCamera}
                disabled={isStartingCamera}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  {
                    backgroundColor: isCameraActive
                      ? isDark
                        ? 'rgba(220, 38, 38, 0.2)'
                        : '#FEF2F2'
                      : subtleBg,
                    borderColor: isCameraActive
                      ? isDark
                        ? '#DC2626'
                        : '#FECACA'
                      : colors.border,
                    opacity: pressed ? 0.8 : 1,
                  },
                  Platform.select({ web: { cursor: 'pointer' } }),
                ]}
              >
                <Lucide
                  name={isCameraActive ? 'video-off' : 'camera'}
                  size={14}
                  color={isCameraActive ? '#DC2626' : colors.text}
                />
                <Text
                  style={[
                    styles.secondaryBtnText,
                    { color: isCameraActive ? '#DC2626' : colors.text },
                  ]}
                >
                  {isStartingCamera ? 'Starting...' : isCameraActive ? 'Stop Camera' : 'Scan QR'}
                </Text>
              </Pressable>

              <Pressable
                onPress={onUploadQrImage}
                disabled={isScanningImage}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  {
                    backgroundColor: subtleBg,
                    borderColor: colors.border,
                    opacity: isScanningImage ? 0.65 : pressed ? 0.8 : 1,
                  },
                  Platform.select({ web: { cursor: isScanningImage ? 'auto' : 'pointer' } }),
                ]}
              >
                <Lucide name="image" size={14} color={colors.text} />
                <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
                  {isScanningImage ? 'Reading...' : 'QR Image'}
                </Text>
              </Pressable>
            </>
          )}
        </View>
      </View>

      {typeof queryError === 'string' && queryError.length > 0 && (
        <Text style={styles.errorText}>{queryError}</Text>
      )}

      {/* Filter Bar */}
      <View style={styles.filtersBar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsScroll}
        >
          {DOCUMENT_TYPE_FILTERS.map((docType) => {
            const active = selectedDocType === docType;
            return (
              <Pressable
                key={docType}
                onPress={() => onSelectDocumentType(docType)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? primaryBg : subtleBg,
                    borderColor: active ? primaryBg : colors.border,
                  },
                  Platform.select({ web: { cursor: 'pointer' } }),
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: active ? COLORS.neutral.white : colors.textMuted },
                  ]}
                >
                  {docType === 'All' ? 'All Types' : docType}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.rightFilters}>
          {VERIFICATION_STATUS_FILTERS.map((st) => {
            const active = selectedStatus === st;
            return (
              <Pressable
                key={st}
                onPress={() => onSelectStatus(st)}
                style={[
                  styles.statusChip,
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
                    styles.statusChipText,
                    {
                      color: active
                        ? isDark
                          ? colors.brand[400]
                          : colors.brand.primary
                        : colors.textMuted,
                    },
                  ]}
                >
                  {st === 'All' ? 'Any Status' : st}
                </Text>
              </Pressable>
            );
          })}

          {/* Issuing Region Dropdown Trigger */}
          <View style={styles.regionDropdownAnchor}>
            <Pressable
              onPress={() => setRegionPickerOpen((prev) => !prev)}
              style={[
                styles.regionBtn,
                {
                  backgroundColor: surfaceBg,
                  borderColor: selectedRegionId.length > 0 ? primaryBg : colors.border,
                },
                Platform.select({ web: { cursor: 'pointer' } }),
              ]}
            >
              <Lucide name="map-pin" size={12} color={selectedRegionId.length > 0 ? primaryBg : colors.textMuted} />
              <Text
                style={[styles.regionBtnText, { color: colors.text }]}
                numberOfLines={1}
              >
                {selectedRegionLabel}
              </Text>
              <Lucide name={regionPickerOpen ? 'chevron-up' : 'chevron-down'} size={13} color={colors.textMuted} />
            </Pressable>

            {regionPickerOpen && (
              <View
                style={[
                  styles.regionMenu,
                  {
                    backgroundColor: surfaceBg,
                    borderColor: colors.border,
                  },
                ]}
              >
                <ScrollView style={styles.regionMenuScroll} nestedScrollEnabled>
                  <Pressable
                    onPress={() => {
                      onSelectRegionId('');
                      setRegionPickerOpen(false);
                    }}
                    style={[
                      styles.regionOption,
                      selectedRegionId.length === 0 && {
                        backgroundColor: isDark ? colors.neutral[800] : colors.brand.light,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.regionOptionText,
                        {
                          color:
                            selectedRegionId.length === 0
                              ? isDark
                                ? colors.brand[400]
                                : colors.brand.primary
                              : colors.text,
                          fontWeight: selectedRegionId.length === 0 ? '700' : '500',
                        },
                      ]}
                    >
                      All Regions
                    </Text>
                  </Pressable>
                  {regionOptions.map((reg) => {
                    const active = selectedRegionId === reg.id;
                    return (
                      <Pressable
                        key={reg.id}
                        onPress={() => {
                          onSelectRegionId(reg.id);
                          setRegionPickerOpen(false);
                        }}
                        style={[
                          styles.regionOption,
                          active && {
                            backgroundColor: isDark ? colors.neutral[800] : colors.brand.light,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.regionOptionText,
                            {
                              color: active
                                ? isDark
                                  ? colors.brand[400]
                                  : colors.brand.primary
                                : colors.text,
                              fontWeight: active ? '700' : '500',
                            },
                          ]}
                          numberOfLines={1}
                        >
                          {reg.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            )}
          </View>

          {hasSearched && (
            <Pressable
              onPress={onClear}
              style={[
                styles.resetLink,
                Platform.select({ web: { cursor: 'pointer' } }),
              ]}
            >
              <Text style={[styles.resetLinkText, { color: colors.textMuted }]}>Reset</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    gap: SPACING[10],
    zIndex: 20,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
  },
  searchRowCompact: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  inputShell: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: SPACING[12],
    height: 44,
  },
  textInput: {
    flex: 1,
    minWidth: 0,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13.5,
    borderWidth: 0,
    paddingVertical: 0,
  },
  textInputWeb: {
    outlineWidth: 0,
  },
  clearIconBtn: {
    padding: 4,
    borderRadius: RADIUS.circle,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
  },
  actionsRowCompact: {
    flexWrap: 'wrap',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    paddingHorizontal: SPACING[16],
    borderRadius: RADIUS.button,
  },
  primaryBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.neutral.white,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    paddingHorizontal: SPACING[12],
    borderRadius: RADIUS.button,
    borderWidth: 1,
  },
  secondaryBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: '600',
  },
  errorText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: COLORS.semantic.error,
  },
  filtersBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[8],
    zIndex: 20,
  },
  chipsScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.circle,
    borderWidth: 1,
  },
  chipText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  rightFilters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    zIndex: 30,
  },
  statusChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  statusChipText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: '600',
  },
  regionDropdownAnchor: {
    position: 'relative',
    zIndex: 40,
  },
  regionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    maxWidth: 210,
  },
  regionBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
  regionMenu: {
    position: 'absolute',
    top: 34,
    right: 0,
    width: 240,
    maxHeight: 240,
    borderRadius: RADIUS.card,
    borderWidth: 1,
    zIndex: 100,
    elevation: 8,
    overflow: 'hidden',
  },
  regionMenuScroll: {
    maxHeight: 240,
  },
  regionOption: {
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[8],
  },
  regionOptionText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
  },
  resetLink: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  resetLinkText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '600',
  },
});
