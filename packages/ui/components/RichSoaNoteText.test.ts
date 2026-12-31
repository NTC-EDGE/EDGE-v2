import { describe, it, expect } from 'bun:test';
import {
  normalizeCssColorToHex,
  parseSoaRichText,
  serializeSoaRunsToMarkup,
  renderSoaEditorHtml,
  stripSoaRichText,
} from './richSoaNoteUtils';

describe('RichSoaNoteText WYSIWYG Serialization & Color Normalization', () => {
  it('normalizes RGB, short hex, and full hex colors cleanly', () => {
    expect(normalizeCssColorToHex('rgb(220, 38, 38)')).toBe('#DC2626');
    expect(normalizeCssColorToHex('rgba(29, 78, 216, 1)')).toBe('#1D4ED8');
    expect(normalizeCssColorToHex('#dc2626')).toBe('#DC2626');
    expect(normalizeCssColorToHex('#f00')).toBe('#FF0000');
    expect(normalizeCssColorToHex('')).toBeNull();
    expect(normalizeCssColorToHex('transparent')).toBeNull();
  });

  it('serializes plain unformatted text with zero HTML tags', () => {
    const out = serializeSoaRunsToMarkup([
      { text: 'Pay at Cashier window within 15 days.', bold: false, italic: false, underline: false, colorHex: null },
    ]);
    expect(out).toBe('Pay at Cashier window within 15 days.');
    expect(out).not.toContain('<');
  });

  it('merges adjacent identical runs and round-trips bold, italic, underline, and red color', () => {
    const markup = serializeSoaRunsToMarkup([
      { text: 'Note: ', bold: true, italic: false, underline: false, colorHex: null },
      { text: 'Late ', bold: false, italic: true, underline: false, colorHex: '#DC2626' },
      { text: 'penalty applies', bold: false, italic: true, underline: false, colorHex: '#DC2626' },
      { text: ' immediately.', bold: false, italic: false, underline: true, colorHex: null },
    ]);

    expect(markup).toBe('<b>Note: </b><span style="color:#DC2626"><i>Late penalty applies</i></span><u> immediately.</u>');

    const reparsed = parseSoaRichText(markup);
    expect(reparsed).toHaveLength(3);
    expect(reparsed[0]).toEqual({ text: 'Note: ', bold: true, italic: false, underline: false, colorHex: null });
    expect(reparsed[1]).toEqual({ text: 'Late penalty applies', bold: false, italic: true, underline: false, colorHex: '#DC2626' });
    expect(reparsed[2]).toEqual({ text: ' immediately.', bold: false, italic: false, underline: true, colorHex: null });
    expect(stripSoaRichText(markup)).toBe('Note: Late penalty applies immediately.');
  });

  it('renders clean visual HTML for contentEditable hydration including line breaks', () => {
    const html = renderSoaEditorHtml('<b>Line 1</b>\n<span style="color:#DC2626">Line 2</span>');
    expect(html).toBe('<b>Line 1</b><br><span style="color:#DC2626">Line 2</span>');
  });
});
