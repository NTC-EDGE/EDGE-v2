import {
  isSpreadsheetPayloadString,
  parseSpreadsheetPayload,
  summarizeSpreadsheetEnvelope,
} from './spreadsheetPayload';

export interface FormDisplayOption {
  id?: string;
  label: string;
  value: string;
}

export interface PreviewFileObject {
  name: string;
  uri?: string;
  url?: string;
  storedFileId?: string;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const FILE_EXTENSION_REGEX =
  /\.(pdf|png|jpe?g|webp|gif|bmp|svg|docx?|xlsx?|csv|txt|zip|rar|7z|tiff?)$/i;

const INTERNAL_METADATA_KEYS = new Set<string>([
  'id',
  '_id',
  'key',
  'uid',
  'rowid',
  'fieldid',
  'optionid',
  'storedfileid',
  'contenttype',
  'mimetype',
  'filesize',
  'filesizebytes',
  'servicevariantid',
  'elementid',
  'orderindex',
  'displayorder',
  'isrequired',
  'validationrules',
  'visibilitycondition',
  'accesspolicy',
  'fieldtype',
  'options',
  'placeholder',
  'defaultvalue',
  'standardvalue',
  'sectionkey',
  'sectionid',
  'columnkey',
  'isdeleted',
]);

const OPTION_WRAPPER_ALLOWED_KEYS = new Set<string>([
  'label',
  'text',
  'title',
  'name',
  'value',
  'code',
  'description',
  'elementcode',
  'elementname',
  'displayname',
  'displaylabel',
  'selected',
  'checked',
  'disabled',
  'fee',
  'amount',
  'price',
  'sortorder',
  'order',
]);

const ELEMENT_ROW_KEYS = [
  'element',
  'elements',
  'elementname',
  'elementcode',
  'examelement',
  'examelements',
  'stationclass',
  'classofstation',
  'station_class',
  'class_of_station',
  'selectedelement',
  'selectedelements',
];

const EXAMINEE_TYPES = new Set<string>([
  'new',
  'renewal',
  'modification',
  'upgrading',
  'additional',
  'regular',
]);

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function readStringProp(obj: Record<string, unknown>, key: string): string | null {
  const val = obj[key];
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return String(val);
  }
  return null;
}

function readCaseInsensitiveStringProp(
  obj: Record<string, unknown>,
  candidates: readonly string[]
): string | null {
  const entries = Object.entries(obj);
  for (const candidate of candidates) {
    const lowerCandidate = candidate.toLowerCase();
    for (const [k, v] of entries) {
      if (k.toLowerCase() === lowerCandidate) {
        if (typeof v === 'string' && v.trim().length > 0) {
          return v.trim();
        }
        if (typeof v === 'number' && Number.isFinite(v)) {
          return String(v);
        }
      }
    }
  }
  return null;
}

export function isUuidString(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

export function isPlaceholderDisplayValue(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length === 0) return true;
  const upper = trimmed.toUpperCase();
  return (
    upper === 'N/A' ||
    upper === 'NA' ||
    upper === 'NONE' ||
    upper === 'NULL' ||
    upper === 'UNDEFINED' ||
    trimmed === '-' ||
    trimmed === '--' ||
    trimmed === '[]' ||
    trimmed === '{}' ||
    trimmed === '[{}]' ||
    trimmed === '[object Object]'
  );
}

export function isInternalFormMetadataKey(key: string): boolean {
  const trimmed = key.trim();
  if (trimmed.length === 0 || trimmed.startsWith('__') || trimmed.startsWith('_')) {
    return true;
  }
  return INTERNAL_METADATA_KEYS.has(trimmed.toLowerCase());
}

/**
 * Safely parses JSON strings, including double-encoded JSON strings (e.g. "\"[...]\"").
 * Bounded by maxDepth so malformed or cyclical inputs never loop.
 */
export function unwrapJsonValue(raw: unknown, maxDepth: number = 3): unknown {
  let current: unknown = raw;
  for (let depth = 0; depth < maxDepth; depth++) {
    if (typeof current !== 'string') {
      return current;
    }
    const trimmed = current.trim();
    if (trimmed.length < 2) {
      return current;
    }
    const looksLikeJsonContainer =
      (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
      (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
      (trimmed.startsWith('"') && trimmed.endsWith('"'));
    if (!looksLikeJsonContainer) {
      return current;
    }
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed === current) {
        return current;
      }
      current = parsed;
    } catch {
      return current;
    }
  }
  return current;
}

