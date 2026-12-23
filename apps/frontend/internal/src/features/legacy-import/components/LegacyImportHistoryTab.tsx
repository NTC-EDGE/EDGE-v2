import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  COLORS,
  EdgeCircleSpinner,
  Icon as Lucide,
  RADIUS,
  SHADOWS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
} from '@edge/ui';
import type { LegacyImportBatchesPageDto } from '@edge/api';
import { LEGACY_PAGE_SIZES, LegacyPageSize } from '../schemas/legacyImportSchema';

export interface LegacyImportHistoryTabProps {
  data: LegacyImportBatchesPageDto | null;
  isLoading: boolean;
  page: number;
  pageSize: LegacyPageSize;
  onPageChange: (next: number) => void;
  onPageSizeChange: (next: LegacyPageSize) => void;
  onRefresh: () => void;
}

function formatDateTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function LegacyImportHistoryTab({
  data,
  isLoading,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  onRefresh,
}: LegacyImportHistoryTabProps) {
  const { colors, isDark } = useTheme();
  const surfaceBg = isDark ? colors.neutral[900] : COLORS.neutral.white;
  const subtleBg = isDark ? colors.neutral[800] : '#F8FAFC';
  const primaryBg = isDark ? colors.brand[600] : colors.brand.primary;

  if (isLoading && data === null) {
    return (
      <View style={[styles.centerCard, { backgroundColor: surfaceBg, borderColor: colors.border }]}>
        <EdgeCircleSpinner />
        <Text style={[styles.loadingText, { color: colors.text }]}>Loading import history...</Text>
      </View>
    );
  }

  const items = data?.items ?? [];
  const totalCount = data?.totalCount ?? 0;
  const totalPages = data?.totalPages ?? 1;
  const rangeStart = totalCount > 0 ? (page - 1) * pageSize + 1 : 0;
  const rangeEnd = totalCount > 0 ? Math.min(totalCount, rangeStart + items.length - 1) : 0;

  return (
    <View style={[styles.card, { backgroundColor: surfaceBg, borderColor: colors.border }]}>
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: colors.text }]}>
          Imported Batches ({totalCount})
        </Text>
        <View style={styles.headerRight}>
          <View style={styles.pageSizeRow}>
            {LEGACY_PAGE_SIZES.map((sz) => {
              const active = pageSize === sz;
              return (
                <Pressable
                  key={sz}
                  onPress={() => onPageSizeChange(sz)}
                  style={[
                    styles.pageSizeBtn,
                    {
                      borderColor: active ? primaryBg : colors.border,
                      backgroundColor: active
                        ? isDark
                          ? colors.neutral[800]
                          : colors.brand.light
                        : 'transparent',
                    },
                    Platform.select({ web: { cursor: 'pointer' } }),
                  ]}
                >
                  <Text
                    style={[
                      styles.pageSizeText,
                      {
                        color: active
                          ? isDark
                            ? colors.brand[400]
                            : colors.brand.primary
                          : colors.textMuted,
                      },
                    ]}
                  >
                    {sz}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Pressable
            onPress={onRefresh}
            style={[
              styles.refreshBtn,
              { borderColor: colors.border, backgroundColor: subtleBg },
              Platform.select({ web: { cursor: 'pointer' } }),
            ]}
          >
            <Lucide name="refresh-cw" size={13} color={colors.text} />
            <Text style={[styles.refreshText, { color: colors.text }]}>Refresh</Text>
          </Pressable>
        </View>
      </View>

      {items.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Lucide name="inbox" size={28} color={colors.textMuted} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>No legacy batches imported yet</Text>
        </View>
      ) : (
        <View style={styles.list}>
          {items.map((batch) => (
            <View
              key={batch.id}
              style={[styles.batchCard, { backgroundColor: subtleBg, borderColor: colors.border }]}
            >
              <View style={styles.batchTop}>
                <Text style={[styles.batchCode, { color: colors.brand.primary }]}>
                  {batch.batchCode}
                </Text>
                <View
                  style={[
                    styles.sourceBadge,
                    { backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral.white, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.sourceBadgeText, { color: colors.text }]}>
                    {batch.sourceSystem}
                  </Text>
                </View>
                <Text style={[styles.batchDate, { color: colors.textMuted }]}>
                  {formatDateTime(batch.importedAtUtc)}
                </Text>
              </View>

              <View style={styles.metricsRow}>
                <Text style={[styles.metricItem, { color: isDark ? '#6EE7B7' : '#047857' }]}>
                  Imported: {batch.importedCount}
                </Text>
                {batch.skippedDuplicateCount > 0 && (
                  <Text style={[styles.metricItem, { color: isDark ? '#FCD34D' : '#B45309' }]}>
                    Skipped duplicates: {batch.skippedDuplicateCount}
                  </Text>
                )}
                {batch.failedCount > 0 && (
                  <Text style={[styles.metricItem, { color: COLORS.semantic.error }]}>
                    Errors: {batch.failedCount}
                  </Text>
                )}
                {batch.linkedClientCount > 0 && (
                  <Text style={[styles.metricItem, { color: colors.brand.primary }]}>
                    Linked clients: {batch.linkedClientCount}
                  </Text>
                )}
              </View>

              {typeof batch.serviceSummary === 'string' && batch.serviceSummary.length > 0 && (
                <Text style={[styles.serviceSummary, { color: colors.textMuted }]} numberOfLines={2}>
                  Services: {batch.serviceSummary}
                </Text>
              )}

              <Text style={[styles.uploadedBy, { color: colors.textMuted }]}>
                Uploaded by {batch.importedByName}
              </Text>
            </View>
          ))}
        </View>
      )}

      {totalPages > 1 && (
        <View style={[styles.footer, { borderTopColor: colors.border }]}>
          <Text style={[styles.rangeText, { color: colors.textMuted }]}>
            Showing {rangeStart}–{rangeEnd} of {totalCount}
          </Text>
          <View style={styles.pageNavGroup}>
            <Pressable
              disabled={!(data?.hasPreviousPage ?? page > 1)}
              onPress={() => onPageChange(page - 1)}
              style={[
                styles.pageBtn,
                { borderColor: colors.border, opacity: data?.hasPreviousPage ? 1 : 0.45 },
              ]}
            >
              <Lucide name="chevron-left" size={14} color={colors.text} />
            </Pressable>
            <Text style={[styles.pageNumText, { color: colors.textMuted }]}>
              Page {page} of {totalPages}
            </Text>
            <Pressable
              disabled={!(data?.hasNextPage ?? page < totalPages)}
              onPress={() => onPageChange(page + 1)}
              style={[
                styles.pageBtn,
                { borderColor: colors.border, opacity: data?.hasNextPage ? 1 : 0.45 },
              ]}
            >
              <Lucide name="chevron-right" size={14} color={colors.text} />
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  centerCard: {
    minHeight: 220,
    borderRadius: RADIUS.card,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING[12],
    padding: SPACING[24],
  },
  loadingText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  card: {
    width: '100%',
    borderRadius: RADIUS.card,
    borderWidth: 1,
    padding: SPACING[16],
    gap: SPACING[12],
    ...SHADOWS.card,
  },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[8],
  },
  title: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
  },
  pageSizeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pageSizeBtn: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  pageSizeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: '600',
  },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  refreshText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  emptyWrap: {
    paddingVertical: SPACING[32],
    alignItems: 'center',
    gap: SPACING[8],
  },
  emptyTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: '600',
  },
  list: {
    gap: SPACING[8],
  },
  batchCard: {
    borderRadius: RADIUS.input,
    borderWidth: 1,
    padding: SPACING[12],
    gap: 6,
  },
  batchTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[8],
  },
  batchCode: {
    fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
    fontSize: 13,
    fontWeight: '700',
  },
  sourceBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.circle,
    borderWidth: 1,
  },
  sourceBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '600',
  },
  batchDate: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    marginLeft: 'auto',
  },
  metricsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[12],
  },
  metricItem: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontWeight: '700',
  },
  serviceSummary: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
  },
  uploadedBy: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: SPACING[10],
    borderTopWidth: 1,
  },
  rangeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  pageNavGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pageBtn: {
    padding: 6,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  pageNumText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '600',
  },
});
