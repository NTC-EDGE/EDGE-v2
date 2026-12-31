/**
 * Zero-dependency compact Bulk Spreadsheet / Paste Grid codec, delimiter-aware
 * Excel/Google Sheets clipboard & CSV parser, deduplicator, and CSV exporter.
 * Designed to handle 10,000 - 50,000+ rows cleanly across Admin, Client, and Internal portals.
 */

export type SpreadsheetFeeCountTarget = 'none' | 'units' | 'channels';

export interface SpreadsheetColumnDef {
  key: string;
  label: string;
  type?: string;
  required?: boolean;
  placeholder?: string;
  options?: Array<{ label: string; value: string }>;
}

export interface SpreadsheetPayloadEnvelope {
  __format: 'spreadsheet';
  version: 1;
  columns: SpreadsheetColumnDef[];
  rows: string[][];
}

export interface ParsedDelimitedClipboardResult {
  rows: string[][];
  skippedHeader: boolean;
  detectedDelimiter: '\t' | ',' | ';' | 'newline';
}

export const SPREADSHEET_FIELD_TYPES = new Set([
  'spreadsheet',
  'bulk-table',
  'bulk_table',
  'excel',
]);

export function isSpreadsheetFieldType(fieldType?: string | null): boolean {
  if (typeof fieldType !== 'string') return false;
  return SPREADSHEET_FIELD_TYPES.has(fieldType.trim().toLowerCase());
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeColumnMatchToken(text: string): string {
  return text
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Fast O(1) prefix check before JSON.parse so huge non-spreadsheet strings are skipped immediately.
 */
export function isSpreadsheetPayloadString(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trimStart();
  if (!trimmed.startsWith('{')) return false;
  // Check within first 240 chars so we never scan a 2MB string unnecessarily
  const head = trimmed.slice(0, 240);
  return head.includes('"__format"') && head.includes('"spreadsheet"');
}

function normalizeColumnsArray(
  rawColumns: unknown,
  fallbackColumns?: readonly SpreadsheetColumnDef[]
): SpreadsheetColumnDef[] {
  const result: SpreadsheetColumnDef[] = [];
  if (Array.isArray(rawColumns)) {
    rawColumns.forEach((item, index) => {
      if (isPlainObject(item)) {
        const key =
          typeof item.key === 'string' && item.key.trim().length > 0
            ? item.key.trim()
            : typeof item.label === 'string' && item.label.trim().length > 0
              ? item.label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')
              : `col_${index + 1}`;
        const label =
          typeof item.label === 'string' && item.label.trim().length > 0
            ? item.label.trim()
            : key;
        const col: SpreadsheetColumnDef = { key, label };
        if (typeof item.type === 'string' && item.type.trim().length > 0) {
          col.type = item.type.trim();
        }
        if (typeof item.required === 'boolean') {
          col.required = item.required;
        }
        result.push(col);
      } else if (typeof item === 'string' && item.trim().length > 0) {
        const label = item.trim();
        result.push({
          key: label.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
          label,
        });
      }
    });
  }

  if (result.length > 0) {
    return result;
  }

  if (fallbackColumns && fallbackColumns.length > 0) {
    return fallbackColumns.map((c) => ({ ...c }));
  }

  return [{ key: 'value', label: 'Value' }];
}

function normalizeRowToWidth(row: readonly string[], width: number): string[] {
  const out = new Array<string>(width);
  for (let i = 0; i < width; i++) {
    const cell = row[i];
    out[i] = typeof cell === 'string' ? cell.trim() : '';
  }
  return out;
}

function isRowNonEmpty(row: readonly string[]): boolean {
  for (let i = 0; i < row.length; i++) {
    const cell = row[i];
    if (typeof cell === 'string' && cell.trim().length > 0) {
      return true;
    }
  }
  return false;
}

/**
 * Parses either:
 * 1. Compact `{"__format":"spreadsheet","version":1,"columns":[...],"rows":[[...]]}` envelope, OR
 * 2. Legacy Repeater JSON array `[{"frequency":"145.000",...}]` (backward compatibility if a Repeater is converted to Spreadsheet).
 */
export function parseSpreadsheetPayload(
  raw: unknown,
  fallbackColumns?: readonly SpreadsheetColumnDef[]
): SpreadsheetPayloadEnvelope | null {
  if (raw === null || raw === undefined) return null;

  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length === 0) return null;
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }

  if (isPlainObject(parsed) && parsed.__format === 'spreadsheet' && Array.isArray(parsed.rows)) {
    const columns = normalizeColumnsArray(parsed.columns, fallbackColumns);
    const width = columns.length;
    const rows: string[][] = [];
    for (let i = 0; i < parsed.rows.length; i++) {
      const entry = parsed.rows[i];
      if (!Array.isArray(entry)) continue;
      const normalized = new Array<string>(width);
      let hasVal = false;
      for (let c = 0; c < width; c++) {
        const cell = entry[c];
        const str =
          typeof cell === 'string'
            ? cell.trim()
            : typeof cell === 'number' || typeof cell === 'boolean'
              ? String(cell)
              : '';
        normalized[c] = str;
        if (str.length > 0) hasVal = true;
      }
      if (hasVal) {
        rows.push(normalized);
      }
    }
    return {
      __format: 'spreadsheet',
      version: 1,
      columns,
      rows,
    };
  }

  // Backward compatibility with legacy Repeater `Record<string, unknown>[]` arrays
  if (Array.isArray(parsed)) {
    const objectRows = parsed.filter(isPlainObject);
    if (objectRows.length === 0) {
      if (fallbackColumns && fallbackColumns.length > 0) {
        return {
          __format: 'spreadsheet',
          version: 1,
          columns: fallbackColumns.map((c) => ({ ...c })),
          rows: [],
        };
      }
      return null;
    }

    let columns: SpreadsheetColumnDef[];
    if (fallbackColumns && fallbackColumns.length > 0) {
      columns = fallbackColumns.map((c) => ({ ...c }));
    } else {
      const seenKeys = new Set<string>();
      columns = [];
      for (let i = 0; i < Math.min(objectRows.length, 25); i++) {
        const row = objectRows[i];
        if (!row) continue;
        for (const k of Object.keys(row)) {
          if (k === '_id' || k === 'id' || seenKeys.has(k)) continue;
          seenKeys.add(k);
          const cleanLabel = k
            .replace(/([a-z])([A-Z])/g, '$1 $2')
            .replace(/[_-]+/g, ' ')
            .replace(/\b\w/g, (ch) => ch.toUpperCase())
            .trim();
          columns.push({ key: k, label: cleanLabel || k });
        }
      }
      if (columns.length === 0) {
        columns = [{ key: 'value', label: 'Value' }];
      }
    }

    const rows: string[][] = [];
    for (let i = 0; i < objectRows.length; i++) {
      const obj = objectRows[i];
      if (!obj) continue;
      const cells = columns.map((col) => {
        const direct = obj[col.key];
        if (typeof direct === 'string') return direct.trim();
        if (typeof direct === 'number' || typeof direct === 'boolean') return String(direct);
        const byLabel = obj[col.label];
        if (typeof byLabel === 'string') return byLabel.trim();
        if (typeof byLabel === 'number' || typeof byLabel === 'boolean') return String(byLabel);
        return '';
      });
      if (isRowNonEmpty(cells)) {
        rows.push(cells);
      }
    }

    return {
      __format: 'spreadsheet',
      version: 1,
      columns,
      rows,
    };
  }

  return null;
}

