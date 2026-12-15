import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Icon, RADIUS, TYPOGRAPHY, useTheme } from '@edge/ui';
import {
  deduplicateSpreadsheetRows,
  exportSpreadsheetToCsv,
  parseDelimitedClipboardText,
  parseSpreadsheetPayload,
  removeSpreadsheetRowsByIndices,
  serializeSpreadsheetPayload,
  SpreadsheetColumnDef,
} from '@edge/api';
import { extractRepeaterColumnsFromRules } from './evaluatorRepeaterUtils';

interface EvaluatorSpreadsheetEditorProps {
  fieldLabel: string;
  value: string;
  validationRules?: string | null;
  disabled?: boolean;
  onChange: (nextJson: string) => void;
}

const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;

function triggerCsvDownload(csvContent: string, filename: string): boolean {
  if (Platform.OS !== 'web' || typeof document === 'undefined' || typeof URL === 'undefined') {
    return false;
  }
  try {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

export function EvaluatorSpreadsheetEditor({
  fieldLabel,
  value,
  validationRules,
  disabled = false,
  onChange,
}: EvaluatorSpreadsheetEditorProps) {
  const { colors, isDark } = useTheme();
  const [searchQuery, setSearchQuery] = useState('');
  const [pageSize, setPageSize] = useState<number>(25);
  const [page, setPage] = useState<number>(1);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(() => new Set());
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const schemaColumns = useMemo<SpreadsheetColumnDef[]>(() => {
    const cols = extractRepeaterColumnsFromRules(validationRules);
    if (cols.length > 0) {
      return cols.map((c) => ({
        key: c.key,
        label: c.label || c.key,
        type: c.type,
        required: c.required,
      }));
    }
    return [{ key: 'value', label: fieldLabel || 'Value', type: 'text' }];
  }, [validationRules, fieldLabel]);

  const initialParsed = useMemo(
    () => parseSpreadsheetPayload(value, schemaColumns),
    [value, schemaColumns]
  );

  const effectiveColumns = useMemo<SpreadsheetColumnDef[]>(() => {
    if (initialParsed && initialParsed.columns.length > 0) {
      return initialParsed.columns;
    }
    return schemaColumns;
  }, [initialParsed, schemaColumns]);

  const [rows, setRows] = useState<string[][]>(() => initialParsed?.rows ?? []);
  const lastEmittedRef = useRef<string | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (lastEmittedRef.current === value) {
      return;
    }
    const parsed = parseSpreadsheetPayload(value, schemaColumns);
    setRows(parsed?.rows ?? []);
    setSelectedIndices(new Set());
  }, [value, schemaColumns]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const flashStatus = (msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 2600);
  };

  const commitRows = (nextRows: string[][], immediate: boolean) => {
    setRows(nextRows);
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const emit = () => {
      const serialized = serializeSpreadsheetPayload(effectiveColumns, nextRows);
      lastEmittedRef.current = serialized;
      onChange(serialized);
    };
    if (immediate) {
      emit();
    } else {
      debounceTimerRef.current = setTimeout(emit, 250);
    }
  };

  const handleCellChange = (rowIdx: number, colIdx: number, text: string) => {
    const nextRows = rows.slice();
    const existingRow = nextRows[rowIdx] ? nextRows[rowIdx].slice() : new Array<string>(effectiveColumns.length).fill('');
    while (existingRow.length < effectiveColumns.length) {
      existingRow.push('');
    }
    existingRow[colIdx] = text;
    nextRows[rowIdx] = existingRow;
    commitRows(nextRows, false);
  };

  const handleAddRow = () => {
    const blankRow = new Array<string>(effectiveColumns.length).fill('');
    const nextRows = [...rows, blankRow];
    commitRows(nextRows, true);
    setPage(Math.max(1, Math.ceil(nextRows.length / pageSize)));
  };

  const handleDeleteRow = (rowIdx: number) => {
    const res = removeSpreadsheetRowsByIndices(rows, new Set([rowIdx]));
    if (res.removedCount === 0) return;
    setSelectedIndices((prev) => {
      if (prev.size === 0) return prev;
      const shifted = new Set<number>();
      prev.forEach((selectedIdx) => {
        if (selectedIdx < rowIdx) shifted.add(selectedIdx);
        else if (selectedIdx > rowIdx) shifted.add(selectedIdx - 1);
      });
      return shifted;
    });
    commitRows(res.rows, true);
  };

  const handleDeleteSelected = () => {
    if (disabled || selectedIndices.size === 0) return;
    const res = removeSpreadsheetRowsByIndices(rows, selectedIndices);
    setSelectedIndices(new Set());
    commitRows(res.rows, true);
    flashStatus(
      `Deleted ${res.removedCount.toLocaleString()} ${res.removedCount === 1 ? 'row' : 'rows'}`
    );
  };

  const handleApplyPaste = (mode: 'replace' | 'append') => {
    if (pasteText.trim().length === 0) return;
    const parsedClip = parseDelimitedClipboardText(pasteText, effectiveColumns);
    if (parsedClip.rows.length === 0) {
      flashStatus('No rows found');
      return;
    }
    const nextRows = mode === 'replace' ? parsedClip.rows : [...rows, ...parsedClip.rows];
    setSelectedIndices(new Set());
    commitRows(nextRows, true);
    setPasteText('');
    setShowPasteBox(false);
    setPage(1);
    flashStatus(`${mode === 'replace' ? 'Loaded' : 'Appended'} ${parsedClip.rows.length.toLocaleString()} rows`);
  };

  const handleDedupe = () => {
    const deduped = deduplicateSpreadsheetRows(rows);
    if (deduped.removedCount === 0) {
      flashStatus('No duplicates found');
      return;
    }
    setSelectedIndices(new Set());
    commitRows(deduped.rows, true);
    setPage(1);
    flashStatus(`Removed ${deduped.removedCount.toLocaleString()} duplicates`);
  };

  const handleClear = () => {
    setSelectedIndices(new Set());
    commitRows([], true);
    setPage(1);
    flashStatus('Cleared');
  };

  const handleExportCsv = () => {
    const csv = exportSpreadsheetToCsv(effectiveColumns, rows);
    const safeName =
      fieldLabel
        .trim()
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'spreadsheet';
    const ok = triggerCsvDownload(csv, `${safeName}.csv`);
    flashStatus(ok ? 'CSV exported' : 'Export is available on web');
  };

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const out: Array<{ rowIdx: number; cells: string[] }> = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row) continue;
      if (q.length === 0 || row.some((c) => c.toLowerCase().includes(q))) {
        out.push({ rowIdx: i, cells: row });
      }
    }
    return out;
  }, [rows, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const visibleRows = filteredEntries.slice(startIdx, startIdx + pageSize);

  const allOnPageSelected =
    visibleRows.length > 0 && visibleRows.every((entry) => selectedIndices.has(entry.rowIdx));

  const handleToggleSelectRow = (rowIdx: number) => {
    if (disabled) return;
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(rowIdx)) {
        next.delete(rowIdx);
      } else {
        next.add(rowIdx);
      }
      return next;
    });
  };

  const handleToggleSelectPage = () => {
    if (disabled || visibleRows.length === 0) return;
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        visibleRows.forEach((entry) => next.delete(entry.rowIdx));
      } else {
        visibleRows.forEach((entry) => next.add(entry.rowIdx));
      }
      return next;
    });
  };

  const handleSelectAllMatching = () => {
    if (disabled) return;
    const next = new Set<number>();
    for (let i = 0; i < filteredEntries.length; i++) {
      const entry = filteredEntries[i];
      if (entry) next.add(entry.rowIdx);
    }
    setSelectedIndices(next);
  };

  return (
    <View
      style={[
        styles.wrapper,
        {
          backgroundColor: isDark ? colors.neutral[800] : '#F8FAFC',
          borderColor: isDark ? colors.neutral[700] : '#CBD5E1',
        },
      ]}
    >
      {/* Top toolbar */}
      <View style={styles.toolbar}>
        <View style={styles.countBadge}>
          <Text style={styles.countBadgeText}>
            {rows.length.toLocaleString()} {rows.length === 1 ? 'row' : 'rows'}
          </Text>
        </View>

        <View style={styles.actionRow}>
          {!disabled ? (
            <>
              <TouchableOpacity
                onPress={() => setShowPasteBox((v) => !v)}
                style={styles.secondaryBtn}
              >
                <Text style={styles.secondaryBtnText}>
                  {showPasteBox ? 'Hide Paste' : 'Paste'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleAddRow} style={styles.primaryBtn}>
                <Icon name="plus" size={12} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>Add Row</Text>
              </TouchableOpacity>
              {selectedIndices.size > 0 ? (
                <TouchableOpacity onPress={handleDeleteSelected} style={styles.dangerSolidBtn}>
                  <Icon name="trash-2" size={12} color="#FFFFFF" />
                  <Text style={styles.dangerSolidBtnText}>
                    Delete Selected ({selectedIndices.size.toLocaleString()})
                  </Text>
                </TouchableOpacity>
              ) : null}
              {rows.length > 1 ? (
                <TouchableOpacity onPress={handleDedupe} style={styles.secondaryBtn}>
                  <Text style={styles.secondaryBtnText}>Dedupe</Text>
                </TouchableOpacity>
              ) : null}
              {rows.length > 0 ? (
                <TouchableOpacity onPress={handleClear} style={styles.dangerBtn}>
                  <Text style={styles.dangerBtnText}>Clear</Text>
                </TouchableOpacity>
              ) : null}
            </>
          ) : null}
          {Platform.OS === 'web' && rows.length > 0 ? (
            <TouchableOpacity onPress={handleExportCsv} style={styles.secondaryBtn}>
              <Text style={styles.secondaryBtnText}>Export CSV</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {statusMessage ? (
        <Text style={styles.statusText}>{statusMessage}</Text>
      ) : null}

      {/* Inline paste box */}
      {showPasteBox && !disabled ? (
        <View style={styles.pasteBox}>
          <TextInput
            multiline
            value={pasteText}
            onChangeText={setPasteText}
            placeholder="Paste rows copied from Excel, Google Sheets, or CSV..."
            placeholderTextColor="#94A3B8"
            style={styles.pasteInput}
          />
          <View style={styles.actionRow}>
            <TouchableOpacity
              onPress={() => handleApplyPaste('replace')}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>Replace All</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => handleApplyPaste('append')}
              style={styles.secondaryBtn}
            >
              <Text style={styles.secondaryBtnText}>Append Rows</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {/* Filter + page size */}
      <View style={styles.toolbar}>
        <TextInput
          value={searchQuery}
          onChangeText={(txt) => {
            setSearchQuery(txt);
            setPage(1);
          }}
          placeholder="Filter rows..."
          placeholderTextColor="#94A3B8"
          style={[
            styles.searchInput,
            {
              backgroundColor: isDark ? colors.neutral[900] : '#FFFFFF',
              color: isDark ? colors.neutral[100] : '#0F172A',
              borderColor: isDark ? colors.neutral[700] : '#CBD5E1',
            },
          ]}
        />
        <View style={styles.pageSizeRow}>
          {PAGE_SIZE_OPTIONS.map((size) => {
            const active = pageSize === size;
            return (
              <TouchableOpacity
                key={size}
                onPress={() => {
                  setPageSize(size);
                  setPage(1);
                }}
                style={[styles.pageSizeBtn, active && styles.pageSizeBtnActive]}
              >
                <Text style={[styles.pageSizeText, active && styles.pageSizeTextActive]}>
                  {size}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Editable paginated grid */}
      {!disabled && allOnPageSelected && filteredEntries.length > selectedIndices.size ? (
        <View style={styles.selectionBanner}>
          <Text style={styles.selectionBannerText}>
            {selectedIndices.size.toLocaleString()} selected on this page.
          </Text>
          <View style={styles.actionRow}>
            <TouchableOpacity onPress={handleSelectAllMatching}>
              <Text style={styles.selectionBannerLink}>
                Select all {filteredEntries.length.toLocaleString()} matching
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setSelectedIndices(new Set())}>
              <Text style={styles.selectionBannerClear}>Clear selection</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator>
        <View
          style={[
            styles.tableWrap,
            {
              backgroundColor: isDark ? colors.neutral[900] : '#FFFFFF',
              borderColor: isDark ? colors.neutral[700] : '#E2E8F0',
            },
          ]}
        >
          <View
            style={[
              styles.tableHeader,
              {
                backgroundColor: isDark ? colors.neutral[800] : '#F1F5F9',
                borderBottomColor: isDark ? colors.neutral[700] : '#CBD5E1',
              },
            ]}
          >
            {!disabled ? (
              <TouchableOpacity
                onPress={handleToggleSelectPage}
                style={styles.selectCol}
                accessibilityLabel="Select all rows on page"
              >
                <View style={[styles.checkboxBox, allOnPageSelected && styles.checkboxChecked]}>
                  {allOnPageSelected ? <Icon name="check" size={11} color="#FFFFFF" /> : null}
                </View>
              </TouchableOpacity>
            ) : null}
            <View style={styles.numCol}>
              <Text style={styles.headerText}>#</Text>
            </View>
            {effectiveColumns.map((col, idx) => (
              <View key={`${col.key}-${idx}`} style={styles.dataCol}>
                <Text numberOfLines={1} style={styles.headerText}>
                  {col.label || col.key}
                </Text>
              </View>
            ))}
            {!disabled ? <View style={styles.delCol} /> : null}
          </View>

          {visibleRows.length === 0 ? (
            <View style={{ padding: 14 }}>
              <Text style={styles.emptyText}>
                {rows.length === 0 ? 'No rows yet. Paste or add a row.' : 'No matching rows.'}
              </Text>
            </View>
          ) : (
            visibleRows.map((entry, vIdx) => {
              const isSelected = selectedIndices.has(entry.rowIdx);
              return (
                <View
                  key={`eval-ss-row-${entry.rowIdx}`}
                  style={[
                    styles.tableRow,
                    {
                      backgroundColor: isSelected
                        ? isDark
                          ? '#450A0A'
                          : '#FEF2F2'
                        : vIdx % 2 === 0
                          ? isDark
                            ? colors.neutral[900]
                            : '#FFFFFF'
                          : isDark
                            ? colors.neutral[800]
                            : '#F8FAFC',
                      borderBottomColor: isDark ? colors.neutral[700] : '#F1F5F9',
                    },
                  ]}
                >
                  {!disabled ? (
                    <TouchableOpacity
                      onPress={() => handleToggleSelectRow(entry.rowIdx)}
                      style={styles.selectCol}
                      accessibilityLabel={`Select row ${entry.rowIdx + 1}`}
                    >
                      <View style={[styles.checkboxBox, isSelected && styles.checkboxChecked]}>
                        {isSelected ? <Icon name="check" size={11} color="#FFFFFF" /> : null}
                      </View>
                    </TouchableOpacity>
                  ) : null}
                  <View style={styles.numCol}>
                    <Text style={styles.rowNumText}>{entry.rowIdx + 1}</Text>
                  </View>
                  {effectiveColumns.map((col, cIdx) => (
                    <View key={`${entry.rowIdx}-${col.key}-${cIdx}`} style={styles.dataCol}>
                      <TextInput
                        editable={!disabled}
                        value={entry.cells[cIdx] ?? ''}
                        onChangeText={(txt) => handleCellChange(entry.rowIdx, cIdx, txt)}
                        placeholder="—"
                        placeholderTextColor="#94A3B8"
                        style={[
                          styles.cellInput,
                          { color: isDark ? colors.neutral[100] : '#0F172A' },
                        ]}
                      />
                    </View>
                  ))}
                  {!disabled ? (
                    <View style={styles.delCol}>
                      <TouchableOpacity
                        onPress={() => handleDeleteRow(entry.rowIdx)}
                        style={{ padding: 4 }}
                      >
                        <Icon name="trash-2" size={13} color="#DC2626" />
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </View>
              );
            })
          )}
        </View>
      </ScrollView>

      {/* Pagination */}
      <View style={styles.toolbar}>
        <Text style={styles.footerInfo}>
          {filteredEntries.length === 0
            ? 'Showing 0 of 0'
            : `Showing ${(startIdx + 1).toLocaleString()}–${Math.min(
                startIdx + visibleRows.length,
                filteredEntries.length
              ).toLocaleString()} of ${filteredEntries.length.toLocaleString()}`}
        </Text>
        {totalPages > 1 ? (
          <View style={styles.actionRow}>
            <TouchableOpacity
              disabled={safePage <= 1}
              onPress={() => setPage((p) => Math.max(1, p - 1))}
              style={[styles.secondaryBtn, safePage <= 1 && { opacity: 0.45 }]}
            >
              <Text style={styles.secondaryBtnText}>Prev</Text>
            </TouchableOpacity>
            <Text style={styles.footerInfo}>
              {safePage} / {totalPages}
            </Text>
            <TouchableOpacity
              disabled={safePage >= totalPages}
              onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
              style={[styles.secondaryBtn, safePage >= totalPages && { opacity: 0.45 }]}
            >
              <Text style={styles.secondaryBtnText}>Next</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    borderWidth: 1,
    borderRadius: RADIUS.dialog,
    padding: 10,
    gap: 8,
  },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  countBadge: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  countBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#1D4ED8',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
  },
  primaryBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  secondaryBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
  },
  secondaryBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '600',
    color: '#334155',
  },
  dangerBtn: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
  },
  dangerBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '600',
    color: '#DC2626',
  },
  dangerSolidBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#DC2626',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
  },
  dangerSolidBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  selectionBanner: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  selectionBannerText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '600',
    color: '#7F1D1D',
  },
  selectionBannerLink: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  selectionBannerClear: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  selectCol: {
    width: 34,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
  },
  checkboxBox: {
    width: 16,
    height: 16,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: '#1D4ED8',
    borderColor: '#1D4ED8',
  },
  statusText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '600',
    color: '#047857',
  },
  pasteBox: {
    gap: 6,
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  pasteInput: {
    minHeight: 84,
    maxHeight: 160,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 6,
    padding: 8,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: '#0F172A',
    textAlignVertical: 'top',
  },
  searchInput: {
    flex: 1,
    minWidth: 150,
    maxWidth: 280,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 9,
    paddingVertical: 5,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
  },
  pageSizeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pageSizeBtn: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
  },
  pageSizeBtnActive: {
    borderColor: '#1D4ED8',
    backgroundColor: '#EFF6FF',
  },
  pageSizeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: '#475569',
  },
  pageSizeTextActive: {
    color: '#1D4ED8',
    fontWeight: '700',
  },
  tableWrap: {
    borderWidth: 1,
    borderRadius: 8,
    overflow: 'hidden',
    minWidth: 420,
  },
  tableHeader: {
    flexDirection: 'row',
    borderBottomWidth: 1,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
  },
  numCol: {
    width: 48,
    paddingHorizontal: 6,
    paddingVertical: 6,
    justifyContent: 'center',
  },
  dataCol: {
    width: 145,
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderLeftWidth: 1,
    borderLeftColor: '#E2E8F0',
  },
  delCol: {
    width: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderLeftWidth: 1,
    borderLeftColor: '#E2E8F0',
  },
  headerText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    fontWeight: '700',
    color: '#475569',
  },
  rowNumText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: '#64748B',
  },
  cellInput: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    paddingVertical: 2,
    paddingHorizontal: 4,
  },
  emptyText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: '#64748B',
  },
  footerInfo: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: '#64748B',
  },
});
