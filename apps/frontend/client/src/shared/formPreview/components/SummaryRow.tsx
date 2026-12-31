import React from 'react';
import { View, Text } from 'react-native';
import { TYPOGRAPHY } from '@edge/ui';
import {
  extractHumanReadableOptionOrObject,
  formatDisplayScalar,
  FormDisplayOption,
  isPlaceholderDisplayValue,
  isSpreadsheetFieldType,
  isSpreadsheetPayloadString,
  isStrictPreviewFileObject,
  resolveOptionLabel,
  unwrapJsonValue,
} from '@edge/api';
import { isRecord, extractSerialNumbers } from '../core/formPreviewHelpers';
import { isSuppressedValue } from '../core/formPreviewFieldCheckers';
import { JsonTableSummaryRow } from './JsonTableSummaryRow';
import { SpreadsheetSummaryTable } from './SpreadsheetSummaryTable';
import { SignatureSummaryRow } from './SignatureSummaryRow';
import { CheckboxSummaryRow } from './CheckboxSummaryRow';
import { DocumentSummaryRow } from './DocumentSummaryRow';
import { PreviewRepeaterColumnDef } from '../core/formPreviewTypes';

interface SummaryRowProps {
  label: string;
  value?: unknown;
  fieldType?: string;
  options?: FormDisplayOption[];
  repeaterColumns?: PreviewRepeaterColumnDef[];
  onPreviewFile?: (file: string, label: string) => void;
}

