import React from 'react';
import { View, Text } from 'react-native';
import { TYPOGRAPHY } from '@edge/ui';
import {
  formatFieldKey,
  isRecord,
  extractSerialNumbers,
  normalizeRepeaterRowEntries,
} from '../core/formPreviewHelpers';
import { isSuppressedValue } from '../core/formPreviewFieldCheckers';
import { PreviewRepeaterColumnDef } from '../core/formPreviewTypes';

interface JsonTableSummaryRowProps {
  label: string;
  parsedArray: Array<Record<string, unknown>>;
  repeaterColumns?: PreviewRepeaterColumnDef[];
}

function getRowStringValues(raw: unknown): string[] {
  if (raw === null || raw === undefined) return [];
  if (typeof raw === 'boolean') return [raw ? 'true' : 'false'];
  if (typeof raw === 'number') return [String(raw)];
  if (Array.isArray(raw)) {
    return raw
      .map((item) => (typeof item === 'string' ? item.trim() : String(item).trim()))
      .filter(Boolean);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed
            .map((item) => (typeof item === 'string' ? item.trim() : String(item).trim()))
            .filter(Boolean);
        }
      } catch {
        // fall through
      }
    }
    return [trimmed];
  }
  return [];
}

export function isPreviewRepeaterColumnVisible(
  col: PreviewRepeaterColumnDef,
  row: Record<string, unknown>,
  allColumns: PreviewRepeaterColumnDef[],
  visited: Set<string> = new Set()
): boolean {
  if (!col.condition) return true;
  const depKey = col.condition.columnKey.trim();
  if (!depKey) return true;
  if (visited.has(col.key)) return true;

  const nextVisited = new Set(visited);
  nextVisited.add(col.key);

  const parentCol = allColumns.find(
    (c) => c.key === depKey || c.key.toLowerCase() === depKey.toLowerCase()
  );
  if (parentCol && !isPreviewRepeaterColumnVisible(parentCol, row, allColumns, nextVisited)) {
    return false;
  }

  const matchedKey = Object.keys(row).find(
    (rk) => rk === depKey || rk.toLowerCase() === depKey.toLowerCase()
  );
  const rawVal = matchedKey !== undefined ? row[matchedKey] : undefined;
  const values = getRowStringValues(rawVal);
  const normalizedValues = values.map((v) => v.toLowerCase());
  const combined = values.join(', ').toLowerCase();
  const expected = (col.condition.value ?? '').trim().toLowerCase();

  switch (col.condition.operator) {
    case 'equals':
      return expected.length > 0 && (combined === expected || normalizedValues.includes(expected));
    case 'not_equals':
      return expected.length > 0 && combined !== expected && !normalizedValues.includes(expected);
    case 'contains':
      return (
        expected.length > 0 &&
        (combined.includes(expected) || normalizedValues.some((v) => v.includes(expected)))
      );
    case 'is_not_empty':
      return values.length > 0 && combined.length > 0;
    case 'is_empty':
      return values.length === 0 || combined.length === 0;
    default:
      return true;
  }
}

export function resolveRepeaterSummaryEntries(
  row: Record<string, unknown>,
  repeaterColumns?: PreviewRepeaterColumnDef[]
): Array<{ key: string; label: string; value: unknown }> {
  if (!repeaterColumns || repeaterColumns.length === 0) {
    return normalizeRepeaterRowEntries(row).map(([k, v]) => ({
      key: k,
      label: formatFieldKey(k),
      value: v,
    }));
  }

  const result: Array<{ key: string; label: string; value: unknown }> = [];
  const rowKeys = Object.keys(row);
  for (const col of repeaterColumns) {
    if (!isPreviewRepeaterColumnVisible(col, row, repeaterColumns)) {
      continue;
    }
    const matchedRowKey = rowKeys.find(
      (rk) => rk === col.key || rk.toLowerCase() === col.key.toLowerCase()
    );
    if (matchedRowKey === undefined) continue;
    const val = row[matchedRowKey];
    if (val === null || val === undefined) continue;
    if (typeof val === 'string' && (val.trim() === '' || isSuppressedValue(val.trim()))) {
      continue;
    }
    if (Array.isArray(val) && val.length === 0) continue;
    result.push({
      key: col.key,
      label: col.label || formatFieldKey(col.key),
      value: val,
    });
  }
  return result;
}

