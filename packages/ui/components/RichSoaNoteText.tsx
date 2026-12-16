import React from 'react';
import { Text, StyleProp, TextStyle } from 'react-native';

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

export interface RichSoaNoteTextProps {
  value?: string | null;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
}

export function RichSoaNoteText({ value, style, numberOfLines }: RichSoaNoteTextProps) {
  const runs = parseSoaRichText(value);
  if (runs.length === 0) {
    return null;
  }

  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {runs.map((run, idx) => {
        const runStyle: TextStyle = {};
        if (run.bold) runStyle.fontWeight = '700';
        if (run.italic) runStyle.fontStyle = 'italic';
        if (run.underline) runStyle.textDecorationLine = 'underline';
        if (run.colorHex !== null) runStyle.color = run.colorHex;
        return (
          <Text key={idx} style={runStyle}>
            {run.text}
          </Text>
        );
      })}
    </Text>
  );
}
