import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { useTheme, COLORS, RADIUS, TYPOGRAPHY } from '@edge/ui';
import {
  chunkParticularColumns,
  computeSoaSheetCount,
  normalizeParticularKey,
} from '../../../utils/soaModalHelpers';

export interface MatrixLineItem {
  particular: string;
  code: string;
  validityYears: number;
  percentage?: number;
  noOfUnits: number;
  feeRate: number;
  amount: number;
  particularColumnIndex?: number;
  particularGroupHeader?: string;
}

export interface MatrixColumnHeader {
  columnIndex: number;
  header: string;
  periodLabel?: string;
}

interface SoaMultiParticularMatrixCardProps {
  items: MatrixLineItem[];
  columns?: MatrixColumnHeader[];
  soaNumber?: string;
}

function formatPhp(amount: number): string {
  const safe = typeof amount === 'number' && !isNaN(amount) ? amount : 0;
  return `₱${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function SoaMultiParticularMatrixCard({
  items,
  columns,
  soaNumber,
}: SoaMultiParticularMatrixCardProps) {
  const { colors, isDark } = useTheme();

  const resolvedColumns: MatrixColumnHeader[] = React.useMemo(() => {
    if (columns && columns.length > 0) {
      return [...columns].sort((a, b) => a.columnIndex - b.columnIndex);
    }
    const indices = Array.from(
      new Set(
        items.map((it) =>
          typeof it.particularColumnIndex === 'number' && it.particularColumnIndex > 0
            ? it.particularColumnIndex
            : 1
        )
      )
    ).sort((a, b) => a - b);

    return indices.map((colIdx) => {
      const firstHeader = items.find(
        (it) =>
          (typeof it.particularColumnIndex === 'number' && it.particularColumnIndex > 0
            ? it.particularColumnIndex
            : 1) === colIdx &&
          typeof it.particularGroupHeader === 'string' &&
          it.particularGroupHeader.trim().length > 0
      )?.particularGroupHeader;
      return {
        columnIndex: colIdx,
        header: firstHeader ? firstHeader.trim() : `Particular ${colIdx}`,
      };
    });
  }, [columns, items]);

  const distinctRows = React.useMemo(() => {
    const map = new Map<string, { key: string; label: string; code: string }>();
    for (const item of items) {
      const norm = normalizeParticularKey(item.particular) || item.particular.trim().toLowerCase();
      if (!norm) continue;
      if (!map.has(norm)) {
        map.set(norm, {
          key: norm,
          label: item.particular,
          code: item.code,
        });
      }
    }
    return Array.from(map.values());
  }, [items]);

  const sheetGroups = React.useMemo(
    () => chunkParticularColumns(resolvedColumns, 3),
    [resolvedColumns]
  );

  const totalSheets = computeSoaSheetCount(resolvedColumns.length);
  const overallGrandTotal = items.reduce(
    (sum, it) => sum + (typeof it.amount === 'number' && !isNaN(it.amount) ? it.amount : 0),
    0
  );

  const findCell = (rowKey: string, colIdx: number): MatrixLineItem | undefined =>
    items.find((it) => {
      const itemCol =
        typeof it.particularColumnIndex === 'number' && it.particularColumnIndex > 0
          ? it.particularColumnIndex
          : 1;
      const itemRow = normalizeParticularKey(it.particular) || it.particular.trim().toLowerCase();
      return itemCol === colIdx && itemRow === rowKey;
    });

  return (
    <View
      style={[
        styles.wrapper,
        {
          borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
          backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral.white,
        },
      ]}
    >
      <View
        style={[
          styles.summaryBanner,
          {
            backgroundColor: isDark ? colors.neutral[800] : '#F8FAFC',
            borderBottomColor: isDark ? colors.neutral[700] : colors.neutral[200],
          },
        ]}
      >
        <Text
          style={[
            styles.summaryTitle,
            { color: isDark ? colors.neutral[100] : colors.neutral[900] },
          ]}
        >
          {resolvedColumns.length} Particulars · {totalSheets} SOA Sheet{totalSheets > 1 ? 's' : ''}
          {soaNumber ? ` (${soaNumber})` : ''}
        </Text>
        <Text
          style={[
            styles.summaryTotal,
            { color: isDark ? colors.brand[300] : colors.brand[700] },
          ]}
        >
          Grand Total: {formatPhp(overallGrandTotal)}
        </Text>
      </View>

      {sheetGroups.map((sheetCols, sheetIdx) => {
        const sheetColIndices = new Set(sheetCols.map((c) => c.columnIndex));
        const sheetItems = items.filter((it) =>
          sheetColIndices.has(
            typeof it.particularColumnIndex === 'number' && it.particularColumnIndex > 0
              ? it.particularColumnIndex
              : 1
          )
        );
        const sheetSubtotal = sheetItems.reduce(
          (sum, it) => sum + (typeof it.amount === 'number' && !isNaN(it.amount) ? it.amount : 0),
          0
        );

        return (
          <View
            key={`sheet-${sheetIdx + 1}`}
            style={[
              styles.sheetSection,
              sheetIdx > 0 && {
                borderTopWidth: 1,
                borderTopColor: isDark ? colors.neutral[700] : colors.neutral[200],
              },
            ]}
          >
            {totalSheets > 1 && (
              <View
                style={[
                  styles.sheetHeader,
                  { backgroundColor: isDark ? colors.neutral[800] : '#EFF6FF' },
                ]}
              >
                <Text
                  style={[
                    styles.sheetHeaderText,
                    { color: isDark ? colors.brand[300] : colors.brand[700] },
                  ]}
                >
                  Sheet {sheetIdx + 1} of {totalSheets} (Particulars{' '}
                  {sheetCols.map((c) => c.columnIndex).join(', ')})
                </Text>
                <Text
                  style={[
                    styles.sheetHeaderText,
                    { color: isDark ? colors.neutral[200] : colors.neutral[800] },
                  ]}
                >
                  Sheet Subtotal: {formatPhp(sheetSubtotal)}
                </Text>
              </View>
            )}

            <ScrollView horizontal showsHorizontalScrollIndicator>
              <View style={styles.tableInner}>
                {/* Header */}
                <View
                  style={[
                    styles.tableRow,
                    styles.headerRow,
                    {
                      backgroundColor: isDark ? colors.neutral[800] : colors.neutral[50],
                      borderBottomColor: isDark ? colors.neutral[700] : colors.neutral[200],
                    },
                  ]}
                >
                  <View style={styles.descCol}>
                    <Text
                      style={[
                        styles.headerText,
                        { color: isDark ? colors.neutral[300] : colors.neutral[700] },
                      ]}
                    >
                      Fee / Particular
                    </Text>
                  </View>
                  {sheetCols.map((col) => (
                    <View key={`col-hdr-${col.columnIndex}`} style={styles.partCol}>
                      <Text
                        style={[
                          styles.headerText,
                          { color: isDark ? colors.brand[300] : colors.brand[700] },
                        ]}
                        numberOfLines={1}
                      >
                        P{col.columnIndex}: {col.header}
                      </Text>
                      {col.periodLabel ? (
                        <Text
                          style={[
                            styles.periodText,
                            { color: isDark ? colors.neutral[400] : colors.neutral[500] },
                          ]}
                          numberOfLines={1}
                        >
                          {col.periodLabel}
                        </Text>
                      ) : null}
                    </View>
                  ))}
                  <View style={styles.subtotalCol}>
                    <Text
                      style={[
                        styles.headerText,
                        {
                          textAlign: 'right',
                          color: isDark ? colors.neutral[200] : colors.neutral[800],
                        },
                      ]}
                    >
                      Sub-Total
                    </Text>
                  </View>
                </View>

                {/* Data Rows */}
                {distinctRows.map((row) => {
                  const rowValues = sheetCols.map((col) => findCell(row.key, col.columnIndex));
                  const rowSubtotal = rowValues.reduce(
                    (sum, cell) => sum + (cell && typeof cell.amount === 'number' ? cell.amount : 0),
                    0
                  );
                  if (rowSubtotal <= 0 && rowValues.every((v) => v === undefined)) {
                    return null;
                  }

                  return (
                    <View
                      key={`sheet-${sheetIdx}-row-${row.key}`}
                      style={[
                        styles.tableRow,
                        {
                          borderBottomColor: isDark ? colors.neutral[800] : colors.neutral[100],
                        },
                      ]}
                    >
                      <View style={styles.descCol}>
                        <Text
                          style={[
                            styles.rowLabel,
                            { color: isDark ? colors.neutral[100] : colors.neutral[900] },
                          ]}
                          numberOfLines={2}
                        >
                          {row.label}
                        </Text>
                        <Text
                          style={[
                            styles.rowCode,
                            { color: isDark ? colors.neutral[500] : colors.neutral[400] },
                          ]}
                        >
                          {row.code}
                        </Text>
                      </View>

                      {sheetCols.map((col, idx) => {
                        const cell = rowValues[idx];
                        return (
                          <View key={`cell-${row.key}-${col.columnIndex}`} style={styles.partCol}>
                            {cell ? (
                              <>
                                <Text
                                  style={[
                                    styles.cellAmount,
                                    { color: isDark ? colors.neutral[100] : colors.neutral[900] },
                                  ]}
                                >
                                  {formatPhp(cell.amount)}
                                </Text>
                                <Text
                                  style={[
                                    styles.cellMeta,
                                    { color: isDark ? colors.neutral[400] : colors.neutral[500] },
                                  ]}
                                >
                                  {cell.validityYears > 0 ? `${cell.validityYears}yr · ` : ''}
                                  {cell.noOfUnits}u × {formatPhp(cell.feeRate)}
                                  {typeof cell.percentage === 'number' && cell.percentage > 0
                                    ? ` (${cell.percentage}%)`
                                    : ''}
                                </Text>
                              </>
                            ) : (
                              <Text
                                style={[
                                  styles.cellEmpty,
                                  { color: isDark ? colors.neutral[600] : colors.neutral[300] },
                                ]}
                              >
                                —
                              </Text>
                            )}
                          </View>
                        );
                      })}

                      <View style={styles.subtotalCol}>
                        <Text
                          style={[
                            styles.subtotalText,
                            { color: isDark ? colors.brand[300] : colors.brand[700] },
                          ]}
                        >
                          {formatPhp(rowSubtotal)}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            </ScrollView>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    borderWidth: 1,
    borderRadius: RADIUS.card,
    overflow: 'hidden',
    width: '100%',
    maxWidth: 1200,
    alignSelf: 'center',
  },
  summaryBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  summaryTitle: {
    fontSize: 12,
    fontWeight: '700',
    fontFamily: TYPOGRAPHY.fonts.primary,
  },
  summaryTotal: {
    fontSize: 12,
    fontWeight: '800',
    fontFamily: TYPOGRAPHY.fonts.mono,
  },
  sheetSection: {
    width: '100%',
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  sheetHeaderText: {
    fontSize: 11,
    fontWeight: '700',
    fontFamily: TYPOGRAPHY.fonts.primary,
  },
  tableInner: {
    minWidth: 640,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  headerRow: {
    paddingVertical: 7,
  },
  descCol: {
    width: 190,
    paddingRight: 8,
  },
  partCol: {
    width: 145,
    paddingHorizontal: 6,
    alignItems: 'flex-end',
  },
  subtotalCol: {
    width: 110,
    paddingLeft: 8,
    alignItems: 'flex-end',
  },
  headerText: {
    fontSize: 11,
    fontWeight: '700',
    fontFamily: TYPOGRAPHY.fonts.primary,
  },
  periodText: {
    fontSize: 9.5,
    fontFamily: TYPOGRAPHY.fonts.primary,
    marginTop: 1,
  },
  rowLabel: {
    fontSize: 12,
    fontWeight: '600',
    fontFamily: TYPOGRAPHY.fonts.primary,
  },
  rowCode: {
    fontSize: 10,
    fontFamily: TYPOGRAPHY.fonts.mono,
    marginTop: 1,
  },
  cellAmount: {
    fontSize: 12,
    fontWeight: '600',
    fontFamily: TYPOGRAPHY.fonts.mono,
  },
  cellMeta: {
    fontSize: 9.5,
    fontFamily: TYPOGRAPHY.fonts.primary,
    marginTop: 1,
  },
  cellEmpty: {
    fontSize: 12,
  },
  subtotalText: {
    fontSize: 12,
    fontWeight: '700',
    fontFamily: TYPOGRAPHY.fonts.mono,
  },
});
