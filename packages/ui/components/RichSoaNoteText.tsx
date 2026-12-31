import React from 'react';
import { Text, StyleProp, TextStyle } from 'react-native';
import {
  SoaRichTextRun,
  normalizeCssColorToHex,
  parseSoaRichText,
  stripSoaRichText,
  serializeSoaRunsToMarkup,
  renderSoaEditorHtml,
  renderSoaRichTextHtml,
} from './richSoaNoteUtils';

export {
  type SoaRichTextRun,
  normalizeCssColorToHex,
  parseSoaRichText,
  stripSoaRichText,
  serializeSoaRunsToMarkup,
  renderSoaEditorHtml,
  renderSoaRichTextHtml,
};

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
