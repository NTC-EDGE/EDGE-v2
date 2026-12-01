import React from 'react';
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  TextInput,
  ScrollView,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { Control, Controller } from 'react-hook-form';
import { COLORS, SPACING, RADIUS, TYPOGRAPHY, Icon as Lucide, useTheme } from '@edge/ui';
import { FieldOffice } from '@edge/api';
import { Employee } from '../types/employeeTypes';
import {
  ReassignFieldOfficeFormData,
  REASSIGNMENT_REASON_OPTIONS,
} from '../schemas/reassignFieldOfficeSchema';

interface ReassignFieldOfficeFormProps {
  control: Control<ReassignFieldOfficeFormData>;
  employee: Employee;
  activeFieldOffices: FieldOffice[];
  selectedTargetOfficeId: string;
  selectedReason: string;
  onSelectTargetOffice: (officeId: string) => void;
  onSelectReason: (reason: string) => void;
  errorMessage: string | null;
  isSubmitting: boolean;
  onCancel: () => void;
  onSubmit: () => void;
}

export function ReassignFieldOfficeForm({
  control,
  employee,
  activeFieldOffices,
  selectedTargetOfficeId,
  selectedReason,
  onSelectTargetOffice,
  onSelectReason,
  errorMessage,
  isSubmitting,
  onCancel,
  onSubmit,
}: ReassignFieldOfficeFormProps) {
  const { colors, isDark } = useTheme();

  const currentOfficeName = employee.fieldOffice || employee.location || 'Unassigned';
  const currentOfficeId = employee.fieldOfficeId ?? '';

  const eligibleOffices = activeFieldOffices.filter((fo) => {
    if (currentOfficeId.length > 0) {
      return fo.id !== currentOfficeId;
    }
    return fo.name.trim().toLowerCase() !== currentOfficeName.trim().toLowerCase();
  });

  const canSubmit = !isSubmitting && selectedTargetOfficeId.length > 0 && eligibleOffices.length > 0;

  return (
    <View style={styles.formContainer}>
      {/* Employee Summary Banner */}
      <View
        style={[
          styles.employeeBanner,
          {
            backgroundColor: isDark ? colors.neutral[800] : colors.neutral[50],
            borderColor: colors.border,
          },
        ]}
      >
        <View style={[styles.avatar, { backgroundColor: employee.avatarColor }]}>
          <Text style={styles.avatarText}>
            {`${employee.firstName.charAt(0)}${employee.lastName.charAt(0)}`.toUpperCase()}
          </Text>
        </View>
        <View style={styles.employeeInfo}>
          <Text style={[styles.employeeName, { color: colors.text }]} numberOfLines={1}>
            {employee.firstName} {employee.lastName}
          </Text>
          <Text style={[styles.employeeMeta, { color: colors.textMuted }]} numberOfLines={1}>
            {employee.role} • {employee.email}
          </Text>
        </View>
      </View>

      {/* Current Field Office Pill */}
      <View
        style={[
          styles.currentOfficeBox,
          {
            backgroundColor: isDark ? 'rgba(30, 64, 175, 0.14)' : '#EFF6FF',
            borderColor: isDark ? 'rgba(96, 165, 250, 0.3)' : '#BFDBFE',
          },
        ]}
      >
        <Lucide name="map-pin" size={15} color={isDark ? '#60A5FA' : '#1D4ED8'} />
        <View style={styles.currentOfficeTextCol}>
          <Text style={[styles.currentOfficeLabel, { color: isDark ? '#93C5FD' : '#1E40AF' }]}>
            CURRENT FIELD OFFICE
          </Text>
          <Text style={[styles.currentOfficeName, { color: colors.text }]}>
            {currentOfficeName}
          </Text>
        </View>
      </View>

      {errorMessage !== null && errorMessage.length > 0 && (
        <View style={styles.errorBanner}>
          <Lucide name="alert-circle" size={15} color={COLORS.semantic.error} />
          <Text style={styles.errorBannerText}>{errorMessage}</Text>
        </View>
      )}

      {/* Target Field Office Picker */}
      <View style={styles.fieldBlock}>
        <Text style={[styles.label, { color: colors.text }]}>
          Destination Field Office <Text style={styles.requiredStar}>*</Text>
        </Text>

        {eligibleOffices.length === 0 ? (
          <View
            style={[
              styles.emptyOfficesBanner,
              {
                backgroundColor: isDark ? 'rgba(217, 119, 6, 0.14)' : '#FFFBEB',
                borderColor: isDark ? 'rgba(251, 191, 36, 0.35)' : '#FDE68A',
              },
            ]}
          >
            <Lucide name="info" size={16} color="#D97706" />
            <Text style={[styles.emptyOfficesText, { color: isDark ? '#FDE68A' : '#92400E' }]}>
              No other active Field Offices are available in your regional tenant. Create or activate another Field Office under Regional Settings before reassigning employees.
            </Text>
          </View>
        ) : (
          <ScrollView style={styles.officeList} nestedScrollEnabled>
            {eligibleOffices.map((office) => {
              const isSelected = selectedTargetOfficeId === office.id;
              const categoryLabel =
                office.category !== undefined && office.category.trim().length > 0
                  ? office.category
                  : 'Field Office';
              return (
                <Pressable
                  key={office.id}
                  onPress={() => onSelectTargetOffice(office.id)}
                  style={[
                    styles.officeOption,
                    {
                      backgroundColor: isSelected
                        ? isDark
                          ? 'rgba(37, 99, 235, 0.22)'
                          : '#EFF6FF'
                        : isDark
                          ? colors.neutral[900]
                          : COLORS.neutral.white,
                      borderColor: isSelected
                        ? isDark
                          ? '#60A5FA'
                          : COLORS.brand[600]
                        : colors.border,
                    },
                  ]}
                >
                  <View style={styles.officeOptionTop}>
                    <View style={styles.officeOptionTitleRow}>
                      <Lucide
                        name={isSelected ? 'check-circle' : 'map-pin'}
                        size={15}
                        color={isSelected ? (isDark ? '#60A5FA' : COLORS.brand[600]) : colors.textMuted}
                      />
                      <Text
                        style={[
                          styles.officeOptionName,
                          { color: colors.text },
                          isSelected && { color: isDark ? '#93C5FD' : COLORS.brand[700] },
                        ]}
                        numberOfLines={1}
                      >
                        {office.name}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.categoryPill,
                        {
                          backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100],
                        },
                      ]}
                    >
                      <Text style={[styles.categoryPillText, { color: colors.textMuted }]}>
                        {categoryLabel}
                      </Text>
                    </View>
                  </View>
                  {(office.code.length > 0 || office.address.length > 0) && (
                    <Text style={[styles.officeOptionSub, { color: colors.textMuted }]} numberOfLines={1}>
                      {[office.code, office.address].filter((v) => v.trim().length > 0).join(' • ')}
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </View>

      {/* Reason Preset Chips */}
      <View style={styles.fieldBlock}>
        <Text style={[styles.label, { color: colors.text }]}>Reassignment Reason</Text>
        <View style={styles.reasonChipsWrap}>
          {REASSIGNMENT_REASON_OPTIONS.map((option) => {
            const isSelected = selectedReason === option;
            return (
              <Pressable
                key={option}
                onPress={() => onSelectReason(option)}
                style={[
                  styles.reasonChip,
                  {
                    backgroundColor: isSelected
                      ? isDark
                        ? COLORS.brand[700]
                        : COLORS.brand[700]
                      : isDark
                        ? colors.neutral[800]
                        : colors.neutral[100],
                    borderColor: isSelected ? COLORS.brand[700] : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.reasonChipText,
                    { color: isSelected ? '#FFFFFF' : colors.text },
                  ]}
                >
                  {option}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Optional Remarks */}
      <View style={styles.fieldBlock}>
        <Text style={[styles.label, { color: colors.text }]}>Remarks / Office Order Ref. (Optional)</Text>
        <Controller
          control={control}
          name="remarks"
          render={({ field: { onChange, value }, fieldState: { error } }) => (
            <>
              <TextInput
                style={[
                  styles.remarksInput,
                  {
                    backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                    borderColor: error !== undefined ? COLORS.semantic.error : colors.border,
                    color: colors.text,
                  },
                ]}
                placeholder="e.g. Regional Special Order No. 2026-041 effective immediately..."
                placeholderTextColor={colors.textMuted}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                value={value}
                onChangeText={onChange}
              />
              {error !== undefined && (
                <Text style={styles.fieldError}>{error.message}</Text>
              )}
            </>
          )}
        />
      </View>

      {/* Action Buttons */}
      <View style={[styles.footerRow, { borderTopColor: colors.border }]}>
        <Pressable
          style={[
            styles.cancelBtn,
            {
              backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100],
              borderColor: colors.border,
            },
          ]}
          onPress={onCancel}
          disabled={isSubmitting}
        >
          <Text style={[styles.cancelBtnText, { color: colors.text }]}>Cancel</Text>
        </Pressable>

        <Pressable
          style={[
            styles.submitBtn,
            !canSubmit && styles.submitBtnDisabled,
          ]}
          onPress={onSubmit}
          disabled={!canSubmit}
        >
          {isSubmitting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Lucide name="repeat" size={15} color="#FFFFFF" />
          )}
          <Text style={styles.submitBtnText}>
            {isSubmitting ? 'Reassigning...' : 'Confirm Reassignment'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  formContainer: {
    gap: SPACING[16],
  },
  employeeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[12],
    padding: SPACING[12],
    borderRadius: RADIUS.button,
    borderWidth: 1,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#FFFFFF',
  },
  employeeInfo: {
    flex: 1,
    minWidth: 0,
  },
  employeeName: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  employeeMeta: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    marginTop: 2,
  },
  currentOfficeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[10],
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[10],
    borderRadius: RADIUS.button,
    borderWidth: 1,
  },
  currentOfficeTextCol: {
    flex: 1,
  },
  currentOfficeLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.bold,
    letterSpacing: 0.5,
  },
  currentOfficeName: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
    marginTop: 2,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    padding: SPACING[10],
    borderRadius: RADIUS.button,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  errorBannerText: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: COLORS.semantic.error,
  },
  fieldBlock: {
    gap: SPACING[8],
  },
  label: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  requiredStar: {
    color: COLORS.semantic.error,
  },
  emptyOfficesBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING[8],
    padding: SPACING[12],
    borderRadius: RADIUS.button,
    borderWidth: 1,
  },
  emptyOfficesText: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    lineHeight: 18,
  },
  officeList: {
    maxHeight: 185,
  },
  officeOption: {
    borderWidth: 1,
    borderRadius: RADIUS.button,
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[10],
    marginBottom: SPACING[8],
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  officeOptionTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[8],
  },
  officeOptionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    flex: 1,
    minWidth: 0,
  },
  officeOptionName: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
    flex: 1,
  },
  categoryPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  categoryPillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  officeOptionSub: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    marginTop: 4,
    paddingLeft: 23,
  },
  reasonChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[6],
  },
  reasonChip: {
    paddingHorizontal: SPACING[10],
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  reasonChipText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  remarksInput: {
    minHeight: 72,
    borderWidth: 1,
    borderRadius: RADIUS.button,
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[10],
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
  },
  fieldError: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: COLORS.semantic.error,
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: SPACING[10],
    paddingTop: SPACING[12],
    borderTopWidth: 1,
    marginTop: SPACING[4],
  },
  cancelBtn: {
    paddingHorizontal: SPACING[16],
    paddingVertical: SPACING[10],
    borderRadius: RADIUS.button,
    borderWidth: 1,
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  cancelBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    backgroundColor: COLORS.brand[700],
    paddingHorizontal: SPACING[16],
    paddingVertical: SPACING[10],
    borderRadius: RADIUS.button,
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  submitBtnDisabled: {
    opacity: 0.5,
  },
  submitBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#FFFFFF',
  },
});
