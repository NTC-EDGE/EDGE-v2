import React from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { Controller, UseFormReturn } from 'react-hook-form';
import {
  COLORS,
  SPACING,
  RADIUS,
  TYPOGRAPHY,
  Icon as Lucide,
  useTheme,
} from '@edge/ui';
import { SupportTicketPriority } from '@edge/api';
import {
  SUPPORT_TICKET_CATEGORIES,
  SUPPORT_TICKET_PRIORITIES,
  SUPPORT_TICKET_MODULES,
  SupportTicketFormValues,
} from '../schemas/supportTicketSchema';

export interface SupportTicketFormProps {
  form: UseFormReturn<SupportTicketFormValues>;
  reporterName: string;
  reporterEmail: string;
  reporterRole: string;
  isSubmitting: boolean;
  submitError: string | null;
  onSubmit: () => void;
  onCancel: () => void;
}

function getPriorityColors(priority: SupportTicketPriority): {
  bg: string;
  border: string;
  text: string;
} {
  switch (priority) {
    case 'Urgent':
      return { bg: '#FEF2F2', border: '#F87171', text: '#B91C1C' };
    case 'High':
      return { bg: '#FFF7ED', border: '#FB923C', text: '#C2410C' };
    case 'Medium':
      return { bg: '#EFF6FF', border: '#60A5FA', text: '#1D4ED8' };
    case 'Low':
    default:
      return { bg: '#F0FDF4', border: '#4ADE80', text: '#15803D' };
  }
}