/**
 * Serializes structured spreadsheet columns and rows into the compact 2D-array JSON envelope.
 * Filters out completely blank rows so payloads remain compact even at 10,000+ rows.
 */
export function serializeSpreadsheetPayload(
  columns: readonly SpreadsheetColumnDef[],
  rows: readonly (readonly string[])[]
): string {
  const cleanColumns: SpreadsheetColumnDef[] =
    columns.length > 0
      ? columns.map((c) => ({ key: c.key, label: c.label }))
      : [{ key: 'value', label: 'Value' }];

  const width = cleanColumns.length;
  const nonEmptyRows: string[][] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const normalized = normalizeRowToWidth(row, width);
    if (isRowNonEmpty(normalized)) {
      nonEmptyRows.push(normalized);
    }
  }

  if (nonEmptyRows.length === 0) {
    return '';
  }

  const envelope: SpreadsheetPayloadEnvelope = {
    __format: 'spreadsheet',
    version: 1,
    columns: cleanColumns,
    rows: nonEmptyRows,
  };

  return JSON.stringify(envelope);
}

/**
 * Fast RFC 4180 quote-aware parser for arbitrary delimiter (`\t`, `,`, `;`).
 */
export function parseDelimitedRecords(content: string, delimiter: '\t' | ',' | ';'): string[][] {
  const records: string[][] = [];
  if (!content || content.length === 0) return records;

  const clean = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const commitField = () => {
    currentRow.push(currentField.trim());
    currentField = '';
  };

  const commitRow = () => {
    if (isRowNonEmpty(currentRow)) {
      records.push(currentRow);
    }
    currentRow = [];
  };

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else if (ch !== undefined) {
        currentField += ch;
      }
    } else if (ch === '"' && currentField.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      commitField();
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') {
        i++;
      }
      commitField();
      commitRow();
    } else if (ch !== undefined) {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    commitField();
    commitRow();
  }

  return records;
}

