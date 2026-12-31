import React, { useMemo, useState } from 'react';
import {
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { TYPOGRAPHY } from '@edge/ui';
import {
  exportSpreadsheetToCsv,
  parseSpreadsheetPayload,
  SpreadsheetColumnDef,
} from '@edge/api';
import { PreviewRepeaterColumnDef } from '../core/formPreviewTypes';

interface SpreadsheetSummaryTableProps {
  label: string;
  rawValue: unknown;
  repeaterColumns?: PreviewRepeaterColumnDef[];
}

const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;

function triggerWebCsvDownload(csvContent: string, filename: string): boolean {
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

export function SpreadsheetSummaryTable({
  label,
  rawValue,
  repeaterColumns,
}: SpreadsheetSummaryTableProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [pageSize, setPageSize] = useState<number>(25);
  const [page, setPage] = useState<number>(1);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const fallbackColumns = useMemo<SpreadsheetColumnDef[] | undefined>(() => {
    if (!repeaterColumns || repeaterColumns.length === 0) return undefined;
    return repeaterColumns.map((col) => ({
      key: col.key,
      label: col.label || col.key,
      type: col.type,
    }));
  }, [repeaterColumns]);

  const parsed = useMemo(
    () => parseSpreadsheetPayload(rawValue, fallbackColumns),
    [rawValue, fallbackColumns]
  );

  const filteredEntries = useMemo(() => {
    if (!parsed) return [];
    const q = searchQuery.trim().toLowerCase();
    const out: Array<{ rowNumber: number; cells: string[] }> = [];
    for (let i = 0; i < parsed.rows.length; i++) {
      const row = parsed.rows[i];
      if (!row) continue;
      if (q.length === 0 || row.some((cell) => cell.toLowerCase().includes(q))) {
        out.push({ rowNumber: i + 1, cells: row });
      }
    }
    return out;
  }, [parsed, searchQuery]);

  if (!parsed || parsed.rows.length === 0) {
    return null;
  }

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const visibleRows = filteredEntries.slice(startIdx, startIdx + pageSize);

  const handleExportCsv = () => {
    const csv = exportSpreadsheetToCsv(parsed.columns, parsed.rows);
    const safeName =
      label
        .trim()
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'spreadsheet_data';
    const downloaded = triggerWebCsvDownload(csv, `${safeName}.csv`);
    setExportNotice(downloaded ? 'CSV exported' : 'Export is available on web');
    setTimeout(() => setExportNotice(null), 2500);
  };

  return (
    <View
      style={{
        backgroundColor: '#F8FAFC',
        padding: 12,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: '#CBD5E1',
        marginBottom: 10,
        gap: 8,
      }}
    >
      {/* Header row */}
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, flexShrink: 1 }}>
          <Text
            style={{
              fontFamily: TYPOGRAPHY.fonts.primary,
              fontSize: 11,
              fontWeight: '700',
              color: '#475569',
              textTransform: 'uppercase',
              letterSpacing: 0.5,
            }}
          >
            {label}
          </Text>
          <View
            style={{
              backgroundColor: '#EFF6FF',
              borderWidth: 1,
              borderColor: '#BFDBFE',
              borderRadius: 10,
              paddingHorizontal: 8,
              paddingVertical: 2,
            }}
          >
            <Text
              style={{
                fontFamily: TYPOGRAPHY.fonts.primary,
                fontSize: 10,
                fontWeight: '700',
                color: '#1D4ED8',
              }}
            >
              {parsed.rows.length.toLocaleString()} {parsed.rows.length === 1 ? 'row' : 'rows'}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {exportNotice ? (
            <Text
              style={{
                fontFamily: TYPOGRAPHY.fonts.primary,
                fontSize: 11,
                fontWeight: '600',
                color: '#047857',
              }}
            >
              {exportNotice}
            </Text>
          ) : null}
          {Platform.OS === 'web' ? (
            <TouchableOpacity
              onPress={handleExportCsv}
              activeOpacity={0.75}
              style={{
                backgroundColor: '#FFFFFF',
                borderWidth: 1,
                borderColor: '#CBD5E1',
                borderRadius: 6,
                paddingHorizontal: 9,
                paddingVertical: 4,
              }}
            >
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 11,
                  fontWeight: '600',
                  color: '#0F172A',
                }}
              >
                Export CSV
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* Search & page-size toolbar */}
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <TextInput
          value={searchQuery}
          onChangeText={(txt) => {
            setSearchQuery(txt);
            setPage(1);
          }}
          placeholder="Filter rows..."
          placeholderTextColor="#94A3B8"
          style={{
            flex: 1,
            minWidth: 160,
            maxWidth: 320,
            backgroundColor: '#FFFFFF',
            borderWidth: 1,
            borderColor: '#CBD5E1',
            borderRadius: 6,
            paddingHorizontal: 10,
            paddingVertical: 5,
            fontFamily: TYPOGRAPHY.fonts.primary,
            fontSize: 12,
            color: '#0F172A',
          }}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Text
            style={{
              fontFamily: TYPOGRAPHY.fonts.primary,
              fontSize: 11,
              color: '#64748B',
            }}
          >
            Rows:
          </Text>
          {PAGE_SIZE_OPTIONS.map((size) => {
            const active = pageSize === size;
            return (
              <TouchableOpacity
                key={size}
                onPress={() => {
                  setPageSize(size);
                  setPage(1);
                }}
                style={{
                  paddingHorizontal: 7,
                  paddingVertical: 3,
                  borderRadius: 5,
                  borderWidth: 1,
                  borderColor: active ? '#1D4ED8' : '#CBD5E1',
                  backgroundColor: active ? '#EFF6FF' : '#FFFFFF',
                }}
              >
                <Text
                  style={{
                    fontFamily: TYPOGRAPHY.fonts.primary,
                    fontSize: 11,
                    fontWeight: active ? '700' : '500',
                    color: active ? '#1D4ED8' : '#475569',
                  }}
                >
                  {size}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Paginated table */}
      <ScrollView horizontal showsHorizontalScrollIndicator>
        <View
          style={{
            borderWidth: 1,
            borderColor: '#E2E8F0',
            borderRadius: 8,
            overflow: 'hidden',
            backgroundColor: '#FFFFFF',
            minWidth: 420,
          }}
        >
          {/* Header */}
          <View
            style={{
              flexDirection: 'row',
              backgroundColor: '#F1F5F9',
              borderBottomWidth: 1,
              borderBottomColor: '#CBD5E1',
            }}
          >
            <View style={{ width: 54, paddingHorizontal: 8, paddingVertical: 7 }}>
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 10,
                  fontWeight: '700',
                  color: '#475569',
                }}
              >
                #
              </Text>
            </View>
            {parsed.columns.map((col, cIdx) => (
              <View
                key={`${col.key}-${cIdx}`}
                style={{
                  width: 150,
                  paddingHorizontal: 8,
                  paddingVertical: 7,
                  borderLeftWidth: 1,
                  borderLeftColor: '#E2E8F0',
                }}
              >
                <Text
                  numberOfLines={1}
                  style={{
                    fontFamily: TYPOGRAPHY.fonts.primary,
                    fontSize: 10.5,
                    fontWeight: '700',
                    color: '#334155',
                  }}
                >
                  {col.label || col.key}
                </Text>
              </View>
            ))}
          </View>

          {/* Rows */}
          {visibleRows.length === 0 ? (
            <View style={{ padding: 14 }}>
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 12,
                  color: '#64748B',
                }}
              >
                No matching rows.
              </Text>
            </View>
          ) : (
            visibleRows.map((entry, idx) => (
              <View
                key={`row-${entry.rowNumber}`}
                style={{
                  flexDirection: 'row',
                  backgroundColor: idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC',
                  borderBottomWidth: idx === visibleRows.length - 1 ? 0 : 1,
                  borderBottomColor: '#F1F5F9',
                }}
              >
                <View style={{ width: 54, paddingHorizontal: 8, paddingVertical: 6 }}>
                  <Text
                    style={{
                      fontFamily: TYPOGRAPHY.fonts.primary,
                      fontSize: 11,
                      color: '#64748B',
                    }}
                  >
                    {entry.rowNumber}
                  </Text>
                </View>
                {parsed.columns.map((col, cIdx) => (
                  <View
                    key={`${entry.rowNumber}-${col.key}-${cIdx}`}
                    style={{
                      width: 150,
                      paddingHorizontal: 8,
                      paddingVertical: 6,
                      borderLeftWidth: 1,
                      borderLeftColor: '#F1F5F9',
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: TYPOGRAPHY.fonts.primary,
                        fontSize: 12,
                        color: '#0F172A',
                      }}
                    >
                      {entry.cells[cIdx] && entry.cells[cIdx].length > 0 ? entry.cells[cIdx] : '—'}
                    </Text>
                  </View>
                ))}
              </View>
            ))
          )}
        </View>
      </ScrollView>

      {/* Pagination footer */}
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <Text
          style={{
            fontFamily: TYPOGRAPHY.fonts.primary,
            fontSize: 11,
            color: '#64748B',
          }}
        >
          {filteredEntries.length === 0
            ? 'Showing 0 of 0'
            : `Showing ${(startIdx + 1).toLocaleString()}–${Math.min(
                startIdx + visibleRows.length,
                filteredEntries.length
              ).toLocaleString()} of ${filteredEntries.length.toLocaleString()}`}
        </Text>

        {totalPages > 1 ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <TouchableOpacity
              disabled={safePage <= 1}
              onPress={() => setPage(1)}
              style={{
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: 5,
                borderWidth: 1,
                borderColor: '#CBD5E1',
                backgroundColor: '#FFFFFF',
                opacity: safePage <= 1 ? 0.45 : 1,
              }}
            >
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, color: '#334155' }}>
                First
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={safePage <= 1}
              onPress={() => setPage((p) => Math.max(1, p - 1))}
              style={{
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: 5,
                borderWidth: 1,
                borderColor: '#CBD5E1',
                backgroundColor: '#FFFFFF',
                opacity: safePage <= 1 ? 0.45 : 1,
              }}
            >
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, color: '#334155' }}>
                Prev
              </Text>
            </TouchableOpacity>
            <Text
              style={{
                fontFamily: TYPOGRAPHY.fonts.primary,
                fontSize: 11,
                fontWeight: '600',
                color: '#334155',
              }}
            >
              {safePage} / {totalPages}
            </Text>
            <TouchableOpacity
              disabled={safePage >= totalPages}
              onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
              style={{
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: 5,
                borderWidth: 1,
                borderColor: '#CBD5E1',
                backgroundColor: '#FFFFFF',
                opacity: safePage >= totalPages ? 0.45 : 1,
              }}
            >
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, color: '#334155' }}>
                Next
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={safePage >= totalPages}
              onPress={() => setPage(totalPages)}
              style={{
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: 5,
                borderWidth: 1,
                borderColor: '#CBD5E1',
                backgroundColor: '#FFFFFF',
                opacity: safePage >= totalPages ? 0.45 : 1,
              }}
            >
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, color: '#334155' }}>
                Last
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    </View>
  );
}
