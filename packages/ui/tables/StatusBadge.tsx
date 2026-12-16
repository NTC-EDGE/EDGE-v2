import React from 'react';
import { StyleSheet, View, Text } from 'react-native';
import { TYPOGRAPHY, LIGHT_COLORS } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { ThemeColors } from '../theme/types';

export const formatStatusBadgeLabel = (status: string): string => {
  const compact = status.toLowerCase().replace(/[\s_-]+/g, '');
  if (compact === 'returned' || compact === 'returnedtoclient') {
    return 'Returned to Client';
  }
  if (compact === 'returnedforevaluation') {
    return 'Returned for Evaluation';
  }
  if (compact === 'returnedforop') {
    return 'Returned for OP';
  }
  return status;
};

export const getStatusColors = (status: string, themeColors?: ThemeColors) => {
  const normalized = status.toLowerCase();
  const compact = normalized.replace(/[\s_-]+/g, '');
  const c = themeColors ?? LIGHT_COLORS;

  if (normalized === 'approved' || normalized === 'active' || normalized === 'complete' || normalized === 'completed') {
    return {
      bg: c.semantic.successBg,
      border: c.semantic.successBorder,
      text: c.semantic.successText,
    };
  }
  if (
    normalized === 'pending' ||
    normalized === 'reviewing' ||
    normalized === 'warning' ||
    compact === 'returnedforevaluation'
  ) {
    return {
      bg: c.semantic.warningBg,
      border: c.semantic.warningBorder,
      text: c.semantic.warningText,
    };
  }
  if (compact === 'returnedforop') {
    return {
      bg: c.semantic.infoBg,
      border: c.semantic.infoBorder,
      text: c.semantic.infoText,
    };
  }
  if (
    normalized === 'rejected' ||
    normalized === 'failed' ||
    normalized === 'error' ||
    compact === 'returned' ||
    compact === 'returnedtoclient'
  ) {
    return {
      bg: c.semantic.errorBg,
      border: c.semantic.errorBorder,
      text: c.semantic.errorText,
    };
  }
  return {
    bg: c.neutral[100],
    border: c.border,
    text: c.textMuted,
  };
};

interface StatusBadgeProps {
  status: string;
}

export function StatusBadge({ status }: StatusBadgeProps) {
  const { colors } = useTheme();
  const badgeColors = getStatusColors(status, colors);
  const label = formatStatusBadgeLabel(status);
  return (
    <View style={[styles.badge, { backgroundColor: badgeColors.bg, borderColor: badgeColors.border }]}>
      <Text style={[styles.badgeText, { color: badgeColors.text }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 9999,
    borderWidth: 1,
  },
  badgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
});
