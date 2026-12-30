import React from 'react';
import { StyleSheet, View, Text } from 'react-native';
import { useTheme, COLORS, RADIUS, SPACING, TYPOGRAPHY, Icon as Lucide } from '@edge/ui';
import type { OfficerHandoffRemarkDto } from '@edge/api';

export interface PreviousOfficerNoteBannerProps {
  handoff: OfficerHandoffRemarkDto | null | undefined;
}

function formatHandoffTimestamp(iso?: string | null): string {
  if (typeof iso !== 'string' || iso.trim().length === 0) return '';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function PreviousOfficerNoteBanner({ handoff }: PreviousOfficerNoteBannerProps) {
  const { isDark } = useTheme();

  if (handoff === null || handoff === undefined) {
    return null;
  }

  const remarksText = typeof handoff.remarks === 'string' ? handoff.remarks.trim() : '';
  if (remarksText.length === 0) {
    return null;
  }

  const actionLower = (handoff.action ?? '').toLowerCase();
  const isReturn =
    actionLower.includes('return') ||
    actionLower.includes('revision') ||
    actionLower.includes('decline');

  const bgColor = isReturn
    ? (isDark ? '#451A03' : '#FFFBEB')
    : (isDark ? '#1E1B4B' : '#EEF2FF');
  const borderColor = isReturn
    ? (isDark ? '#B45309' : '#F59E0B')
    : (isDark ? '#4338CA' : '#C7D2FE');
  const accentColor = isReturn
    ? (isDark ? '#FBBF24' : '#B45309')
    : (isDark ? '#A5B4FC' : '#4338CA');
  const textColor = isReturn
    ? (isDark ? '#FDE68A' : '#92400E')
    : (isDark ? '#E0E7FF' : '#1E1B4B');
  const subTextColor = isReturn
    ? (isDark ? '#FCD34D' : '#B45309')
    : (isDark ? '#C7D2FE' : '#4338CA');

  const staffName = (handoff.staffName ?? '').trim() || 'Previous Officer';
  const staffRole = (handoff.staffRole ?? '').trim();
  const formattedTime = formatHandoffTimestamp(handoff.timestamp);

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: bgColor,
          borderBottomColor: borderColor,
        },
      ]}
    >
      <View style={styles.iconWrap}>
        <Lucide
          name={isReturn ? 'rotate-ccw' : 'message-square'}
          size={14}
          color={accentColor}
        />
      </View>
      <View style={styles.body}>
        <View style={styles.headerRow}>
          <Text style={[styles.label, { color: accentColor }]}>
            {isReturn ? 'Returned Note' : 'Previous Officer Note'}
          </Text>
          <Text style={[styles.meta, { color: subTextColor }]}>
            {staffName}
            {staffRole.length > 0 ? ` (${staffRole})` : ''}
            {formattedTime.length > 0 ? ` · ${formattedTime}` : ''}
          </Text>
        </View>
        <Text style={[styles.remarkText, { color: textColor }]}>
          {remarksText}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING[8],
    paddingHorizontal: SPACING[16],
    paddingVertical: SPACING[10],
    borderBottomWidth: 1,
  },
  iconWrap: {
    marginTop: 2,
  },
  body: {
    flex: 1,
    gap: 2,
  },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  label: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  meta: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: '500',
  },
  remarkText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.neutral[800],
  },
});