/**
 * Strictly determines whether an object represents a file attachment rather than
 * a lookup/location/element object that merely happens to have a `name` property.
 */
export function isStrictPreviewFileObject(value: unknown): value is PreviewFileObject {
  if (!isPlainRecord(value)) return false;

  const rawName = readStringProp(value, 'name') ?? readStringProp(value, 'fileName');
  if (rawName === null) return false;

  const hasFileMarker =
    typeof value['uri'] === 'string' ||
    typeof value['url'] === 'string' ||
    typeof value['storedFileId'] === 'string' ||
    typeof value['mimeType'] === 'string' ||
    typeof value['contentType'] === 'string' ||
    typeof value['fileSize'] === 'number' ||
    typeof value['fileSizeBytes'] === 'number' ||
    typeof value['size'] === 'number' ||
    typeof value['base64'] === 'string' ||
    FILE_EXTENSION_REGEX.test(rawName);

  return hasFileMarker;
}

/**
 * Safely extracts `{ __sectionInstances: [...] }` envelopes without coercing
 * nested objects into `"[object Object]"`.
 */
export function parseSectionInstancesSafe(raw: unknown): string[] | null {
  const unwrapped = unwrapJsonValue(raw);
  if (!isPlainRecord(unwrapped)) return null;
  const instances = unwrapped['__sectionInstances'];
  if (!Array.isArray(instances)) return null;

  return instances.map((item) => {
    if (item === null || item === undefined) return '';
    if (typeof item === 'string') return item.trim();
    if (typeof item === 'number' || typeof item === 'boolean') return String(item);
    try {
      return JSON.stringify(item);
    } catch {
      return '';
    }
  });
}

/**
 * Extracts a single human-readable value from a Form Builder option, lookup, element,
 * or single-value wrapper object. Returns `null` for genuine multi-column repeater rows
 * so repeater cards can render all of their fields normally.
 */
export function extractHumanReadableOptionOrObject(
  obj: Record<string, unknown>
): string | null {
  // 1. Handle __sectionInstances wrapper directly
  if (Array.isArray(obj['__sectionInstances'])) {
    const formatted = obj['__sectionInstances']
      .map((item) => formatDisplayScalar(item))
      .filter((s) => s.length > 0);
    return formatted.length > 0 ? formatted.join(', ') : '';
  }

  // 2. Real file object -> return filename
  if (isStrictPreviewFileObject(obj)) {
    return readStringProp(obj, 'name') ?? readStringProp(obj, 'fileName') ?? '';
  }

  // 3. Collect non-metadata entries
  const meaningfulEntries = Object.entries(obj).filter(
    ([k, v]) => !isInternalFormMetadataKey(k) && v !== null && v !== undefined && !isPlaceholderDisplayValue(v)
  );

  if (meaningfulEntries.length === 0) {
    return '';
  }

  // If ALL non-metadata keys are standard option/element/lookup keys, unwrap to human-readable text
  const allKeysAreWrapperKeys = meaningfulEntries.every(([k]) =>
    OPTION_WRAPPER_ALLOWED_KEYS.has(k.toLowerCase())
  );

  if (allKeysAreWrapperKeys) {
    const label =
      readCaseInsensitiveStringProp(obj, ['label', 'displayLabel', 'displayName', 'text', 'title']) ??
      null;
    const elemCode = readCaseInsensitiveStringProp(obj, ['elementCode', 'code']);
    const elemName = readCaseInsensitiveStringProp(obj, ['elementName', 'description', 'name']);
    const rawValue = readCaseInsensitiveStringProp(obj, ['value']);

    if (elemCode !== null && elemName !== null) {
      if (elemName.toLowerCase().includes(elemCode.toLowerCase())) {
        return elemName;
      }
      return `${elemCode} — ${elemName}`;
    }

    if (label !== null && !isUuidString(label)) {
      return label;
    }

    if (elemName !== null && !isUuidString(elemName)) {
      return elemName;
    }

    if (elemCode !== null && !isUuidString(elemCode)) {
      return elemCode;
    }

    if (rawValue !== null && !isUuidString(rawValue)) {
      return rawValue;
    }

    return '';
  }

  // 4. Single meaningful key with known value/serial/element/option key -> unwrap cleanly
  if (meaningfulEntries.length === 1) {
    const [onlyKey, onlyVal] = meaningfulEntries[0];
    const normalizedOnlyKey = onlyKey.toLowerCase().replace(/[^a-z0-9]/g, '');
    const isKnownSingleValueKey =
      normalizedOnlyKey === 'serialnumber' ||
      normalizedOnlyKey === 'serial' ||
      normalizedOnlyKey === 'serialno' ||
      normalizedOnlyKey === 'sn' ||
      normalizedOnlyKey === 'element' ||
      normalizedOnlyKey === 'elements' ||
      normalizedOnlyKey === 'stationclass' ||
      normalizedOnlyKey === 'classofstation' ||
      normalizedOnlyKey === 'answer' ||
      normalizedOnlyKey === 'response' ||
      normalizedOnlyKey === 'selectedvalue' ||
      normalizedOnlyKey === 'selectedoption' ||
      normalizedOnlyKey === 'option';
    if (isKnownSingleValueKey) {
      if (typeof onlyVal === 'string') {
        const trimmed = onlyVal.trim();
        return isUuidString(trimmed) ? '' : trimmed;
      }
      if (typeof onlyVal === 'number' || typeof onlyVal === 'boolean') {
        return String(onlyVal);
      }
    }
  }

  // Genuine multi-field structured object (e.g. repeater row) -> let table/card renderer handle it
  return null;
}

