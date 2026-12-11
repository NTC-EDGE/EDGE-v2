import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { COLORS, Icon as Lucide, RADIUS, SHADOWS, SPACING, TYPOGRAPHY, useTheme } from '@edge/ui';

type IconName = keyof typeof Lucide.glyphMap;
export type ConfigSectionTone = 'neutral' | 'primary' | 'success' | 'warning';

interface CollapsibleConfigSectionProps {
  title: string;
  icon: IconName;
  summaryText?: string;
  summaryTone?: ConfigSectionTone;
  badgeText?: string;
  isExpanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

export function CollapsibleConfigSection({
  title,
  icon,
  summaryText,
  summaryTone = 'neutral',
  badgeText,
  isExpanded,
  onToggle,
  children,
}: CollapsibleConfigSectionProps) {
  const { colors, isDark } = useTheme();

  const getToneColors = (tone: ConfigSectionTone) => {
    switch (tone) {
      case 'success':
        return {
          bg: isDark ? 'rgba(16, 185, 129, 0.16)' : '#ECFDF5',
          border: isDark ? 'rgba(16, 185, 129, 0.4)' : '#A7F3D0',
          text: isDark ? '#34D399' : '#047857',
          dot: '#10B981',
        };
      case 'warning':
        return {
          bg: isDark ? 'rgba(245, 158, 11, 0.16)' : '#FEF3C7',
          border: isDark ? 'rgba(245, 158, 11, 0.4)' : '#FCD34D',
          text: isDark ? '#FBBF24' : '#B45309',
          dot: '#F59E0B',
        };
      case 'primary':
        return {
          bg: isDark ? 'rgba(79, 70, 229, 0.18)' : '#EEF2FF',
          border: isDark ? 'rgba(99, 102, 241, 0.4)' : '#C7D2FE',
          text: isDark ? colors.brand[400] : colors.brand.primary,
          dot: COLORS.brand.indigo,
        };
      default:
        return {
          bg: isDark ? colors.neutral[800] : colors.neutral[100],
          border: colors.border,
          text: colors.textMuted,
          dot: colors.textMuted,
        };
    }
  };

  const toneStyle = getToneColors(summaryTone);
  const showDot = summaryTone !== 'neutral';

  return (
    <View
      style={[
        styles.wrapper,
        {
          backgroundColor: isDark ? colors.neutral[900] : colors.cardBg,
          borderColor: badgeText !== undefined ? '#F59E0B' : colors.border,
        },
        SHADOWS.card,
      ]}
    >
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: isExpanded }}
        style={({ pressed }) => [
          styles.header,
          isExpanded && {
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
          },
          pressed && { opacity: 0.85 },
          Platform.select({ web: { cursor: 'pointer' } }),
        ]}
      >
        <View style={styles.headerLeft}>
          <View
            style={[
              styles.iconBox,
              {
                backgroundColor: isExpanded
                  ? (isDark ? colors.brand[600] : colors.brand.primary)
                  : (isDark ? colors.neutral[800] : '#EEF2FF'),
              },
            ]}
          >
            <Lucide
              name={icon}
              size={18}
              color={isExpanded ? COLORS.neutral.white : (isDark ? colors.brand[400] : colors.brand.primary)}
            />
          </View>
          <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
            {title}
          </Text>
        </View>

        <View style={styles.headerRight}>
          {badgeText !== undefined && badgeText.trim().length > 0 && (
            <View
              style={[
                styles.pill,
                {
                  backgroundColor: isDark ? 'rgba(245, 158, 11, 0.18)' : '#FEF3C7',
                  borderColor: '#F59E0B',
                },
              ]}
            >
              <View style={[styles.dot, { backgroundColor: '#F59E0B' }]} />
              <Text style={[styles.pillText, { color: isDark ? '#FBBF24' : '#B45309' }]}>
                {badgeText}
              </Text>
            </View>
          )}

          {summaryText !== undefined && summaryText.trim().length > 0 && (
            <View
              style={[
                styles.pill,
                {
                  backgroundColor: toneStyle.bg,
                  borderColor: toneStyle.border,
                },
              ]}
            >
              {showDot && <View style={[styles.dot, { backgroundColor: toneStyle.dot }]} />}
              <Text style={[styles.pillText, { color: toneStyle.text }]} numberOfLines={1}>
                {summaryText}
              </Text>
            </View>
          )}

          <View style={styles.chevronBox}>
            <Lucide
              name={isExpanded ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={isExpanded ? (isDark ? colors.brand[400] : colors.brand.primary) : colors.textMuted}
            />
          </View>
        </View>
      </Pressable>

      {isExpanded && <View style={styles.body}>{children}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    borderRadius: RADIUS.dialog,
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[12],
    paddingHorizontal: SPACING[16],
    paddingVertical: SPACING[12],
    flexWrap: 'wrap',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[12],
    flex: 1,
    minWidth: 180,
  },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weights.bold,
    flexShrink: 1,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    flexWrap: 'wrap',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 200,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  pillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  chevronBox: {
    padding: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: SPACING[16],
    gap: SPACING[12],
  },
});
