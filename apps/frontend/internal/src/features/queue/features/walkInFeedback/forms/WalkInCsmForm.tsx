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
import { COLORS, Icon as Lucide, RADIUS, SPACING, TYPOGRAPHY, useTheme } from '@edge/ui';
import { NtcCsmLikertValue } from '@edge/api';
import {
  WALKIN_CC1_OPTIONS,
  WALKIN_CC2_OPTIONS,
  WALKIN_CC3_OPTIONS,
  WALKIN_CLIENT_TYPE_OPTIONS,
  WALKIN_LIKERT_OPTIONS,
  WALKIN_SEX_OPTIONS,
  WALKIN_SQD_QUESTIONS,
  WalkInCsmFormValues,
} from '../schemas/walkInCsmSchema';

interface WalkInCsmFormProps {
  form: UseFormReturn<WalkInCsmFormValues>;
  referenceNumber?: string;
  serviceName?: string;
  applicantName?: string;
  isSubmitting: boolean;
  submitError: string | null;
  onSubmit: () => void;
  onCancel: () => void;
}

function getScorePalette(val: NtcCsmLikertValue, selected: boolean, isDark: boolean) {
  if (!selected) {
    return {
      bg: isDark ? '#1E293B' : COLORS.neutral.white,
      border: isDark ? '#334155' : COLORS.neutral[300],
      text: isDark ? '#CBD5E1' : COLORS.neutral[600],
    };
  }
  if (val === 5 || val === 4) return { bg: '#059669', border: '#047857', text: '#FFFFFF' };
  if (val === 3) return { bg: '#D97706', border: '#B45309', text: '#FFFFFF' };
  if (val === 2 || val === 1) return { bg: '#DC2626', border: '#B91C1C', text: '#FFFFFF' };
  return { bg: '#475569', border: '#334155', text: '#FFFFFF' };
}