/**
 * Parses Form Builder option definitions from either `field.options` or `validationRules` JSON.
 */
export function parseFormDisplayOptions(
  rawOptions?: unknown,
  validationRules?: string | null
): FormDisplayOption[] {
  const result: FormDisplayOption[] = [];
  const seenValues = new Set<string>();

  const ingest = (candidate: unknown) => {
    if (!Array.isArray(candidate)) return;
    for (const item of candidate) {
      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (trimmed.length > 0 && !seenValues.has(trimmed.toLowerCase())) {
          seenValues.add(trimmed.toLowerCase());
          result.push({ label: trimmed, value: trimmed });
        }
        continue;
      }
      if (!isPlainRecord(item)) continue;
      const label =
        readCaseInsensitiveStringProp(item, ['label', 'displayLabel', 'name', 'title', 'text', 'description']) ??
        readCaseInsensitiveStringProp(item, ['value', 'code']);
      const value =
        readCaseInsensitiveStringProp(item, ['value', 'id', 'code']) ?? label;
      const id = readCaseInsensitiveStringProp(item, ['id']) ?? undefined;

      if (label !== null && value !== null) {
        const dedupKey = `${value.toLowerCase()}|${label.toLowerCase()}`;
        if (!seenValues.has(dedupKey)) {
          seenValues.add(dedupKey);
          result.push({ id, label, value });
        }
      }
    }
  };

  ingest(rawOptions);

  if (typeof validationRules === 'string' && validationRules.trim().startsWith('{')) {
    const parsedRules = unwrapJsonValue(validationRules, 1);
    if (isPlainRecord(parsedRules)) {
      ingest(parsedRules['options']);
      ingest(parsedRules['choices']);
    }
  }

  return result;
}

/**
 * Resolves a stored option value (or comma-separated / JSON-array list of values)
 * to its human-readable option label(s).
 */
export function resolveOptionLabel(
  rawValue: string,
  options?: readonly FormDisplayOption[]
): string {
  const trimmed = rawValue.trim();
  if (trimmed.length === 0 || !options || options.length === 0) {
    return trimmed;
  }

  const findLabel = (token: string): string | null => {
    const lower = token.trim().toLowerCase();
    if (lower.length === 0) return null;
    const match = options.find(
      (opt) =>
        opt.value.trim().toLowerCase() === lower ||
        (opt.id !== undefined && opt.id.trim().toLowerCase() === lower) ||
        opt.label.trim().toLowerCase() === lower
    );
    return match !== undefined ? match.label : null;
  };

  const direct = findLabel(trimmed);
  if (direct !== null) {
    return direct;
  }

  // Multi-select JSON array string
  const unwrapped = unwrapJsonValue(trimmed, 2);
  if (Array.isArray(unwrapped)) {
    const resolvedItems = unwrapped
      .map((item) => {
        const str = formatDisplayScalar(item);
        return str.length > 0 ? (findLabel(str) ?? str) : '';
      })
      .filter((s) => s.length > 0);
    if (resolvedItems.length > 0) {
      return resolvedItems.join(', ');
    }
  }

  // Comma-separated multi-select values
  if (trimmed.includes(',')) {
    const parts = trimmed
      .split(',')
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    if (parts.length > 1) {
      let matchedAny = false;
      const mapped = parts.map((p) => {
        const hit = findLabel(p);
        if (hit !== null) {
          matchedAny = true;
          return hit;
        }
        return p;
      });
      if (matchedAny) {
        return mapped.join(', ');
      }
    }
  }

  return trimmed;
}

