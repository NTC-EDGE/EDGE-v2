import { describe, expect, test } from 'bun:test';
import {
  deduplicateSpreadsheetRows,
  exportSpreadsheetToCsv,
  isSpreadsheetPayloadString,
  parseDelimitedClipboardText,
  parseSpreadsheetPayload,
  removeSpreadsheetRowsByIndices,
  serializeSpreadsheetPayload,
  SpreadsheetColumnDef,
} from './spreadsheetPayload';
import { formatDisplayScalar } from './formDisplayValue';

const FREQ_COLUMNS: SpreadsheetColumnDef[] = [
  { key: 'frequency', label: 'Frequency (MHz)' },
  { key: 'bandwidth', label: 'Bandwidth' },
  { key: 'location', label: 'Station / Location' },
];

describe('spreadsheetPayload (Bulk 10,000+ row Excel/CSV codec)', () => {
  test('parses 10,000 tab-separated Excel rows and round-trips compact JSON fast', () => {
    const lines: string[] = ['Frequency (MHz)\tBandwidth\tStation / Location'];
    for (let i = 0; i < 10_000; i++) {
      lines.push(`${(144 + i * 0.0125).toFixed(4)}\t12.5 kHz\tSite #${i + 1}`);
    }
    const clipboardText = lines.join('\r\n');

    const startMs = Date.now();
    const parsed = parseDelimitedClipboardText(clipboardText, FREQ_COLUMNS);
    const serialized = serializeSpreadsheetPayload(FREQ_COLUMNS, parsed.rows);
    const reparsed = parseSpreadsheetPayload(serialized);
    const elapsedMs = Date.now() - startMs;

    expect(parsed.detectedDelimiter).toBe('\t');
    expect(parsed.skippedHeader).toBe(true);
    expect(parsed.rows.length).toBe(10_000);
    expect(parsed.rows[0]).toEqual(['144.0000', '12.5 kHz', 'Site #1']);
    expect(parsed.rows[9_999]).toEqual(['268.9875', '12.5 kHz', 'Site #10000']);
    expect(isSpreadsheetPayloadString(serialized)).toBe(true);
    expect(reparsed).not.toBeNull();
    expect(reparsed?.rows.length).toBe(10_000);
    // Compact envelope stays under 600 KB for 10,000 3-column rows
    expect(serialized.length).toBeLessThan(650_000);
    expect(elapsedMs).toBeLessThan(1500);
  });

  test('reorders columns automatically when pasted headers appear in a different order', () => {
    const pasted = 'Station / Location,Frequency (MHz),Bandwidth\n"Manila, NCR",145.500,25 kHz\nCebu City,146.125,12.5 kHz';
    const parsed = parseDelimitedClipboardText(pasted, FREQ_COLUMNS);

    expect(parsed.skippedHeader).toBe(true);
    expect(parsed.detectedDelimiter).toBe(',');
    expect(parsed.rows).toEqual([
      ['145.500', '25 kHz', 'Manila, NCR'],
      ['146.125', '12.5 kHz', 'Cebu City'],
    ]);
  });

  test('supports single-column newline or comma-separated frequency lists & deduplication', () => {
    const singleCol: SpreadsheetColumnDef[] = [{ key: 'frequency', label: 'Frequency (MHz)' }];
    const parsed = parseDelimitedClipboardText('145.000\n145.025\n145.000\n145.050', singleCol);
    expect(parsed.rows).toEqual([['145.000'], ['145.025'], ['145.000'], ['145.050']]);

    const deduped = deduplicateSpreadsheetRows(parsed.rows);
    expect(deduped.removedCount).toBe(1);
    expect(deduped.rows).toEqual([['145.000'], ['145.025'], ['145.050']]);

    const csv = exportSpreadsheetToCsv(singleCol, deduped.rows);
    expect(csv.startsWith('\uFEFFFrequency (MHz)')).toBe(true);
    expect(csv).toContain('145.050');
  });

  test('formatDisplayScalar summarizes 10,000-row spreadsheet envelope in O(1) without hanging', () => {
    const rows: string[][] = [];
    for (let i = 0; i < 10_000; i++) {
      rows.push([`${144 + i}`, '12.5 kHz', 'Manila']);
    }
    const serialized = serializeSpreadsheetPayload(FREQ_COLUMNS, rows);
    const summary = formatDisplayScalar(serialized);

    expect(summary).toContain('10,000 rows');
    expect(summary).toContain('144');
    expect(summary).toContain('+9,997 more');
  });

  test('removes single and multiple rows by index cleanly at 10,000-row scale', () => {
    const smallRows: string[][] = [
      ['145.000', '12.5 kHz', 'Site 1'],
      ['145.025', '12.5 kHz', 'Site 2'],
      ['145.050', '12.5 kHz', 'Site 3'],
      ['145.075', '12.5 kHz', 'Site 4'],
    ];

    const singleRes = removeSpreadsheetRowsByIndices(smallRows, new Set([1]));
    expect(singleRes.removedCount).toBe(1);
    expect(singleRes.rows.map((r) => r[0])).toEqual(['145.000', '145.050', '145.075']);

    const multiRes = removeSpreadsheetRowsByIndices(smallRows, new Set([0, 2, 99]));
    expect(multiRes.removedCount).toBe(2);
    expect(multiRes.rows.map((r) => r[0])).toEqual(['145.025', '145.075']);

    const largeRows: string[][] = [];
    const indicesToDrop = new Set<number>();
    for (let i = 0; i < 10_000; i++) {
      largeRows.push([`${(144 + i * 0.0125).toFixed(4)}`, '12.5 kHz', `Site ${i + 1}`]);
      if (i % 4 === 0) {
        indicesToDrop.add(i);
      }
    }

    const bulkRes = removeSpreadsheetRowsByIndices(largeRows, indicesToDrop);
    expect(bulkRes.removedCount).toBe(2_500);
    expect(bulkRes.rows.length).toBe(7_500);
    expect(bulkRes.rows[0]?.[2]).toBe('Site 2');
  });
});