export function SupportTicketForm({
  form,
  reporterName,
  reporterEmail,
  reporterRole,
  isSubmitting,
  submitError,
  onSubmit,
  onCancel,
}: SupportTicketFormProps): React.ReactElement {
  const { colors, isDark } = useTheme();
  const {
    control,
    watch,
    formState: { errors },
  } = form;

  const descriptionValue = watch('description') ?? '';

  return (
    <View style={styles.formContainer}>
      {/* Reporter Context Summary */}
      <View
        style={[
          styles.reporterBanner,
          {
            backgroundColor: isDark ? colors.neutral[800] : colors.neutral[50],
            borderColor: colors.border,
          },
        ]}
      >
        <View style={styles.reporterHeaderRow}>
          <Lucide
            name="user"
            size={14}
            color={isDark ? colors.brand[400] : colors.brand.secondary}
          />
          <Text style={[styles.reporterLabel, { color: colors.textMuted }]}>
            SUBMITTING AS
          </Text>
        </View>
        <Text style={[styles.reporterValue, { color: colors.text }]}>
          {reporterName || 'NTC Staff Member'} • {reporterRole || 'Staff'}
        </Text>
        {reporterEmail.length > 0 && (
          <Text style={[styles.reporterEmail, { color: colors.textMuted }]}>
            {reporterEmail}
          </Text>
        )}
      </View>

      {submitError !== null && submitError.length > 0 && (
        <View
          style={[
            styles.errorBanner,
            {
              backgroundColor: colors.semantic.errorBg,
              borderColor: colors.semantic.errorBorder,
            },
          ]}
        >
          <Lucide name="alert-circle" size={16} color={colors.semantic.error} />
          <Text style={[styles.errorBannerText, { color: colors.semantic.errorText }]}>
            {submitError}
          </Text>
        </View>
      )}

      {/* Category Chips */}
      <View style={styles.fieldGroup}>
        <Text style={[styles.fieldLabel, { color: colors.text }]}>Issue Category *</Text>
        <Controller
          control={control}
          name="category"
          render={({ field: { value, onChange } }) => (
            <View style={styles.chipsWrap}>
              {SUPPORT_TICKET_CATEGORIES.map((category) => {
                const isSelected = value === category;
                return (
                  <TouchableOpacity
                    key={category}
                    onPress={() => onChange(category)}
                    activeOpacity={0.75}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: isSelected
                          ? isDark
                            ? colors.brand[600]
                            : colors.brand.primary
                          : isDark
                            ? colors.neutral[800]
                            : colors.neutral[100],
                        borderColor: isSelected
                          ? isDark
                            ? colors.brand[500]
                            : colors.brand.primary
                          : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        { color: isSelected ? COLORS.neutral.white : colors.text },
                      ]}
                    >
                      {category}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        />
      </View>

      {/* Priority Level */}
      <View style={styles.fieldGroup}>
        <Text style={[styles.fieldLabel, { color: colors.text }]}>Priority Level *</Text>
        <Controller
          control={control}
          name="priority"
          render={({ field: { value, onChange } }) => (
            <View style={styles.priorityRow}>
              {SUPPORT_TICKET_PRIORITIES.map((priority) => {
                const isSelected = value === priority;
                const pColors = getPriorityColors(priority);
                return (
                  <TouchableOpacity
                    key={priority}
                    onPress={() => onChange(priority)}
                    activeOpacity={0.75}
                    style={[
                      styles.priorityPill,
                      {
                        backgroundColor: isSelected
                          ? pColors.bg
                          : isDark
                            ? colors.neutral[800]
                            : colors.neutral[50],
                        borderColor: isSelected ? pColors.border : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.priorityText,
                        { color: isSelected ? pColors.text : colors.textMuted },
                      ]}
                    >
                      {priority}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        />
      </View>

      {/* Affected Module */}
      <View style={styles.fieldGroup}>
        <Text style={[styles.fieldLabel, { color: colors.text }]}>Affected Module *</Text>
        <Controller
          control={control}
          name="affectedModule"
          render={({ field: { value, onChange } }) => (
            <View style={styles.chipsWrap}>
              {SUPPORT_TICKET_MODULES.map((mod) => {
                const isSelected = value === mod;
                return (
                  <TouchableOpacity
                    key={mod}
                    onPress={() => onChange(mod)}
                    activeOpacity={0.75}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: isSelected
                          ? isDark
                            ? colors.neutral[700]
                            : colors.brand.light
                          : isDark
                            ? colors.neutral[800]
                            : colors.neutral[50],
                        borderColor: isSelected
                          ? isDark
                            ? colors.brand[400]
                            : colors.brand.primary
                          : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        {
                          color: isSelected
                            ? isDark
                              ? colors.brand[300]
                              : colors.brand.secondary
                            : colors.textMuted,
                        },
                      ]}
                    >
                      {mod}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        />
      </View>

      {/* Subject */}
      <View style={styles.fieldGroup}>
        <Text style={[styles.fieldLabel, { color: colors.text }]}>Subject *</Text>
        <Controller
          control={control}
          name="subject"
          render={({ field: { value, onChange, onBlur } }) => (
            <TextInput
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              placeholder="Brief summary (e.g., Unable to approve SOA for application #NTC-2026-0012)"
              placeholderTextColor={colors.textMuted}
              maxLength={200}
              style={[
                styles.input,
                {
                  backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                  borderColor: errors.subject ? colors.semantic.error : colors.border,
                  color: colors.text,
                },
              ]}
            />
          )}
        />
        {errors.subject?.message !== undefined && (
          <Text style={[styles.fieldError, { color: colors.semantic.error }]}>
            {errors.subject.message}
          </Text>
        )}
      </View>

      {/* Description */}
      <View style={styles.fieldGroup}>
        <View style={styles.labelRow}>
          <Text style={[styles.fieldLabel, { color: colors.text }]}>Detailed Description *</Text>
          <Text style={[styles.charCount, { color: colors.textMuted }]}>
            {descriptionValue.length}/4000
          </Text>
        </View>
        <Controller
          control={control}
          name="description"
          render={({ field: { value, onChange, onBlur } }) => (
            <TextInput
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              placeholder="Include steps to reproduce, reference numbers (Application / SOA / OP / OR), and any error message shown..."
              placeholderTextColor={colors.textMuted}
              multiline
              numberOfLines={5}
              textAlignVertical="top"
              maxLength={4000}
              style={[
                styles.textArea,
                {
                  backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                  borderColor: errors.description ? colors.semantic.error : colors.border,
                  color: colors.text,
                },
              ]}
            />
          )}
        />
        {errors.description?.message !== undefined && (
          <Text style={[styles.fieldError, { color: colors.semantic.error }]}>
            {errors.description.message}
          </Text>
        )}
      </View>

      {/* Actions */}
      <View style={styles.actionsRow}>
        <TouchableOpacity
          onPress={onCancel}
          disabled={isSubmitting}
          activeOpacity={0.75}
          style={[
            styles.cancelBtn,
            {
              backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100],
              borderColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.cancelBtnText, { color: colors.text }]}>Cancel</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={onSubmit}
          disabled={isSubmitting}
          activeOpacity={0.8}
          style={[
            styles.submitBtn,
            {
              backgroundColor: isDark ? colors.brand.primary : colors.brand.secondary,
              opacity: isSubmitting ? 0.7 : 1,
            },
          ]}
        >
          {isSubmitting ? (
            <ActivityIndicator size="small" color={COLORS.neutral.white} />
          ) : (
            <Lucide name="send" size={15} color={COLORS.neutral.white} />
          )}
          <Text style={styles.submitBtnText}>
            {isSubmitting ? 'Submitting Ticket...' : 'Submit Support Ticket'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  formContainer: {
    gap: SPACING[16],
  },
  reporterBanner: {
    padding: SPACING[12],
    borderRadius: RADIUS.card,
    borderWidth: 1,
    gap: 2,
  },
  reporterHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  reporterLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.bold,
    letterSpacing: 0.6,
  },
  reporterValue: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
    marginTop: 2,
  },
  reporterEmail: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: SPACING[12],
    borderRadius: RADIUS.input,
    borderWidth: 1,
  },
  errorBannerText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    flex: 1,
  },
  fieldGroup: {
    gap: 6,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fieldLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  charCount: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  priorityRow: {
    flexDirection: 'row',
    gap: 8,
  },
  priorityPill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: RADIUS.input,
    borderWidth: 1,
  },
  priorityText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  input: {
    height: 44,
    borderRadius: RADIUS.input,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13.5,
  },
  textArea: {
    minHeight: 112,
    borderRadius: RADIUS.input,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13.5,
  },
  fieldError: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
  },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: SPACING[10],
    marginTop: 4,
  },
  cancelBtn: {
    height: 42,
    paddingHorizontal: SPACING[16],
    borderRadius: RADIUS.button,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 42,
    paddingHorizontal: SPACING[20],
    borderRadius: RADIUS.button,
  },
  submitBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.neutral.white,
  },
});
