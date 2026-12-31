import React from 'react';
import { View, Text } from 'react-native';
import { TYPOGRAPHY } from '@edge/ui';
import {
  extractHumanReadableOptionOrObject,
  formatDisplayScalar,
  FormDisplayOption,
  isPlaceholderDisplayValue,
  isStrictPreviewFileObject,
  resolveOptionLabel,
  unwrapJsonValue,
} from '@edge/api';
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

interface ResolvedRepeaterEntry {
  key: string;
  label: string;
  value: unknown;
  type?: string;
  options?: FormDisplayOption[];
}

const COLUMN_ALIAS_GROUPS: readonly (readonly string[])[] = [
  ['devicetype', 'typeofequipmentdevice', 'deviceequipmenttype', 'deviceequipment', 'equipmenttype'],
  ['maketypemodel', 'nametypemodel', 'make_type_model', 'typemodel'],
  ['equipmentserials', 'serialnumbers', 'serialnumber', 'serial_number', 'serials'],
  ['stationclass', 'classofstation', 'station_class', 'class_of_station'],
];

function normalizeKeyToken(k: string): string {
  return k.toLowerCase().replace(/[-_\s]/g, '');
}

function findMatchingRowKey(colKey: string, rowKeys: string[]): string | undefined {
  const exact = rowKeys.find((rk) => rk === colKey || rk.toLowerCase() === colKey.toLowerCase());
  if (exact !== undefined) return exact;

  const colNorm = normalizeKeyToken(colKey);
  const normMatch = rowKeys.find((rk) => normalizeKeyToken(rk) === colNorm);
  if (normMatch !== undefined) return normMatch;

  const aliasGroup = COLUMN_ALIAS_GROUPS.find((group) => group.includes(colNorm));
  if (aliasGroup !== undefined) {
    return rowKeys.find((rk) => aliasGroup.includes(normalizeKeyToken(rk)));
  }

  return undefined;
}

