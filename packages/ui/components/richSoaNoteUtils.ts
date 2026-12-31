export interface SoaRichTextRun {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  colorHex: string | null;
}

interface FormatState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  colorHex: string | null;
}

const TAG_REGEX = /<(\/?)(b|strong|i|em|u|span|br)\b([^>]*)>/gi;
const HEX_COLOR_REGEX = /color\s*:\s*(#[0-9a-fA-F]{6})\b/i;
const SHORT_HEX_REGEX = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/;
const FULL_HEX_REGEX = /^#([0-9a-fA-F]{6})$/;
const RGB_COLOR_REGEX = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+)?\s*\)$/i;

function toHexByte(channel: number): string {
  const clamped = Math.max(0, Math.min(255, Math.round(channel)));
  return clamped.toString(16).padStart(2, '0').toUpperCase();
}

function decodeBasicEntities(value: string): string {
  if (!value.includes('&')) return value;
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function appendRun(runs: SoaRichTextRun[], text: string, state: FormatState): void {
  if (text.length === 0) return;
  const prev = runs[runs.length - 1];
  if (
    prev !== undefined &&
    prev.bold === state.bold &&
    prev.italic === state.italic &&
    prev.underline === state.underline &&
    prev.colorHex === state.colorHex
  ) {
    prev.text += text;
    return;
  }
  runs.push({
    text,
    bold: state.bold,
    italic: state.italic,
    underline: state.underline,
    colorHex: state.colorHex,
  });
}

/**
 * Normalizes a CSS color string (#RRGGBB, #RGB, or rgb(r, g, b)) to uppercase #RRGGBB.
 */
export function normalizeCssColorToHex(rawColor?: string | null): string | null {
  if (typeof rawColor !== 'string') return null;
  const trimmed = rawColor.trim();
  if (trimmed.length === 0) return null;

  const fullMatch = FULL_HEX_REGEX.exec(trimmed);
  if (fullMatch !== null && typeof fullMatch[1] === 'string') {
    return `#${fullMatch[1].toUpperCase()}`;
  }

  const shortMatch = SHORT_HEX_REGEX.exec(trimmed);
  if (
    shortMatch !== null &&
    typeof shortMatch[1] === 'string' &&
    typeof shortMatch[2] === 'string' &&
    typeof shortMatch[3] === 'string'
  ) {
    return `#${shortMatch[1]}${shortMatch[1]}${shortMatch[2]}${shortMatch[2]}${shortMatch[3]}${shortMatch[3]}`.toUpperCase();
  }

  const rgbMatch = RGB_COLOR_REGEX.exec(trimmed);
  if (
    rgbMatch !== null &&
    typeof rgbMatch[1] === 'string' &&
    typeof rgbMatch[2] === 'string' &&
    typeof rgbMatch[3] === 'string'
  ) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
    }
  }

  return null;
}

/**
 * Parses whitelisted inline SOA note tags (<b>, <i>, <u>, <span style="color:#RRGGBB">)
 * into flat styled runs. Plain text without markup passes through unchanged.
 */
export function parseSoaRichText(input?: string | null): SoaRichTextRun[] {
  if (typeof input !== 'string' || input.length === 0) return [];
  const normalized = input.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  const runs: SoaRichTextRun[] = [];
  const stack: FormatState[] = [];
  let current: FormatState = { bold: false, italic: false, underline: false, colorHex: null };

  TAG_REGEX.lastIndex = 0;
  let lastIndex = 0;
  let match = TAG_REGEX.exec(normalized);

  while (match !== null) {
    if (match.index > lastIndex) {
      appendRun(runs, decodeBasicEntities(normalized.slice(lastIndex, match.index)), current);
    }

    const isClosing = match[1] === '/';
    const tag = (match[2] ?? '').toLowerCase();
    const attrs = match[3] ?? '';

    if (tag === 'br') {
      appendRun(runs, '\n', current);
    } else if (!isClosing) {
      stack.push({ ...current });
      if (tag === 'b' || tag === 'strong') {
        current = { ...current, bold: true };
      } else if (tag === 'i' || tag === 'em') {
        current = { ...current, italic: true };
      } else if (tag === 'u') {
        current = { ...current, underline: true };
      } else if (tag === 'span') {
        const colorMatch = HEX_COLOR_REGEX.exec(attrs);
        if (colorMatch !== null && typeof colorMatch[1] === 'string') {
          current = { ...current, colorHex: colorMatch[1].toUpperCase() };
        }
      }
    } else {
      const popped = stack.pop();
      if (popped !== undefined) {
        current = popped;
      }
    }

    lastIndex = match.index + match[0].length;
    match = TAG_REGEX.exec(normalized);
  }

  if (lastIndex < normalized.length) {
    appendRun(runs, decodeBasicEntities(normalized.slice(lastIndex)), current);
  }

  return runs;
}

export function stripSoaRichText(input?: string | null): string {
  return parseSoaRichText(input)
    .map((r) => r.text)
    .join('');
}

/**
 * Serializes styled SOA note runs into minimal canonical markup
 * (<b>, <i>, <u>, <span style="color:#RRGGBB">) for backend storage & PDF rendering.
 * Plain unformatted runs serialize to plain text without tags.
 */
export function serializeSoaRunsToMarkup(runs: ReadonlyArray<SoaRichTextRun>): string {
  const merged: SoaRichTextRun[] = [];
  for (const run of runs) {
    appendRun(merged, run.text, {
      bold: run.bold,
      italic: run.italic,
      underline: run.underline,
      colorHex: run.colorHex,
    });
  }

  const hasAnyFormatting = merged.some(
    (r) => r.bold || r.italic || r.underline || r.colorHex !== null
  );
  if (!hasAnyFormatting) {
    return merged.map((r) => r.text).join('');
  }

  return merged
    .map((run) => {
      let out = escapeHtml(run.text);
      if (run.underline) out = `<u>${out}</u>`;
      if (run.italic) out = `<i>${out}</i>`;
      if (run.bold) out = `<b>${out}</b>`;
      if (run.colorHex !== null) out = `<span style="color:${run.colorHex}">${out}</span>`;
      return out;
    })
    .join('');
}

/**
 * Renders sanitized visual HTML for the web WYSIWYG contentEditable SOA notes editor.
 */
export function renderSoaEditorHtml(input?: string | null): string {
  const runs = parseSoaRichText(input);
  return runs
    .map((run) => {
      let out = escapeHtml(run.text).replace(/\n/g, '<br>');
      if (run.underline) out = `<u>${out}</u>`;
      if (run.italic) out = `<i>${out}</i>`;
      if (run.bold) out = `<b>${out}</b>`;
      if (run.colorHex !== null) out = `<span style="color:${run.colorHex}">${out}</span>`;
      return out;
    })
    .join('');
}

/**
 * Produces strictly sanitized HTML suitable for SOA HTML print previews.
 */
export function renderSoaRichTextHtml(input?: string | null): string {
  const runs = parseSoaRichText(input);
  return runs
    .map((run) => {
      const safeText = escapeHtml(run.text).replace(/\n/g, '<br/>');
      const styles: string[] = [];
      if (run.bold) styles.push('font-weight:700');
      if (run.italic) styles.push('font-style:italic');
      if (run.underline) styles.push('text-decoration:underline');
      if (run.colorHex !== null) styles.push(`color:${run.colorHex}`);
      if (styles.length === 0) return safeText;
      return `<span style="${styles.join(';')}">${safeText}</span>`;
    })
    .join('');
}
