import React from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { Icon, TYPOGRAPHY, RADIUS, SPACING, useTheme } from '@edge/ui';
import { formatElementsDisplayValue } from '@edge/api';

export interface AppliedServiceDetail {
  id?: string;
  name: string;
  category?: string;
  variant?: string;
  applicationType?: string;
  element?: string;
}

export interface HeroReviewHeaderProps {
  serviceName?: string;
  category?: string;
  isExamService?: boolean;
  variantLabel?: string;
  applicationType?: string;
  element?: string;
  scheduleSummaryText?: string | null;
  mode?: string;
  services?: AppliedServiceDetail[];
  totalApplicants?: number;
  isDesktop?: boolean;
  isAssessmentOnly?: boolean;
}

export function HeroReviewHeader({
  serviceName,
  category,
  isExamService = false,
  variantLabel,
  applicationType,
  element,
  scheduleSummaryText,
  mode = 'Single Application',
  services,
  totalApplicants,
  isDesktop = true,
  isAssessmentOnly = false,
}: HeroReviewHeaderProps) {
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isCompact = !isDesktop || width < 640;

  // Consolidate services list
  const activeServices: AppliedServiceDetail[] = React.useMemo(() => {
    if (services && services.length > 0) {
      return services.map((s) => ({
        ...s,
        element: s.element || element,
        applicationType: s.applicationType || applicationType,
        category: s.category || category || (isExamService ? 'Exams' : undefined),
        variant: s.variant || (variantLabel && variantLabel !== 'Standard' ? variantLabel : undefined),
      }));
    }
    if (serviceName && serviceName.trim().length > 0) {
      return [
        {
          name: serviceName,
          variant: variantLabel && variantLabel !== 'Standard' ? variantLabel : undefined,
          category: category || (isExamService ? 'Exams' : undefined),
          applicationType,
          element,
        },
      ];
    }
    return [
      {
        name: 'Service Application',
        variant: variantLabel && variantLabel !== 'Standard' ? variantLabel : undefined,
        category: category,
        applicationType,
        element,
      },
    ];
  }, [services, serviceName, variantLabel, isExamService, category, applicationType, element]);

  const isBulk = mode.toLowerCase().includes('bulk') || (totalApplicants !== undefined && totalApplicants > 1);
  const displayModeText = isBulk
    ? (totalApplicants !== undefined && totalApplicants > 0
        ? `Bulk Application (${totalApplicants} Applicants)`
        : 'Bulk Application')
    : 'Single Application';

  const cardBg = isDark ? colors.neutral[800] : '#FFFFFF';
  const cardBorder = isDark ? colors.neutral[700] : '#E2E8F0';
  const textPrimary = isDark ? colors.neutral[100] : '#0F172A';
  const textSecondary = isDark ? colors.neutral[400] : '#64748B';

  const bulkBadgeBg = isDark ? 'rgba(180, 83, 9, 0.2)' : '#FEF3C7';
  const bulkBadgeBorder = isDark ? '#B45309' : '#FDE68A';
  const bulkBadgeColor = isDark ? '#FBBF24' : '#D97706';

  const singleBadgeBg = isDark ? 'rgba(29, 78, 216, 0.15)' : '#EFF6FF';
  const singleBadgeBorder = isDark ? '#1D4ED8' : '#DBEAFE';
  const singleBadgeColor = isDark ? '#60A5FA' : '#1D4ED8';

  const itemBg = isDark ? colors.neutral[900] : '#F8FAFC';
  const itemBorder = isDark ? colors.neutral[700] : '#E2E8F0';

  return (
    <View style={[styles.container, { backgroundColor: cardBg, borderColor: cardBorder }]}>
      {/* ── Top Meta Bar: Mode + Processing Office ── */}
      <View style={styles.topMetaBar}>
        <View style={styles.leftTags}>
          {/* Mode Badge */}
          <View
            style={[
              styles.modePill,
              {
                backgroundColor: isBulk ? bulkBadgeBg : singleBadgeBg,
                borderColor: isBulk ? bulkBadgeBorder : singleBadgeBorder,
              },
            ]}
          >
            <Icon
              name={isBulk ? 'users' : 'user'}
              size={12}
              color={isBulk ? bulkBadgeColor : singleBadgeColor}
            />
            <Text
              style={[
                styles.modePillText,
                { color: isBulk ? bulkBadgeColor : singleBadgeColor },
              ]}
            >
              {displayModeText}
            </Text>
          </View>

          {/* Application Intent Badge: Assessment Only vs Official Application */}
          {isAssessmentOnly ? (
            <View
              style={[
                styles.countPill,
                {
                  backgroundColor: isDark ? 'rgba(147, 51, 234, 0.2)' : '#FAF5FF',
                  borderColor: isDark ? '#9333EA' : '#E9D5FF',
                },
              ]}
            >
              <Icon name="search" size={11} color={isDark ? '#C084FC' : '#7E22CE'} />
              <Text
                style={[
                  styles.countPillText,
                  { color: isDark ? '#C084FC' : '#7E22CE' },
                ]}
              >
                For Assessment Only
              </Text>
            </View>
          ) : (
            <View
              style={[
                styles.countPill,
                {
                  backgroundColor: isDark ? 'rgba(37, 99, 235, 0.15)' : '#EFF6FF',
                  borderColor: isDark ? '#2563EB' : '#BFDBFE',
                },
              ]}
            >
              <Icon name="file-text" size={11} color={isDark ? '#93C5FD' : '#1D4ED8'} />
              <Text
                style={[
                  styles.countPillText,
                  { color: isDark ? '#93C5FD' : '#1D4ED8' },
                ]}
              >
                Official Application
              </Text>
            </View>
          )}

          {/* Multiple Services Count Badge */}
          {activeServices.length > 1 && (
            <View
              style={[
                styles.countPill,
                {
                  backgroundColor: isDark ? 'rgba(99, 102, 241, 0.2)' : '#EEF2FF',
                  borderColor: isDark ? '#6366F1' : '#C7D2FE',
                },
              ]}
            >
              <Icon name="layers" size={11} color={isDark ? '#A5B4FC' : '#4F46E5'} />
              <Text
                style={[
                  styles.countPillText,
                  { color: isDark ? '#A5B4FC' : '#4F46E5' },
                ]}
              >
                {activeServices.length} Services
              </Text>
            </View>
          )}
        </View>

        {/* Processing Office / Schedule Info */}
        {scheduleSummaryText && (
          <View style={[styles.officePill, { backgroundColor: itemBg, borderColor: itemBorder }]}>
            <Icon
              name={isExamService ? 'map-pin' : 'map-pin'}
              size={12}
              color={isDark ? colors.brand[400] : '#2563EB'}
              style={{ marginTop: 2 }}
            />
            <Text style={[styles.officeLabel, { color: textSecondary }]}>
              {isExamService ? 'Exam Venue:' : 'Office:'}
            </Text>
            <Text style={[styles.officeValue, { color: textPrimary }]}>
              {scheduleSummaryText}
            </Text>
          </View>
        )}
      </View>

      {/* ── Services Display ── */}
      {activeServices.length === 1 ? (
        // Single Service Display
        <View style={styles.singleServiceBlock}>
          <View
            style={[
              styles.serviceIconWrap,
              {
                backgroundColor: isDark ? colors.neutral[700] : '#EFF6FF',
                borderColor: isDark ? colors.brand[500] : '#BFDBFE',
              },
            ]}
          >
            <Icon
              name={isExamService ? 'book-open' : 'award'}
              size={22}
              color={isDark ? colors.brand[400] : '#1D4ED8'}
            />
          </View>
          <View style={styles.singleServiceInfo}>
            <Text style={[styles.serviceSectionTitle, { color: textSecondary }]}>
              APPLICATION FOR SERVICE
            </Text>
            <Text style={[styles.serviceTitle, { color: textPrimary }]}>
              {activeServices[0]?.name}
            </Text>
            <View style={styles.badgesRow}>
              {activeServices[0]?.category && (
                <View
                  style={[
                    styles.tagBadge,
                    {
                      backgroundColor: isDark ? colors.neutral[700] : '#F1F5F9',
                      borderColor: isDark ? colors.neutral[600] : '#CBD5E1',
                    },
                  ]}
                >
                  <Icon name="grid" size={10} color={textSecondary} />
                  <Text style={[styles.tagBadgeText, { color: textSecondary }]}>
                    {activeServices[0]?.category}
                  </Text>
                </View>
              )}
              {activeServices[0]?.variant && (() => {
                const variantStr = activeServices[0].variant;
                const isCombinedVariant = variantStr.includes('+');
                return (
                  <View
                    style={[
                      styles.tagBadge,
                      isCombinedVariant
                        ? {
                            backgroundColor: isDark ? 'rgba(16, 185, 129, 0.2)' : '#ECFDF5',
                            borderColor: isDark ? '#059669' : '#A7F3D0',
                          }
                        : {
                            backgroundColor: isDark ? 'rgba(14, 165, 233, 0.15)' : '#F0F9FF',
                            borderColor: isDark ? '#0284C7' : '#BAE6FD',
                          },
                    ]}
                  >
                    <Icon
                      name="layers"
                      size={10}
                      color={isCombinedVariant ? (isDark ? '#34D399' : '#047857') : (isDark ? '#38BDF8' : '#0284C7')}
                    />
                    <Text
                      style={[
                        styles.tagBadgeText,
                        {
                          color: isCombinedVariant ? (isDark ? '#34D399' : '#047857') : (isDark ? '#38BDF8' : '#0284C7'),
                          fontWeight: '700',
                        },
                      ]}
                    >
                      {isCombinedVariant ? `Combined: ${variantStr}` : `Variant: ${variantStr}`}
                    </Text>
                  </View>
                );
              })()}
              {activeServices[0]?.applicationType &&
                activeServices[0].applicationType.trim().toLowerCase() !==
                  (activeServices[0]?.variant || '').trim().toLowerCase() && (
                <View
                  style={[
                    styles.tagBadge,
                    {
                      backgroundColor: isDark ? 'rgba(124, 58, 237, 0.15)' : '#F5F3FF',
                      borderColor: isDark ? '#7C3AED' : '#DDD6FE',
                    },
                  ]}
                >
                  <Icon name="tag" size={10} color={isDark ? '#A78BFA' : '#7C3AED'} />
                  <Text
                    style={[
                      styles.tagBadgeText,
                      { color: isDark ? '#A78BFA' : '#7C3AED', fontWeight: '600' },
                    ]}
                  >
                    Type: {activeServices[0]?.applicationType}
                  </Text>
                </View>
              )}
              {(() => {
                const displayElement =
                  formatElementsDisplayValue(activeServices[0]?.element) ??
                  formatElementsDisplayValue(element);
                if (!displayElement) return null;
                return (
                  <View
                    style={[
                      styles.tagBadge,
                      {
                        backgroundColor: isDark ? 'rgba(13, 148, 136, 0.15)' : '#F0FDFA',
                        borderColor: isDark ? '#0D9488' : '#99F6E4',
                      },
                    ]}
                  >
                    <Icon name="cpu" size={10} color={isDark ? '#2DD4BF' : '#0D9488'} />
                    <Text
                      style={[
                        styles.tagBadgeText,
                        { color: isDark ? '#2DD4BF' : '#0D9488', fontWeight: '600' },
                      ]}
                    >
                      Elements: {displayElement.replace(/^elements?:\s*/i, '')}
                    </Text>
                  </View>
                );
              })()}
            </View>
          </View>
        </View>
      ) : (
        // Multiple Services Display
        <View style={styles.multiServiceBlock}>
          <Text style={[styles.serviceSectionTitle, { color: textSecondary, marginBottom: 8 }]}>
            APPLIED SERVICES ({activeServices.length})
          </Text>
          <View style={styles.servicesGrid}>
            {activeServices.map((svc, idx) => (
              <View
                key={svc.id ?? `svc-${idx}`}
                style={[
                  styles.serviceCard,
                  isCompact && { minWidth: 0, width: '100%', flex: undefined },
                  { backgroundColor: itemBg, borderColor: itemBorder },
                ]}
              >
                <View style={styles.serviceCardHeader}>
                  <View
                    style={[
                      styles.serviceMiniIcon,
                      { backgroundColor: isDark ? colors.neutral[700] : '#EFF6FF' },
                    ]}
                  >
                    <Icon name="award" size={14} color={isDark ? colors.brand[400] : '#1D4ED8'} />
                  </View>
                  <Text style={[styles.serviceCardTitle, { color: textPrimary }]} numberOfLines={1}>
                    {svc.name}
                  </Text>
                </View>
                <View style={styles.badgesRow}>
                  {svc.category && (
                    <View
                      style={[
                        styles.tagBadge,
                        {
                          backgroundColor: isDark ? colors.neutral[800] : '#FFFFFF',
                          borderColor: isDark ? colors.neutral[700] : '#E2E8F0',
                        },
                      ]}
                    >
                      <Text style={[styles.tagBadgeText, { color: textSecondary }]}>
                        {svc.category}
                      </Text>
                    </View>
                  )}
                  {svc.variant && (
                    <View
                      style={[
                        styles.tagBadge,
                        {
                          backgroundColor: isDark ? 'rgba(14, 165, 233, 0.15)' : '#F0F9FF',
                          borderColor: isDark ? '#0284C7' : '#BAE6FD',
                        },
                      ]}
                    >
                      <Icon name="layers" size={10} color={isDark ? '#38BDF8' : '#0284C7'} />
                      <Text
                        style={[
                          styles.tagBadgeText,
                          { color: isDark ? '#38BDF8' : '#0284C7', fontWeight: '600' },
                        ]}
                      >
                        Variant: {svc.variant}
                      </Text>
                    </View>
                  )}
                  {svc.applicationType && (
                    <View
                      style={[
                        styles.tagBadge,
                        {
                          backgroundColor: isDark ? 'rgba(124, 58, 237, 0.15)' : '#F5F3FF',
                          borderColor: isDark ? '#7C3AED' : '#DDD6FE',
                        },
                      ]}
                    >
                      <Icon name="tag" size={10} color={isDark ? '#A78BFA' : '#7C3AED'} />
                      <Text
                        style={[
                          styles.tagBadgeText,
                          { color: isDark ? '#A78BFA' : '#7C3AED', fontWeight: '600' },
                        ]}
                      >
                        Type: {svc.applicationType}
                      </Text>
                    </View>
                  )}
                  {(() => {
                    const svcDisplayElement = formatElementsDisplayValue(svc.element);
                    if (!svcDisplayElement) return null;
                    return (
                      <View
                        style={[
                          styles.tagBadge,
                          {
                            backgroundColor: isDark ? 'rgba(20, 184, 166, 0.15)' : '#F0FDFA',
                            borderColor: isDark ? '#0D9488' : '#99F6E4',
                          },
                        ]}
                      >
                        <Icon name="cpu" size={10} color={isDark ? '#2DD4BF' : '#0D9488'} />
                        <Text
                          style={[
                            styles.tagBadgeText,
                            { color: isDark ? '#2DD4BF' : '#0D9488', fontWeight: '600' },
                          ]}
                        >
                          Elements: {svcDisplayElement.replace(/^elements?:\s*/i, '')}
                        </Text>
                      </View>
                    );
                  })()}
                </View>
              </View>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: RADIUS.card,
    padding: SPACING[16],
    borderWidth: 1,
    marginBottom: SPACING[16],
    gap: SPACING[12],
  },
  topMetaBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING[8],
  },
  leftTags: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING[8],
  },
  modePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  modePillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  countPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  countPillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '600',
  },
  officePill: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    flexShrink: 1,
    maxWidth: '100%',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  officeLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '600',
    lineHeight: 16,
  },
  officeValue: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 16,
    flexShrink: 1,
  },
  singleServiceBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[12],
  },
  serviceIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
  },
  singleServiceInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  serviceSectionTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  serviceTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 16,
    fontWeight: '700',
  },
  badgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  tagBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
  },
  tagBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
  },
  multiServiceBlock: {
    gap: 6,
  },
  servicesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  serviceCard: {
    flex: 1,
    minWidth: 240,
    padding: SPACING[10],
    borderRadius: RADIUS.card,
    borderWidth: 1,
    gap: 6,
  },
  serviceCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  serviceMiniIcon: {
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  serviceCardTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
});