function renderSerialBadges(serials: string[]): React.ReactNode {
  if (serials.length === 0) {
    return (
      <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: '#94A3B8' }}>
        —
      </Text>
    );
  }

  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
      {serials.map((sn, idx) => (
        <View
          key={idx}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: '#EFF6FF',
            borderWidth: 1,
            borderColor: '#BFDBFE',
            borderRadius: 6,
            paddingHorizontal: 8,
            paddingVertical: 3,
          }}
        >
          <Text
            style={{
              fontFamily: TYPOGRAPHY.fonts.primary,
              fontSize: 11,
              fontWeight: '700',
              color: '#1D4ED8',
            }}
          >
            {sn}
          </Text>
        </View>
      ))}
    </View>
  );
}

function renderCellValue(v: unknown, fieldKey?: string): React.ReactNode {
  if (v === null || v === undefined) return null;

  // 1. Detect serial number values (by key or by value content)
  const isSerialField = Boolean(
    fieldKey &&
      (fieldKey.toLowerCase().includes('serial') ||
        fieldKey.toLowerCase().includes('equipmentserial') ||
        fieldKey.toLowerCase().includes('sn') ||
        fieldKey.toLowerCase().includes('imei'))
  );

  // Detect file attachment object
  if (isRecord(v) && typeof v.name === 'string') {
    return (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: '#EFF6FF',
          borderWidth: 1,
          borderColor: '#BFDBFE',
          borderRadius: 6,
          paddingHorizontal: 8,
          paddingVertical: 4,
          gap: 5,
          marginTop: 2,
        }}
      >
        <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: '600', color: '#1D4ED8' }}>
          📄 {v.name}
        </Text>
      </View>
    );
  }

  const extractedSerials = extractSerialNumbers(v);
  if (extractedSerials !== null && extractedSerials.length > 0) {
    return renderSerialBadges(extractedSerials);
  }

  if (isSerialField && typeof v === 'string' && v.trim().length > 0) {
    return renderSerialBadges([v.trim()]);
  }

  // 2. Check if string is serialized JSON
  if (typeof v === 'string') {
    const trimmed = v.trim();
    if (
      (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
      (trimmed.startsWith('{') && trimmed.endsWith('}'))
    ) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        return renderCellValue(parsed, fieldKey);
      } catch {
        // Fall through to plain text
      }
    }
  }

  // 3. Array of items
  if (Array.isArray(v)) {
    if (v.length === 0) {
      return (
        <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: '#94A3B8' }}>
          —
        </Text>
      );
    }
    if (v.every((item) => typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean')) {
      return (
        <Text
          style={{
            fontFamily: TYPOGRAPHY.fonts.primary,
            fontSize: 12,
            fontWeight: '600',
            color: '#0F172A',
          }}
        >
          {v.join(', ')}
        </Text>
      );
    }
    // Array of objects (e.g. nested equipment sub-items)
    const validSubObjs = v.filter(isRecord);
    return (
      <View style={{ gap: 6, marginTop: 4 }}>
        {validSubObjs.map((subObj, sIdx) => {
          const subEntries = normalizeRepeaterRowEntries(subObj);
          if (subEntries.length === 0) return null;

          return (
            <View
              key={sIdx}
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: 6,
                borderWidth: 1,
                borderColor: '#E2E8F0',
                padding: 8,
                gap: 4,
              }}
            >
              {subEntries.map(([sk, sv]) => (
                <View
                  key={sk}
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: TYPOGRAPHY.fonts.primary,
                      fontSize: 10,
                      fontWeight: '700',
                      color: '#64748B',
                    }}
                  >
                    {formatFieldKey(sk)}:
                  </Text>
                  {renderCellValue(sv, sk)}
                </View>
              ))}
            </View>
          );
        })}
      </View>
    );
  }

  // 4. Record/Object
  if (isRecord(v)) {
    const subEntries = normalizeRepeaterRowEntries(v);
    if (subEntries.length === 0) return null;

    return (
      <View style={{ gap: 4, marginTop: 2 }}>
        {subEntries.map(([sk, sv]) => (
          <View
            key={sk}
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Text
              style={{
                fontFamily: TYPOGRAPHY.fonts.primary,
                fontSize: 10,
                fontWeight: '700',
                color: '#64748B',
              }}
            >
              {formatFieldKey(sk)}:
            </Text>
            {renderCellValue(sv, sk)}
          </View>
        ))}
      </View>
    );
  }

  return (
    <Text
      style={{
        fontFamily: TYPOGRAPHY.fonts.primary,
        fontSize: 12.5,
        fontWeight: '600',
        color: '#0F172A',
      }}
    >
      {String(v)}
    </Text>
  );
}