function renderChipList(label: string, items: string[]): React.ReactElement {
  return (
    <View
      style={{
        backgroundColor: '#F8FAFC',
        padding: 12,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: '#E2E8F0',
        marginBottom: 8,
      }}
    >
      <Text
        style={{
          fontFamily: TYPOGRAPHY.fonts.primary,
          fontSize: 10,
          fontWeight: '700',
          color: '#64748B',
          marginBottom: 6,
          textTransform: 'uppercase',
          letterSpacing: 0.5,
        }}
      >
        {label}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {items.map((item, i) => (
          <View
            key={`${item}-${i}`}
            style={{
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
                fontWeight: '600',
                color: '#1D4ED8',
              }}
            >
              {item}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function renderScalarRow(label: string, textValue: string): React.ReactElement {
  return (
    <View
      style={{
        backgroundColor: '#F8FAFC',
        padding: 12,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: '#E2E8F0',
        marginBottom: 8,
      }}
    >
      <Text
        style={{
          fontFamily: TYPOGRAPHY.fonts.primary,
          fontSize: 10,
          fontWeight: '700',
          color: '#64748B',
          marginBottom: 3,
          textTransform: 'uppercase',
          letterSpacing: 0.5,
        }}
      >
        {label}
      </Text>
      <Text
        style={{
          fontFamily: TYPOGRAPHY.fonts.primary,
          fontSize: 13,
          fontWeight: '600',
          color: '#0F172A',
        }}
      >
        {textValue}
      </Text>
    </View>
  );
}

export function SummaryRow({
  label,
  value,
  fieldType,
  options,
  repeaterColumns,
  onPreviewFile,
}: SummaryRowProps) {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === 'string') {
    const preTrimmed = value.trim();
    if (isPlaceholderDisplayValue(preTrimmed) || isSuppressedValue(preTrimmed)) {
      return null;
    }
  }

  const labelLower = label.toLowerCase();
  const normalizedFieldType = (fieldType ?? '').trim().toLowerCase();

  // Fast O(1) guard for bulk spreadsheet payloads (10,000+ rows) before generic JSON unwrapping
  if (
    isSpreadsheetPayloadString(value) ||
    isSpreadsheetFieldType(normalizedFieldType) ||
    (isRecord(value) && value['__format'] === 'spreadsheet')
  ) {
    return (
      <SpreadsheetSummaryTable
        label={label}
        rawValue={value}
        repeaterColumns={repeaterColumns}
      />
    );
  }

  const unwrapped = unwrapJsonValue(value, 3);

  if (unwrapped === null || unwrapped === undefined) {
    return null;
  }

  // 1. Handle structured JSON arrays & objects
  if (Array.isArray(unwrapped) || isRecord(unwrapped)) {
    // 1a. Strict file object check
    if (isStrictPreviewFileObject(unwrapped)) {
      const fileUri = unwrapped.uri || unwrapped.url || '';
      return (
        <DocumentSummaryRow
          label={label}
          trimmedVal={unwrapped.name}
          onPreviewFile={
            fileUri && onPreviewFile
              ? () => onPreviewFile(fileUri, unwrapped.name)
              : undefined
          }
        />
      );
    }

    // 1b. Serial number array/objects
    const isSerialOnlyArray =
      Array.isArray(unwrapped) &&
      unwrapped.length > 0 &&
      unwrapped.every(
        (r) =>
          isRecord(r) &&
          Object.keys(r).every(
            (k) => k === 'id' || k === '_id' || k.toLowerCase().includes('serial')
          )
      );

    if (labelLower.includes('serial') || normalizedFieldType === 'serials' || isSerialOnlyArray) {
      const serials = extractSerialNumbers(unwrapped);
      if (serials !== null && serials.length > 0) {
        return renderChipList(label, serials);
      }
    }

    // 1c. Array handling
    if (Array.isArray(unwrapped)) {
      if (unwrapped.length === 0) {
        return null;
      }

      // Array of primitives (strings, numbers, booleans) -> clean chips with option label resolution
      if (
        unwrapped.every(
          (item) =>
            typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
        )
      ) {
        const cleanChips = unwrapped
          .map((item) => formatDisplayScalar(item, options))
          .filter((s) => s.length > 0 && !isSuppressedValue(s));
        return cleanChips.length > 0 ? renderChipList(label, cleanChips) : null;
      }

      const validRows = unwrapped.filter(isRecord);
      if (validRows.length > 0) {
        // Check if EVERY record is a Form Builder option/element/lookup wrapper (e.g. [{ id, label, value }])
        const extractedLabels: string[] = [];
        let allUnwrappedCleanly = true;
        for (const row of validRows) {
          const simple = extractHumanReadableOptionOrObject(row);
          if (simple === null) {
            allUnwrappedCleanly = false;
            break;
          }
          if (simple.length > 0 && !isSuppressedValue(simple)) {
            const resolved = resolveOptionLabel(simple, options);
            if (resolved.length > 0) {
              extractedLabels.push(resolved);
            }
          }
        }

        if (allUnwrappedCleanly) {
          if (extractedLabels.length === 0) return null;
          return extractedLabels.length === 1
            ? renderScalarRow(label, extractedLabels[0])
            : renderChipList(label, extractedLabels);
        }

        return (
          <JsonTableSummaryRow
            label={label}
            parsedArray={validRows}
            repeaterColumns={repeaterColumns}
          />
        );
      }

      const fallbackText = formatDisplayScalar(unwrapped, options);
      return fallbackText.length > 0 ? renderScalarRow(label, fallbackText) : null;
    }

    // 1d. Single plain record handling
    if (isRecord(unwrapped)) {
      const simpleText = extractHumanReadableOptionOrObject(unwrapped);
      if (simpleText !== null) {
        if (simpleText.length === 0 || isSuppressedValue(simpleText)) {
          return null;
        }
        return renderScalarRow(label, resolveOptionLabel(simpleText, options));
      }

      return (
        <JsonTableSummaryRow
          label={label}
          parsedArray={[unwrapped]}
          repeaterColumns={repeaterColumns}
        />
      );
    }
  }

  // 2. Primitive / Scalar handling
  const trimmedVal =
    typeof unwrapped === 'string'
      ? unwrapped.trim()
      : typeof unwrapped === 'boolean'
        ? unwrapped
          ? 'true'
          : 'false'
        : typeof unwrapped === 'number' && Number.isFinite(unwrapped)
          ? String(unwrapped)
          : '';

  if (trimmedVal.length === 0 || isPlaceholderDisplayValue(trimmedVal) || isSuppressedValue(trimmedVal)) {
    return null;
  }

  const isSignature =
    labelLower.includes('signature') ||
    trimmedVal.startsWith('data:image') ||
    trimmedVal.startsWith('typed:cursive:') ||
    trimmedVal.startsWith('blob:');

  if (isSignature) {
    return <SignatureSummaryRow label={label} trimmedVal={trimmedVal} />;
  }

  const lowerVal = trimmedVal.toLowerCase();
  const isDeclarationOrBooleanField =
    normalizedFieldType === 'checkbox' ||
    normalizedFieldType === 'boolean' ||
    labelLower.includes('declare') ||
    labelLower.includes('certify') ||
    labelLower.includes('agreement') ||
    labelLower.includes('declaration');

  const isCheckbox =
    (isDeclarationOrBooleanField &&
      (lowerVal === 'true' ||
        lowerVal === 'false' ||
        lowerVal === 'agreed' ||
        lowerVal === 'yes' ||
        lowerVal === 'no')) ||
    lowerVal === 'agreed' ||
    lowerVal === 'true' ||
    lowerVal === 'false';

  if (isCheckbox) {
    return <CheckboxSummaryRow label={label} trimmedVal={trimmedVal} />;
  }

  const isDocumentFile =
    trimmedVal.startsWith('data:application/pdf') ||
    trimmedVal.startsWith('blob:') ||
    trimmedVal.toLowerCase().endsWith('.pdf') ||
    trimmedVal.toLowerCase().endsWith('.png') ||
    trimmedVal.toLowerCase().endsWith('.jpg') ||
    trimmedVal.toLowerCase().endsWith('.jpeg');

  if (isDocumentFile) {
    return <DocumentSummaryRow label={label} trimmedVal={trimmedVal} onPreviewFile={onPreviewFile} />;
  }

  const resolvedText = resolveOptionLabel(trimmedVal, options);
  if (resolvedText.length === 0 || isPlaceholderDisplayValue(resolvedText)) {
    return null;
  }

  return renderScalarRow(label, resolvedText);
}