function detectDelimiterFromSample(
  rawText: string,
  expectedColumnCount: number
): '\t' | ',' | ';' | 'newline' {
  const sample = rawText.slice(0, 4096);
  const firstLines = sample.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 10);
  if (firstLines.length === 0) return 'newline';

  let tabCount = 0;
  let commaCount = 0;
  let semiCount = 0;
  for (const line of firstLines) {
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '\t') tabCount++;
      else if (ch === ',') commaCount++;
      else if (ch === ';') semiCount++;
    }
  }

  if (tabCount > 0) return '\t';
  if (expectedColumnCount === 1 && commaCount === 0 && semiCount === 0) {
    return 'newline';
  }
  if (commaCount > 0 && commaCount >= semiCount) return ',';
  if (semiCount > 0) return ';';
  return 'newline';
}

function looksLikeHeaderRow(
  firstRow: readonly string[],
  expectedColumns: readonly SpreadsheetColumnDef[]
): boolean {
  if (firstRow.length === 0 || expectedColumns.length === 0) return false;

  const expectedTokens = new Set<string>();
  for (const col of expectedColumns) {
    const kTok = normalizeColumnMatchToken(col.key);
    const lTok = normalizeColumnMatchToken(col.label);
    if (kTok.length > 0) expectedTokens.add(kTok);
    if (lTok.length > 0) expectedTokens.add(lTok);
  }

  let matchedCount = 0;
  let nonEmptyCount = 0;
  for (const cell of firstRow) {
    const trimmed = cell.trim();
    if (trimmed.length === 0) continue;
    nonEmptyCount++;
    const token = normalizeColumnMatchToken(trimmed);
    if (token.length > 0 && expectedTokens.has(token)) {
      matchedCount++;
    }
  }

  if (nonEmptyCount === 0) return false;
  if (expectedColumns.length === 1) {
    return matchedCount === 1;
  }
  return matchedCount >= Math.min(2, nonEmptyCount) || matchedCount / nonEmptyCount >= 0.5;
}

/**
 * Parses pasted clipboard text (from Excel, Google Sheets, Notepad) or CSV/TSV file text
 * into normalized rows matching `expectedColumns`.
 * - Auto-detects tab (`\t`), comma (`,`), semicolon (`;`), or newline-separated single-column lists.
 * - For 1-column fields, splits comma/semicolon-separated values on the same line too (e.g., "145.000, 145.025").
 * - Auto-detects & skips header row if row 1 matches column labels/keys (and re-maps column order if headers match in a different order!).
 */
export function parseDelimitedClipboardText(
  rawText: string,
  expectedColumns: readonly SpreadsheetColumnDef[]
): ParsedDelimitedClipboardResult {
  const cols =
    expectedColumns.length > 0 ? expectedColumns : [{ key: 'value', label: 'Value' }];
  const width = cols.length;
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (trimmed.length === 0) {
    return { rows: [], skippedHeader: false, detectedDelimiter: 'newline' };
  }

  const detectedDelimiter = detectDelimiterFromSample(trimmed, width);
  let rawRows: string[][];

  if (detectedDelimiter === 'newline') {
    rawRows = trimmed
      .split(/\r?\n/)
      .map((line) => [line.trim()])
      .filter((r) => isRowNonEmpty(r));
  } else {
    rawRows = parseDelimitedRecords(trimmed, detectedDelimiter);
    // If single-column spreadsheet and user pasted a single row of comma/tab-separated frequencies, flatten to rows
    if (width === 1 && rawRows.length > 0 && rawRows.some((r) => r.length > 1)) {
      const flattened: string[][] = [];
      for (const r of rawRows) {
        for (const cell of r) {
          const c = cell.trim();
          if (c.length > 0) flattened.push([c]);
        }
      }
      rawRows = flattened;
    }
  }

  if (rawRows.length === 0) {
    return { rows: [], skippedHeader: false, detectedDelimiter };
  }

  let skippedHeader = false;
  let colIndexMap: number[] | null = null;
  const firstRow = rawRows[0];

  if (firstRow && looksLikeHeaderRow(firstRow, cols)) {
    skippedHeader = true;
    // Build header-name mapping so even reordered Excel columns map to the right form columns!
    const headerTokens = firstRow.map((h) => normalizeColumnMatchToken(h));
    const mapped = cols.map((col, idx) => {
      const kTok = normalizeColumnMatchToken(col.key);
      const lTok = normalizeColumnMatchToken(col.label);
      const foundIdx = headerTokens.findIndex(
        (ht) => ht.length > 0 && (ht === lTok || ht === kTok)
      );
      return foundIdx !== -1 ? foundIdx : idx;
    });
    colIndexMap = mapped;
    rawRows = rawRows.slice(1);
  }

  const normalizedRows: string[][] = [];
  for (let i = 0; i < rawRows.length; i++) {
    const src = rawRows[i];
    if (!src) continue;
    const rowOut = new Array<string>(width);
    let hasVal = false;
    for (let c = 0; c < width; c++) {
      const srcIdx = colIndexMap ? (colIndexMap[c] ?? c) : c;
      const cell = src[srcIdx];
      const val = typeof cell === 'string' ? cell.trim() : '';
      rowOut[c] = val;
      if (val.length > 0) hasVal = true;
    }
    if (hasVal) {
      normalizedRows.push(rowOut);
    }
  }

  return {
    rows: normalizedRows,
    skippedHeader,
    detectedDelimiter,
  };
}