export function JsonTableSummaryRow({
  label,
  parsedArray,
  repeaterColumns,
}: JsonTableSummaryRowProps) {
  return (
    <View
      style={{
        backgroundColor: '#F8FAFC',
        padding: 14,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: '#CBD5E1',
        marginBottom: 12,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          marginBottom: 10,
        }}
      >
        <Text
          style={{
            flexShrink: 1,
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
            {parsedArray.length} {parsedArray.length === 1 ? 'ENTRY RECORDED' : 'ENTRIES RECORDED'}
          </Text>
        </View>
      </View>

      <View style={{ gap: 8 }}>
        {parsedArray.map((row, rIdx) => {
          const entries = resolveRepeaterSummaryEntries(row, repeaterColumns);

          if (entries.length === 0) return null;

          return (
            <View
              key={row._id ? String(row._id) : `row-${rIdx}`}
              style={{
                backgroundColor: '#FFFFFF',
                borderWidth: 1,
                borderColor: '#E2E8F0',
                borderRadius: 8,
                padding: 12,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  marginBottom: 8,
                  paddingBottom: 6,
                  borderBottomWidth: 1,
                  borderBottomColor: '#F1F5F9',
                }}
              >
                <View
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 9,
                    backgroundColor: '#0F2C59',
                    justifyContent: 'center',
                    alignItems: 'center',
                  }}
                >
                  <Text
                    style={{
                      fontFamily: TYPOGRAPHY.fonts.primary,
                      fontSize: 10,
                      fontWeight: '700',
                      color: '#FFFFFF',
                    }}
                  >
                    {rIdx + 1}
                  </Text>
                </View>
                <Text
                  style={{
                    fontFamily: TYPOGRAPHY.fonts.primary,
                    fontSize: 12,
                    fontWeight: '700',
                    color: '#0F2C59',
                  }}
                >
                  Item #{rIdx + 1}
                </Text>
              </View>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, width: '100%' }}>
                {entries.map((entry) => {
                  const k = entry.key;
                  const v = entry.value;
                  const isSerial = k.toLowerCase().includes('serial');
                  const isMakeOrModel = k.toLowerCase().includes('make') || k.toLowerCase().includes('model');
                  const isDeviceType = k.toLowerCase().includes('device') || k.toLowerCase().includes('type');
                  return (
                    <View
                      key={k}
                      style={{
                        flex: isSerial ? 2 : isMakeOrModel ? 1.4 : isDeviceType ? 1.5 : 1,
                        minWidth: isSerial ? 160 : 120,
                        maxWidth: '100%',
                        backgroundColor: '#F8FAFC',
                        padding: 10,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: '#E2E8F0',
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: TYPOGRAPHY.fonts.primary,
                          fontSize: 10,
                          fontWeight: '700',
                          color: '#64748B',
                          marginBottom: 2,
                        }}
                      >
                        {entry.label}
                      </Text>
                      {renderCellValue(v, k)}
                    </View>
                  );
                })}
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}