/**
 * Formats any unknown submitted value into clean human-readable text.
 * Never returns `"[object Object]"` or raw JSON syntax.
 */
export function formatDisplayScalar(
  value: unknown,
  options?: readonly FormDisplayOption[]
): string {
  if (value === null || value === undefined) return '';

  // Fast O(1) guard for bulk spreadsheet envelopes (prevents O(n^2) iteration on 10,000+ rows)
  if (typeof value === 'string' && isSpreadsheetPayloadString(value)) {
    const envelope = parseSpreadsheetPayload(value);
    return envelope !== null ? summarizeSpreadsheetEnvelope(envelope) : '';
  }

  const unwrapped = unwrapJsonValue(value, 3);

  if (unwrapped === null || unwrapped === undefined) return '';

  if (typeof unwrapped === 'boolean') {
    return unwrapped ? 'Yes' : 'No';
  }

  if (typeof unwrapped === 'number') {
    return Number.isFinite(unwrapped) ? String(unwrapped) : '';
  }

  if (typeof unwrapped === 'string') {
    const trimmed = unwrapped.trim();
    if (isPlaceholderDisplayValue(trimmed)) return '';
    return resolveOptionLabel(trimmed, options);
  }

  if (Array.isArray(unwrapped)) {
    const parts: string[] = [];
    const seen = new Set<string>();
    const maxItemsToFormat = unwrapped.length > 50 ? 5 : unwrapped.length;
    for (let i = 0; i < maxItemsToFormat; i++) {
      const formatted = formatDisplayScalar(unwrapped[i], options);
      if (formatted.length > 0 && !seen.has(formatted)) {
        seen.add(formatted);
        parts.push(formatted);
      }
    }
    if (unwrapped.length > 50) {
      const remaining = unwrapped.length - parts.length;
      return parts.length > 0
        ? `${unwrapped.length.toLocaleString()} entries (${parts.join(', ')}${remaining > 0 ? ` +${remaining.toLocaleString()} more` : ''})`
        : `${unwrapped.length.toLocaleString()} entries`;
    }
    return parts.join(', ');
  }

  if (isPlainRecord(unwrapped)) {
    if (unwrapped.__format === 'spreadsheet' && Array.isArray(unwrapped.rows)) {
      const envelope = parseSpreadsheetPayload(unwrapped);
      return envelope !== null ? summarizeSpreadsheetEnvelope(envelope) : '';
    }

    const optionText = extractHumanReadableOptionOrObject(unwrapped);
    if (optionText !== null) {
      return optionText.length > 0 ? resolveOptionLabel(optionText, options) : '';
    }

    // Multi-field record fallback -> compact human-readable "Key: Value" pairs (never raw JSON)
    const pairs: string[] = [];
    for (const [k, v] of Object.entries(unwrapped)) {
      if (isInternalFormMetadataKey(k)) continue;
      const formattedVal = formatDisplayScalar(v);
      if (formattedVal.length > 0) {
        const cleanKey = k
          .replace(/([a-z])([A-Z])/g, '$1 $2')
          .replace(/[_-]+/g, ' ')
          .replace(/\b\w/g, (ch) => ch.toUpperCase())
          .trim();
        pairs.push(`${cleanKey}: ${formattedVal}`);
      }
    }
    return pairs.join(' • ');
  }

  return '';
}

