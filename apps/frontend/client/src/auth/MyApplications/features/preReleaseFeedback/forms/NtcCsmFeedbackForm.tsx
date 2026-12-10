import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Controller, UseFormReturn } from 'react-hook-form';
import { COLORS, Icon, RADIUS, SPACING, TYPOGRAPHY } from '@edge/ui';
import { NtcCsmLikertValue } from '@edge/api';
import {
  CC1_OPTIONS,
  CC2_OPTIONS,
  CC3_OPTIONS,
  CLIENT_TYPE_OPTIONS,
  LIKERT_OPTIONS,
  NtcCsmFeedbackFormValues,
  SEX_OPTIONS,
  SQD_QUESTIONS,
} from '../schemas/ntcCsmFeedbackSchema';

interface NtcCsmFeedbackFormProps {
  form: UseFormReturn<NtcCsmFeedbackFormValues>;
  officeName?: string;
  serviceName?: string;
  referenceNumber?: string;
  submitLabel?: string;
  skipLabel?: string;
  isSubmitting: boolean;
  submitError: string | null;
  onSubmit: () => void;
  onSkip?: () => void;
  onCancel?: () => void;
}

function getLikertPillColor(val: NtcCsmLikertValue, selected: boolean): {
  bg: string;
  border: string;
  text: string;
} {
  if (!selected) {
    return {
      bg: COLORS.neutral.white,
      border: COLORS.neutral[300],
      text: COLORS.neutral[600],
    };
  }
  if (val === 5 || val === 4) {
    return { bg: '#059669', border: '#047857', text: '#FFFFFF' };
  }
  if (val === 3) {
    return { bg: '#D97706', border: '#B45309', text: '#FFFFFF' };
  }
  if (val === 2 || val === 1) {
    return { bg: '#DC2626', border: '#B91C1C', text: '#FFFFFF' };
  }
  return { bg: '#475569', border: '#334155', text: '#FFFFFF' };
}