export function removeSpreadsheetRowsByIndices(
  rows: readonly (readonly string[])[],
  indicesToRemove: ReadonlySet<number>
): { rows: string[][]; removedCount: number } {
  if (indicesToRemove.size === 0) {
    return { rows: rows.map((r) => [...r]), removedCount: 0 };
  }

  const remaining: string[][] = [];
  let removedCount = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    if (indicesToRemove.has(i)) {
      removedCount++;
    } else {
      remaining.push([...row]);
    }
  }

  return { rows: remaining, removedCount };
}

export function deduplicateSpreadsheetRows(
  rows: readonly (readonly string[])[]
): { rows: string[][]; removedCount: number } {
  const seen = new Set<string>();
  const unique: string[][] = [];
  let removedCount = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const key = row.map((c) => c.trim().toLowerCase()).join('\u001f');
    if (seen.has(key)) {
      removedCount++;
    } else {
      seen.add(key);
      unique.push([...row]);
    }
  }

  return { rows: unique, removedCount };
}

function escapeSpreadsheetCsvCell(value: string): string {
  if (
    value.includes('"') ||
    value.includes(',') ||
    value.includes('\n') ||
    value.includes('\r')
  ) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Exports spreadsheet columns and rows to UTF-8 BOM RFC 4180 CSV for instant Microsoft Excel opening.
 */
export function exportSpreadsheetToCsv(
  columns: readonly SpreadsheetColumnDef[],
  rows: readonly (readonly string[])[]
): string {
  const lines: string[] = [];
  lines.push(columns.map((c) => escapeSpreadsheetCsvCell(c.label || c.key)).join(','));
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const cells: string[] = [];
    for (let c = 0; c < columns.length; c++) {
      cells.push(escapeSpreadsheetCsvCell(row[c] ?? ''));
    }
    lines.push(cells.join(','));
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

/**
 * Produces a concise human-readable O(1) summary string for scalar displays & PDFs
 * (e.g., "10,000 rows (145.000, 145.025, 145.050 +9,997 more)").
 */
export function summarizeSpreadsheetEnvelope(
  envelope: SpreadsheetPayloadEnvelope,
  previewLimit = 3
): string {
  const total = envelope.rows.length;
  if (total === 0) return '0 rows';

  const samples: string[] = [];
  const limit = Math.min(total, previewLimit);
  for (let i = 0; i < limit; i++) {
    const row = envelope.rows[i];
    if (!row) continue;
    const firstNonEmpty = row.find((cell) => cell.trim().length > 0) ?? '';
    if (firstNonEmpty.length > 0) {
      samples.push(firstNonEmpty);
    }
  }

  const rowLabel = total === 1 ? '1 row' : `${total.toLocaleString()} rows`;
  if (samples.length === 0) {
    return rowLabel;
  }
  const remaining = total - samples.length;
  if (remaining > 0) {
    return `${rowLabel} (${samples.join(', ')} +${remaining.toLocaleString()} more)`;
  }
  return `${rowLabel} (${samples.join(', ')})`;
}

export function summarizeSpreadsheetPayloadString(raw: unknown, previewLimit = 3): string {
  const parsed = parseSpreadsheetPayload(raw);
  if (parsed === null) return '';
  return summarizeSpreadsheetEnvelope(parsed, previewLimit);
}