function getRowStringValues(raw: unknown): string[] {
  if (raw === null || raw === undefined) return [];
  const unwrapped = unwrapJsonValue(raw, 2);
  if (unwrapped === null || unwrapped === undefined) return [];
  if (typeof unwrapped === 'boolean') return [unwrapped ? 'true' : 'false'];
  if (typeof unwrapped === 'number') return [String(unwrapped)];
  if (Array.isArray(unwrapped)) {
    return unwrapped.map((item) => formatDisplayScalar(item)).filter(Boolean);
  }
  const scalar = formatDisplayScalar(unwrapped);
  return scalar.length > 0 ? [scalar] : [];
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

  const matchedKey = findMatchingRowKey(depKey, Object.keys(row));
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
): ResolvedRepeaterEntry[] {
  if (!repeaterColumns || repeaterColumns.length === 0) {
    return normalizeRepeaterRowEntries(row).map(([k, v]) => ({
      key: k,
      label: formatFieldKey(k),
      value: v,
    }));
  }

  const result: ResolvedRepeaterEntry[] = [];
  const rowKeys = Object.keys(row);
  for (const col of repeaterColumns) {
    if (!isPreviewRepeaterColumnVisible(col, row, repeaterColumns)) {
      continue;
    }
    const matchedRowKey = findMatchingRowKey(col.key, rowKeys);
    if (matchedRowKey === undefined) continue;
    const val = row[matchedRowKey];
    if (val === null || val === undefined) continue;
    if (
      typeof val === 'string' &&
      (val.trim() === '' || isPlaceholderDisplayValue(val) || isSuppressedValue(val.trim()))
    ) {
      continue;
    }
    if (Array.isArray(val) && val.length === 0) continue;
    result.push({
      key: col.key,
      label: col.label || formatFieldKey(col.key),
      value: val,
      type: col.type,
      options: col.options,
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
          key={`${sn}-${idx}`}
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

function renderCellValue(
  v: unknown,
  fieldKey?: string,
  colType?: string,
  colOptions?: FormDisplayOption[]
): React.ReactNode {
  if (v === null || v === undefined) return null;

  const unwrapped = unwrapJsonValue(v, 3);
  if (unwrapped === null || unwrapped === undefined) return null;

  const keyLower = (fieldKey ?? '').toLowerCase();
  const typeLower = (colType ?? '').toLowerCase();

  // 1. Strict file attachment object (must have real file markers, not just a `name` property)
  if (isStrictPreviewFileObject(unwrapped)) {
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
        <Text
          style={{
            fontFamily: TYPOGRAPHY.fonts.primary,
            fontSize: 11,
            fontWeight: '600',
            color: '#1D4ED8',
          }}
        >
          📄 {unwrapped.name}
        </Text>
      </View>
    );
  }

  // 2. Serial number rendering — strictly gated to serial columns or pure serial-object arrays
  const isSerialField =
    typeLower === 'serials' ||
    keyLower.includes('serial') ||
    keyLower.includes('equipmentserial') ||
    keyLower === 'sn' ||
    keyLower.includes('imei');

  const isPureSerialObjectArray =
    Array.isArray(unwrapped) &&
    unwrapped.length > 0 &&
    unwrapped.every(
      (item) =>
        isRecord(item) &&
        Object.keys(item).every(
          (k) => k === 'id' || k === '_id' || k.toLowerCase().includes('serial')
        )
    );

  if (isSerialField || isPureSerialObjectArray) {
    const extractedSerials = extractSerialNumbers(unwrapped);
    if (extractedSerials !== null && extractedSerials.length > 0) {
      return renderSerialBadges(extractedSerials);
    }
    if (typeof unwrapped === 'string' && unwrapped.trim().length > 0) {
      return renderSerialBadges([unwrapped.trim()]);
    }
  }

  // 3. Array of items
  if (Array.isArray(unwrapped)) {
    if (unwrapped.length === 0) {
      return (
        <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, color: '#94A3B8' }}>
          —
        </Text>
      );
    }

    if (
      unwrapped.every(
        (item) => typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
      )
    ) {
      const formattedItems = unwrapped
        .map((item) => formatDisplayScalar(item, colOptions))
        .filter((s) => s.length > 0);
      return (
        <Text
          style={{
            fontFamily: TYPOGRAPHY.fonts.primary,
            fontSize: 12,
            fontWeight: '600',
            color: '#0F172A',
          }}
        >
          {formattedItems.length > 0 ? formattedItems.join(', ') : '—'}
        </Text>
      );
    }

    const validSubObjs = unwrapped.filter(isRecord);
    if (validSubObjs.length > 0) {
      // If all sub-objects are Form Builder option/element wrappers, show clean joined labels
      const simpleLabels: string[] = [];
      let allSimple = true;
      for (const sub of validSubObjs) {
        const extracted = extractHumanReadableOptionOrObject(sub);
        if (extracted === null) {
          allSimple = false;
          break;
        }
        if (extracted.length > 0) {
          simpleLabels.push(resolveOptionLabel(extracted, colOptions));
        }
      }
      if (allSimple) {
        return (
          <Text
            style={{
              fontFamily: TYPOGRAPHY.fonts.primary,
              fontSize: 12.5,
              fontWeight: '600',
              color: '#0F172A',
            }}
          >
            {simpleLabels.length > 0 ? simpleLabels.join(', ') : '—'}
          </Text>
        );
      }

      // Genuine nested structured objects (e.g. equipment units with serialNumber, frequency, callSign)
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
  }

  // 4. Single Record/Object
  if (isRecord(unwrapped)) {
    const simpleText = extractHumanReadableOptionOrObject(unwrapped);
    if (simpleText !== null) {
      const display = simpleText.length > 0 ? resolveOptionLabel(simpleText, colOptions) : '—';
      return (
        <Text
          style={{
            fontFamily: TYPOGRAPHY.fonts.primary,
            fontSize: 12.5,
            fontWeight: '600',
            color: '#0F172A',
          }}
        >
          {display}
        </Text>
      );
    }

    const subEntries = normalizeRepeaterRowEntries(unwrapped);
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

  const cleanText = formatDisplayScalar(unwrapped, colOptions);
  return (
    <Text
      style={{
        fontFamily: TYPOGRAPHY.fonts.primary,
        fontSize: 12.5,
        fontWeight: '600',
        color: '#0F172A',
      }}
    >
      {cleanText.length > 0 ? cleanText : '—'}
    </Text>
  );
}

export function JsonTableSummaryRow({
  label,
  parsedArray,
  repeaterColumns,
}: JsonTableSummaryRowProps) {
  const populatedRows = parsedArray
    .map((row, idx) => ({
      row,
      idx,
      entries: resolveRepeaterSummaryEntries(row, repeaterColumns),
    }))
    .filter((item) => item.entries.length > 0);

  if (populatedRows.length === 0) {
    return null;
  }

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
            {populatedRows.length} {populatedRows.length === 1 ? 'ENTRY RECORDED' : 'ENTRIES RECORDED'}
          </Text>
        </View>
      </View>

      <View style={{ gap: 8 }}>
        {populatedRows.map(({ row, entries }, displayIdx) => (
          <View
            key={typeof row._id === 'string' && row._id.length > 0 ? row._id : `row-${displayIdx}`}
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
                  {displayIdx + 1}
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
                Item #{displayIdx + 1}
              </Text>
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, width: '100%' }}>
              {entries.map((entry) => {
                const k = entry.key;
                const v = entry.value;
                const isSerial = k.toLowerCase().includes('serial') || entry.type === 'serials';
                const isMakeOrModel = k.toLowerCase().includes('make') || k.toLowerCase().includes('model');
                const isDeviceType = k.toLowerCase().includes('device') || k.toLowerCase().includes('type');
                return (
                  <View
                    key={k}
                    style={{
                      flex: isSerial ? 2 : isMakeOrModel ? 1.4 : isDeviceType ? 1.5 : 1,
                      minWidth: isSerial ? 150 : 120,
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
                    {renderCellValue(v, k, entry.type, entry.options)}
                  </View>
                );
              })}
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}