export function NtcCsmFeedbackForm({
  form,
  officeName,
  serviceName,
  referenceNumber,
  submitLabel = 'Submit Feedback & Unlock Document',
  skipLabel = 'Skip',
  isSubmitting,
  submitError,
  onSubmit,
  onSkip,
  onCancel,
}: NtcCsmFeedbackFormProps) {
  const { width } = useWindowDimensions();
  const isCompact = width < 560;
  const cc1Value = form.watch('cc1');
  const isCcNotAware = cc1Value === 4;
  const errors = form.formState.errors;

  return (
    <View style={styles.root}>
      {/* Official ARTA / NTC Header Banner */}
      <View style={styles.banner}>
        <View style={styles.bannerTopRow}>
          <View style={styles.artaBadge}>
            <Icon name="shield" size={12} color="#1D4ED8" />
            <Text style={styles.artaBadgeText}>RA 11032 · ARTA HARMONIZED CSM</Text>
          </View>
          {typeof referenceNumber === 'string' && referenceNumber.trim().length > 0 && (
            <View style={styles.refPill}>
              <Text style={styles.refPillText}>Ref: {referenceNumber}</Text>
            </View>
          )}
        </View>
        <Text style={styles.bannerTitle}>HELP US SERVE YOU BETTER!</Text>
        <Text style={styles.bannerSubtitle}>
          This Client Satisfaction Measurement (CSM) tracks the customer experience of NTC offices. Your feedback on your recently concluded transaction will help this office provide better service. Personal information shared will be kept confidential under RA 10173.
        </Text>

        {(typeof officeName === 'string' && officeName.length > 0) ||
        (typeof serviceName === 'string' && serviceName.length > 0) ? (
          <View style={styles.contextSummaryBox}>
            {typeof officeName === 'string' && officeName.length > 0 && (
              <Text style={styles.contextSummaryText}>
                <Text style={styles.contextSummaryLabel}>Office: </Text>
                {officeName}
              </Text>
            )}
            {typeof serviceName === 'string' && serviceName.length > 0 && (
              <Text style={styles.contextSummaryText}>
                <Text style={styles.contextSummaryLabel}>Service Availed: </Text>
                {serviceName}
              </Text>
            )}
          </View>
        ) : null}
      </View>

      {submitError !== null && (
        <View style={styles.errorBox}>
          <Icon name="alert-circle" size={16} color="#B91C1C" />
          <Text style={styles.errorText}>{submitError}</Text>
        </View>
      )}

      {/* Part 0: Client Profile */}
      <View style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>Client Profile</Text>
        <Text style={styles.fieldLabel}>Client Type *</Text>
        <Controller
          control={form.control}
          name="clientType"
          render={({ field }) => (
            <View style={styles.pillGroup}>
              {CLIENT_TYPE_OPTIONS.map((opt) => {
                const selected = field.value === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    onPress={() => field.onChange(opt.value)}
                    activeOpacity={0.8}
                    style={[styles.choicePill, selected && styles.choicePillSelected]}
                  >
                    <Text style={[styles.choicePillText, selected && styles.choicePillTextSelected]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        />

        <View style={[styles.demographicsRow, { flexDirection: isCompact ? 'column' : 'row' }]}>
          <View style={styles.demoCol}>
            <Text style={styles.fieldLabel}>Sex (Optional)</Text>
            <Controller
              control={form.control}
              name="sex"
              render={({ field }) => (
                <View style={styles.pillGroup}>
                  {SEX_OPTIONS.map((opt) => {
                    const selected = field.value === opt.value;
                    return (
                      <TouchableOpacity
                        key={opt.value}
                        onPress={() => field.onChange(selected ? '' : opt.value)}
                        activeOpacity={0.8}
                        style={[styles.smallPill, selected && styles.choicePillSelected]}
                      >
                        <Text style={[styles.smallPillText, selected && styles.choicePillTextSelected]}>
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            />
          </View>

          <View style={styles.ageCol}>
            <Text style={styles.fieldLabel}>Age (Optional)</Text>
            <Controller
              control={form.control}
              name="age"
              render={({ field }) => (
                <TextInput
                  style={styles.textInput}
                  value={field.value}
                  onChangeText={field.onChange}
                  placeholder="e.g. 32"
                  placeholderTextColor={COLORS.neutral[400]}
                  keyboardType="numeric"
                  maxLength={3}
                />
              )}
            />
            {errors.age?.message !== undefined && (
              <Text style={styles.fieldError}>{errors.age.message}</Text>
            )}
          </View>
        </View>

        <View style={styles.regionField}>
          <Text style={styles.fieldLabel}>Region of Residence (Optional)</Text>
          <Controller
            control={form.control}
            name="regionOfResidence"
            render={({ field }) => (
              <TextInput
                style={styles.textInput}
                value={field.value}
                onChangeText={field.onChange}
                placeholder="e.g. NCR, Region IV-A, Region VII"
                placeholderTextColor={COLORS.neutral[400]}
                maxLength={100}
              />
            )}
          />
        </View>
      </View>

      {/* Part I: Citizen's Charter (CC1 - CC3) */}
      <View style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>Part I — Citizen&apos;s Charter (CC) Awareness</Text>
        <Text style={styles.sectionHint}>
          The Citizen&apos;s Charter is an official document that reflects the services of a government agency/office including its requirements, fees, and processing times.
        </Text>

        {/* CC1 */}
        <Text style={styles.questionTitle}>
          CC1. Which of the following best describes your awareness of a Citizen&apos;s Charter (CC)? *
        </Text>
        <Controller
          control={form.control}
          name="cc1"
          render={({ field }) => (
            <View style={styles.radioList}>
              {CC1_OPTIONS.map((opt) => {
                const selected = field.value === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    onPress={() => field.onChange(opt.value)}
                    activeOpacity={0.8}
                    style={[styles.radioRow, selected && styles.radioRowSelected]}
                  >
                    <View style={[styles.radioDotOuter, selected && styles.radioDotOuterSelected]}>
                      {selected && <View style={styles.radioDotInner} />}
                    </View>
                    <Text style={[styles.radioLabel, selected && styles.radioLabelSelected]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        />

        {/* CC2 */}
        <Text style={[styles.questionTitle, isCcNotAware && styles.disabledText]}>
          CC2. If aware of CC (answered 1–3 in CC1), would you say that the CC of this office was…
        </Text>
        <Controller
          control={form.control}
          name="cc2"
          render={({ field }) => (
            <View style={styles.pillGroup}>
              {CC2_OPTIONS.map((opt) => {
                const selected = field.value === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    disabled={isCcNotAware}
                    onPress={() => field.onChange(opt.value)}
                    activeOpacity={0.8}
                    style={[
                      styles.smallPill,
                      selected && styles.choicePillSelected,
                      isCcNotAware && styles.disabledPill,
                    ]}
                  >
                    <Text style={[styles.smallPillText, selected && styles.choicePillTextSelected]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        />

        {/* CC3 */}
        <Text style={[styles.questionTitle, isCcNotAware && styles.disabledText]}>
          CC3. If aware of CC (answered 1–3 in CC1), how much did the CC help you in your transaction?
        </Text>
        <Controller
          control={form.control}
          name="cc3"
          render={({ field }) => (
            <View style={styles.pillGroup}>
              {CC3_OPTIONS.map((opt) => {
                const selected = field.value === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    disabled={isCcNotAware}
                    onPress={() => field.onChange(opt.value)}
                    activeOpacity={0.8}
                    style={[
                      styles.smallPill,
                      selected && styles.choicePillSelected,
                      isCcNotAware && styles.disabledPill,
                    ]}
                  >
                    <Text style={[styles.smallPillText, selected && styles.choicePillTextSelected]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        />
      </View>

      {/* Part II: Service Quality Dimensions (SQD0 - SQD8) */}
      <View style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>Part II — Service Quality Dimensions (SQD0 – SQD8)</Text>
        <View style={styles.legendBar}>
          <Text style={styles.legendText}>
            5 = Strongly Agree · 4 = Agree · 3 = Neutral · 2 = Disagree · 1 = Strongly Disagree · N/A = Not Applicable
          </Text>
        </View>

        <View style={styles.sqdList}>
          {SQD_QUESTIONS.map((q) => {
            const options = q.allowNa
              ? LIKERT_OPTIONS
              : LIKERT_OPTIONS.filter((o) => o.value !== 'NA');
            return (
              <View key={q.key} style={styles.sqdCard}>
                <View style={styles.sqdHeaderRow}>
                  <View style={styles.sqdCodeBadge}>
                    <Text style={styles.sqdCodeText}>{q.code}</Text>
                  </View>
                  <Text style={styles.sqdDimension}>{q.dimension}</Text>
                  {q.key === 'sqd0' && (
                    <View style={styles.requiredTag}>
                      <Text style={styles.requiredTagText}>Overall Rating</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.sqdStatement}>{q.statement}</Text>

                <Controller
                  control={form.control}
                  name={q.key}
                  render={({ field }) => (
                    <View style={styles.likertRow}>
                      {options.map((opt) => {
                        const selected = field.value === opt.value;
                        const palette = getLikertPillColor(opt.value, selected);
                        return (
                          <TouchableOpacity
                            key={String(opt.value)}
                            onPress={() => field.onChange(opt.value)}
                            activeOpacity={0.8}
                            style={[
                              styles.likertPill,
                              {
                                backgroundColor: palette.bg,
                                borderColor: palette.border,
                              },
                            ]}
                          >
                            <Text style={[styles.likertScoreText, { color: palette.text }]}>
                              {opt.shortLabel ?? String(opt.value)}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                />
              </View>
            );
          })}
        </View>
      </View>

      {/* Part III: Suggestions & Privacy */}
      <View style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>Part III — Suggestions &amp; Privacy</Text>
        <Text style={styles.fieldLabel}>
          Suggestions on how we can further improve our services (Optional)
        </Text>
        <Controller
          control={form.control}
          name="suggestions"
          render={({ field }) => (
            <TextInput
              style={[styles.textInput, styles.textArea]}
              value={field.value}
              onChangeText={field.onChange}
              placeholder="Share commendations, suggestions, or areas for improvement..."
              placeholderTextColor={COLORS.neutral[400]}
              multiline
              numberOfLines={3}
              maxLength={2000}
            />
          )}
        />
        {errors.suggestions?.message !== undefined && (
          <Text style={styles.fieldError}>{errors.suggestions.message}</Text>
        )}

        <View style={styles.anonRow}>
          <View style={styles.anonTexts}>
            <Text style={styles.anonTitle}>Submit Anonymously</Text>
            <Text style={styles.anonSubtitle}>
              Hides your name and email from staff reports while still marking this application&apos;s CSM complete.
            </Text>
          </View>
          <Controller
            control={form.control}
            name="isAnonymous"
            render={({ field }) => (
              <Switch
                value={field.value}
                onValueChange={field.onChange}
                trackColor={{ false: COLORS.neutral[300], true: '#2563EB' }}
                thumbColor="#FFFFFF"
              />
            )}
          />
        </View>
      </View>

      {/* Footer Actions */}
      <View style={[styles.actionsRow, { flexDirection: isCompact ? 'column-reverse' : 'row' }]}>
        {onSkip !== undefined ? (
          <TouchableOpacity
            onPress={onSkip}
            disabled={isSubmitting}
            activeOpacity={0.8}
            style={styles.cancelBtn}
          >
            <Text style={styles.cancelBtnText}>{skipLabel}</Text>
          </TouchableOpacity>
        ) : onCancel !== undefined ? (
          <TouchableOpacity
            onPress={onCancel}
            disabled={isSubmitting}
            activeOpacity={0.8}
            style={styles.cancelBtn}
          >
            <Text style={styles.cancelBtnText}>Close</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          onPress={onSubmit}
          disabled={isSubmitting}
          activeOpacity={0.85}
          style={[styles.submitBtn, isSubmitting && styles.submitBtnDisabled]}
        >
          {isSubmitting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Icon name="check-circle" size={16} color="#FFFFFF" />
          )}
          <Text style={styles.submitBtnText}>
            {isSubmitting ? 'Submitting Feedback...' : submitLabel}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: SPACING[16],
  },
  banner: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: RADIUS.card,
    padding: SPACING[16],
    gap: 8,
  },
  bannerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  artaBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#DBEAFE',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  artaBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '700',
    color: '#1D4ED8',
    letterSpacing: 0.4,
  },
  refPill: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  refPillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '600',
    color: '#1E3A8A',
  },
  bannerTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 16,
    fontWeight: '800',
    color: '#0F2C59',
    marginTop: 2,
  },
  bannerSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    lineHeight: 18,
    color: '#334155',
  },
  contextSummaryBox: {
    marginTop: 4,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#BFDBFE',
    gap: 3,
  },
  contextSummaryText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: '#1E293B',
  },
  contextSummaryLabel: {
    fontWeight: '700',
    color: '#0F2C59',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: RADIUS.button,
    padding: 12,
  },
  errorText: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: '#B91C1C',
    fontWeight: '600',
  },
  sectionCard: {
    backgroundColor: COLORS.neutral.white,
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
    borderRadius: RADIUS.card,
    padding: SPACING[16],
    gap: 10,
  },
  sectionTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: '700',
    color: '#0F2C59',
  },
  sectionHint: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.neutral[500],
  },
  fieldLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.neutral[700],
    marginBottom: 4,
  },
  fieldError: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: '#DC2626',
    marginTop: 3,
  },
  pillGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  choicePill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADIUS.button,
    borderWidth: 1,
    borderColor: COLORS.neutral[300],
    backgroundColor: COLORS.neutral[50],
  },
  choicePillSelected: {
    backgroundColor: '#0F2C59',
    borderColor: '#0F2C59',
  },
  choicePillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.neutral[700],
  },
  choicePillTextSelected: {
    color: '#FFFFFF',
  },
  smallPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.button,
    borderWidth: 1,
    borderColor: COLORS.neutral[300],
    backgroundColor: COLORS.neutral[50],
  },
  smallPillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.neutral[700],
  },
  disabledPill: {
    opacity: 0.45,
  },
  disabledText: {
    opacity: 0.5,
  },
  demographicsRow: {
    gap: 12,
    marginTop: 6,
  },
  demoCol: {
    flex: 2,
  },
  ageCol: {
    flex: 1,
    minWidth: 100,
  },
  regionField: {
    marginTop: 4,
  },
  textInput: {
    borderWidth: 1,
    borderColor: COLORS.neutral[300],
    borderRadius: RADIUS.button,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: COLORS.neutral[800],
    backgroundColor: COLORS.neutral.white,
  },
  textArea: {
    minHeight: 84,
    textAlignVertical: 'top',
  },
  questionTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.neutral[800],
    marginTop: 6,
  },
  radioList: {
    gap: 6,
  },
  radioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: RADIUS.button,
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
    backgroundColor: COLORS.neutral[50],
  },
  radioRowSelected: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2563EB',
  },
  radioDotOuter: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: COLORS.neutral[400],
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDotOuterSelected: {
    borderColor: '#2563EB',
  },
  radioDotInner: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#2563EB',
  },
  radioLabel: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: COLORS.neutral[700],
  },
  radioLabelSelected: {
    color: '#1E3A8A',
    fontWeight: '600',
  },
  legendBar: {
    backgroundColor: COLORS.neutral[50],
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
    borderRadius: RADIUS.button,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  legendText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: COLORS.neutral[600],
    fontWeight: '600',
  },
  sqdList: {
    gap: 10,
  },
  sqdCard: {
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
    borderRadius: RADIUS.button,
    backgroundColor: COLORS.neutral[50],
    padding: 12,
    gap: 6,
  },
  sqdHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  sqdCodeBadge: {
    backgroundColor: '#0F2C59',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
  },
  sqdCodeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  sqdDimension: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.neutral[800],
  },
  requiredTag: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  requiredTagText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    fontWeight: '700',
    color: '#15803D',
  },
  sqdStatement: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.neutral[600],
  },
  likertRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  likertPill: {
    minWidth: 42,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: RADIUS.button,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  likertScoreText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  anonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.neutral[200],
  },
  anonTexts: {
    flex: 1,
    gap: 2,
  },
  anonTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.neutral[800],
  },
  anonSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    color: COLORS.neutral[500],
    lineHeight: 16,
  },
  actionsRow: {
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 4,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: RADIUS.button,
    borderWidth: 1,
    borderColor: COLORS.neutral[300],
    backgroundColor: COLORS.neutral.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.neutral[700],
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: RADIUS.button,
    backgroundColor: '#0F2C59',
  },
  submitBtnDisabled: {
    opacity: 0.7,
  },
  submitBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
