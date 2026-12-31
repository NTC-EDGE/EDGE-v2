import React, { useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { COLORS, Icon as Lucide, RADIUS, SHADOWS, SPACING, TYPOGRAPHY, useTheme } from '@edge/ui';
import type {
  LegacyImportRowInputDto,
  LegacyImportRowValidationDto,
  LegacyImportServiceSchemaDto,
  LegacyImportValidationResultDto,
} from '@edge/api';
import {
  LEGACY_PAGE_SIZES,
  LEGACY_PREVIEW_STATUS_FILTERS,
  LegacyPageSize,
  LegacyPreviewStatusFilter,
} from '../schemas/legacyImportSchema';

export interface LegacyImportPreviewTableProps {
  validation: LegacyImportValidationResultDto;
  templateSchema: LegacyImportServiceSchemaDto | null;
  parsedRowsByNumber: ReadonlyMap<number, LegacyImportRowInputDto>;
  rows: readonly LegacyImportRowValidationDto[];
  filteredCount: number;
  statusFilter: LegacyPreviewStatusFilter;
  onStatusFilterChange: (next: LegacyPreviewStatusFilter) => void;
  page: number;
  pageSize: LegacyPageSize;
  totalPages: number;
  onPageChange: (next: number) => void;
  onPageSizeChange: (next: LegacyPageSize) => void;
  skipDuplicates: boolean;
  onToggleSkipDuplicates: (val: boolean) => void;
  isCommitting: boolean;
  onCommit: () => void;
  onDownloadErrors: () => void;
  onCancel: () => void;
}

function formatShortDate(iso?: string | null): string {
  if (typeof iso !== 'string' || iso.trim().length === 0) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
}

interface RowBadgeColors {
  bg: string;
  border: string;
  text: string;
  icon: 'check-circle' | 'copy' | 'x-circle';
}

function getRowBadge(status: string, isDark: boolean): RowBadgeColors {
  if (status === 'Valid') {
    return {
      bg: isDark ? 'rgba(16, 185, 129, 0.16)' : '#ECFDF5',
      border: isDark ? 'rgba(16, 185, 129, 0.4)' : '#A7F3D0',
      text: isDark ? '#6EE7B7' : '#047857',
      icon: 'check-circle',
    };
  }
  if (status === 'Duplicate') {
    return {
      bg: isDark ? 'rgba(245, 158, 11, 0.16)' : '#FFFBEB',
      border: isDark ? 'rgba(245, 158, 11, 0.4)' : '#FDE68A',
      text: isDark ? '#FCD34D' : '#B45309',
      icon: 'copy',
    };
  }
  return {
    bg: isDark ? 'rgba(239, 68, 68, 0.16)' : '#FEF2F2',
    border: isDark ? 'rgba(239, 68, 68, 0.4)' : '#FECACA',
    text: isDark ? '#FCA5A5' : '#B91C1C',
    icon: 'x-circle',
  };
}

export function LegacyImportPreviewTable({
  validation,
  templateSchema,
  parsedRowsByNumber,
  rows,
  filteredCount,
  statusFilter,
  onStatusFilterChange,
  page,
  pageSize,
  totalPages,
  onPageChange,
  onPageSizeChange,
  skipDuplicates,
  onToggleSkipDuplicates,
  isCommitting,
  onCommit,
  onDownloadErrors,
  onCancel,
}: LegacyImportPreviewTableProps) {
  const { colors, isDark } = useTheme();
  const [expandedRowNum, setExpandedRowNum] = useState<number | null>(null);

  const surfaceBg = isDark ? colors.neutral[900] : COLORS.neutral.white;
  const subtleBg = isDark ? colors.neutral[800] : '#F8FAFC';
  const primaryBg = isDark ? colors.brand[600] : colors.brand.primary;

  const eligibleToImport = skipDuplicates
    ? validation.validCount
    : validation.validCount + validation.duplicateCount;

  const rangeStart = filteredCount > 0 ? (page - 1) * pageSize + 1 : 0;
  const rangeEnd = filteredCount > 0 ? Math.min(filteredCount, rangeStart + rows.length - 1) : 0;

  const hasTabularSchema = (templateSchema?.tabularFields.length ?? 0) > 0 || validation.totalChildRows > 0;
  const orphanRows = validation.orphanChildRows ?? [];

  return (
    <View style={[styles.card, { backgroundColor: surfaceBg, borderColor: colors.border }]}>
      {/* Summary KPIs */}
      <View style={styles.kpiRow}>
        <View style={[styles.kpiBox, { backgroundColor: subtleBg, borderColor: colors.border }]}>
          <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>Transactions</Text>
          <Text style={[styles.kpiValue, { color: colors.text }]}>{validation.totalRows}</Text>
        </View>
        <View
          style={[
            styles.kpiBox,
            {
              backgroundColor: isDark ? 'rgba(16, 185, 129, 0.12)' : '#ECFDF5',
              borderColor: isDark ? 'rgba(16, 185, 129, 0.35)' : '#A7F3D0',
            },
          ]}
        >
          <Text style={[styles.kpiLabel, { color: isDark ? '#6EE7B7' : '#047857' }]}>Valid</Text>
          <Text style={[styles.kpiValue, { color: isDark ? '#6EE7B7' : '#047857' }]}>
            {validation.validCount}
          </Text>
        </View>
        <View
          style={[
            styles.kpiBox,
            {
              backgroundColor: isDark ? 'rgba(245, 158, 11, 0.12)' : '#FFFBEB',
              borderColor: isDark ? 'rgba(245, 158, 11, 0.35)' : '#FDE68A',
            },
          ]}
        >
          <Text style={[styles.kpiLabel, { color: isDark ? '#FCD34D' : '#B45309' }]}>Duplicates</Text>
          <Text style={[styles.kpiValue, { color: isDark ? '#FCD34D' : '#B45309' }]}>
            {validation.duplicateCount}
          </Text>
        </View>
        <View
          style={[
            styles.kpiBox,
            {
              backgroundColor: isDark ? 'rgba(239, 68, 68, 0.12)' : '#FEF2F2',
              borderColor: isDark ? 'rgba(239, 68, 68, 0.35)' : '#FECACA',
            },
          ]}
        >
          <Text style={[styles.kpiLabel, { color: isDark ? '#FCA5A5' : '#B91C1C' }]}>Errors</Text>
          <Text style={[styles.kpiValue, { color: isDark ? '#FCA5A5' : '#B91C1C' }]}>
            {validation.errorCount}
          </Text>
        </View>
        {hasTabularSchema && (
          <View
            style={[
              styles.kpiBox,
              {
                backgroundColor: isDark ? 'rgba(59, 130, 246, 0.12)' : '#EFF6FF',
                borderColor: isDark ? 'rgba(59, 130, 246, 0.35)' : '#BFDBFE',
              },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: isDark ? '#93C5FD' : '#1D4ED8' }]}>
              Linked Items
            </Text>
            <Text style={[styles.kpiValue, { color: isDark ? '#93C5FD' : '#1D4ED8' }]}>
              {validation.totalChildRows}
            </Text>
          </View>
        )}
        <View style={[styles.kpiBox, { backgroundColor: subtleBg, borderColor: colors.border }]}>
          <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>Client Matches</Text>
          <Text style={[styles.kpiValue, { color: colors.brand.primary }]}>
            {validation.matchedClientCount}
          </Text>
        </View>
      </View>

      {/* Orphan Child Rows Warning */}
      {orphanRows.length > 0 && (
        <View
          style={[
            styles.orphanWarningBox,
            {
              backgroundColor: isDark ? 'rgba(245, 158, 11, 0.12)' : '#FFFBEB',
              borderColor: isDark ? 'rgba(245, 158, 11, 0.35)' : '#FDE68A',
            },
          ]}
        >
          <View style={styles.orphanHeader}>
            <Lucide name="alert-triangle" size={15} color={isDark ? '#FCD34D' : '#B45309'} />
            <Text style={[styles.orphanTitle, { color: isDark ? '#FCD34D' : '#92400E' }]}>
              {orphanRows.length} unmatched row{orphanRows.length === 1 ? '' : 's'} on child sheet(s)
            </Text>
          </View>
          <Text style={[styles.orphanSub, { color: isDark ? '#FDE68A' : '#92400E' }]}>
            These rows did not match any Record Key / License No. on Sheet 1 and will not be attached:
          </Text>
          <View style={styles.orphanList}>
            {orphanRows.slice(0, 8).map((o, idx) => (
              <Text
                key={`${o.sheetName}-${o.rowNumber}-${idx}`}
                style={[styles.orphanItemText, { color: colors.text }]}
              >
                • {o.sheetName} row #{o.rowNumber} — Key "{o.recordKey}"
                {typeof o.summary === 'string' && o.summary.length > 0 ? ` (${o.summary})` : ''}
              </Text>
            ))}
            {orphanRows.length > 8 && (
              <Text style={[styles.orphanItemText, { color: colors.textMuted }]}>
                + {orphanRows.length - 8} more unmatched row(s)
              </Text>
            )}
          </View>
        </View>
      )}

      {/* Toolbar: Filter Tabs + Skip Duplicates + Pagination */}
      <View style={styles.toolbar}>
        <View style={styles.filterTabs}>
          {LEGACY_PREVIEW_STATUS_FILTERS.map((st) => {
            const active = statusFilter === st;
            const count =
              st === 'All'
                ? validation.totalRows
                : st === 'Valid'
                  ? validation.validCount
                  : st === 'Duplicate'
                    ? validation.duplicateCount
                    : validation.errorCount;
            return (
              <Pressable
                key={st}
                onPress={() => onStatusFilterChange(st)}
                style={[
                  styles.filterTab,
                  {
                    backgroundColor: active ? primaryBg : subtleBg,
                    borderColor: active ? primaryBg : colors.border,
                  },
                  Platform.select({ web: { cursor: 'pointer' } }),
                ]}
              >
                <Text
                  style={[
                    styles.filterTabText,
                    { color: active ? COLORS.neutral.white : colors.text },
                  ]}
                >
                  {st} ({count})
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.toolbarRight}>
          {validation.duplicateCount > 0 && (
            <View style={styles.switchRow}>
              <Switch
                value={skipDuplicates}
                onValueChange={onToggleSkipDuplicates}
                trackColor={{ false: colors.border, true: primaryBg }}
                thumbColor={COLORS.neutral.white}
              />
              <Text style={[styles.switchLabel, { color: colors.text }]}>Skip duplicates</Text>
            </View>
          )}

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
            <Text style={[styles.perPageText, { color: colors.textMuted }]}>/ page</Text>
          </View>
        </View>
      </View>

      {/* Preview Table */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator
        style={styles.tableScroll}
        contentContainerStyle={styles.tableScrollContent}
      >
        <View style={styles.table}>
          <View style={[styles.tableHeaderRow, { backgroundColor: subtleBg, borderColor: colors.border }]}>
            <Text style={[styles.th, styles.colRow, { color: colors.textMuted }]}>Row</Text>
            <Text style={[styles.th, styles.colStatus, { color: colors.textMuted }]}>Status</Text>
            <Text style={[styles.th, styles.colGrantee, { color: colors.textMuted }]}>Grantee / Holder</Text>
            <Text style={[styles.th, styles.colNumber, { color: colors.textMuted }]}>Control / License No.</Text>
            <Text style={[styles.th, styles.colDetails, { color: colors.textMuted }]}>Form &amp; Equipment</Text>
            <Text style={[styles.th, styles.colDates, { color: colors.textMuted }]}>Issue / Expiry</Text>
            <Text style={[styles.th, styles.colNotes, { color: colors.textMuted }]}>Validation</Text>
          </View>

          {rows.map((row) => {
            const badge = getRowBadge(row.status, isDark);
            const rawInput = parsedRowsByNumber.get(row.rowNumber);
            const isExpanded = expandedRowNum === row.rowNumber;
            const hasDetailsToExpand =
              row.scalarFieldsCapturedCount > 0 || row.childEquipmentRowCount > 0;

            return (
              <View key={row.rowNumber} style={[styles.rowGroup, { borderBottomColor: colors.border }]}>
                <View style={styles.tableRow}>
                  <Text style={[styles.td, styles.colRow, { color: colors.textMuted }]}>
                    #{row.rowNumber}
                  </Text>

                  <View style={styles.colStatus}>
                    <View
                      style={[
                        styles.statusPill,
                        { backgroundColor: badge.bg, borderColor: badge.border },
                      ]}
                    >
                      <Lucide name={badge.icon} size={11} color={badge.text} />
                      <Text style={[styles.statusPillText, { color: badge.text }]}>
                        {row.status}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.colGrantee}>
                    <Text style={[styles.tdBold, { color: colors.text }]} numberOfLines={1}>
                      {row.granteeName || '—'}
                    </Text>
                    <Text style={[styles.tdSub, { color: colors.textMuted }]} numberOfLines={1}>
                      {row.resolvedFieldOffice || 'Regional Office'}
                    </Text>
                    {typeof row.matchedClientEmail === 'string' && row.matchedClientEmail.length > 0 && (
                      <Text style={[styles.linkedText, { color: colors.brand.primary }]} numberOfLines={1}>
                        Linked: {row.matchedClientEmail}
                      </Text>
                    )}
                  </View>

                  <View style={styles.colNumber}>
                    <Text style={[styles.td, styles.mono, { color: colors.text }]} numberOfLines={1}>
                      {row.primaryNumber || '—'}
                    </Text>
                    {typeof row.resolvedTransactionType === 'string' &&
                      row.resolvedTransactionType.trim().length > 0 && (
                        <View
                          style={[
                            styles.variantBadge,
                            {
                              backgroundColor: isDark ? colors.neutral[800] : '#F1F5F9',
                              borderColor: colors.border,
                            },
                          ]}
                        >
                          <Text
                            style={[styles.variantBadgeText, { color: colors.text }]}
                            numberOfLines={1}
                          >
                            {row.resolvedTransactionType}
                          </Text>
                        </View>
                      )}
                    {typeof row.recordKey === 'string' &&
                      row.recordKey.length > 0 &&
                      row.recordKey !== row.primaryNumber && (
                        <Text style={[styles.tdSub, { color: colors.textMuted }]} numberOfLines={1}>
                          Key: {row.recordKey}
                        </Text>
                      )}
                  </View>

                  <View style={styles.colDetails}>
                    {hasDetailsToExpand ? (
                      <Pressable
                        onPress={() => setExpandedRowNum(isExpanded ? null : row.rowNumber)}
                        style={[
                          styles.expandBadgeBtn,
                          {
                            backgroundColor: isExpanded
                              ? primaryBg
                              : isDark
                                ? 'rgba(59, 130, 246, 0.14)'
                                : '#EFF6FF',
                            borderColor: isExpanded
                              ? primaryBg
                              : isDark
                                ? 'rgba(59, 130, 246, 0.35)'
                                : '#BFDBFE',
                          },
                          Platform.select({ web: { cursor: 'pointer' } }),
                        ]}
                      >
                        <Lucide
                          name={isExpanded ? 'chevron-up' : 'layers'}
                          size={12}
                          color={
                            isExpanded
                              ? COLORS.neutral.white
                              : isDark
                                ? '#93C5FD'
                                : '#1D4ED8'
                          }
                        />
                        <Text
                          style={[
                            styles.expandBadgeText,
                            {
                              color: isExpanded
                                ? COLORS.neutral.white
                                : isDark
                                  ? '#93C5FD'
                                  : '#1E40AF',
                            },
                          ]}
                        >
                          {row.childEquipmentRowCount > 0
                            ? `${row.childEquipmentRowCount} item${row.childEquipmentRowCount === 1 ? '' : 's'}`
                            : `${row.scalarFieldsCapturedCount} field${row.scalarFieldsCapturedCount === 1 ? '' : 's'}`}
                        </Text>
                      </Pressable>
                    ) : (
                      <Text style={[styles.tdSub, { color: colors.textMuted }]}>Core only</Text>
                    )}
                    {row.scalarFieldsCapturedCount > 0 && row.childEquipmentRowCount > 0 && (
                      <Text style={[styles.tdSub, { color: colors.textMuted }]}>
                        + {row.scalarFieldsCapturedCount} form fields
                      </Text>
                    )}
                  </View>

                  <View style={styles.colDates}>
                    <Text style={[styles.td, { color: colors.text }]}>
                      {formatShortDate(row.parsedIssueDate)}
                    </Text>
                    <Text style={[styles.tdSub, { color: colors.textMuted }]}>
                      Exp: {row.parsedExpiryDate ? formatShortDate(row.parsedExpiryDate) : 'No Expiry'}
                    </Text>
                  </View>

                  <View style={styles.colNotes}>
                    {row.errors.length > 0 ? (
                      <Text style={styles.rowErrorText}>{row.errors.join('; ')}</Text>
                    ) : row.warnings.length > 0 ? (
                      <Text style={[styles.rowWarnText, { color: isDark ? '#FCD34D' : '#B45309' }]}>
                        {row.warnings.join('; ')}
                      </Text>
                    ) : (
                      <Text style={[styles.tdSub, { color: isDark ? '#6EE7B7' : '#047857' }]}>
                        Ready to import
                      </Text>
                    )}
                  </View>
                </View>

                {/* Inline Expanded Drawer: Captured Scalar Fields + Linked Equipment/Frequency Rows */}
                {isExpanded && rawInput !== undefined && templateSchema !== null && (
                  <View
                    style={[
                      styles.expandedDrawer,
                      { backgroundColor: subtleBg, borderTopColor: colors.border },
                    ]}
                  >
                    {templateSchema.scalarFields.length > 0 &&
                      rawInput.formFieldValues !== undefined &&
                      Object.keys(rawInput.formFieldValues).length > 0 && (
                        <View style={styles.drawerSection}>
                          <Text style={[styles.drawerHeading, { color: colors.textMuted }]}>
                            Form Builder Fields
                          </Text>
                          <View style={styles.scalarChipGrid}>
                            {templateSchema.scalarFields.map((sf) => {
                              const val = rawInput.formFieldValues?.[sf.fieldId];
                              if (typeof val !== 'string' || val.trim().length === 0) return null;
                              return (
                                <View
                                  key={sf.fieldId}
                                  style={[
                                    styles.scalarChip,
                                    { backgroundColor: surfaceBg, borderColor: colors.border },
                                  ]}
                                >
                                  <Text style={[styles.scalarChipLabel, { color: colors.textMuted }]}>
                                    {sf.label}:
                                  </Text>
                                  <Text style={[styles.scalarChipVal, { color: colors.text }]}>
                                    {val}
                                  </Text>
                                </View>
                              );
                            })}
                          </View>
                        </View>
                      )}

                    {templateSchema.tabularFields.map((tab) => {
                      const childRows = rawInput.tabularFieldRows?.[tab.fieldId] ?? [];
                      if (childRows.length === 0) return null;
                      return (
                        <View key={tab.fieldId} style={styles.drawerSection}>
                          <Text style={[styles.drawerHeading, { color: colors.textMuted }]}>
                            {tab.label} ({childRows.length} row{childRows.length === 1 ? '' : 's'})
                          </Text>
                          <View
                            style={[
                              styles.childMiniTable,
                              { backgroundColor: surfaceBg, borderColor: colors.border },
                            ]}
                          >
                            <View style={[styles.childMiniHeader, { borderBottomColor: colors.border }]}>
                              <Text style={[styles.childMiniTh, styles.childMiniIdx, { color: colors.textMuted }]}>
                                #
                              </Text>
                              {tab.columns.map((col) => (
                                <Text
                                  key={col.key}
                                  style={[styles.childMiniTh, styles.childMiniCell, { color: colors.textMuted }]}
                                  numberOfLines={1}
                                >
                                  {col.label}
                                </Text>
                              ))}
                            </View>
                            {childRows.slice(0, 25).map((childRow, cIdx) => (
                              <View
                                key={`${tab.fieldId}-${cIdx}`}
                                style={[
                                  styles.childMiniRow,
                                  cIdx < Math.min(childRows.length, 25) - 1 && {
                                    borderBottomWidth: 1,
                                    borderBottomColor: colors.border,
                                  },
                                ]}
                              >
                                <Text style={[styles.childMiniTd, styles.childMiniIdx, { color: colors.textMuted }]}>
                                  {cIdx + 1}
                                </Text>
                                {tab.columns.map((col) => (
                                  <Text
                                    key={col.key}
                                    style={[styles.childMiniTd, styles.childMiniCell, { color: colors.text }]}
                                    numberOfLines={1}
                                  >
                                    {childRow[col.key] || '—'}
                                  </Text>
                                ))}
                              </View>
                            ))}
                            {childRows.length > 25 && (
                              <Text style={[styles.childMiniMore, { color: colors.textMuted }]}>
                                + {childRows.length - 25} more row(s) will be imported
                              </Text>
                            )}
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            );
          })}
        </View>
      </ScrollView>

      {/* Pagination & Commit Footer */}
      <View style={[styles.footer, { borderTopColor: colors.border }]}>
        <View style={styles.paginationBar}>
          <Text style={[styles.rangeText, { color: colors.textMuted }]}>
            Showing {rangeStart}–{rangeEnd} of {filteredCount}
          </Text>
          {totalPages > 1 && (
            <View style={styles.pageNavGroup}>
              <Pressable
                disabled={page <= 1}
                onPress={() => onPageChange(page - 1)}
                style={[
                  styles.pageBtn,
                  { borderColor: colors.border, opacity: page <= 1 ? 0.45 : 1 },
                  Platform.select({ web: { cursor: page <= 1 ? 'auto' : 'pointer' } }),
                ]}
              >
                <Lucide name="chevron-left" size={14} color={colors.text} />
              </Pressable>
              <Text style={[styles.pageNumText, { color: colors.textMuted }]}>
                Page {page} of {totalPages}
              </Text>
              <Pressable
                disabled={page >= totalPages}
                onPress={() => onPageChange(page + 1)}
                style={[
                  styles.pageBtn,
                  { borderColor: colors.border, opacity: page >= totalPages ? 0.45 : 1 },
                  Platform.select({ web: { cursor: page >= totalPages ? 'auto' : 'pointer' } }),
                ]}
              >
                <Lucide name="chevron-right" size={14} color={colors.text} />
              </Pressable>
            </View>
          )}
        </View>

        <View style={styles.footerActions}>
          {validation.errorCount > 0 && Platform.OS === 'web' && (
            <Pressable
              onPress={onDownloadErrors}
              style={[
                styles.outlineBtn,
                { borderColor: COLORS.semantic.error },
                Platform.select({ web: { cursor: 'pointer' } }),
              ]}
            >
              <Lucide name="download" size={13} color={COLORS.semantic.error} />
              <Text style={[styles.outlineBtnText, { color: COLORS.semantic.error }]}>
                Download Error Rows ({validation.errorCount})
              </Text>
            </Pressable>
          )}

          <Pressable
            onPress={onCancel}
            disabled={isCommitting}
            style={[
              styles.outlineBtn,
              { borderColor: colors.border, opacity: isCommitting ? 0.5 : 1 },
              Platform.select({ web: { cursor: isCommitting ? 'auto' : 'pointer' } }),
            ]}
          >
            <Text style={[styles.outlineBtnText, { color: colors.text }]}>Clear</Text>
          </Pressable>

          <Pressable
            onPress={onCommit}
            disabled={isCommitting || eligibleToImport === 0}
            style={({ pressed }) => [
              styles.commitBtn,
              {
                backgroundColor: eligibleToImport === 0 ? colors.neutral[400] : primaryBg,
                opacity: isCommitting || eligibleToImport === 0 ? 0.6 : pressed ? 0.85 : 1,
              },
              Platform.select({ web: { cursor: isCommitting || eligibleToImport === 0 ? 'auto' : 'pointer' } }),
            ]}
          >
            <Lucide name="check" size={15} color={COLORS.neutral.white} />
            <Text style={styles.commitBtnText}>
              {isCommitting ? 'Importing...' : `Import ${eligibleToImport} Record${eligibleToImport === 1 ? '' : 's'}`}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    borderRadius: RADIUS.card,
    borderWidth: 1,
    padding: SPACING[16],
    gap: SPACING[12],
    ...SHADOWS.card,
  },
  kpiRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[8],
  },
  kpiBox: {
    flex: 1,
    minWidth: 105,
    borderRadius: RADIUS.input,
    borderWidth: 1,
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[8],
    gap: 2,
  },
  kpiLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '600',
  },
  kpiValue: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 18,
    fontWeight: '700',
  },
  orphanWarningBox: {
    borderRadius: RADIUS.input,
    borderWidth: 1,
    padding: SPACING[12],
    gap: 4,
  },
  orphanHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  orphanTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  orphanSub: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
  },
  orphanList: {
    gap: 2,
    marginTop: 4,
  },
  orphanItemText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
  },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[10],
  },
  filterTabs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  filterTab: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.circle,
    borderWidth: 1,
  },
  filterTabText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  toolbarRight: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[12],
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  switchLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontWeight: '600',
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
  perPageText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    marginLeft: 2,
  },
  tableScroll: {
    width: '100%',
  },
  tableScrollContent: {
    flexGrow: 1,
    minWidth: '100%',
  },
  table: {
    minWidth: 960,
    width: '100%',
  },
  tableHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING[8],
    paddingHorizontal: SPACING[10],
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    gap: SPACING[8],
  },
  rowGroup: {
    borderBottomWidth: 1,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: SPACING[10],
    paddingHorizontal: SPACING[10],
    gap: SPACING[8],
  },
  th: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '700',
  },
  td: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
  },
  tdBold: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontWeight: '700',
  },
  tdSub: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
  },
  mono: {
    fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
    fontWeight: '600',
  },
  colRow: { width: 52 },
  colStatus: { width: 96 },
  colGrantee: { width: 185 },
  colNumber: { width: 155 },
  colDetails: { width: 140, gap: 3 },
  colDates: { width: 115 },
  colNotes: { flex: 1, minWidth: 190 },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADIUS.circle,
    borderWidth: 1,
  },
  statusPillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '700',
  },
  linkedText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '600',
  },
  expandBadgeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.circle,
    borderWidth: 1,
  },
  expandBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: '700',
  },
  rowErrorText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    color: COLORS.semantic.error,
    fontWeight: '600',
  },
  rowWarnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: '600',
  },
  expandedDrawer: {
    paddingHorizontal: SPACING[16],
    paddingVertical: SPACING[12],
    borderTopWidth: 1,
    gap: SPACING[10],
  },
  drawerSection: {
    gap: 6,
  },
  drawerHeading: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: '700',
  },
  scalarChipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  scalarChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  scalarChipLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: '600',
  },
  scalarChipVal: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: '700',
  },
  childMiniTable: {
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    overflow: 'hidden',
  },
  childMiniHeader: {
    flexDirection: 'row',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderBottomWidth: 1,
    gap: 8,
  },
  childMiniRow: {
    flexDirection: 'row',
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 8,
  },
  childMiniIdx: {
    width: 28,
  },
  childMiniCell: {
    flex: 1,
    minWidth: 100,
  },
  childMiniTh: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '700',
  },
  childMiniTd: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
  },
  childMiniMore: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    padding: 8,
  },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[12],
    paddingTop: SPACING[12],
    borderTopWidth: 1,
  },
  paginationBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[10],
  },
  rangeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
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
  footerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[8],
  },
  outlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING[12],
    height: 40,
    borderRadius: RADIUS.button,
    borderWidth: 1,
  },
  outlineBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: '600',
  },
  commitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING[16],
    height: 40,
    borderRadius: RADIUS.button,
  },
  commitBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.neutral.white,
  },
  variantBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    marginTop: 2,
  },
  variantBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    fontWeight: '600',
  },
});