function isStrictVariantLabel(val: string, variantName?: string | null): boolean {
  const lower = val.toLowerCase();
  const hasElementKeyword =
    lower.includes('element') || lower.includes('class') || lower.includes('code');
  if (hasElementKeyword) return false;
  return (
    lower === 'amateur' ||
    lower === 'amateur (firsttaker)' ||
    lower === 'amateur (first-time)' ||
    lower === 'amateur (first time)' ||
    lower === 'amateur (retaker)' ||
    lower === 'amateur (re-taker)' ||
    lower === 'firsttaker' ||
    lower === 'retaker' ||
    lower === 'commercial radiotelegraphy' ||
    lower === 'commercial radiotelephony' ||
    lower === 'radiotelegraphy' ||
    lower === 'radiotelephony' ||
    (typeof variantName === 'string' &&
      variantName.trim().length > 0 &&
      lower === variantName.trim().toLowerCase())
  );
}

function extractElementTextFromRecord(obj: Record<string, unknown>): string | null {
  // 1. Check standard option / element wrapper shapes first
  const unwrapped = extractHumanReadableOptionOrObject(obj);
  if (unwrapped !== null) {
    return unwrapped.length > 0 && !isUuidString(unwrapped) ? unwrapped : null;
  }

  // 2. If this is a multi-column repeater row (e.g. Station Class & Equipment table),
  //    extract ONLY the stationClass / element column value, never the full row!
  const targeted = readCaseInsensitiveStringProp(obj, ELEMENT_ROW_KEYS);
  if (targeted !== null && !isPlaceholderDisplayValue(targeted) && !isUuidString(targeted)) {
    return targeted;
  }

  return null;
}

/**
 * Extracts a clean human-readable Elements / Station Class string from raw DTO or
 * Form Builder values. Safely unwraps JSON arrays, option/element objects,
 * `__sectionInstances`, and repeater rows while rejecting raw GUIDs, raw JSON,
 * examinee types, and strict variant names.
 */
export function formatElementsDisplayValue(
  raw: unknown,
  opts?: { variantName?: string | null }
): string | null {
  if (raw === null || raw === undefined) return null;

  const unwrapped = unwrapJsonValue(raw, 3);
  if (unwrapped === null || unwrapped === undefined) return null;

  const collected: string[] = [];
  const pushClean = (candidate: string | null) => {
    if (candidate === null) return;
    const trimmed = candidate.trim();
    if (
      trimmed.length === 0 ||
      isPlaceholderDisplayValue(trimmed) ||
      isUuidString(trimmed) ||
      EXAMINEE_TYPES.has(trimmed.toLowerCase()) ||
      isStrictVariantLabel(trimmed, opts?.variantName)
    ) {
      return;
    }
    // Guard against unparsed JSON leaking through
    if (
      (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
      (trimmed.startsWith('[') && trimmed.endsWith(']'))
    ) {
      return;
    }
    if (!collected.some((existing) => existing.toLowerCase() === trimmed.toLowerCase())) {
      collected.push(trimmed);
    }
  };

  if (typeof unwrapped === 'string') {
    // Handle comma-separated GUIDs or mixed values safely
    if (unwrapped.includes(',')) {
      const tokens = unwrapped.split(',').map((t) => t.trim()).filter((t) => t.length > 0);
      if (tokens.length > 1 && tokens.some((t) => isUuidString(t))) {
        for (const token of tokens) {
          pushClean(token);
        }
        return collected.length > 0 ? collected.join(', ') : null;
      }
    }
    pushClean(unwrapped);
    return collected.length > 0 ? collected.join(', ') : null;
  }

  if (Array.isArray(unwrapped)) {
    for (const item of unwrapped) {
      if (typeof item === 'string') {
        const nested = formatElementsDisplayValue(item, opts);
        if (nested !== null) pushClean(nested);
      } else if (isPlainRecord(item)) {
        pushClean(extractElementTextFromRecord(item));
      } else if (typeof item === 'number' && Number.isFinite(item)) {
        pushClean(String(item));
      }
    }
    return collected.length > 0 ? collected.join(', ') : null;
  }

  if (isPlainRecord(unwrapped)) {
    if (Array.isArray(unwrapped['__sectionInstances'])) {
      return formatElementsDisplayValue(unwrapped['__sectionInstances'], opts);
    }
    pushClean(extractElementTextFromRecord(unwrapped));
    return collected.length > 0 ? collected.join(', ') : null;
  }

  return null;
}