export function WalkInCsmForm({
  form,
  referenceNumber,
  serviceName,
  applicantName,
  isSubmitting,
  submitError,
  onSubmit,
  onCancel,
}: WalkInCsmFormProps) {
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isCompact = width < 560;
  const cc1 = form.watch('cc1');
  const isCcDisabled = cc1 === 4;

  return (
    <View style={styles.root}>
      <View
        style={[
          styles.infoBox,
          {
            backgroundColor: isDark ? 'rgba(37, 99, 235, 0.14)' : '#EFF6FF',
            borderColor: isDark ? 'rgba(59, 130, 246, 0.3)' : '#BFDBFE',
          },
        ]}
      >
        <Text style={[styles.infoTitle, { color: isDark ? '#93C5FD' : '#0F2C59' }]}>
          Walk-In Counter NTC / ARTA CSM Capture (RA 11032)
        </Text>
        <Text style={[styles.infoSubtitle, { color: isDark ? colors.neutral[300] : '#334155' }]}>
          Record the applicant&apos;s Client Satisfaction Measurement responses before releasing the physical accountable form.
          {typeof applicantName === 'string' && applicantName.length > 0 ? ` Applicant: ${applicantName}` : ''}
          {typeof referenceNumber === 'string' && referenceNumber.length > 0 ? ` · Ref: ${referenceNumber}` : ''}
          {typeof serviceName === 'string' && serviceName.length > 0 ? ` · ${serviceName}` : ''}
        </Text>
      </View>

      {submitError !== null && (
        <View style={styles.errorBox}>
          <Lucide name="alert-circle" size={15} color="#B91C1C" />
          <Text style={styles.errorText}>{submitError}</Text>
        </View>
      )}

      {/* Client Profile */}
      <View style={[styles.card, { backgroundColor: colors.cardBg, borderColor: colors.border }]}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Client Profile</Text>
        <Controller
          control={form.control}
          name="clientType"
          render={({ field }) => (
            <View style={styles.pillRow}>
              {WALKIN_CLIENT_TYPE_OPTIONS.map((opt) => {
                const selected = field.value === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    onPress={() => field.onChange(opt.value)}
                    style={[
                      styles.pill,
                      {
                        backgroundColor: selected ? '#0F2C59' : isDark ? colors.neutral[800] : COLORS.neutral[50],
                        borderColor: selected ? '#0F2C59' : colors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.pillText, { color: selected ? '#FFFFFF' : colors.text }]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        />

        <View style={[styles.demoRow, { flexDirection: isCompact ? 'column' : 'row' }]}>
          <View style={{ flex: 2 }}>
            <Text style={[styles.label, { color: colors.textMuted }]}>Sex (Optional)</Text>
            <Controller
              control={form.control}
              name="sex"
              render={({ field }) => (
                <View style={styles.pillRow}>
                  {WALKIN_SEX_OPTIONS.map((opt) => {
                    const selected = field.value === opt.value;
                    return (
                      <TouchableOpacity
                        key={opt.value}
                        onPress={() => field.onChange(selected ? '' : opt.value)}
                        style={[
                          styles.pillSmall,
                          {
                            backgroundColor: selected ? '#0F2C59' : isDark ? colors.neutral[800] : COLORS.neutral[50],
                            borderColor: selected ? '#0F2C59' : colors.border,
                          },
                        ]}
                      >
                        <Text style={[styles.pillSmallText, { color: selected ? '#FFFFFF' : colors.text }]}>
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.label, { color: colors.textMuted }]}>Age (Optional)</Text>
            <Controller
              control={form.control}
              name="age"
              render={({ field }) => (
                <TextInput
                  style={[
                    styles.input,
                    {
                      backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
                      borderColor: colors.border,
                      color: colors.text,
                    },
                  ]}
                  value={field.value}
                  onChangeText={field.onChange}
                  placeholder="e.g. 34"
                  placeholderTextColor={COLORS.neutral[400]}
                  keyboardType="numeric"
                  maxLength={3}
                />
              )}
            />
          </View>
        </View>
      </View>

      {/* Citizen's Charter */}
      <View style={[styles.card, { backgroundColor: colors.cardBg, borderColor: colors.border }]}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Part I — Citizen&apos;s Charter (CC1 – CC3)
        </Text>
        <Text style={[styles.label, { color: colors.textMuted }]}>CC1: Citizen&apos;s Charter Awareness</Text>
        <Controller
          control={form.control}
          name="cc1"
          render={({ field }) => (
            <View style={{ gap: 6 }}>
              {WALKIN_CC1_OPTIONS.map((opt) => {
                const selected = field.value === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    onPress={() => field.onChange(opt.value)}
                    style={[
                      styles.radioRow,
                      {
                        backgroundColor: selected
                          ? isDark
                            ? 'rgba(37, 99, 235, 0.2)'
                            : '#EFF6FF'
                          : isDark
                            ? colors.neutral[800]
                            : COLORS.neutral[50],
                        borderColor: selected ? '#2563EB' : colors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.radioText, { color: colors.text }]}>{opt.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        />

        <Text style={[styles.label, { color: colors.textMuted, marginTop: 6, opacity: isCcDisabled ? 0.5 : 1 }]}>
          CC2: Visibility of Citizen&apos;s Charter
        </Text>
        <Controller
          control={form.control}
          name="cc2"
          render={({ field }) => (
            <View style={styles.pillRow}>
              {WALKIN_CC2_OPTIONS.map((opt) => {
                const selected = field.value === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    disabled={isCcDisabled}
                    onPress={() => field.onChange(opt.value)}
                    style={[
                      styles.pillSmall,
                      {
                        opacity: isCcDisabled ? 0.45 : 1,
                        backgroundColor: selected ? '#0F2C59' : isDark ? colors.neutral[800] : COLORS.neutral[50],
                        borderColor: selected ? '#0F2C59' : colors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.pillSmallText, { color: selected ? '#FFFFFF' : colors.text }]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        />

        <Text style={[styles.label, { color: colors.textMuted, marginTop: 6, opacity: isCcDisabled ? 0.5 : 1 }]}>
          CC3: Helpfulness of Citizen&apos;s Charter
        </Text>
        <Controller
          control={form.control}
          name="cc3"
          render={({ field }) => (
            <View style={styles.pillRow}>
              {WALKIN_CC3_OPTIONS.map((opt) => {
                const selected = field.value === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    disabled={isCcDisabled}
                    onPress={() => field.onChange(opt.value)}
                    style={[
                      styles.pillSmall,
                      {
                        opacity: isCcDisabled ? 0.45 : 1,
                        backgroundColor: selected ? '#0F2C59' : isDark ? colors.neutral[800] : COLORS.neutral[50],
                        borderColor: selected ? '#0F2C59' : colors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.pillSmallText, { color: selected ? '#FFFFFF' : colors.text }]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        />
      </View>

      {/* SQD0 - SQD8 */}
      <View style={[styles.card, { backgroundColor: colors.cardBg, borderColor: colors.border }]}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Part II — Service Quality Dimensions (5 = Strongly Agree … 1 = Strongly Disagree)
        </Text>
        <View style={{ gap: 8 }}>
          {WALKIN_SQD_QUESTIONS.map((q) => {
            const opts = q.allowNa
              ? WALKIN_LIKERT_OPTIONS
              : WALKIN_LIKERT_OPTIONS.filter((o) => o.value !== 'NA');
            return (
              <View
                key={q.key}
                style={[
                  styles.sqdRow,
                  {
                    backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral[50],
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.sqdCode, { color: colors.text }]}>
                    {q.code} · {q.dimension}
                  </Text>
                  <Text style={[styles.sqdStatement, { color: colors.textMuted }]}>{q.statement}</Text>
                </View>
                <Controller
                  control={form.control}
                  name={q.key}
                  render={({ field }) => (
                    <View style={styles.pillRow}>
                      {opts.map((opt) => {
                        const selected = field.value === opt.value;
                        const pal = getScorePalette(opt.value, selected, isDark);
                        return (
                          <TouchableOpacity
                            key={String(opt.value)}
                            onPress={() => field.onChange(opt.value)}
                            style={[
                              styles.scorePill,
                              { backgroundColor: pal.bg, borderColor: pal.border },
                            ]}
                          >
                            <Text style={[styles.scorePillText, { color: pal.text }]}>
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

      {/* Suggestions & Anonymity */}
      <View style={[styles.card, { backgroundColor: colors.cardBg, borderColor: colors.border }]}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Part III — Suggestions</Text>
        <Controller
          control={form.control}
          name="suggestions"
          render={({ field }) => (
            <TextInput
              style={[
                styles.input,
                styles.textArea,
                {
                  backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              value={field.value}
              onChangeText={field.onChange}
              placeholder="Optional client suggestions or remarks..."
              placeholderTextColor={COLORS.neutral[400]}
              multiline
              numberOfLines={3}
              maxLength={2000}
            />
          )}
        />
        <View style={styles.anonRow}>
          <Text style={[styles.anonLabel, { color: colors.text }]}>Record anonymously</Text>
          <Controller
            control={form.control}
            name="isAnonymous"
            render={({ field }) => (
              <Switch
                value={field.value}
                onValueChange={field.onChange}
                trackColor={{ false: COLORS.neutral[300], true: '#059669' }}
                thumbColor="#FFFFFF"
              />
            )}
          />
        </View>
      </View>

      <View style={[styles.actionsRow, { flexDirection: isCompact ? 'column-reverse' : 'row' }]}>
        <TouchableOpacity
          onPress={onCancel}
          disabled={isSubmitting}
          style={[styles.cancelBtn, { borderColor: colors.border }]}
        >
          <Text style={[styles.cancelBtnText, { color: colors.text }]}>Cancel</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={onSubmit}
          disabled={isSubmitting}
          style={[styles.submitBtn, isSubmitting && { opacity: 0.7 }]}
        >
          {isSubmitting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Lucide name="check-circle" size={15} color="#FFFFFF" />
          )}
          <Text style={styles.submitBtnText}>
            {isSubmitting ? 'Saving CSM Feedback...' : 'Save Walk-In CSM Feedback'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: SPACING[12] },
  infoBox: { borderWidth: 1, borderRadius: RADIUS.card, padding: 12, gap: 4 },
  infoTitle: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13.5, fontWeight: '700' },
  infoSubtitle: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, lineHeight: 17 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: RADIUS.button,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  errorText: { flex: 1, fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: '#B91C1C', fontWeight: '600' },
  card: { borderWidth: 1, borderRadius: RADIUS.card, padding: 14, gap: 8 },
  sectionTitle: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: '700' },
  label: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11.5, fontWeight: '600', marginBottom: 3 },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: RADIUS.button, borderWidth: 1 },
  pillText: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, fontWeight: '600' },
  pillSmall: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: RADIUS.button, borderWidth: 1 },
  pillSmallText: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: '600' },
  demoRow: { gap: 10, marginTop: 4 },
  input: {
    borderWidth: 1,
    borderRadius: RADIUS.button,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
  },
  textArea: { minHeight: 72, textAlignVertical: 'top' },
  radioRow: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: RADIUS.button, borderWidth: 1 },
  radioText: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12 },
  sqdRow: { borderWidth: 1, borderRadius: RADIUS.button, padding: 10, gap: 6 },
  sqdCode: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, fontWeight: '700' },
  sqdStatement: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11.5, lineHeight: 16 },
  scorePill: {
    minWidth: 36,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: RADIUS.button,
    borderWidth: 1,
    alignItems: 'center',
  },
  scorePillText: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11.5, fontWeight: '700' },
  anonRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  anonLabel: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12.5, fontWeight: '600' },
  actionsRow: { justifyContent: 'flex-end', gap: 10, marginTop: 4 },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: RADIUS.button,
    borderWidth: 1,
    alignItems: 'center',
  },
  cancelBtnText: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12.5, fontWeight: '600' },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: RADIUS.button,
    backgroundColor: '#059669',
  },
  submitBtnText: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12.5, fontWeight: '700', color: '#FFFFFF' },
});
